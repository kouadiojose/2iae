// Le passage de l'agent de rangement (chantier 3), toutes les 15 minutes : il cherche le désordre après coup, écrit des
// constats (une phrase, un bouton), range seul le sûr et le réversible, prévient chaque personne une fois par matin au
// plus, et envoie le résumé de la semaine à la direction le lundi.
//
// Ce que l'agent ne fait JAMAIS : confirmer une séance (server/confirmation-seances.ts garde ce pouvoir seul : une
// confirmation libère replays et devoirs aux étudiants). Il ne touche pas non plus à attribution-classes.ts : il ne
// reprend que ce que cette tâche a laissé.
//
// Essai (RANGEMENT_SIMULATION) : les constats sont écrits avec simulation = true, vus de la direction seule ; aucune
// notification ne part (journal « rangement_envoi_simule »), aucune correction n'est faite (journal
// « rangement_correction_simulee »), aucune demande d'IA n'est faite. Les verrous « une seule fois » de l'essai ont leur
// propre préfixe : le premier passage en réel repart de zéro. Les tâches ne démarrent jamais tant que HORS_LIGNE est vrai
// (taches.ts).
//
// Destinataires : seulement le personnel actif (formateur, direction, vie scolaire), jamais un compte de campus ou de
// salle (écran sans cloche), quelle que soit la règle qui le propose (filtre unique, dans passe()).
import { pool } from "../db";
import { notifier, estHeureCalme } from "../notifications";
import { planifier } from "../taches";
import { REGLES, type Proposition } from "./regles";
import { RANGEMENT_ACTIF, RANGEMENT_SIMULATION, REGLES_ACTIVES, HEURE_MATIN, MINUTE_MATIN, HEURE_IA, HEURE_SEMAINE } from "./reglages";
import { lotIa, recupererReponses } from "./ia";
import { lundiDe, produireResume, semaineIso } from "./semaine";
import { t } from "@shared/textes/rangement";
import { estProfilCampus, type Utilisateur } from "@shared/schema";

const J = 86_400_000;
const jourDe = (d: Date) => d.toISOString().slice(0, 10);
const prefixe = () => (RANGEMENT_SIMULATION ? "sim-" : "");
const prefixeConstat = () => (RANGEMENT_SIMULATION ? "sim:" : "");

/** Verrou « une seule fois » : vrai pour le premier qui le prend. */
export async function verrou(cle: string): Promise<boolean> {
  const r = await pool.query(`INSERT INTO campus.rangement_passages (cle) VALUES ($1) ON CONFLICT DO NOTHING RETURNING cle`, [cle]);
  return (r.rowCount ?? 0) > 0;
}

const journaliser = (action: string, details: Record<string, unknown>) =>
  pool.query(`INSERT INTO campus.journal (utilisateur_id, action, details) VALUES (NULL, $1, $2::jsonb)`, [action, JSON.stringify(details)]);

export type Bilan = {
  actif: boolean;
  simulation: boolean;
  regles: Record<string, number>;
  corrections: number;
  correctionsSimulees: number;
  expires: number;
  urgentes: number;
  matins: number;
  ia: number;
  resume: string | null;
};

type Ligne = { id: number; cle: string; destinataire_id: number; statut: string; regle_le: Date | null; cree_le: Date; proposition_ia: unknown };

