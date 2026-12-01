// Qui prévenir : les formateurs d'un cours, la direction, l'équipe d'un campus. Les comptes « campus » (écran de salle
// d'un campus) n'ont pas de cloche : jamais destinataires.
import { and, eq, isNull, or } from "drizzle-orm";
import { db } from "../db";
import { formateursDuCours, regieCours } from "../acces";
import { utilisateurs, peut, estProfilCampus, type Droit, type Utilisateur } from "@shared/schema";

export async function formateursActifs(coursId: number): Promise<Utilisateur[]> {
  return (await formateursDuCours(coursId)).filter((f) => f.actif);
}

export async function admins(): Promise<Utilisateur[]> {
  return db.select().from(utilisateurs).where(and(eq(utilisateurs.role, "admin"), eq(utilisateurs.actif, true)));
}

/** Vie scolaire du campus (ou sans campus) qui a ce droit. */
export async function equipeDuSite(siteId: number | null, droit: Droit): Promise<Utilisateur[]> {
  const lignes = await db
    .select()
    .from(utilisateurs)
    .where(
      and(
        eq(utilisateurs.role, "vie_scolaire"),
        eq(utilisateurs.actif, true),
        siteId === null ? isNull(utilisateurs.siteId) : or(isNull(utilisateurs.siteId), eq(utilisateurs.siteId, siteId)),
      ),
    );
  return lignes.filter((u) => peut(u, droit) && !estProfilCampus(u));
}

/** Équipe qui fait la régie du cours (droit « animer », régie du cours vraie). */
export async function regieDuCours(coursId: number): Promise<Utilisateur[]> {
  const candidats = (await db.select().from(utilisateurs).where(and(eq(utilisateurs.role, "vie_scolaire"), eq(utilisateurs.actif, true)))).filter(
    (u) => peut(u, "animer") && !estProfilCampus(u),
  );
  const gardes: Utilisateur[] = [];
  for (const u of candidats) if (await regieCours(u, coursId)) gardes.push(u);
  return gardes;
}

/** Sans doublons, sans compte campus. */
export function uniques(...listes: Utilisateur[][]): Utilisateur[] {
  const vus = new Map<number, Utilisateur>();
  for (const l of listes) for (const u of l) if (!estProfilCampus(u)) vus.set(u.id, u);
  return [...vus.values()];
}
