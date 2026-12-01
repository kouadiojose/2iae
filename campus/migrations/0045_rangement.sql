CREATE TABLE IF NOT EXISTS "campus"."constats" (
  "id" serial PRIMARY KEY,
  "regle" text NOT NULL,
  "cle" text NOT NULL,
  "destinataire_id" integer NOT NULL REFERENCES "campus"."utilisateurs"("id") ON DELETE CASCADE,
  "site_id" integer REFERENCES "campus"."sites"("id") ON DELETE SET NULL,
  "gravite" text NOT NULL DEFAULT 'normal',
  "phrase" text NOT NULL,
  "action" jsonb NOT NULL,
  "action_secondaire" jsonb,
  "objet" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "proposition_ia" jsonb,
  "statut" text NOT NULL DEFAULT 'ouvert',
  "issue" text,
  "simulation" boolean NOT NULL DEFAULT false,
  "cree_le" timestamptz NOT NULL DEFAULT now(),
  "vu_le" timestamptz NOT NULL DEFAULT now(),
  "expire_le" timestamptz NOT NULL,
  "reporte_jusqu_au" timestamptz,
  "notifie_le" timestamptz,
  "regle_le" timestamptz,
  "regle_par_id" integer REFERENCES "campus"."utilisateurs"("id") ON DELETE SET NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "constats_cle_dest_idx" ON "campus"."constats" ("cle","destinataire_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "constats_ouverts_idx" ON "campus"."constats" ("destinataire_id") WHERE "statut" = 'ouvert';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "constats_regle_idx" ON "campus"."constats" ("regle","cree_le");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campus"."rangement_passages" ("cle" text PRIMARY KEY, "le" timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "campus"."rangement_resumes" ("semaine" text PRIMARY KEY, "contenu" jsonb NOT NULL, "cree_le" timestamptz NOT NULL DEFAULT now());
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "journal_rangement_idx" ON "campus"."journal" ("action","id") WHERE "action" IN ('rangement_correction','rangement_correction_annulee','rangement_correction_simulee','rangement_envoi_simule','rangement_ia','rangement_inscription');
