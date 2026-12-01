// Le lot du soir de l'agent de rangement (17 h UTC) : l'IA ne sert qu'à deux doutes, un appel au plus par objet, au
// plus IA_APPELS_PAR_JOUR par jour.
//   A. Une séance « à confirmer » dont on a la transcription : quel cours était-ce, ou une réunion ?
//   B. Deux cours du même formateur aux titres proches : est-ce le même cours ?
// L'IA ne décide jamais : elle précharge le bouton (A) ou ajoute une question pour la direction (B). Une séance n'est
// jamais confirmée par l'IA, car une confirmation libère replays et devoirs aux étudiants.
//
// Chemin le moins cher : « avecOrigine » + sansQuota. Avec CAMPUS_IA_SOIR=oui, la demande est gardée dans demandes_ia
// pour la routine du soir (aucun crédit d'API) et IaDuSoir est levée ; la réponse est relue par recupererReponses().
import { pool } from "../db";
import { demanderJson, travailDeFondPermis, travailDeFondPossible } from "../ia";
import { avecOrigine, estIaDuSoir } from "../ia-soir";
import { CODE_COURS_REUNIONS } from "@shared/schema";
import { t } from "@shared/textes/rangement";
import { IA_APPELS_PAR_JOUR } from "./reglages";
import { CLE_PAIRE_IA, coursDesFormateurs, titreNormalise } from "./regles";
import type { PropositionIaRangement } from "@shared/rangement";

const SCHEMA_SEANCE = {
  type: "object",
  properties: {
    coursId: { type: "integer" },
    nature: { type: "string", enum: ["cours", "reunion", "inconnu"] },
    confiance: { type: "number" },
    raison: { type: "string" },
  },
  required: ["coursId", "nature", "confiance", "raison"],
  additionalProperties: false,
};

const SCHEMA_PAIRE = {
  type: "object",
  properties: { memeCours: { type: "boolean" }, confiance: { type: "number" }, raison: { type: "string" } },
  required: ["memeCours", "confiance", "raison"],
  additionalProperties: false,
};

const jaccard = (a: string, b: string) => {
  const x = new Set(a.split(" ").filter(Boolean));
  const y = new Set(b.split(" ").filter(Boolean));
  if (!x.size || !y.size) return 0;
  let commun = 0;
  for (const m of x) if (y.has(m)) commun++;
  return commun / (x.size + y.size - commun);
};

async function verrou(cle: string): Promise<boolean> {
  const r = await pool.query(`INSERT INTO campus.rangement_passages (cle) VALUES ($1) ON CONFLICT DO NOTHING RETURNING cle`, [cle]);
  return (r.rowCount ?? 0) > 0;
}

/** Appels déjà faits aujourd'hui : demandes gardées pour la routine du soir et appels directs (journal « rangement_ia »). */
async function appelsDuJour(maintenant: Date): Promise<number> {
  const debut = new Date(Date.UTC(maintenant.getUTCFullYear(), maintenant.getUTCMonth(), maintenant.getUTCDate()));
  const { rows } = await pool.query<{ n: number }>(
    `SELECT (SELECT count(*) FROM campus.demandes_ia WHERE origine LIKE 'rangement:%' AND cree_le >= $1)::int
          + (SELECT count(*) FROM campus.journal WHERE action = 'rangement_ia' AND cree_le >= $1)::int AS n`,
    [debut],
  );
  return rows[0]?.n ?? 0;
}

