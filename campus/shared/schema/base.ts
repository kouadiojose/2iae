// Socle du campus : sites, classes, comptes et fichiers.
//
// Toutes les tables vivent dans le schéma PostgreSQL « campus » (voir
// drizzle.config.ts) : le campus peut partager la base du site sans
// collision, ou disposer de sa propre base.
import { sql } from "drizzle-orm";
import { pgSchema, serial, text, integer, boolean, timestamp, jsonb, json, varchar, index, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import type { ProfilEquipe } from "./ext-profils";
import type { PublicSalle } from "../salles";

export const campusSchema = pgSchema("campus");

export const ROLES = ["etudiant", "formateur", "vie_scolaire", "admin", "salle"] as const;
export type Role = (typeof ROLES)[number];

export const LIBELLES_ROLES: Record<Role, string> = {
  etudiant: "Étudiant",
  formateur: "Formateur",
  vie_scolaire: "Vie scolaire",
  admin: "Direction",
  salle: "Salle de conférence",
};

/** Les cinq sites du groupe, chacun doté d'une salle de conférence connectée. */
export const sites = campusSchema.table("sites", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  nom: text("nom").notNull(), // « Abidjan · Yopougon »
  nomCourt: text("nom_court").notNull(), // « Yopougon »
  ville: text("ville").notNull(),
  salleConference: text("salle_conference").notNull(), // « Salle Kédjénou »
  /** Numéro WhatsApp de la vie scolaire du site (bouton « Besoin d'aide ? »), chiffres avec indicatif : 2250700000000. */
  whatsappVieScolaire: text("whatsapp_vie_scolaire"),
  ordre: integer("ordre").notNull().default(0),
  creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
});

/** Une classe = un groupe d'étudiants d'un site, d'une filière et d'un niveau. */
export const classes = campusSchema.table(
  "classes",
  {
    id: serial("id").primaryKey(),
    nom: text("nom").notNull(), // « BTS Informatique · 2e année »
    siteId: integer("site_id").notNull().references(() => sites.id),
    filiere: text("filiere").notNull(),
    niveau: text("niveau").notNull(), // « BTS 1 », « Licence 3 »…
    anneeScolaire: text("annee_scolaire").notNull(), // « 2026-2027 »
    creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("classes_site_idx").on(t.siteId)],
);

export type PreferencesUtilisateur = {
  /** Professeur inscrit lui-même : compte désactivé jusqu'à la validation de l'administration (Comptes, réactiver). */
  validationEnAttente?: boolean;
  /** Mode données réduites : live en basse définition, images allégées. */
  donneesReduites?: boolean;
  /** Comment l'étudiant suit le plus souvent les cours. */
  modeSuivi?: "salle" | "telephone" | "ordinateur";
  /** Notifications push acceptées. */
  push?: boolean;
  /** Visite guidée terminée. */
  visiteFaite?: boolean;
  /** Écrans dont les repères de première visite ont été vus ou refusés (chantier 4 : aide dans l'écran). */
  reperesVus?: string[];
  /** Cartes d'aide que la personne ne veut plus se voir proposer (chantier 4). */
  aidesMasquees?: string[];
  /** Compte de démonstration (supprimé par « npm run db:purge-demo »). */
  demo?: boolean;
  /**
   * Compte d'écran de salle : le lien et le code d'installation permanents,
   * chiffrés avec la clé du serveur (le pilotage les réaffiche). Voir routes/lancement.ts.
   */
  installationEcran?: { chiffre: string; le: string };
  /**
   * Dernier essai de la visio de la classe (page /visio/essai), horodaté par
   * le serveur. « reussi » : le service vidéo répond depuis ce navigateur, ou
   * la personne est bien entrée dans la salle d'essai.
   */
  essaiVisio?: {
    le: string;
    reussi: boolean;
    /** Connexion au service vidéo (WebSocket Daily). */
    connexion: "ok" | "avertissement" | "echec" | "non_teste";
    qualite: "bonne" | "moyenne" | "faible" | null;
    camera: boolean | null;
    micro: boolean | null;
    /** La personne est entrée dans la salle d'essai. */
    salle: boolean;
    /** Date du dernier essai réussi (même si le dernier essai a échoué). */
    dernierSucces: string | null;
  };
};

