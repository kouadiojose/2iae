// Le catalogue des règles de l'agent de rangement (chantier 3). Une règle cherche un désordre APRÈS COUP et renvoie des
// propositions : une phrase, un bouton prérempli, une personne à qui la poser. Une seule correction se fait sans
// demander : archiver la copie vide et ancienne d'un cours en double (jamais quand le doublon vient de l'IA), toujours
// journalisée et annulable. « Présent non inscrit » demande au formateur (revue du chantier 3).
//
// Jamais de confirmation de séance toute seule : une confirmation libère replays et devoirs aux étudiants
// (server/confirmation-seances.ts garde seul ce pouvoir). Heures en UTC (Abidjan = GMT).
import { pool } from "../db";
import { niveauxNommes } from "../attribution-classes";
import { admins, equipeDuSite, formateursActifs, regieDuCours, uniques } from "./destinataires";
import { JOURS_COPIES } from "./reglages";
import { t } from "@shared/textes/rangement";
import { CODE_COURS_REUNIONS, estProfilCampus, type Utilisateur } from "@shared/schema";
import type { ActionRangement, Gravite, IdRegle } from "@shared/rangement";

export type Proposition = {
  cle: string;
  /** Sans destinataire : une correction seule, aucun constat n'est écrit. */
  destinataireId?: number;
  siteId?: number | null;
  phrase: string;
  action: ActionRangement;
  actionSecondaire?: ActionRangement;
  objet: Record<string, unknown>;
  expireLe: Date;
};

export type Regle = {
  id: IdRegle;
  frequence: "quart" | "jour";
  gravite: Gravite;
  executer(maintenant: Date): Promise<Proposition[]>;
  /** Correction sans demander : vrai si elle a été faite (journalisée par la règle, annulable). */
  corriger?(p: Proposition): Promise<boolean>;
  /** Cette proposition précise peut-elle être corrigée sans demander ? (par défaut : oui, quand « corriger » existe) */
  corrigeable?(p: Proposition): boolean;
};

const MIN = 60_000;
const H = 3_600_000;
const J = 86_400_000;