/** Applique une réponse de l'IA (directe, ou donnée le soir par la routine). Idempotent. */
export async function appliquerReponse(origine: string, reponse: PropositionIaRangement & Record<string, unknown>): Promise<void> {
  const seance = /^rangement:seance:(\d+)$/.exec(origine);
  if (seance) {
    const seanceId = Number(seance[1]);
    const { rows } = await pool.query<{ id: number; regle: string; phrase: string; cours_id: number; lance_par_id: number | null }>(
      `SELECT c.id, c.regle, c.phrase, s.cours_id, s.lance_par_id
         FROM campus.constats c JOIN campus.seances s ON s.id = (c.objet->>'seanceId')::int
        WHERE c.statut = 'ouvert' AND c.proposition_ia IS NULL AND c.regle IN ('seance-a-confirmer', 'seance-a-confirmer-direction') AND (c.objet->>'seanceId')::int = $1`,
      [seanceId],
    );
    if (!rows.length) return;
    const fiable = reponse.nature === "cours" && Number(reponse.confiance) >= 0.85;
    const autre =
      fiable && reponse.coursId && reponse.coursId !== rows[0].cours_id
        ? // Seulement un des cours montrés à l'IA : ceux de la personne qui a lancé la séance.
          (
            await pool.query<{ id: number; titre: string }>(
              `SELECT c.id, c.titre FROM campus.cours c
                WHERE c.id = $1 AND c.statut <> 'archive' AND c.code <> $2
                  AND (c.formateur_id = $3 OR EXISTS (SELECT 1 FROM campus.cours_formateurs f WHERE f.cours_id = c.id AND f.formateur_id = $3))`,
              [reponse.coursId, CODE_COURS_REUNIONS, rows[0].lance_par_id],
            )
          ).rows[0]
        : undefined;
    const memeCours = fiable && reponse.coursId === rows[0].cours_id;
    const stockee: PropositionIaRangement = { nature: reponse.nature, coursId: reponse.coursId, confiance: Number(reponse.confiance), raison: String(reponse.raison ?? "").slice(0, 400) };
    for (const c of rows) {
      if (memeCours) {
        await pool.query(`UPDATE campus.constats SET proposition_ia = $2::jsonb, phrase = phrase || $3 WHERE id = $1`, [c.id, JSON.stringify(stockee), t("regle.seance-a-confirmer.ia")]);
      } else if (autre) {
        const action = {
          libelle: t("bouton.cetait", { v: { cours: autre.titre } }),
          type: "api",
          methode: "POST",
          url: `/api/seances/${seanceId}/confirmation`,
          corps: { choix: "corriger", coursId: autre.id },
        };
        await pool.query(`UPDATE campus.constats SET proposition_ia = $2::jsonb, action = $3::jsonb WHERE id = $1`, [c.id, JSON.stringify(stockee), JSON.stringify(action)]);
      } else {
        await pool.query(`UPDATE campus.constats SET proposition_ia = $2::jsonb WHERE id = $1`, [c.id, JSON.stringify(stockee)]);
      }
    }
    return;
  }
  const paire = /^rangement:paire:(\d+)-(\d+)$/.exec(origine);
  if (paire && reponse.memeCours === true && Number(reponse.confiance) >= 0.8) {
    await verrou(`${CLE_PAIRE_IA}${Math.min(Number(paire[1]), Number(paire[2]))}-${Math.max(Number(paire[1]), Number(paire[2]))}`);
  }
}

/** Relit les réponses données par la routine du soir (demandes_ia) et les applique. */
export async function recupererReponses(): Promise<number> {
  const { rows } = await pool.query<{ origine: string; reponse: PropositionIaRangement & Record<string, unknown> }>(
    `SELECT origine, reponse FROM campus.demandes_ia WHERE origine LIKE 'rangement:%' AND repondu_le > now() - interval '3 days'`,
  );
  for (const r of rows) await appliquerReponse(r.origine, r.reponse).catch((e) => console.error("[rangement-ia]", (e as Error).message));
  return rows.length;
}

async function appeler<T>(origine: string, systeme: string, contenu: unknown, schema: Record<string, unknown>): Promise<T | null> {
  try {
    const r = await avecOrigine(origine, () =>
      demanderJson<T>({ systeme, messages: [{ role: "user", content: JSON.stringify(contenu) }], schema, gamme: "etudiant", sansQuota: true, maxTokens: 200 }),
    );
    await pool.query(`INSERT INTO campus.journal (utilisateur_id, action, details) VALUES (NULL, 'rangement_ia', $1::jsonb)`, [JSON.stringify({ origine })]);
    return r;
  } catch (e) {
    if (estIaDuSoir(e)) return null; // la demande attend la routine du soir : rien à payer
    console.error(`[rangement-ia] ${origine} :`, (e as Error).message);
    return null;
  }
}

