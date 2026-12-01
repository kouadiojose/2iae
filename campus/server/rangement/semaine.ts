// Le résumé de la semaine de l'agent de rangement : ce que le campus a rangé tout seul, ce qui est bloqué, ce que
// l'équipe utilise. Une ligne par semaine ISO dans rangement_resumes, une notification et un e-mail à la direction.
// Semaines en UTC (Abidjan = GMT) : du lundi 00:00 au lundi suivant 00:00.
import { pool } from "../db";
import { config } from "../config";
import { notifier } from "../notifications";
import { emailDisponible, envoyerEmail, gabaritEmail } from "../mail";
import { admins } from "./destinataires";
import { entreesParJour } from "./regles";
import { RANGEMENT_SIMULATION } from "./reglages";
import { t } from "@shared/textes/rangement";
import type { Chiffre2, ContenuResume, CorrectionDto } from "@shared/rangement";

const J = 86_400_000;

export const lundiDe = (d: Date) => {
  const minuit = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const jour = (new Date(minuit).getUTCDay() + 6) % 7; // lundi = 0
  return new Date(minuit - jour * J);
};

/** Semaine ISO d'une date : « 2026-W49 ». */
export function semaineIso(d: Date): string {
  const lundi = lundiDe(d);
  const jeudi = new Date(lundi.getTime() + 3 * J);
  const debutAnnee = Date.UTC(jeudi.getUTCFullYear(), 0, 1);
  const numero = Math.floor((jeudi.getTime() - debutAnnee) / J / 7) + 1;
  return `${jeudi.getUTCFullYear()}-W${String(numero).padStart(2, "0")}`;
}

/** Lundi d'une semaine « 2026-W49 ». */
export function lundiDeSemaine(semaine: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(semaine);
  if (!m) return null;
  const quatreJanvier = new Date(Date.UTC(Number(m[1]), 0, 4));
  return new Date(lundiDe(quatreJanvier).getTime() + (Number(m[2]) - 1) * 7 * J);
}

const LIBELLES_TYPES: Record<string, string> = {
  inscription: "Étudiants inscrits au cours qu'ils suivaient",
  "cours-archive": "Copies vides de cours archivées",
  seance_confirmee_auto: "Séances confirmées le matin, sans question",
  cours_classes_auto: "Classes rattachées à un cours par le campus",
};

type Mesure = {
  rangesParType: Record<string, number>;
  demarrerUnCours: number;
  ouvertureAutoAnimee: number;
  autresDemarrages: number;
  identifies: number;
  anonymes: number;
  delaiMedian: number | null;
  reunions: number;
};

async function nombre(sql: string, params: unknown[]): Promise<number> {
  return Number((await pool.query(sql, params)).rows[0]?.n ?? 0);
}

