// Routes de l'agent de rangement (chantier 3) : la liste « À ranger » de chacun, les boutons, le résumé de la semaine
// de la direction. Le moteur (server/rangement/moteur.ts) écrit les constats ; ici on les lit et on les ferme.
import type { Express, NextFunction, Request, Response } from "express";
import { z } from "zod";
import { pool } from "../db";
import { exigerConnexion, exigerRole, moi, perimetreSites } from "../auth";
import { coursEnseigne } from "../acces";
import { ErreurHttp, idParam, interdit, introuvable, invalide, route, valider } from "../http";
import { prevenirSite } from "../site";
import { coursExpress } from "../confirmation-seances";
import { coursDansPerimetre } from "./annonces";
import { passe } from "../rangement/moteur";
import { RANGEMENT_SIMULATION } from "../rangement/reglages";
import { lundiDeSemaine } from "../rangement/semaine";
import { presentsNonInscrits } from "../rangement/regles";
import { estProfilCampus, peut, type Utilisateur } from "@shared/schema";
import type { ApercuDto, ConstatDto, MesConstatsDto, ResumesDto, ActionRangement } from "@shared/rangement";

const garderPersonnel = (req: Request, res: Response, next: NextFunction) => {
  if (req.utilisateur && estProfilCampus(req.utilisateur)) return res.status(403).json({ message: "Cette page n'est pas accessible avec votre compte." });
  next();
};
const acces = [exigerConnexion, exigerRole("formateur", "admin", "vie_scolaire"), garderPersonnel];

type LigneConstat = {
  id: number;
  regle: string;
  gravite: string;
  phrase: string;
  action: ActionRangement;
  action_secondaire: ActionRangement | null;
  cree_le: Date;
  simulation: boolean;
  destinataire_id: number;
  nom: string;
};

const dto = (l: LigneConstat, moiId: number): ConstatDto => ({
  id: l.id,
  regle: l.regle,
  gravite: l.gravite as ConstatDto["gravite"],
  phrase: l.phrase,
  action: l.action,
  actionSecondaire: l.action_secondaire,
  creeLe: l.cree_le.toISOString(),
  simulation: l.simulation,
  ...(l.destinataire_id !== moiId && { destinataire: l.nom }),
});

/** Les constats ouverts que cette personne voit. En essai : la direction seule, et tout. */
async function constatsVisibles(u: Utilisateur): Promise<LigneConstat[]> {
  if (RANGEMENT_SIMULATION && u.role !== "admin") return [];
  const { rows } = await pool.query<LigneConstat>(
    `SELECT c.id, c.regle, c.gravite, c.phrase, c.action, c.action_secondaire, c.cree_le, c.simulation, c.destinataire_id, d.prenom || ' ' || d.nom AS nom
       FROM campus.constats c JOIN campus.utilisateurs d ON d.id = c.destinataire_id
      WHERE c.statut = 'ouvert' AND c.expire_le > now() AND (c.reporte_jusqu_au IS NULL OR c.reporte_jusqu_au < now())
        AND c.simulation = $1 AND ($2::boolean OR c.destinataire_id = $3)
      ORDER BY (c.gravite = 'urgent') DESC, (c.destinataire_id = $3) DESC, c.cree_le, c.id`,
    [RANGEMENT_SIMULATION, RANGEMENT_SIMULATION, u.id],
  );
  return rows;
}

/** Mon constat ouvert, sinon 404 (celui d'un autre n'existe pas pour moi). */
async function monConstat(u: Utilisateur, id: number) {
  const { rows } = await pool.query<{ id: number; action: ActionRangement; action_secondaire: ActionRangement | null; objet: Record<string, unknown> }>(
    `SELECT id, action, action_secondaire, objet FROM campus.constats WHERE id = $1 AND destinataire_id = $2 AND statut = 'ouvert' AND simulation = $3`,
    [id, u.id, RANGEMENT_SIMULATION],
  );
  if (!rows[0]) throw introuvable("Constat");
  return rows[0];
}