export const utilisateurs = campusSchema.table(
  "utilisateurs",
  {
    id: serial("id").primaryKey(),
    role: text("role").$type<Role>().notNull(),
    prenom: text("prenom").notNull(),
    nom: text("nom").notNull(),
    /** Identifiant principal des étudiants (beaucoup n'ont pas d'e-mail). */
    matricule: text("matricule").unique(),
    email: text("email").unique(),
    /** Pas unique : un téléphone peut être partagé (frères et sœurs, parent). Le matricule fait foi. */
    telephone: text("telephone"),
    motDePasseHash: text("mot_de_passe_hash").notNull(),
    /** Vrai tant que le mot de passe provisoire n'a pas été remplacé. */
    doitChangerMotDePasse: boolean("doit_changer_mot_de_passe").notNull().default(true),
    /** Fin de validité du code provisoire (30 jours après sa remise). */
    motDePasseExpireLe: timestamp("mot_de_passe_expire_le", { withTimezone: true }),
    siteId: integer("site_id").references(() => sites.id),
    classeId: integer("classe_id").references(() => classes.id),
    /**
     * Profil d'un membre de l'équipe (rôle vie_scolaire) : scolarite, vie_scolaire,
     * secretariat ou pedagogie, choisi par la direction. Ce qu'il permet :
     * ext-profils.ts (DROITS_PROFILS). Nul : vie scolaire (comptes d'avant les profils).
     */
    profil: text("profil").$type<ProfilEquipe>(),
    photoUrl: text("photo_url"),
    // Profil public des formateurs (repris sur le site vitrine)
    slug: text("slug").unique(),
    titre: text("titre"), // « Consultant en intelligence artificielle »
    bio: text("bio"),
    localisation: text("localisation"), // « Paris, France »
    /**
     * Fuseau horaire IANA de la personne (« America/Toronto », « Europe/Berlin »).
     * Nul = heure d'Abidjan (Africa/Abidjan) et fuseau pas encore confirmé :
     * le navigateur le devine, la personne le confirme. Sert à afficher aux
     * formateurs « 08h30 Abidjan · 04h30 chez vous (Toronto) » et à leur
     * écrire les rappels à leur heure. Les étudiants gardent l'heure d'Abidjan.
     */
    fuseau: text("fuseau"),
    /**
     * Lieux d'où le formateur enseigne (« Nice, France » · Europe/Paris, « Toronto, Canada » ·
     * America/Toronto), le plus récent d'abord. Choisir un lieu règle d'un coup la localisation
     * (« depuis Nice » dans les salles) et le fuseau (l'heure « chez vous »).
     */
    lieux: jsonb("lieux").$type<LieuEnseignement[]>().notNull().default([]),
    /** Le formateur accepte que sa fiche soit publiée sur www.2iae.com (révocable). */
    consentementSite: boolean("consentement_site").notNull().default(false),
    /** Fiche proposée à la publication, en attente de validation par la direction. */
    proposeSurSite: boolean("propose_sur_site").notNull().default(false),
    /** Formateur annoncé sur www.2iae.com (validé par la direction). */
    publierSurSite: boolean("publier_sur_site").notNull().default(false),
    annonceLe: timestamp("annonce_le", { withTimezone: true }),
    /** Charte d'utilisation (IA, enregistrement des lives, données) acceptée. */
    charteAccepteeLe: timestamp("charte_acceptee_le", { withTimezone: true }),
    preferences: jsonb("preferences").$type<PreferencesUtilisateur>().notNull().default({}),
    /** Jeton personnel du flux d'agenda .ics (abonnement Google Agenda). */
    jetonAgenda: text("jeton_agenda").unique(),
    /** Jeton du relevé partageable aux parents (lien public révocable). */
    jetonReleve: text("jeton_releve").unique(),
    actif: boolean("actif").notNull().default(true),
    /**
     * Double casquette : l'autre compte de la même personne (un formateur qui
     * est aussi de la direction ou de la vie scolaire). Le lien va dans les
     * deux sens ; on passe de l'un à l'autre sans se reconnecter. Le compte
     * « casquette » créé par la direction n'a pas d'identifiant : il ne s'ouvre
     * que depuis le compte formateur.
     */
    compteLieId: integer("compte_lie_id").references((): AnyPgColumn => utilisateurs.id, { onDelete: "set null" }),
    derniereConnexion: timestamp("derniere_connexion", { withTimezone: true }),
    creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
    /**
     * Écran de salle (rôle « salle ») : la salle de conférence qu'il équipe (shared/salles.ts,
     * migration 0034). Nom propre de la salle (nul : celui de la salle du campus, sites.salle_conference),
     * public (« L1 », « L2 » ; nul : toutes les classes) et numéro dans le campus (1 : l'écran d'origine,
     * 2, 3… : salles ajoutées ; nul : écran d'avant les salles, qui reste la salle 1 de son campus).
     */
    salleNom: text("salle_nom"),
    sallePublic: text("salle_public").$type<PublicSalle>(),
    salleNumero: integer("salle_numero"),
  },
  (t) => [
    index("utilisateurs_classe_idx").on(t.classeId),
    index("utilisateurs_role_idx").on(t.role),
    index("utilisateurs_telephone_idx").on(t.telephone),
    uniqueIndex("utilisateurs_salle_numero_unique").on(t.siteId, t.salleNumero).where(sql`"salle_numero" IS NOT NULL`),
  ],
);