/** Écrit les propositions d'une règle : nouvelles, déjà vues, rouvertes ; ce qui a disparu est « rangé » (disparu / auto). */
async function ecrire(idRegle: string, gravite: string, brutes: Proposition[], corrigesBruts: Set<string>, maintenant: Date) {
  // Les constats de l'essai ont leur propre clé (« sim: ») : un retour à l'essai après le réel ne touche jamais aux
  // constats réels, et l'index unique (cle, destinataire_id) ne mélange pas les deux.
  const props = brutes.map((p) => ({ ...p, cle: prefixeConstat() + p.cle }));
  const corriges = new Set([...corrigesBruts].map((c) => prefixeConstat() + c));
  // Les ouverts (pour l'auto-guérison) et ceux des clés vues ce passage (pour rouvrir) : pas tout l'historique.
  const existants = (
    await pool.query<Ligne>(
      `SELECT id, cle, destinataire_id, statut, regle_le, cree_le, proposition_ia FROM campus.constats
        WHERE regle = $1 AND simulation = $3 AND (statut = 'ouvert' OR cle = ANY($2::text[]))`,
      [idRegle, [...new Set(props.map((p) => p.cle))], RANGEMENT_SIMULATION],
    )
  ).rows;
  const parCle = new Map(existants.map((e) => [`${e.cle}|${e.destinataire_id}`, e]));
  const presentes = new Set<string>();
  for (const p of props) {
    if (p.destinataireId === undefined) continue;
    const cle = `${p.cle}|${p.destinataireId}`;
    if (presentes.has(cle)) continue;
    presentes.add(cle);
    const ex = parCle.get(cle);
    const valeurs = [
      p.phrase,
      JSON.stringify(p.action),
      p.actionSecondaire ? JSON.stringify(p.actionSecondaire) : null,
      JSON.stringify(p.objet),
      p.expireLe,
    ];
    if (!ex) {
      await pool.query(
        `INSERT INTO campus.constats (regle, cle, destinataire_id, site_id, gravite, phrase, action, action_secondaire, objet, simulation, expire_le)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11) ON CONFLICT (cle, destinataire_id) DO NOTHING`,
        [idRegle, p.cle, p.destinataireId, p.siteId ?? null, gravite, valeurs[0], valeurs[1], valeurs[2], valeurs[3], RANGEMENT_SIMULATION, p.expireLe],
      );
    } else if (ex.statut === "ouvert") {
      // Ce que l'IA a déjà ajouté (phrase, bouton) n'est pas réécrit.
      await pool.query(
        ex.proposition_ia
          ? `UPDATE campus.constats SET vu_le = now() WHERE id = $1`
          : `UPDATE campus.constats SET vu_le = now(), phrase = $2, action = $3::jsonb, action_secondaire = $4::jsonb, objet = $5::jsonb WHERE id = $1`,
        ex.proposition_ia ? [ex.id] : [ex.id, valeurs[0], valeurs[1], valeurs[2], valeurs[3]],
      );
    } else if ((ex.statut === "regle" || ex.statut === "expire") && (ex.regle_le ?? ex.cree_le).getTime() < maintenant.getTime() - 7 * J) {
      // Le désordre est revenu une semaine après : on pose la question de nouveau. « ignore » ne rouvre jamais.
      await pool.query(
        `UPDATE campus.constats SET statut = 'ouvert', issue = NULL, regle_le = NULL, regle_par_id = NULL, notifie_le = NULL, reporte_jusqu_au = NULL,
                cree_le = now(), vu_le = now(), phrase = $2, action = $3::jsonb, action_secondaire = $4::jsonb, objet = $5::jsonb, proposition_ia = NULL,
                expire_le = $6, simulation = $7
          WHERE id = $1`,
        [ex.id, valeurs[0], valeurs[1], valeurs[2], valeurs[3], p.expireLe, RANGEMENT_SIMULATION],
      );
    }
  }
  // Auto-guérison : un constat ouvert que la règle ne trouve plus est rangé (disparu, ou auto quand le campus l'a rangé).
  for (const e of existants) {
    if (e.statut !== "ouvert" || presentes.has(`${e.cle}|${e.destinataire_id}`)) continue;
    await pool.query(`UPDATE campus.constats SET statut = 'regle', issue = $2, regle_le = now() WHERE id = $1 AND statut = 'ouvert'`, [e.id, corriges.has(e.cle) ? "auto" : "disparu"]);
  }
}

/** Personnel actif qui peut recevoir une question : ni étudiant, ni compte de salle ou de campus. */
async function destinatairesPermis(ids: number[]): Promise<Set<number>> {
  if (!ids.length) return new Set();
  const { rows } = await pool.query<Pick<Utilisateur, "id" | "role" | "profil">>(
    `SELECT id, role, profil FROM campus.utilisateurs WHERE id = ANY($1::int[]) AND actif AND role IN ('formateur', 'admin', 'vie_scolaire')`,
    [ids],
  );
  return new Set(rows.filter((u) => !estProfilCampus(u)).map((u) => u.id));
}

let enCours = false;

