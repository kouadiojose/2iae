// Aide dans l'écran (chantier 4) : mesure des cartes d'aide et des repères de première visite.
//
//   POST /api/aides/evenements  { evenements: [{ aide, type, page }] }  → 204
//
// Chaque événement écrit au journal « aide_<type> » (« repere_vu » tel quel) avec { aide, page } : ces noms sont
// lus par le résumé de la semaine (chantier 3). « montree » n'est écrit qu'une fois par jour et par aide.
// « masquee » et « repere_vu » retiennent aussi l'aide ou l'écran dans les préférences (jsonb, pas de migration).
import type { Express } from "express";
import { z } from "zod";
import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "../db";
import { exigerConnexion, moi, oublierUtilisateur } from "../auth";
import { route, valider } from "../http";
import { journal, utilisateurs } from "@shared/schema";
import { aideConnue, IDS_AIDES, TYPES_EVENEMENT_AIDE } from "@shared/aides";

const schemaEvenements = z.object({
  evenements: z
    .array(
      z.object({
        aide: z
          .string()
          .regex(/^(besoin\.\d|reperes\.\w+|[a-z.-]+)$/)
          .refine(aideConnue, "aide inconnue"),
        type: z.enum(TYPES_EVENEMENT_AIDE),
        // Le chemin de la page (sans recherche) ; autre chose est remplacé par « / » plutôt que d'aller au journal.
        page: z
          .string()
          .max(120)
          .transform((p) => (/^\/[\w\-./:%~]*$/.test(p) ? p : "/")),
      }),
    )
    .max(20),
});

/**
 * 60 événements par personne et par minute, et 300 par jour : au-delà, on laisse tomber sans bruit. Une personne
 * normale en note quelques-uns par jour (au plus 2 cartes par aide) : le journal reste borné même si on rejoue la route.
 */
const LIMITE_PAR_MINUTE = 60;
const LIMITE_PAR_JOUR = 300;
const compteurs = new Map<number, { debut: number; n: number; jour: string; nJour: number }>();

function autorise(id: number, n: number): number {
  const maintenant = Date.now();
  const jour = new Date(maintenant).toISOString().slice(0, 10);
  let c = compteurs.get(id);
  if (!c || c.jour !== jour) c = { debut: maintenant, n: 0, jour, nJour: 0 };
  if (maintenant - c.debut > 60_000) {
    c.debut = maintenant;
    c.n = 0;
  }
  const accordes = Math.max(0, Math.min(n, LIMITE_PAR_MINUTE - c.n, LIMITE_PAR_JOUR - c.nJour));
  c.n += accordes;
  c.nJour += accordes;
  compteurs.set(id, c);
  return accordes;
}

// Ménage : les compteurs d'hier ne servent plus.
setInterval(() => {
  const jour = new Date().toISOString().slice(0, 10);
  for (const [id, c] of compteurs) if (c.jour !== jour) compteurs.delete(id);
}, 60 * 60_000).unref();

const ACTIONS: Record<string, string> = {
  montree: "aide_montree",
  suivie: "aide_suivie",
  fermee: "aide_fermee",
  masquee: "aide_masquee",
  repere_vu: "repere_vu",
};

function debutDuJourUtc(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export function enregistrerAides(app: Express) {
  app.post(
    "/api/aides/evenements",
    exigerConnexion,
    route(async (req, res) => {
      const u = moi(req);
      // L'écran d'une salle ne voit jamais d'aide : rien à noter.
      if (u.role === "salle") return res.status(204).end();
      const { evenements } = valider(schemaEvenements, req.body);
      // Au-delà de la limite, rien n'est écrit au journal ; les préférences (bornées, sans doublon) passent toujours :
      // « Ne plus me le proposer » ne doit jamais être perdu.
      let quota = autorise(u.id, evenements.length);

      const masquees: string[] = [];
      const reperes: string[] = [];
      for (const e of evenements) {
        if (e.type === "repere_vu" && !e.aide.startsWith("reperes.")) continue;
        // On ne masque qu'une carte du registre (pas une ligne de « Besoin d'aide ? » ni un repère).
        if (e.type === "masquee" && !IDS_AIDES.includes(e.aide)) continue;
        if (e.type === "masquee") masquees.push(e.aide);
        if (e.type === "repere_vu") reperes.push(e.aide.replace(/^reperes\./, ""));
        if (quota <= 0) continue;
        quota--;
        if (e.type === "montree") {
          const [deja] = await db
            .select({ id: journal.id })
            .from(journal)
            .where(and(eq(journal.utilisateurId, u.id), eq(journal.action, "aide_montree"), sql`${journal.details}->>'aide' = ${e.aide}`, gte(journal.creeLe, debutDuJourUtc())))
            .limit(1);
          if (deja) continue;
        }
        await db.insert(journal).values({ utilisateurId: u.id, action: ACTIONS[e.type], details: { aide: e.aide, page: e.page } });
      }

      // Préférences : ajout en une seule requête SQL (deux onglets qui écrivent en même temps ne s'écrasent pas),
      // sans doublon, 50 au plus par liste. Une valeur qui n'est pas une liste (fiche abîmée) repart de zéro.
      const ajouts: [string, string[]][] = [];
      if (masquees.length) ajouts.push(["aidesMasquees", [...new Set(masquees)]]);
      if (reperes.length) ajouts.push(["reperesVus", [...new Set(reperes)]]);
      for (const [cle, valeurs] of ajouts) {
        const actuel = sql`case when jsonb_typeof(${utilisateurs.preferences} -> ${cle}::text) = 'array' then ${utilisateurs.preferences} -> ${cle}::text else '[]'::jsonb end`;
        const fusion = sql`(
          select coalesce(jsonb_agg(v order by o), '[]'::jsonb) from (
            select v, min(o) as o from (
              select e.v, e.o from jsonb_array_elements_text(${actuel}) with ordinality as e(v, o)
              union all
              select n.v, 1000000 + n.o from jsonb_array_elements_text(${JSON.stringify(valeurs)}::jsonb) with ordinality as n(v, o)
            ) toutes group by v order by min(o) limit 50
          ) gardees
        )`;
        await db
          .update(utilisateurs)
          .set({ preferences: sql`coalesce(${utilisateurs.preferences}, '{}'::jsonb) || jsonb_build_object(${cle}::text, ${fusion})` })
          .where(eq(utilisateurs.id, u.id));
      }
      if (ajouts.length) oublierUtilisateur(u.id);
      res.status(204).end();
    }),
  );
}