/** Jetons de réinitialisation du mot de passe (envoyés par e-mail, usage unique). */
export const reinitialisations = campusSchema.table("reinitialisations", {
  id: serial("id").primaryKey(),
  utilisateurId: integer("utilisateur_id").notNull().references(() => utilisateurs.id, { onDelete: "cascade" }),
  jetonHash: text("jeton_hash").notNull().unique(),
  /** activation : QR de la fiche de connexion · reinitialisation : lien « mot de passe oublié ». */
  type: text("type").$type<"activation" | "reinitialisation">().notNull().default("reinitialisation"),
  expireLe: timestamp("expire_le", { withTimezone: true }).notNull(),
  utiliseLe: timestamp("utilise_le", { withTimezone: true }),
  creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
});

/** Fichiers déposés (ressources de cours, devoirs rendus, pièces jointes). */
export const fichiers = campusSchema.table("fichiers", {
  id: serial("id").primaryKey(),
  proprietaireId: integer("proprietaire_id").notNull().references(() => utilisateurs.id),
  nomOriginal: text("nom_original").notNull(),
  mime: text("mime").notNull(),
  taille: integer("taille").notNull(),
  /** Clé de stockage (« 2026-09/3f9a….pdf ») : chemin relatif dans UPLOADS_DIR, ou objet « fichiers/<clé> » du bucket. */
  cle: text("cle").notNull().unique(),
  /** Où vit le fichier : sur le volume (« disque ») ou dans le bucket Railway des fichiers (« bucket »). */
  emplacement: text("emplacement").$type<"disque" | "bucket">().notNull().default("disque"),
  /** Contexte d'usage, pour les contrôles d'accès : « lecon », « rendu », « message », « avatar »… */
  usage: text("usage").notNull(),
  creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
});

/** Notes de suivi de la vie scolaire sur un étudiant (appel, entretien, parent prévenu…). */
export const suivis = campusSchema.table(
  "suivis",
  {
    id: serial("id").primaryKey(),
    etudiantId: integer("etudiant_id").notNull().references(() => utilisateurs.id, { onDelete: "cascade" }),
    auteurId: integer("auteur_id").notNull().references(() => utilisateurs.id),
    /** note, appel, whatsapp, sms, rendez_vous, email, famille (ext-crm.ts : TYPES_SUIVI). */
    type: text("type").notNull().default("note"),
    texte: text("texte").notNull(),
    creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("suivis_etudiant_idx").on(t.etudiantId)],
);

/** Journal des actions sensibles (connexions, imports, notes modifiées…). */
export const journal = campusSchema.table(
  "journal",
  {
    id: serial("id").primaryKey(),
    utilisateurId: integer("utilisateur_id").references(() => utilisateurs.id),
    action: text("action").notNull(),
    details: jsonb("details").$type<Record<string, unknown>>(),
    creeLe: timestamp("cree_le", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("journal_date_idx").on(t.creeLe)],
);

export type Site = typeof sites.$inferSelect;
export type Classe = typeof classes.$inferSelect;
export type Utilisateur = typeof utilisateurs.$inferSelect;
export type Fichier = typeof fichiers.$inferSelect;

/** Un lieu d'enseignement : la ville telle qu'affichée (« Nice, France ») et son fuseau IANA. */
export type LieuEnseignement = { ville: string; fuseau: string };
export const LIEUX_MAX = 4;

/** Ce que le client reçoit de l'utilisateur connecté (jamais le hash). */
export type Moi = Omit<Utilisateur, "motDePasseHash" | "jetonAgenda" | "jetonReleve" | "motDePasseExpireLe"> & {
  site: Pick<Site, "id" | "nom" | "nomCourt" | "salleConference" | "whatsappVieScolaire"> | null;
  classe: Pick<Classe, "id" | "nom" | "filiere" | "niveau"> | null;
  /** L'autre casquette de la personne (double casquette), null sinon. */
  casquette: Casquette | null;
};

/** Casquette : l'autre compte de la même personne (formateur ↔ direction ou vie scolaire). */
export type Casquette = { id: number; role: Role; libelle: string; site: string | null };


/**
 * Sessions de connexion (connect-pg-simple). Déclarée ici pour que les
 * migrations la créent et que drizzle-kit ne la supprime jamais.
 */
export const sessions = campusSchema.table(
  "session",
  {
    sid: varchar("sid").primaryKey(),
    sess: json("sess").notNull(),
    expire: timestamp("expire", { precision: 6 }).notNull(),
  },
  (t) => [index("IDX_session_expire").on(t.expire)],
);