/** Le lot du soir. Renvoie le nombre d'appels (ou de demandes gardées) faits. */
export async function lotIa(maintenant = new Date()): Promise<number> {
  if (!travailDeFondPossible() || !(await travailDeFondPermis())) return 0;
  let reste = IA_APPELS_PAR_JOUR - (await appelsDuJour(maintenant));
  let faits = 0;

  // A. Séances douteuses : la transcription (au moins 300 caractères) dit peut-être de quel cours il s'agissait.
  const seances = (
    await pool.query<{ id: number; titre: string; duree_minutes: number; transcription: string; cours_id: number; lance_par_id: number | null }>(
      `SELECT DISTINCT s.id, s.titre, s.duree_minutes, s.transcription, s.cours_id, s.lance_par_id
         FROM campus.constats c JOIN campus.seances s ON s.id = (c.objet->>'seanceId')::int
        WHERE c.statut = 'ouvert' AND c.proposition_ia IS NULL AND c.regle IN ('seance-a-confirmer', 'seance-a-confirmer-direction')
          AND length(s.transcription) >= 300
        ORDER BY s.id`,
    )
  ).rows;
  for (const s of seances) {
    if (reste <= 0) return faits;
    if (!(await verrou(`ia:seance:${s.id}`))) continue;
    const cours = (
      await pool.query<{ id: number; code: string; titre: string; classes: string[] }>(
        `SELECT c.id, c.code, c.titre,
                COALESCE((SELECT array_agg(cl.nom ORDER BY cl.nom) FROM campus.cours_classes cc JOIN campus.classes cl ON cl.id = cc.classe_id WHERE cc.cours_id = c.id), '{}') AS classes
           FROM campus.cours c
          WHERE c.statut <> 'archive' AND c.code <> $3
            AND (c.id = $1 OR c.formateur_id = $2 OR EXISTS (SELECT 1 FROM campus.cours_formateurs f WHERE f.cours_id = c.id AND f.formateur_id = $2))
          ORDER BY (c.id = $1) DESC, c.id LIMIT 8`,
        [s.cours_id, s.lance_par_id, CODE_COURS_REUNIONS],
      )
    ).rows;
    reste--;
    faits++;
    const r = await appeler<PropositionIaRangement>(
      `rangement:seance:${s.id}`,
      "Tu ranges les séances d'une école. Dis à quel cours appartient cette séance, ou si c'est une réunion. Dans le doute : inconnu. Réponds coursId 0 si aucun cours ne convient.",
      { titre: s.titre, dureeMinutes: s.duree_minutes, transcription: s.transcription.slice(0, 1500), cours },
      SCHEMA_SEANCE,
    );
    if (r) await appliquerReponse(`rangement:seance:${s.id}`, r as PropositionIaRangement & Record<string, unknown>);
  }

  // B. Deux cours du même formateur aux titres proches (Jaccard de 0,6 à 0,99 sur les titres normalisés).
  const cours = await coursDesFormateurs();
  for (let i = 0; i < cours.length; i++) {
    for (let j = i + 1; j < cours.length; j++) {
      if (reste <= 0) return faits;
      const a = cours[i];
      const b = cours[j];
      if (a.formateur_id !== b.formateur_id) continue;
      const jac = jaccard(titreNormalise(a.titre), titreNormalise(b.titre));
      if (jac < 0.6 || jac > 0.99) continue;
      const [x, y] = a.id < b.id ? [a, b] : [b, a];
      if (!(await verrou(`ia:paire:${x.id}-${y.id}`))) continue;
      const fiche = async (c: { id: number }) =>
        (
          await pool.query(
            `SELECT c.code, c.titre, left(c.description, 300) AS description,
                    COALESCE((SELECT array_agg(cl.nom ORDER BY cl.nom) FROM campus.cours_classes cc JOIN campus.classes cl ON cl.id = cc.classe_id WHERE cc.cours_id = c.id), '{}') AS classes,
                    (SELECT count(*)::int FROM campus.seances s WHERE s.cours_id = c.id) AS "nbSeances",
                    COALESCE((SELECT array_agg(t.titre) FROM (SELECT titre FROM campus.seances s WHERE s.cours_id = c.id ORDER BY debut DESC LIMIT 5) t), '{}') AS "titresSeances"
               FROM campus.cours c WHERE c.id = $1`,
            [c.id],
          )
        ).rows[0];
      reste--;
      faits++;
      const origine = `rangement:paire:${x.id}-${y.id}`;
      const r = await appeler<{ memeCours: boolean; confiance: number; raison: string }>(
        origine,
        "Tu ranges les cours d'une école. Dis si ces deux cours du même formateur sont en réalité le même cours, saisi deux fois. Dans le doute : non.",
        { a: await fiche(x), b: await fiche(y) },
        SCHEMA_PAIRE,
      );
      if (r) await appliquerReponse(origine, r as unknown as PropositionIaRangement & Record<string, unknown>);
    }
  }
  return faits;
}