export async function passe(o: { force?: boolean; ia?: boolean; resume?: boolean; maintenant?: Date } = {}): Promise<Bilan> {
  const maintenant = o.maintenant ?? new Date();
  const bilan: Bilan = { actif: RANGEMENT_ACTIF, simulation: RANGEMENT_SIMULATION, regles: {}, corrections: 0, correctionsSimulees: 0, expires: 0, urgentes: 0, matins: 0, ia: 0, resume: null };
  if (!RANGEMENT_ACTIF || enCours) return bilan;
  enCours = true;
  try {
    // Premier passage en réel : l'essai est effacé, on repart propre.
    if (!RANGEMENT_SIMULATION) await pool.query(`DELETE FROM campus.constats WHERE simulation`);

    const jour = jourDe(maintenant);
    const heure = maintenant.getUTCHours() * 60 + maintenant.getUTCMinutes();
    const regleJour = o.force || (heure >= 6 * 60 + 15 && (await verrou(`${prefixe()}jour:${jour}`)));

    for (const r of REGLES) {
      if (!REGLES_ACTIVES[r.id]) continue;
      if (r.frequence === "jour" && !regleJour) continue;
      try {
        const toutes = await r.executer(maintenant);
        const permis = await destinatairesPermis([...new Set(toutes.flatMap((p) => (p.destinataireId === undefined ? [] : [p.destinataireId])))]);
        const brutes = toutes.filter((p) => p.destinataireId === undefined || permis.has(p.destinataireId));
        const gardees: Proposition[] = [];
        const corriges = new Set<string>();
        const vus = new Set<string>();
        for (const p of brutes) {
          if (r.corriger && (!r.corrigeable || r.corrigeable(p))) {
            if (corriges.has(p.cle)) continue;
            if (!vus.has(p.cle)) {
              vus.add(p.cle);
              if (RANGEMENT_SIMULATION) {
                if (await verrou(`sim-correction:${p.cle}:${jour}`)) {
                  await journaliser("rangement_correction_simulee", { regle: r.id, cle: p.cle, ...p.objet });
                  bilan.correctionsSimulees++;
                }
              } else if (await r.corriger(p)) {
                corriges.add(p.cle);
                bilan.corrections++;
                continue;
              }
            }
          }
          gardees.push(p);
        }
        await ecrire(r.id, r.gravite, gardees, corriges, maintenant);
        bilan.regles[r.id] = gardees.filter((p) => p.destinataireId !== undefined).length;
      } catch (e) {
        console.error(`[rangement] règle ${r.id} :`, (e as Error).message);
      }
    }

    // Ce qui a expiré sans être rangé.
    const expires = await pool.query(`UPDATE campus.constats SET statut = 'expire', issue = 'expire', regle_le = now() WHERE statut = 'ouvert' AND expire_le < $1`, [maintenant]);
    bilan.expires = expires.rowCount ?? 0;

    // L'IA du soir : réponses de la routine relues à chaque passage, lot de 17 h une fois par jour. Jamais pendant
    // l'essai, même demandé : une demande d'IA écrit dans demandes_ia (et coûte, hors mode du soir).
    if (!RANGEMENT_SIMULATION) {
      await recupererReponses().catch((e) => console.error("[rangement] réponses d'IA :", (e as Error).message));
      if (o.ia || (heure >= HEURE_IA * 60 && (await verrou(`ia:${jour}`)))) bilan.ia = await lotIa(maintenant).catch((e) => (console.error("[rangement] IA :", (e as Error).message), 0));
    }

    bilan.urgentes = await prevenirUrgents();
    // « force » (bouton de la direction) ne passe outre l'heure, le dimanche et les heures calmes que pendant l'essai :
    // en réel, un passage forcé à 23 h ne réveille personne.
    bilan.matins = await resumesDuMatin(maintenant, o.force === true && RANGEMENT_SIMULATION);

    // Le lundi, le résumé de la semaine écoulée.
    const lundi = lundiDe(maintenant);
    const precedent = new Date(lundi.getTime() - 7 * J);
    const lundiMatin = maintenant.getUTCDay() === 1 && maintenant.getUTCHours() >= HEURE_SEMAINE;
    if (o.resume || (lundiMatin && (await verrou(`${prefixe()}semaine:${semaineIso(precedent)}`)))) {
      await produireResume(precedent);
      bilan.resume = semaineIso(precedent);
    }
  } finally {
    enCours = false;
  }
  return bilan;
}