const fermer = (id: number, statut: "regle" | "ignore", issue: string, uid: number) =>
  pool.query(`UPDATE campus.constats SET statut = $2, issue = $3, regle_le = now(), regle_par_id = $4 WHERE id = $1 AND statut = 'ouvert'`, [id, statut, issue, uid]);

const journaliser = (uid: number | null, action: string, details: Record<string, unknown>) =>
  pool.query(`INSERT INTO campus.journal (utilisateur_id, action, details) VALUES ($1, $2, $3::jsonb)`, [uid, action, JSON.stringify(details)]);

/** Archive un cours comme le fait PATCH /api/cours/:id { statut: "archive" }, derrière coursEnseigne. */
async function archiverCours(u: Utilisateur, coursId: number) {
  const c = await coursEnseigne(u, coursId);
  const perimetre = perimetreSites(u);
  if (perimetre && !(await coursDansPerimetre(coursId, perimetre))) throw interdit("Ce cours est suivi par d'autres campus : seuls son formateur et la direction peuvent le modifier.");
  if (c.statut === "archive") return;
  await pool.query(`UPDATE campus.cours SET statut = 'archive', maj_le = now() WHERE id = $1`, [coursId]);
  await journaliser(u.id, "cours_statut", { coursId, de: c.statut, vers: "archive", via: "rangement" });
  if (c.publierSurSite) prevenirSite("cours");
}

/**
 * Inscrit au cours les étudiants que le constat nomme, s'ils y sont toujours venus sans en être (revérifié ici), et
 * seulement si cette personne enseigne le cours (ou la direction).
 */
async function inscrireEtudiants(u: Utilisateur, coursId: number, demandes: number[]): Promise<number> {
  const c = await coursEnseigne(u, coursId);
  if (c.statut === "archive") throw invalide("Ce cours est archivé.");
  const perimetre = perimetreSites(u);
  if (perimetre && !(await coursDansPerimetre(coursId, perimetre))) throw interdit("Ce cours est suivi par d'autres campus : seuls son formateur et la direction peuvent le modifier.");
  const toujours = new Set((await presentsNonInscrits(new Date(), coursId)).map((l) => l.etudiant_id));
  const ids = [...new Set(demandes)].filter((id) => toujours.has(id));
  if (!ids.length) return 0;
  const { rows } = await pool.query<{ utilisateur_id: number }>(
    `INSERT INTO campus.inscriptions (cours_id, utilisateur_id) SELECT $1, x FROM unnest($2::int[]) AS x ON CONFLICT DO NOTHING RETURNING utilisateur_id`,
    [coursId, ids],
  );
  if (rows.length) await journaliser(u.id, "rangement_inscription", { coursId, etudiantIds: rows.map((r) => r.utilisateur_id) });
  return rows.length;
}

const nombreDe = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

