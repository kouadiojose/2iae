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
import { aideConnue, TYPES_EVENEMENT_AIDE } from "@shared/aides";

const schemaEvenements = z.object({
  evenements: z
    .array(
      z.object({
        aide: z
          .string()
          .regex(/^(besoin\.\d|reperes\.\w+|[a-z.-]+)$/)
          .refine(aideConnue, "aide inconnue"),
        type: z.enum(TYPES_EVENEMENT_AIDE),
        page: z.string().max(120),
      }),
    )
    .max(20),
});

/** 60 événements par personne et par minute : au-delà, on laisse tomber sans bruit. */
const LIMITE_PAR_MINUTE = 60;
const compteurs = new Map<number, { debut: number; n: number }>();

function autorise(id: number, n: number): number {
  const maintenant = Date.now();
  const c = compteurs.get(id);
  if (!c || maintenant - c.debut > 60_000) {
    compteurs.set(id, { debut: maintenant, n });
    return Math.min(n, LIMITE_PAR_MINUTE);
  }
  const reste = Math.max(0, LIMITE_PAR_MINUTE - c.n);
  c.n += n;
  return Math.min(n, reste);
}

setInterval(() => {
  const limite = Date.now() - 120_000;
  for (const [id, c] of compteurs) if (c.debut < limite) compteurs.delete(id);
}, 120_000).unref();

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
      const gardes = evenements.slice(0, autorise(u.id, evenements.length));

      const masquees: string[] = [];
      const reperes: string[] = [];
      for (const e of gardes) {
        if (e.type === "montree") {
          const [deja] = await db
            .select({ id: journal.id })
            .from(journal)
            .where(and(eq(journal.utilisateurId, u.id), eq(journal.action, "aide_montree"), sql`${journal.details}->>'aide' = ${e.aide}`, gte(journal.creeLe, debutDuJourUtc())))
            .limit(1);
          if (deja) continue;
        }
        if (e.type === "repere_vu" && !e.aide.startsWith("reperes.")) continue;
        await db.insert(journal).values({ utilisateurId: u.id, action: ACTIONS[e.type], details: { aide: e.aide, page: e.page } });
        if (e.type === "masquee" && !e.aide.startsWith("reperes.")) masquees.push(e.aide);
        if (e.type === "repere_vu") reperes.push(e.aide.replace(/^reperes\./, ""));
      }

      if (masquees.length || reperes.length) {
        const [ligne] = await db.select({ preferences: utilisateurs.preferences }).from(utilisateurs).where(eq(utilisateurs.id, u.id));
        const prefs = ligne?.preferences ?? {};
        const ajouter = (actuel: string[] | undefined, plus: string[]) => [...new Set([...(actuel ?? []), ...plus])].slice(-50);
        const miseAJour: Record<string, string[]> = {};
        if (masquees.length) miseAJour.aidesMasquees = ajouter(prefs.aidesMasquees, masquees);
        if (reperes.length) miseAJour.reperesVus = ajouter(prefs.reperesVus, reperes);
        await db
          .update(utilisateurs)
          .set({ preferences: sql`coalesce(${utilisateurs.preferences}, '{}'::jsonb) || ${JSON.stringify(miseAJour)}::jsonb` })
          .where(eq(utilisateurs.id, u.id));
        oublierUtilisateur(u.id);
      }
      res.status(204).end();
    }),
  );
}
