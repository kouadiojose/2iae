// Agent de rangement (chantier 3) : les constats (ce qui est en désordre, une question par personne), le verrou
// « une seule fois » des passages et les résumés de la semaine. Migration 0045_rangement.sql.
import { serial, integer, text, boolean, timestamp, jsonb, index, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { campusSchema, utilisateurs, sites } from "./base";
import type { ActionRangement, PropositionIaRangement } from "../rangement";

export const constats = campusSchema.table(
  "constats",
  {
    id: serial("id").primaryKey(),
    regle: text("regle").notNull(),
    cle: text("cle").notNull(),
    destinataireId: integer("destinataire_id").notNull().references(() => utilisateurs.id, { onDelete: "cascade" }),
    siteId: integer("site_id").references(() => sites.id, { onDelete: "set null" }),
    /** urgent | normal | info */
    gravite: text("gravite").notNull().default("normal"),
    phrase: text("phrase").notNull(),
    action: jsonb("action").$type<ActionRangement>().notNull(),
    actionSecondaire: jsonb("action_secondaire").$type<ActionRangement>(),
    objet: jsonb("objet").$type<Record<string, unknown>>().notNull().default({}),
    propositionIa: jsonb("proposition_ia").$type<PropositionIaRangement>(),
    /** ouvert | regle | ignore | expire */
    statut: text("statut").notNull().default("ouvert"),
    /** bouton | auto | disparu | ignore | expire */
    issue: text("issue"),
    simulation: boolean("simulation").notNull().default(false),
    creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
    vuLe: timestamp("vu_le", { withTimezone: true }).notNull().defaultNow(),
    expireLe: timestamp("expire_le", { withTimezone: true }).notNull(),
    reporteJusquAu: timestamp("reporte_jusqu_au", { withTimezone: true }),
    notifieLe: timestamp("notifie_le", { withTimezone: true }),
    regleLe: timestamp("regle_le", { withTimezone: true }),
    regleParId: integer("regle_par_id").references(() => utilisateurs.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("constats_cle_dest_idx").on(t.cle, t.destinataireId),
    index("constats_ouverts_idx").on(t.destinataireId).where(sql`${t.statut} = 'ouvert'`),
    index("constats_regle_idx").on(t.regle, t.creeLe),
  ],
);

/** Verrou « une seule fois » : jour:2026-12-01, matin:2026-12-01:<uid>, semaine:2026-W49, ia:seance:<id>… */
export const rangementPassages = campusSchema.table("rangement_passages", {
  cle: text("cle").primaryKey(),
  le: timestamp("le", { withTimezone: true }).notNull().defaultNow(),
});

export const rangementResumes = campusSchema.table("rangement_resumes", {
  semaine: text("semaine").primaryKey(),
  contenu: jsonb("contenu").$type<Record<string, unknown>>().notNull(),
  creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
});

export type Constat = typeof constats.$inferSelect;