async function mesurer(du: Date, au: Date): Promise<Mesure> {
  const rangesParType: Record<string, number> = {};
  for (const r of (
    await pool.query<{ type: string; n: number }>(
      `SELECT CASE WHEN action = 'rangement_correction' THEN COALESCE(details->>'type', 'autre') ELSE action END AS type, count(*)::int AS n
         FROM campus.journal
        WHERE action IN ('rangement_correction', 'seance_confirmee_auto', 'cours_classes_auto') AND cree_le >= $1 AND cree_le < $2
        GROUP BY 1`,
      [du, au],
    )
  ).rows)
    rangesParType[r.type] = r.n;
  const demarrerUnCours = await nombre(`SELECT count(*)::int AS n FROM campus.journal WHERE action = 'seance_demarrer_express' AND cree_le >= $1 AND cree_le < $2`, [du, au]);
  const ouvertureAutoAnimee = await nombre(`SELECT count(*)::int AS n FROM campus.seances WHERE ouverture_auto AND animateur_le IS NOT NULL AND debut >= $1 AND debut < $2`, [du, au]);
  const demarrees = await nombre(`SELECT count(*)::int AS n FROM campus.seances WHERE demarree_le >= $1 AND demarree_le < $2 AND nature <> 'reunion'`, [du, au]);
  let sommeI = 0;
  let sommeMax = 0;
  for (const l of await entreesParJour(du, au)) {
    sommeI += l.i;
    sommeMax += Math.max(l.e, l.i);
  }
  const [mediane] = (
    await pool.query<{ m: number | null }>(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (j.cree_le - s.terminee_le)) / 60) AS m
         FROM campus.journal j JOIN campus.seances s ON s.id = (j.details->>'seanceId')::int
        WHERE j.action IN ('seance_confirmee', 'seance_corrigee', 'seance_reunion') AND j.cree_le >= $1 AND j.cree_le < $2 AND s.terminee_le IS NOT NULL`,
      [du, au],
    )
  ).rows;
  return {
    rangesParType,
    demarrerUnCours,
    ouvertureAutoAnimee,
    autresDemarrages: Math.max(0, demarrees - demarrerUnCours - ouvertureAutoAnimee),
    identifies: sommeI,
    anonymes: sommeMax - sommeI,
    delaiMedian: mediane?.m === null || mediane?.m === undefined ? null : Math.round(Number(mediane.m)),
    reunions: await nombre(`SELECT count(*)::int AS n FROM campus.journal WHERE action = 'seance_reunion' AND cree_le >= $1 AND cree_le < $2`, [du, au]),
  };
}

const c2 = (a: number, b: number): Chiffre2 => ({ cetteSemaine: a, semainePrecedente: b });
const part = (m: Mesure) => (m.identifies + m.anonymes > 0 ? Math.round((m.identifies / (m.identifies + m.anonymes)) * 100) : null);
const somme = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);

/** Calcule le résumé de la semaine qui commence ce lundi (sans rien envoyer ni écrire). */
export async function calculerResume(lundi: Date): Promise<ContenuResume> {
  const fin = new Date(lundi.getTime() + 7 * J);
  const avant = new Date(lundi.getTime() - 7 * J);
  const m = await mesurer(lundi, fin);
  const p = await mesurer(avant, lundi);

  const types = [...new Set([...Object.keys(m.rangesParType), ...Object.keys(p.rangesParType)])];
  const corrections: CorrectionDto[] = (
    await pool.query<{ id: number; details: Record<string, unknown>; cree_le: Date; annulee: boolean; cours: string | null; etudiant: string | null }>(
      `SELECT j.id, j.details, j.cree_le,
              (SELECT c.titre FROM campus.cours c WHERE c.id::text = j.details->>'coursId') AS cours,
              (SELECT u.prenom || ' ' || u.nom FROM campus.utilisateurs u WHERE u.id::text = j.details->>'etudiantId') AS etudiant,
              EXISTS (SELECT 1 FROM campus.journal a WHERE a.action = 'rangement_correction_annulee' AND (a.details->>'journalId')::int = j.id) AS annulee
         FROM campus.journal j WHERE j.action = 'rangement_correction' AND j.cree_le >= $1 AND j.cree_le < $2 ORDER BY j.id DESC LIMIT 100`,
      [lundi, fin],
    )
  ).rows.map((r) => ({
    journalId: r.id,
    regle: String(r.details.regle ?? ""),
    type: String(r.details.type ?? ""),
    le: r.cree_le.toISOString(),
    resume:
      r.details.type === "inscription"
        ? `${r.etudiant ?? "Un étudiant"} inscrit(e) à « ${r.cours ?? "un cours supprimé"} »`
        : `« ${r.cours ?? "Un cours supprimé"} » archivé (copie vide en double)`,
    annulable: !r.annulee,
  }));

  const bloques = (
    await pool.query<{ personne: string; n: number; plus_ancien: string }>(
      `SELECT u.prenom || ' ' || u.nom AS personne, count(*)::int AS n,
              (array_agg(c.phrase ORDER BY c.cree_le))[1] AS plus_ancien
         FROM campus.constats c JOIN campus.utilisateurs u ON u.id = c.destinataire_id
        WHERE c.statut = 'ouvert' AND c.simulation = $1 AND c.cree_le < now() - interval '48 hours'
        GROUP BY u.id, u.prenom, u.nom ORDER BY count(*) DESC, u.nom`,
      [RANGEMENT_SIMULATION],
    )
  ).rows;

  const parPersonne = (
    await pool.query<{ personne: string; ouverts: number; fermes: number }>(
      `SELECT u.prenom || ' ' || u.nom AS personne,
              count(*) FILTER (WHERE c.cree_le >= $1 AND c.cree_le < $2)::int AS ouverts,
              count(*) FILTER (WHERE c.regle_le >= $1 AND c.regle_le < $2 AND c.statut = 'regle')::int AS fermes
         FROM campus.constats c JOIN campus.utilisateurs u ON u.id = c.destinataire_id
        WHERE c.simulation = $3 AND ((c.cree_le >= $1 AND c.cree_le < $2) OR (c.regle_le >= $1 AND c.regle_le < $2))
        GROUP BY u.id, u.prenom, u.nom ORDER BY count(*) DESC LIMIT 15`,
      [lundi, fin, RANGEMENT_SIMULATION],
    )
  ).rows;

  const aides = (
    await pool.query<{ aide: string; action: string; n: number }>(
      `SELECT COALESCE(details->>'aide', 'inconnue') AS aide, action, count(*)::int AS n
         FROM campus.journal WHERE action IN ('aide_montree', 'aide_suivie', 'aide_fermee', 'aide_masquee') AND cree_le >= $1 AND cree_le < $2
        GROUP BY 1, 2`,
      [lundi, fin],
    )
  ).rows;
  const parAide = new Map<string, { aide: string; montree: number; suivie: number; fermee: number; masquee: number }>();
  for (const a of aides) {
    const l = parAide.get(a.aide) ?? { aide: a.aide, montree: 0, suivie: 0, fermee: 0, masquee: 0 };
    l[a.action.replace("aide_", "") as "montree" | "suivie" | "fermee" | "masquee"] = a.n;
    parAide.set(a.aide, l);
  }

  return {
    semaine: semaineIso(lundi),
    du: lundi.toISOString(),
    au: fin.toISOString(),
    simulation: RANGEMENT_SIMULATION,
    rangeTout: {
      total: c2(somme(m.rangesParType), somme(p.rangesParType)),
      parType: types.map((type) => ({ type, libelle: LIBELLES_TYPES[type] ?? type, chiffre: c2(m.rangesParType[type] ?? 0, p.rangesParType[type] ?? 0) })),
      corrections,
    },
    bloque: { total: bloques.reduce((a, b) => a + b.n, 0), personnes: bloques.map((b) => ({ personne: b.personne, nombre: b.n, plusAncien: b.plus_ancien })) },
    adoption: {
      demarrerUnCours: c2(m.demarrerUnCours, p.demarrerUnCours),
      ouvertureAutoAnimee: c2(m.ouvertureAutoAnimee, p.ouvertureAutoAnimee),
      autresDemarrages: c2(m.autresDemarrages, p.autresDemarrages),
      identifies: c2(m.identifies, p.identifies),
      anonymes: c2(m.anonymes, p.anonymes),
      partIdentifies: { cetteSemaine: part(m), semainePrecedente: part(p) },
      delaiMedianMinutes: { cetteSemaine: m.delaiMedian, semainePrecedente: p.delaiMedian },
      reunionsSurCours: c2(m.reunions, p.reunions),
      constats: parPersonne.map((x) => ({ personne: x.personne, ouverts: x.ouverts, fermes: x.fermes })),
      aides: [...parAide.values()],
    },
  };
}

/** Écrit le résumé de la semaine du lundi donné, puis prévient la direction (sauf en essai). */
export async function produireResume(lundi: Date): Promise<ContenuResume> {
  const contenu = await calculerResume(lundi);
  await pool.query(
    `INSERT INTO campus.rangement_resumes (semaine, contenu) VALUES ($1, $2::jsonb)
     ON CONFLICT (semaine) DO UPDATE SET contenu = EXCLUDED.contenu, cree_le = now()`,
    [contenu.semaine, JSON.stringify(contenu)],
  );
  if (RANGEMENT_SIMULATION) return contenu;

  const direction = await admins();
  const enAttente = await nombre(`SELECT count(*)::int AS n FROM campus.constats WHERE statut = 'ouvert' AND NOT simulation`, []);
  await notifier(
    direction.map((a) => a.id),
    { type: "systeme", titre: t("notif.semaine.titre"), corps: t("notif.semaine.corps", { v: { x: contenu.rangeTout.total.cetteSemaine, y: enAttente } }), lien: "/pilotage/rangement" },
  );
  if (emailDisponible()) {
    const corps = gabaritEmail({
      etiquette: "Rangement",
      titre: t("notif.semaine.titre"),
      paragraphes: [t("notif.semaine.corps", { v: { x: contenu.rangeTout.total.cetteSemaine, y: enAttente } })],
      sections: [
        {
          titre: t("semaine.rangeTout"),
          lignes: contenu.rangeTout.parType.length ? contenu.rangeTout.parType.map((x) => `${x.libelle} : **${x.chiffre.cetteSemaine}**`) : ["Rien cette semaine."],
        },
        {
          titre: t("semaine.bloque"),
          lignes: contenu.bloque.personnes.length ? contenu.bloque.personnes.map((b) => `${b.personne} : **${b.nombre}**. ${b.plusAncien}`) : [t("semaine.bloque.vide")],
        },
      ],
      bouton: { libelle: "Ouvrir le résumé", lien: `${config.urlCampus}/pilotage/rangement` },
    });
    for (const a of direction) if (a.email) await envoyerEmail({ a: a.email, sujet: t("notif.semaine.titre"), texte: corps.texte, html: corps.html });
  }
  return contenu;
}