/** Chaque constat urgent prévient une fois, tout de suite (même la nuit : un cours va commencer). */
async function prevenirUrgents(): Promise<number> {
  const { rows } = await pool.query<{ id: number; destinataire_id: number; phrase: string }>(
    `UPDATE campus.constats SET notifie_le = now()
      WHERE statut = 'ouvert' AND gravite = 'urgent' AND notifie_le IS NULL AND simulation = $1 AND expire_le > now()
      RETURNING id, destinataire_id, phrase`,
    [RANGEMENT_SIMULATION],
  );
  for (const c of rows) {
    const titre = t("notif.urgent.titre");
    if (RANGEMENT_SIMULATION) await journaliser("rangement_envoi_simule", { destinataireId: c.destinataire_id, titre, corps: c.phrase, constatId: c.id });
    else await notifier([c.destinataire_id], { type: "cours", titre, corps: c.phrase, lien: "/a-ranger", urgent: true });
  }
  return rows.length;
}

/**
 * Au plus une notification par personne et par matin : pas le dimanche, jamais en heures calmes, seulement s'il y a du
 * nouveau (constat jamais annoncé) ou un rappel à 3 et 7 jours pour le plus ancien. Avec « force » (essai seulement)
 * l'heure du matin, le dimanche et les heures calmes ne comptent pas ; le verrou du jour, si.
 */
async function resumesDuMatin(maintenant: Date, force: boolean): Promise<number> {
  if (!force && maintenant.getUTCHours() * 60 + maintenant.getUTCMinutes() < HEURE_MATIN * 60 + MINUTE_MATIN) return 0;
  if (!force && maintenant.getUTCDay() === 0) return 0;
  const { rows } = await pool.query<{ destinataire_id: number; phrase: string; gravite: string; cree_le: Date; notifie_le: Date | null; fuseau: string | null }>(
    `SELECT c.destinataire_id, c.phrase, c.gravite, c.cree_le, c.notifie_le, u.fuseau
       FROM campus.constats c JOIN campus.utilisateurs u ON u.id = c.destinataire_id AND u.actif
      WHERE c.statut = 'ouvert' AND c.simulation = $1 AND c.expire_le > $2 AND (c.reporte_jusqu_au IS NULL OR c.reporte_jusqu_au < $2)
      ORDER BY (c.gravite = 'urgent') DESC, c.cree_le, c.id`,
    [RANGEMENT_SIMULATION, maintenant],
  );
  const parPersonne = new Map<number, typeof rows>();
  for (const r of rows) parPersonne.set(r.destinataire_id, [...(parPersonne.get(r.destinataire_id) ?? []), r]);
  let envoyes = 0;
  const jour = jourDe(maintenant);
  for (const [uid, constats] of parPersonne) {
    if (!force && estHeureCalme(maintenant, constats[0].fuseau)) continue;
    const plusAncien = constats.reduce((a, c) => Math.min(a, c.cree_le.getTime()), Infinity);
    const age = Math.floor((maintenant.getTime() - plusAncien) / J);
    const aAnnoncer = constats.some((c) => c.notifie_le === null);
    if (!aAnnoncer && age !== 3 && age !== 7) continue;
    if (!(await verrou(`${prefixe()}matin:${jour}:${uid}`))) continue;
    const n = constats.length;
    const titre = n === 1 ? t("notif.matin.titre.un") : t("notif.matin.titre.n", { v: { n } });
    const corps = constats[0].phrase + (n > 1 ? t("notif.matin.reste", { v: { n: n - 1 } }) : "");
    if (RANGEMENT_SIMULATION) await journaliser("rangement_envoi_simule", { destinataireId: uid, titre, corps });
    else await notifier([uid], { type: "systeme", titre, corps, lien: "/a-ranger", priorite: "action" });
    await pool.query(`UPDATE campus.constats SET notifie_le = now() WHERE destinataire_id = $1 AND statut = 'ouvert' AND simulation = $2 AND notifie_le IS NULL`, [uid, RANGEMENT_SIMULATION]);
    envoyes++;
  }
  return envoyes;
}

planifier("rangement", 15 * 60_000, async () => {
  const b = await passe();
  const n = Object.values(b.regles).reduce((a, x) => a + x, 0);
  if (n || b.corrections || b.matins || b.urgentes) console.log(`[rangement] ${n} constat(s) vus, ${b.corrections} rangé(s) seul(s), ${b.urgentes} urgent(s), ${b.matins} résumé(s) du matin${b.simulation ? " (essai)" : ""}.`);
});