const pad = (n: number) => String(n).padStart(2, "0");
export const jj = (d: Date) => `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}`;
export const hhmm = (d: Date) => `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
const nomDe = (u: { prenom: string; nom: string }) => `${u.prenom} ${u.nom}`.trim();

type Rows<T = Record<string, any>> = T[];
async function lire<T = Record<string, any>>(sql: string, params: unknown[] = []): Promise<Rows<T>> {
  return (await pool.query(sql, params)).rows as Rows<T>;
}

/** Une proposition par destinataire. */
function pourTous(dests: Utilisateur[], base: Omit<Proposition, "destinataireId">, cleBase = base.cle): Proposition[] {
  return dests.map((d) => ({ ...base, cle: cleBase, destinataireId: d.id }));
}

/** La direction a-t-elle déjà annulé une correction de ce cours ? Alors l'agent ne la refait pas. */
async function dejaAnnulee(coursId: number): Promise<boolean> {
  const r = await pool.query(
    `SELECT 1 FROM campus.journal WHERE action = 'rangement_correction_annulee' AND details->>'coursId' = $1::text LIMIT 1`,
    [coursId],
  );
  return (r.rowCount ?? 0) > 0;
}

// ── Cours sans classe ──────────────────────────────────────────────────────

/** Le bouton « Ajouter {classe} » quand au moins 2 étudiants identifiés d'une même classe étaient là, sinon un lien. */
async function actionClasse(coursId: number): Promise<ActionRangement> {
  const [meilleure] = await lire<{ classe_id: number; nom: string }>(
    `SELECT u.classe_id, cl.nom
       FROM campus.presences p
       JOIN campus.seances s ON s.id = p.seance_id
       JOIN campus.utilisateurs u ON u.id = p.utilisateur_id
       JOIN campus.classes cl ON cl.id = u.classe_id
      WHERE s.cours_id = $1 AND u.role = 'etudiant' AND (p.minutes >= 5 OR p.mode = 'salle')
      GROUP BY u.classe_id, cl.nom
     HAVING count(DISTINCT u.id) >= 2
      ORDER BY count(DISTINCT u.id) DESC, u.classe_id
      LIMIT 1`,
    [coursId],
  );
  if (meilleure) return { libelle: t("bouton.ajouter-classes", { v: { classes: meilleure.nom } }), type: "interne", nom: "ajouter-classes", params: { coursId, classeIds: [meilleure.classe_id] } };
  return { libelle: t("bouton.choisir-classe"), type: "lien", href: `/enseigner/cours/${coursId}` };
}

const regleCoursSansClasse: Regle = {
  id: "cours-sans-classe",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const cours = await lire<{ id: number; titre: string; formateur_id: number | null; lance_par: number | null }>(
      `SELECT c.id, c.titre, c.formateur_id,
              (SELECT s.lance_par_id FROM campus.seances s WHERE s.cours_id = c.id AND s.lance_par_id IS NOT NULL ORDER BY s.debut DESC LIMIT 1) AS lance_par
         FROM campus.cours c
        WHERE c.statut <> 'archive' AND c.code <> $2
          AND NOT EXISTS (SELECT 1 FROM campus.cours_classes cc WHERE cc.cours_id = c.id)
          AND NOT EXISTS (SELECT 1 FROM campus.inscriptions i WHERE i.cours_id = c.id)
          AND EXISTS (SELECT 1 FROM campus.seances s WHERE s.cours_id = c.id AND s.debut > $1::timestamptz - interval '90 days')
          AND c.cree_le < $1::timestamptz - interval '30 minutes'`,
      [maintenant, CODE_COURS_REUNIONS],
    );
    const out: Proposition[] = [];
    const tousAdmins = cours.length ? await admins() : [];
    for (const c of cours) {
      const principal = c.formateur_id ? await lire<{ id: number }>(`SELECT id FROM campus.utilisateurs WHERE id = $1 AND actif`, [c.formateur_id]) : [];
      const lanceur = !principal.length && c.lance_par ? await lire<{ id: number }>(`SELECT id FROM campus.utilisateurs WHERE id = $1 AND actif`, [c.lance_par]) : [];
      const ids = principal.length ? [principal[0].id] : lanceur.length ? [lanceur[0].id] : tousAdmins.map((a) => a.id);
      const action = await actionClasse(c.id);
      for (const id of ids) {
        out.push({
          cle: `cours-sans-classe:${c.id}`,
          destinataireId: id,
          phrase: t("regle.cours-sans-classe", { v: { titre: c.titre } }),
          action,
          objet: { coursId: c.id },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        });
      }
    }
    return out;
  },
};

const regleCoursCommenceSansClasse: Regle = {
  id: "cours-commence-sans-classe",
  frequence: "quart",
  gravite: "urgent",
  async executer(maintenant) {
    const lignes = await lire<{ id: number; cours_id: number; titre: string; debut: Date; duree_minutes: number }>(
      `SELECT s.id, s.cours_id, c.titre, s.debut, s.duree_minutes
         FROM campus.seances s JOIN campus.cours c ON c.id = s.cours_id
        WHERE s.statut = 'planifiee' AND s.nature = 'cours' AND c.statut <> 'archive' AND c.code <> $3
          AND s.debut >= $1::timestamptz AND s.debut <= $2::timestamptz
          AND NOT EXISTS (SELECT 1 FROM campus.cours_classes cc WHERE cc.cours_id = c.id)
          AND NOT EXISTS (SELECT 1 FROM campus.inscriptions i WHERE i.cours_id = c.id)`,
      [maintenant, new Date(maintenant.getTime() + 60 * MIN), CODE_COURS_REUNIONS],
    );
    const out: Proposition[] = [];
    for (const s of lignes) {
      const dests = uniques(await formateursActifs(s.cours_id), await regieDuCours(s.cours_id));
      out.push(
        ...pourTous(dests, {
          cle: `cours-commence-sans-classe:${s.id}`,
          phrase: t("regle.cours-commence-sans-classe", { v: { titre: s.titre, heure: hhmm(s.debut) } }),
          action: await actionClasse(s.cours_id),
          objet: { coursId: s.cours_id, seanceId: s.id },
          expireLe: new Date(s.debut.getTime() + s.duree_minutes * MIN),
        }),
      );
    }
    return out;
  },
};

// ── Séances à confirmer ────────────────────────────────────────────────────

async function seancesEnAttente(maintenant: Date, plusDe: number) {
  return lire<{ id: number; cours_id: number; titre: string; cours_titre: string; debut: Date; lance_par_id: number | null }>(
    `SELECT s.id, s.cours_id, s.titre, c.titre AS cours_titre, s.debut, s.lance_par_id
       FROM campus.seances s JOIN campus.cours c ON c.id = s.cours_id
      WHERE s.statut = 'terminee' AND s.a_confirmer AND s.confirmee_le IS NULL
        AND s.rappel_confirmation_le IS NOT NULL AND s.rappel_confirmation_le < $1::timestamptz - ($2 || ' hours')::interval
        AND s.terminee_le > $1::timestamptz - interval '30 days'`,
    [maintenant, String(plusDe)],
  );
}

const boutonOui = (seanceId: number, cours: string): ActionRangement => ({
  libelle: t("bouton.oui-cetait", { v: { cours } }),
  type: "api",
  methode: "POST",
  url: `/api/seances/${seanceId}/confirmation`,
  corps: { choix: "oui" },
});
const boutonCorriger = (seanceId: number): ActionRangement => ({ libelle: t("bouton.corriger"), type: "lien", href: `/live/${seanceId}` });

const regleSeanceAConfirmer: Regle = {
  id: "seance-a-confirmer",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const out: Proposition[] = [];
    for (const s of await seancesEnAttente(maintenant, 24)) {
      const ids = new Set<number>((await formateursActifs(s.cours_id)).map((f) => f.id));
      if (s.lance_par_id) {
        const [l] = await lire<{ actif: boolean }>(`SELECT actif FROM campus.utilisateurs WHERE id = $1`, [s.lance_par_id]);
        if (l?.actif) ids.add(s.lance_par_id);
      }
      for (const id of ids) {
        out.push({
          cle: `seance-a-confirmer:${s.id}`,
          destinataireId: id,
          phrase: t("regle.seance-a-confirmer", { v: { jour: jj(s.debut) } }),
          action: boutonOui(s.id, s.cours_titre),
          actionSecondaire: boutonCorriger(s.id),
          objet: { seanceId: s.id, coursId: s.cours_id },
          expireLe: new Date(maintenant.getTime() + 14 * J),
        });
      }
    }
    return out;
  },
};

const regleSeanceAConfirmerDirection: Regle = {
  id: "seance-a-confirmer-direction",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await seancesEnAttente(maintenant, 48);
    if (!lignes.length) return [];
    const dests = await admins();
    const out: Proposition[] = [];
    for (const s of lignes) {
      let qui = "Le formateur";
      // Une séance lancée depuis l'écran d'une salle : on nomme le formateur du cours, pas « Salle Riviera ».
      const [l] = s.lance_par_id
        ? await lire<{ prenom: string; nom: string; role: Utilisateur["role"]; profil: string | null }>(`SELECT prenom, nom, role, profil FROM campus.utilisateurs WHERE id = $1`, [s.lance_par_id])
        : [];
      if (l && l.role !== "salle" && l.role !== "etudiant" && !estProfilCampus(l)) {
        qui = nomDe(l);
      } else {
        const f = (await formateursActifs(s.cours_id))[0];
        if (f) qui = nomDe(f);
      }
      out.push(
        ...pourTous(dests, {
          cle: `seance-a-confirmer-direction:${s.id}`,
          phrase: t("regle.seance-a-confirmer-direction", { v: { nom: qui, jour: jj(s.debut), titre: s.cours_titre } }),
          action: boutonOui(s.id, s.cours_titre),
          actionSecondaire: boutonCorriger(s.id),
          objet: { seanceId: s.id, coursId: s.cours_id },
          expireLe: new Date(maintenant.getTime() + 14 * J),
        }),
      );
    }
    return out;
  },
};

// ── Classe ouverte sans animateur ──────────────────────────────────────────

const regleClasseSansAnimateur: Regle = {
  id: "classe-sans-animateur",
  frequence: "quart",
  gravite: "urgent",
  async executer(maintenant) {
    const lignes = await lire<{ id: number; cours_id: number; titre: string; debut: Date; duree_minutes: number }>(
      `SELECT s.id, s.cours_id, c.titre, s.debut, s.duree_minutes
         FROM campus.seances s JOIN campus.cours c ON c.id = s.cours_id
        WHERE s.statut = 'en_direct' AND s.ouverture_auto AND s.animateur_le IS NULL
          AND $1::timestamptz > s.debut + interval '15 minutes' AND s.debut > $1::timestamptz - interval '1 day'`,
      [maintenant],
    );
    const out: Proposition[] = [];
    for (const s of lignes) {
      const dests = uniques(await formateursActifs(s.cours_id), await regieDuCours(s.cours_id));
      out.push(
        ...pourTous(dests, {
          cle: `classe-sans-animateur:${s.id}`,
          phrase: t("regle.classe-sans-animateur", { v: { titre: s.titre, heure: hhmm(s.debut) } }),
          action: { libelle: t("bouton.entrer"), type: "lien", href: `/live/${s.id}` },
          objet: { seanceId: s.id, coursId: s.cours_id },
          expireLe: new Date(s.debut.getTime() + Math.max(s.duree_minutes, 30) * MIN),
        }),
      );
    }
    return out;
  },
};

// ── Deux cours en même temps ───────────────────────────────────────────────

const regleChevauchement: Regle = {
  id: "chevauchement",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await lire<{ a_id: number; b_id: number; a_titre: string; b_titre: string; debut: Date; formateur_id: number; prenom: string; nom: string; site_id: number | null }>(
      `WITH f AS (
         SELECT id AS cours_id, formateur_id FROM campus.cours WHERE formateur_id IS NOT NULL
         UNION SELECT cours_id, formateur_id FROM campus.cours_formateurs
       )
       SELECT s1.id AS a_id, s2.id AS b_id, c1.titre AS a_titre, c2.titre AS b_titre,
              GREATEST(s1.debut, s2.debut) AS debut, f1.formateur_id, u.prenom, u.nom,
              (SELECT cl.site_id FROM campus.cours_classes cc JOIN campus.classes cl ON cl.id = cc.classe_id WHERE cc.cours_id = s1.cours_id ORDER BY cl.site_id LIMIT 1) AS site_id
         FROM campus.seances s1
         JOIN campus.seances s2 ON s1.id < s2.id
          AND s1.debut < s2.debut + s2.duree_minutes * interval '1 minute'
          AND s2.debut < s1.debut + s1.duree_minutes * interval '1 minute'
         JOIN f f1 ON f1.cours_id = s1.cours_id
         JOIN f f2 ON f2.cours_id = s2.cours_id AND f2.formateur_id = f1.formateur_id
         JOIN campus.cours c1 ON c1.id = s1.cours_id
         JOIN campus.cours c2 ON c2.id = s2.cours_id
         JOIN campus.utilisateurs u ON u.id = f1.formateur_id AND u.actif
        WHERE s1.statut = 'planifiee' AND s2.statut = 'planifiee' AND s1.nature = 'cours' AND s2.nature = 'cours'
          AND s1.debut BETWEEN $1::timestamptz AND $1::timestamptz + interval '7 days'
          AND s2.debut BETWEEN $1::timestamptz AND $1::timestamptz + interval '7 days'`,
      [maintenant],
    );
    const out: Proposition[] = [];
    const tousAdmins = lignes.length ? await admins() : [];
    for (const l of lignes) {
      let dests = l.site_id ? await equipeDuSite(l.site_id, "programme") : [];
      if (!dests.length) dests = tousAdmins;
      out.push(
        ...pourTous(dests, {
          cle: `chevauchement:${l.a_id}-${l.b_id}:${l.formateur_id}`,
          siteId: l.site_id,
          phrase: t("regle.chevauchement", { v: { nom: nomDe(l), jour: jj(l.debut), heure: hhmm(l.debut), a: l.a_titre, b: l.b_titre } }),
          action: { libelle: t("bouton.emploi-du-temps"), type: "lien", href: "/pilotage/programme" },
          objet: { seanceIds: [l.a_id, l.b_id], formateurId: l.formateur_id },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

// ── Cours en double ────────────────────────────────────────────────────────

/** Titre sans majuscules, accents, ponctuation ni niveau (« Marketing digital (BTS 1) » = « marketing digital »). */
export function titreNormalise(titre: string): string {
  return titre
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\blicences?\s*(pro(fessionnelles?)?\s*)?[123]\b/g, " ")
    .replace(/\bl\s?[123]\b/g, " ")
    .replace(/\b[12]\s*(e|re|ere|eme|nde)?\s*(annees?\s*(de\s*)?)?bts\b/g, " ")
    .replace(/\bbts\s*[12]?\b/g, " ")
    .replace(/\blicences?\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Le cours c est-il une coquille vide ? (rien que l'archivage ferait disparaître) */
const SQL_VIDE = `(NOT EXISTS (SELECT 1 FROM campus.seances s WHERE s.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.devoirs d WHERE d.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.lecons l WHERE l.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.inscriptions i WHERE i.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.modules m WHERE m.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.annonces a WHERE a.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.publications_cours pc WHERE pc.cours_id = c.id)
             AND NOT EXISTS (SELECT 1 FROM campus.creneaux_programme cp WHERE cp.cours_id = c.id))`;

export type CoursPaire = { id: number; code: string; titre: string; formateur_id: number; cree_le: Date; prenom: string; nom: string; publier_sur_site: boolean; vide: boolean };

/**
 * Les cours de chaque formateur, avec le signe « vide » : aucune séance, devoir, leçon, inscription, module, annonce,
 * publication ni créneau d'emploi du temps.
 */
export async function coursDesFormateurs(): Promise<CoursPaire[]> {
  return lire<CoursPaire>(
    `SELECT c.id, c.code, c.titre, c.formateur_id, c.cree_le, u.prenom, u.nom, c.publier_sur_site,
            ${SQL_VIDE} AS vide
       FROM campus.cours c JOIN campus.utilisateurs u ON u.id = c.formateur_id
      WHERE c.statut <> 'archive' AND c.code <> $1 AND c.formateur_id IS NOT NULL
      ORDER BY c.cree_le, c.id`,
    [CODE_COURS_REUNIONS],
  );
}

export const CLE_PAIRE_IA = "ia:paire-oui:";

/** Paires de cours de même formateur au même titre normalisé, plus celles que l'IA du soir a jugées identiques. */
async function pairesDoublons(): Promise<{ a: CoursPaire; b: CoursPaire; parIa: boolean }[]> {
  const cours = await coursDesFormateurs();
  const parId = new Map(cours.map((c) => [c.id, c]));
  const paires = new Map<string, { a: CoursPaire; b: CoursPaire; parIa: boolean }>();
  const groupes = new Map<string, CoursPaire[]>();
  for (const c of cours) {
    const cle = `${c.formateur_id}|${titreNormalise(c.titre)}`;
    if (!titreNormalise(c.titre)) continue;
    groupes.set(cle, [...(groupes.get(cle) ?? []), c]);
  }
  for (const g of groupes.values()) {
    for (let i = 0; i < g.length; i++) {
      for (let j = i + 1; j < g.length; j++) {
        // Deux niveaux différents nommés (BTS 1 et Licence 3) : deux cours, pas un doublon.
        const na = niveauxNommes(g[i].titre);
        const nb = niveauxNommes(g[j].titre);
        if (na.size && nb.size && ![...na].some((n) => nb.has(n))) continue;
        paires.set(`${g[i].id}-${g[j].id}`, { a: g[i], b: g[j], parIa: false });
      }
    }
  }
  for (const r of await lire<{ cle: string }>(`SELECT cle FROM campus.rangement_passages WHERE cle LIKE $1`, [`${CLE_PAIRE_IA}%`])) {
    const [x, y] = r.cle.slice(CLE_PAIRE_IA.length).split("-").map(Number);
    const a = parId.get(Math.min(x, y));
    const b = parId.get(Math.max(x, y));
    // Une paire vue par l'IA seule : une question à la direction, jamais d'archivage tout seul.
    if (a && b && a.formateur_id === b.formateur_id && !paires.has(`${a.id}-${b.id}`)) paires.set(`${a.id}-${b.id}`, { a, b, parIa: true });
  }
  return [...paires.values()];
}

const regleCoursDoublon: Regle = {
  id: "cours-doublon",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const paires = await pairesDoublons();
    if (!paires.length) return [];
    const dests = await admins();
    const out: Proposition[] = [];
    for (const { a, b, parIa } of paires) {
      // B : le plus récent ; le cours vide, s'il y en a un, est celui qu'on propose d'archiver.
      const vide = b.vide ? b : a.vide ? a : null;
      const autre = vide === a ? b : a;
      const copieVideAncienne = Boolean(!parIa && vide && vide.id === b.id && !a.vide && !b.publier_sur_site && b.cree_le.getTime() < maintenant.getTime() - 7 * J);
      out.push(
        ...pourTous(dests, {
          cle: `cours-doublon:${a.id}-${b.id}`,
          phrase: t("regle.cours-doublon", { v: { a: a.titre, b: b.titre, codeA: a.code, codeB: b.code, nom: nomDe(a) } }),
          action: vide
            ? { libelle: t("bouton.archiver", { v: { titre: vide.titre, code: vide.code } }), type: "interne", nom: "archiver-cours", params: { coursId: vide.id } }
            : { libelle: t("bouton.voir-cours"), type: "lien", href: "/pilotage/cours" },
          actionSecondaire: vide ? { libelle: t("bouton.voir-cours"), type: "lien", href: "/pilotage/cours" } : undefined,
          objet: { coursIds: [a.id, b.id], aArchiver: copieVideAncienne && vide ? vide.id : null, conserve: autre.id },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
  corrigeable: (p) => Boolean(p.objet.aArchiver),
  async corriger(p) {
    const id = p.objet.aArchiver as number | null;
    if (!id) return false;
    const [avant] = await lire<{ statut: string; publier_sur_site: boolean }>(`SELECT statut, publier_sur_site FROM campus.cours WHERE id = $1`, [id]);
    if (!avant || avant.statut === "archive" || avant.publier_sur_site) return false;
    // Revérifié au moment d'archiver : une séance a pu être lancée dans ce cours depuis la lecture.
    const [v] = await lire<{ vide: boolean }>(`SELECT ${SQL_VIDE} AS vide FROM campus.cours c WHERE c.id = $1`, [id]);
    if (!v?.vide) return false;
    // Une correction annulée par la direction ne se refait jamais toute seule.
    if (await dejaAnnulee(id)) return false;
    await pool.query(`UPDATE campus.cours SET statut = 'archive', maj_le = now() WHERE id = $1 AND statut <> 'archive'`, [id]);
    await pool.query(`INSERT INTO campus.journal (utilisateur_id, action, details) VALUES (NULL, 'rangement_correction', $1::jsonb)`, [
      JSON.stringify({ regle: "cours-doublon", type: "cours-archive", coursId: id, ancienStatut: avant.statut }),
    ]);
    return true;
  },
};

// ── Étudiants anonymes dans les salles ─────────────────────────────────────

/** Effectif déclaré (E) et étudiants identifiés présents (I) par campus et par jour, entre deux dates. */
export async function entreesParJour(du: Date, au: Date) {
  return lire<{ site_id: number; nom_court: string; jour: string; e: number; i: number }>(
    `WITH jours AS (
       SELECT s.id, (s.debut AT TIME ZONE 'UTC')::date AS jour FROM campus.seances s WHERE s.debut >= $1::timestamptz AND s.debut < $2::timestamptz AND s.statut = 'terminee'
     ),
     e AS (SELECT es.site_id, j.jour, sum(es.nombre)::int AS e FROM campus.effectifs_salles es JOIN jours j ON j.id = es.seance_id GROUP BY es.site_id, j.jour),
     i AS (
       SELECT COALESCE(p.site_id, u.site_id) AS site_id, j.jour, count(DISTINCT p.utilisateur_id)::int AS i
         FROM campus.presences p JOIN jours j ON j.id = p.seance_id JOIN campus.utilisateurs u ON u.id = p.utilisateur_id
        WHERE u.role = 'etudiant' AND (p.mode = 'salle' OR p.minutes >= 5)
        GROUP BY 1, 2
     )
     SELECT st.id AS site_id, st.nom_court, COALESCE(e.jour, i.jour)::text AS jour, COALESCE(e.e, 0) AS e, COALESCE(i.i, 0) AS i
       FROM e FULL JOIN i ON i.site_id = e.site_id AND i.jour = e.jour
       JOIN campus.sites st ON st.id = COALESCE(e.site_id, i.site_id)`,
    [du, au],
  );
}

const regleEntreesAnonymes: Regle = {
  id: "entrees-anonymes",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const finHier = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()));
    const debutHier = new Date(finHier.getTime() - J);
    const out: Proposition[] = [];
    for (const l of await entreesParJour(debutHier, finHier)) {
      if (l.e < 10 || l.i / Math.max(l.e, l.i) >= 0.5) continue;
      const dests = await equipeDuSite(l.site_id, "outils_campus");
      out.push(
        ...pourTous(dests, {
          // Une ligne par campus, remise à jour chaque matin (et non une nouvelle ligne par jour).
          cle: `entrees-anonymes:${l.site_id}`,
          siteId: l.site_id,
          phrase: t("regle.entrees-anonymes", { v: { campus: l.nom_court, n: l.e - l.i, total: l.e } }),
          action: { libelle: t("bouton.envoyer-lien-salle"), type: "lien", href: "/pilotage/salles" },
          objet: { siteId: l.site_id, jour: l.jour, e: l.e, i: l.i },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

// ── Présent mais pas inscrit : on demande au formateur ─────────────────────
//
// Revue du chantier 3 : plus de correction toute seule. Une inscription fait partir vers l'étudiant rappels, devoirs,
// replays et le compte des absences des séances suivantes ; « Annuler » n'efface pas ce qui est déjà parti. Un étudiant
// entré une fois dans la mauvaise salle ne doit pas être inscrit. On ne pose donc la question qu'au formateur du cours
// (sinon à la direction), et seulement pour un étudiant venu à au moins deux séances confirmées de ce cours, dans les
// 30 derniers jours, d'un campus où le cours a déjà une classe.

/** Étudiants venus à au moins 2 séances confirmées du cours (30 jours) sans en être, d'un campus où le cours a une classe. */
export async function presentsNonInscrits(maintenant: Date, coursId?: number) {
  return lire<{ cours_id: number; titre: string; formateur_id: number | null; etudiant_id: number; prenom: string; nom: string }>(
    `SELECT s.cours_id, c.titre, c.formateur_id, u.id AS etudiant_id, u.prenom, u.nom
       FROM campus.presences p
       JOIN campus.seances s ON s.id = p.seance_id
       JOIN campus.cours c ON c.id = s.cours_id
       JOIN campus.utilisateurs u ON u.id = p.utilisateur_id
      WHERE s.statut = 'terminee' AND NOT s.a_confirmer AND s.nature = 'cours' AND c.statut = 'publie' AND c.code <> $2
        AND s.debut > $1::timestamptz - interval '30 days' AND s.debut <= $1::timestamptz
        AND ($3::int IS NULL OR s.cours_id = $3)
        AND u.role = 'etudiant' AND u.actif AND u.site_id IS NOT NULL
        AND (p.minutes >= 20 OR p.mode = 'salle')
        AND (u.classe_id IS NULL OR NOT EXISTS (SELECT 1 FROM campus.cours_classes cc WHERE cc.cours_id = s.cours_id AND cc.classe_id = u.classe_id))
        AND NOT EXISTS (SELECT 1 FROM campus.inscriptions i WHERE i.cours_id = s.cours_id AND i.utilisateur_id = u.id)
        AND u.site_id IN (SELECT cl.site_id FROM campus.cours_classes cc JOIN campus.classes cl ON cl.id = cc.classe_id WHERE cc.cours_id = s.cours_id)
      GROUP BY s.cours_id, c.titre, c.formateur_id, u.id, u.prenom, u.nom
     HAVING count(DISTINCT s.id) >= 2
      ORDER BY s.cours_id, u.nom, u.prenom`,
    [maintenant, CODE_COURS_REUNIONS, coursId ?? null],
  );
}

const reglePresentNonInscrit: Regle = {
  id: "present-non-inscrit",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await presentsNonInscrits(maintenant);
    const parCours = new Map<number, typeof lignes>();
    for (const l of lignes) parCours.set(l.cours_id, [...(parCours.get(l.cours_id) ?? []), l]);
    const out: Proposition[] = [];
    let tousAdmins: Utilisateur[] | null = null;
    for (const [coursId, etudiants] of parCours) {
      let dests = await formateursActifs(coursId);
      if (!dests.length) dests = tousAdmins ??= await admins();
      const noms = etudiants.slice(0, 5).map(nomDe).join(", ") + (etudiants.length > 5 ? t("regle.present-non-inscrit.autres", { v: { n: etudiants.length - 5 } }) : "");
      out.push(
        ...pourTous(dests, {
          cle: `present-non-inscrit:${coursId}`,
          phrase: t(etudiants.length === 1 ? "regle.present-non-inscrit.un" : "regle.present-non-inscrit", { v: { titre: etudiants[0].titre, noms, n: etudiants.length } }),
          action: {
            libelle: t(etudiants.length === 1 ? "bouton.inscrire.un" : "bouton.inscrire"),
            type: "interne",
            nom: "inscrire-etudiants",
            params: { coursId, etudiantIds: etudiants.slice(0, 60).map((e) => e.etudiant_id) },
          },
          objet: { coursId, etudiantIds: etudiants.map((e) => e.etudiant_id) },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

// ── Formateur sans cours ───────────────────────────────────────────────────

const regleFormateurSansCours: Regle = {
  id: "formateur-sans-cours",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await lire<{ id: number; prenom: string; nom: string; cours_id: number; cours_titre: string; debut: Date }>(
      `SELECT DISTINCT ON (u.id) u.id, u.prenom, u.nom, s.cours_id, c.titre AS cours_titre, s.debut
         FROM campus.utilisateurs u
         JOIN campus.seances s ON s.debut > $1::timestamptz - interval '14 days' AND s.debut <= $1::timestamptz AND s.nature = 'cours'
         JOIN campus.cours c ON c.id = s.cours_id AND c.code <> $2
        WHERE u.role = 'formateur' AND u.actif
          AND NOT EXISTS (SELECT 1 FROM campus.cours x WHERE x.formateur_id = u.id AND x.statut <> 'archive')
          AND NOT EXISTS (SELECT 1 FROM campus.cours_formateurs cf JOIN campus.cours x ON x.id = cf.cours_id AND x.statut <> 'archive' WHERE cf.formateur_id = u.id)
          AND (
            s.participants @> ARRAY[u.id]
            OR EXISTS (SELECT 1 FROM campus.evenements_seances e WHERE e.seance_id = s.id AND e.type IN ('arrivee', 'demarrage')
                         AND e.donnees->>'par' = u.id::text AND COALESCE(e.donnees->>'intervenant', '') <> 'true')
          )
        ORDER BY u.id, s.debut DESC`,
      [maintenant, CODE_COURS_REUNIONS],
    );
    if (!lignes.length) return [];
    const dests = await admins();
    const out: Proposition[] = [];
    for (const l of lignes) {
      out.push(
        ...pourTous(dests, {
          cle: `formateur-sans-cours:${l.id}`,
          phrase: t("regle.formateur-sans-cours", { v: { nom: nomDe(l), jour: jj(l.debut), titre: l.cours_titre } }),
          action: {
            libelle: t("bouton.ajouter-au-cours", { v: { titre: l.cours_titre } }),
            type: "api",
            methode: "POST",
            url: `/api/pilotage/cours/${l.cours_id}/professeurs`,
            corps: { formateurId: l.id },
          },
          actionSecondaire: { libelle: t("bouton.voir-professeurs"), type: "lien", href: "/pilotage/professeurs" },
          objet: { formateurId: l.id, coursId: l.cours_id },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

// ── Copies sans note ───────────────────────────────────────────────────────

/** Copies rendues, sans note, d'un devoir échu depuis plus de JOURS_COPIES jours ; celles que le campus corrige encore sont exclues. */
export async function devoirsAvecCopiesEnAttente(maintenant: Date) {
  return lire<{ id: number; titre: string; n: number; jours: number; auteur_id: number | null; formateur_id: number | null }>(
    `SELECT d.id, d.titre, count(r.id)::int AS n,
            floor(extract(epoch FROM ($1::timestamptz - d.date_limite)) / 86400)::int AS jours,
            d.auteur_id, c.formateur_id
       FROM campus.devoirs d
       JOIN campus.cours c ON c.id = d.cours_id AND c.statut <> 'archive'
       JOIN campus.rendus r ON r.devoir_id = d.id AND r.statut = 'rendu' AND r.note IS NULL
      WHERE d.date_limite < $1::timestamptz - ($2 || ' days')::interval
        AND NOT EXISTS (SELECT 1 FROM campus.demandes_ia di WHERE di.origine = 'copie:' || r.id AND di.repondu_le IS NULL)
      GROUP BY d.id, d.titre, d.date_limite, d.auteur_id, c.formateur_id`,
    [maintenant, String(JOURS_COPIES)],
  );
}

const regleCopiesACorriger: Regle = {
  id: "copies-a-corriger",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const out: Proposition[] = [];
    for (const d of await devoirsAvecCopiesEnAttente(maintenant)) {
      const candidats = [d.auteur_id, d.formateur_id].filter((x): x is number => Boolean(x));
      let dest: number | null = null;
      for (const id of candidats) {
        const [u] = await lire<{ actif: boolean }>(`SELECT actif FROM campus.utilisateurs WHERE id = $1`, [id]);
        if (u?.actif) {
          dest = id;
          break;
        }
      }
      if (!dest) continue;
      out.push({
        cle: `copies-a-corriger:${d.id}`,
        destinataireId: dest,
        phrase: t(d.n === 1 ? "regle.copies-a-corriger.une" : "regle.copies-a-corriger", { v: { n: d.n, devoir: d.titre, jours: d.jours } }),
        action: { libelle: t("bouton.corriger-copies"), type: "lien", href: `/enseigner/devoirs/${d.id}/copies` },
        objet: { devoirId: d.id, n: d.n },
        expireLe: new Date(maintenant.getTime() + 7 * J),
      });
    }
    return out;
  },
};

// ── Cours publié sans séance ───────────────────────────────────────────────

const regleCoursSansSeance: Regle = {
  id: "cours-sans-seance",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await lire<{ id: number; titre: string }>(
      `SELECT c.id, c.titre FROM campus.cours c
        WHERE c.statut = 'publie' AND c.code <> $2 AND c.cree_le < $1::timestamptz - interval '30 days'
          AND NOT EXISTS (SELECT 1 FROM campus.seances s WHERE s.cours_id = c.id AND s.debut > $1::timestamptz - interval '30 days')`,
      [maintenant, CODE_COURS_REUNIONS],
    );
    if (!lignes.length) return [];
    const dests = await admins();
    const out: Proposition[] = [];
    for (const c of lignes) {
      out.push(
        ...pourTous(dests, {
          cle: `cours-sans-seance:${c.id}`,
          phrase: t("regle.cours-sans-seance", { v: { titre: c.titre } }),
          action: { libelle: t("bouton.archiver-court"), type: "interne", nom: "archiver-cours", params: { coursId: c.id } },
          actionSecondaire: { libelle: t("bouton.garder"), type: "interne", nom: "ignorer", params: {} },
          objet: { coursId: c.id },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

// ── Étudiants jamais connectés, étudiants sans classe ──────────────────────

const regleJamaisConnectes: Regle = {
  id: "jamais-connectes",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await lire<{ classe_id: number; classe: string; site_id: number; ids: number[] }>(
      `SELECT u.classe_id, cl.nom AS classe, cl.site_id, array_agg(u.id ORDER BY u.id) AS ids
         FROM campus.utilisateurs u JOIN campus.classes cl ON cl.id = u.classe_id
        WHERE u.role = 'etudiant' AND u.actif AND u.derniere_connexion IS NULL AND u.cree_le < $1::timestamptz - interval '7 days'
        GROUP BY u.classe_id, cl.nom, cl.site_id`,
      [maintenant],
    );
    const out: Proposition[] = [];
    for (const l of lignes) {
      const dests = await equipeDuSite(l.site_id, "nouveau_code");
      out.push(
        ...pourTous(dests, {
          cle: `jamais-connectes:${l.classe_id}`,
          siteId: l.site_id,
          phrase: t(l.ids.length === 1 ? "regle.jamais-connectes.un" : "regle.jamais-connectes", { v: { n: l.ids.length, classe: l.classe } }),
          action: { libelle: t(l.ids.length === 1 ? "bouton.imprimer-fiche" : "bouton.imprimer-fiches"), type: "lien", href: `/pilotage/fiches?ids=${l.ids.slice(0, 60).join(",")}` },
          objet: { classeId: l.classe_id, n: l.ids.length },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    return out;
  },
};

const regleSansClasse: Regle = {
  id: "sans-classe",
  frequence: "jour",
  gravite: "normal",
  async executer(maintenant) {
    const lignes = await lire<{ site_id: number; campus: string; n: number }>(
      `SELECT u.site_id, st.nom_court AS campus, count(*)::int AS n
         FROM campus.utilisateurs u JOIN campus.sites st ON st.id = u.site_id
        WHERE u.role = 'etudiant' AND u.actif AND u.classe_id IS NULL
        GROUP BY u.site_id, st.nom_court`,
    );
    const out: Proposition[] = [];
    for (const l of lignes) {
      const dests = await equipeDuSite(l.site_id, "comptes_gerer");
      out.push(
        ...pourTous(dests, {
          cle: `sans-classe:${l.site_id}`,
          siteId: l.site_id,
          phrase: t(l.n === 1 ? "regle.sans-classe.un" : "regle.sans-classe", { v: { n: l.n, campus: l.campus } }),
          action: { libelle: t(l.n === 1 ? "bouton.ranger.un" : "bouton.ranger"), type: "lien", href: `/pilotage/etudiants?site=${l.site_id}` },
          objet: { siteId: l.site_id, n: l.n },
          expireLe: new Date(maintenant.getTime() + 7 * J),
        }),
      );
    }
    void maintenant;
    return out;
  },
};

// « reunions-sur-cours » n'est pas une règle à constat : le résumé de la semaine compte les journaux « seance_reunion ».

export const REGLES: Regle[] = [
  regleCoursSansClasse,
  regleCoursCommenceSansClasse,
  regleSeanceAConfirmer,
  regleSeanceAConfirmerDirection,
  regleClasseSansAnimateur,
  regleChevauchement,
  regleCoursDoublon,
  regleEntreesAnonymes,
  reglePresentNonInscrit,
  regleFormateurSansCours,
  regleCopiesACorriger,
  regleCoursSansSeance,
  regleJamaisConnectes,
  regleSansClasse,
];