export function enregistrerRangement(app: Express) {
  app.get(
    "/api/rangement/mes-constats",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      const lignes = await constatsVisibles(u);
      res.setHeader("Cache-Control", "no-store");
      res.json({ simulation: RANGEMENT_SIMULATION, constats: lignes.map((l) => dto(l, u.id)) } satisfies MesConstatsDto);
    }),
  );

  app.get(
    "/api/rangement/compteur",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      res.setHeader("Cache-Control", "no-store");
      res.json({ n: (await constatsVisibles(u)).length });
    }),
  );

  app.post(
    "/api/rangement/constats/:id(\\d+)/agir",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      const { bouton } = valider(z.object({ bouton: z.enum(["principal", "secondaire"]) }), req.body ?? {});
      // Essai : les boutons sont montrés, ils ne font rien (aucune donnée ne change à cause de l'agent).
      if (RANGEMENT_SIMULATION) throw new ErreurHttp(409, "Pendant l'essai, ce bouton ne fait rien.");
      const c = await monConstat(u, idParam(req));
      const action = bouton === "principal" ? c.action : c.action_secondaire;
      if (!action || action.type !== "interne") throw invalide("Ce bouton ne s'exécute pas ici.");
      if (action.nom === "ajouter-classes") {
        const coursId = nombreDe(action.params.coursId);
        const classeIds = Array.isArray(action.params.classeIds) ? (action.params.classeIds as unknown[]).map(nombreDe).filter((x): x is number => x !== null) : [];
        if (!coursId || !classeIds.length) throw invalide("Constat incomplet.");
        await coursExpress(u, { coursId, classeIds });
      } else if (action.nom === "archiver-cours") {
        const coursId = nombreDe(action.params.coursId);
        if (!coursId) throw invalide("Constat incomplet.");
        await archiverCours(u, coursId);
      } else if (action.nom === "inscrire-etudiants") {
        const coursId = nombreDe(action.params.coursId);
        const etudiantIds = Array.isArray(action.params.etudiantIds) ? (action.params.etudiantIds as unknown[]).map(nombreDe).filter((x): x is number => x !== null) : [];
        if (!coursId || !etudiantIds.length) throw invalide("Constat incomplet.");
        await inscrireEtudiants(u, coursId, etudiantIds);
      } else {
        await fermer(c.id, "ignore", "ignore", u.id);
        return res.json({ ok: true });
      }
      await fermer(c.id, "regle", "bouton", u.id);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/rangement/constats/:id(\\d+)/fait",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      const c = await monConstat(u, idParam(req));
      await fermer(c.id, "regle", "bouton", u.id);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/rangement/constats/:id(\\d+)/plus-tard",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      const c = await monConstat(u, idParam(req));
      await pool.query(`UPDATE campus.constats SET reporte_jusqu_au = now() + interval '24 hours' WHERE id = $1`, [c.id]);
      res.json({ ok: true });
    }),
  );

  app.post(
    "/api/rangement/constats/:id(\\d+)/ignorer",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      const c = await monConstat(u, idParam(req));
      await fermer(c.id, "ignore", "ignore", u.id);
      res.json({ ok: true });
    }),
  );

  // ── Résumé de la semaine ─────────────────────────────────────────────────
  const peutVoirResumes = (u: Utilisateur) => u.role === "admin" || (u.role === "vie_scolaire" && peut(u, "suivi"));

  app.get(
    "/api/rangement/semaines",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      if (!peutVoirResumes(u)) throw interdit("Le résumé de la semaine est réservé à la direction.");
      const { rows } = await pool.query<{ semaine: string }>(`SELECT semaine FROM campus.rangement_resumes ORDER BY semaine DESC LIMIT 52`);
      const semaines = rows.map((r) => {
        const lundi = lundiDeSemaine(r.semaine);
        return { semaine: r.semaine, du: lundi?.toISOString() ?? "", au: lundi ? new Date(lundi.getTime() + 7 * 86_400_000).toISOString() : "" };
      });
      res.json({ semaines } satisfies ResumesDto);
    }),
  );

  app.get(
    "/api/rangement/semaine/:semaine",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      if (!peutVoirResumes(u)) throw interdit("Le résumé de la semaine est réservé à la direction.");
      const { rows } = await pool.query(`SELECT contenu FROM campus.rangement_resumes WHERE semaine = $1`, [String(req.params.semaine)]);
      if (!rows[0]) throw introuvable("Résumé");
      res.json(rows[0].contenu);
    }),
  );

  // ── Direction : aperçu de l'essai, passage à la demande, annulation ──────
  app.get(
    "/api/rangement/apercu",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      if (u.role !== "admin") throw interdit("Réservé à la direction.");
      const { rows } = await pool.query<LigneConstat>(
        `SELECT c.id, c.regle, c.gravite, c.phrase, c.action, c.action_secondaire, c.cree_le, c.simulation, c.destinataire_id, d.prenom || ' ' || d.nom AS nom
           FROM campus.constats c JOIN campus.utilisateurs d ON d.id = c.destinataire_id
          WHERE c.statut = 'ouvert' AND c.simulation = $1 ORDER BY c.regle, c.cree_le, c.id`,
        [RANGEMENT_SIMULATION],
      );
      const parRegle = new Map<string, ConstatDto[]>();
      for (const l of rows) parRegle.set(l.regle, [...(parRegle.get(l.regle) ?? []), { ...dto(l, -1), destinataire: l.nom }]);
      const envois = await pool.query<{ id: number; cree_le: Date; details: { destinataireId?: number; titre?: string; corps?: string } }>(
        `SELECT id, cree_le, details FROM campus.journal WHERE action = 'rangement_envoi_simule' ORDER BY id DESC LIMIT 50`,
      );
      const corrections = await pool.query<{ id: number; cree_le: Date; details: Record<string, unknown> }>(
        `SELECT id, cree_le, details FROM campus.journal WHERE action = 'rangement_correction_simulee' ORDER BY id DESC LIMIT 50`,
      );
      res.setHeader("Cache-Control", "no-store");
      res.json({
        simulation: RANGEMENT_SIMULATION,
        parRegle: [...parRegle].map(([regle, constats]) => ({ regle, constats })),
        envoisSimules: envois.rows.map((r) => ({ id: r.id, le: r.cree_le.toISOString(), destinataireId: r.details.destinataireId ?? null, titre: r.details.titre ?? "", corps: r.details.corps ?? "" })),
        correctionsSimulees: corrections.rows.map((r) => ({ id: r.id, le: r.cree_le.toISOString(), regle: String(r.details.regle ?? ""), details: r.details })),
      } satisfies ApercuDto);
    }),
  );

  app.post(
    "/api/rangement/passer",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      if (u.role !== "admin") throw interdit("Réservé à la direction.");
      const o = valider(z.object({ ia: z.boolean().optional(), resume: z.boolean().optional() }), req.body ?? {});
      const bilan = await passe({ force: true, ia: o.ia, resume: o.resume });
      const { rows } = await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM campus.constats WHERE statut = 'ouvert' AND simulation = $1`, [RANGEMENT_SIMULATION]);
      res.json({ ...bilan, constatsOuverts: rows[0]?.n ?? 0 });
    }),
  );

  app.post(
    "/api/rangement/corrections/:journalId(\\d+)/annuler",
    ...acces,
    route(async (req, res) => {
      const u = moi(req);
      if (u.role !== "admin") throw interdit("Réservé à la direction.");
      const journalId = idParam(req, "journalId");
      const { rows } = await pool.query<{ details: Record<string, unknown> }>(`SELECT details FROM campus.journal WHERE id = $1 AND action = 'rangement_correction'`, [journalId]);
      if (!rows[0]) throw introuvable("Correction");
      const deja = await pool.query(`SELECT 1 FROM campus.journal WHERE action = 'rangement_correction_annulee' AND (details->>'journalId')::int = $1`, [journalId]);
      if (deja.rowCount) throw new ErreurHttp(409, "Cette correction est déjà annulée.");
      const d = rows[0].details;
      if (d.type === "inscription") {
        await pool.query(`DELETE FROM campus.inscriptions WHERE cours_id = $1 AND utilisateur_id = $2`, [d.coursId, d.etudiantId]);
      } else if (d.type === "cours-archive") {
        const retour = d.ancienStatut === "brouillon" ? "brouillon" : "publie";
        await pool.query(`UPDATE campus.cours SET statut = $2, maj_le = now() WHERE id = $1 AND statut = 'archive'`, [d.coursId, retour]);
      } else {
        throw invalide("Cette correction ne s'annule pas.");
      }
      await journaliser(u.id, "rangement_correction_annulee", { journalId, ...d });
      res.json({ ok: true });
    }),
  );
}
