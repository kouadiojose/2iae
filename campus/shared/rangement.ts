// Agent de rangement (chantier 3) : contrats d'échange entre le serveur et les écrans « À ranger » et « Le rangement de
// la semaine ». Le catalogue des règles est dans server/rangement/regles.ts.

export const IDS_REGLES = [
  "cours-sans-classe",
  "cours-commence-sans-classe",
  "seance-a-confirmer",
  "seance-a-confirmer-direction",
  "classe-sans-animateur",
  "chevauchement",
  "cours-doublon",
  "entrees-anonymes",
  "present-non-inscrit",
  "formateur-sans-cours",
  "copies-a-corriger",
  "cours-sans-seance",
  "jamais-connectes",
  "sans-classe",
] as const;
export type IdRegle = (typeof IDS_REGLES)[number];

export type Gravite = "urgent" | "normal" | "info";

/** Ce que fait le bouton d'un constat. */
export type ActionRangement =
  | { libelle: string; type: "lien"; href: string }
  | { libelle: string; type: "api"; methode: "POST" | "PUT" | "PATCH" | "DELETE"; url: string; corps?: Record<string, unknown> }
  | { libelle: string; type: "interne"; nom: "ajouter-classes" | "archiver-cours" | "inscrire-etudiants" | "ignorer"; params: Record<string, unknown> };

/** Réponse de l'IA du soir sur une séance douteuse ou deux cours qui se ressemblent. */
export type PropositionIaRangement = {
  nature?: "cours" | "reunion" | "inconnu";
  coursId?: number;
  memeCours?: boolean;
  confiance: number;
  raison: string;
};

export type ConstatDto = {
  id: number;
  regle: IdRegle | string;
  gravite: Gravite;
  phrase: string;
  action: ActionRangement;
  actionSecondaire: ActionRangement | null;
  creeLe: string;
  /** Essai (simulation) : vu seulement par la direction, rien n'est envoyé. */
  simulation: boolean;
  /** Seulement dans l'aperçu de la direction. */
  destinataire?: string;
};

export type MesConstatsDto = { simulation: boolean; constats: ConstatDto[] };

export type LigneBloque = { personne: string; nombre: number; plusAncien: string };
export type LigneAide = { aide: string; montree: number; suivie: number; fermee: number; masquee: number };
export type CorrectionDto = { journalId: number; regle: string; type: string; le: string; resume: string; annulable: boolean };

export type Chiffre2 = { cetteSemaine: number; semainePrecedente: number };

export type ContenuResume = {
  semaine: string;
  du: string;
  au: string;
  simulation: boolean;
  rangeTout: {
    total: Chiffre2;
    parType: { type: string; libelle: string; chiffre: Chiffre2 }[];
    corrections: CorrectionDto[];
  };
  bloque: { personnes: LigneBloque[]; total: number };
  adoption: {
    demarrerUnCours: Chiffre2;
    ouvertureAutoAnimee: Chiffre2;
    autresDemarrages: Chiffre2;
    identifies: Chiffre2;
    anonymes: Chiffre2;
    partIdentifies: { cetteSemaine: number | null; semainePrecedente: number | null };
    delaiMedianMinutes: { cetteSemaine: number | null; semainePrecedente: number | null };
    reunionsSurCours: Chiffre2;
    constats: { personne: string; ouverts: number; fermes: number }[];
    aides: LigneAide[];
  };
};

export type ResumesDto = { semaines: { semaine: string; du: string; au: string }[] };

export type ApercuDto = {
  simulation: boolean;
  parRegle: { regle: string; constats: ConstatDto[] }[];
  envoisSimules: { id: number; le: string; destinataireId: number | null; titre: string; corps: string }[];
  correctionsSimulees: { id: number; le: string; regle: string; details: Record<string, unknown> }[];
};
