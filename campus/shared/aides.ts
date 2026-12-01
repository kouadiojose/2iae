// Aide dans l'écran (chantier 4) : le registre des petites cartes d'aide, la feuille « Besoin d'aide ? » et
// les repères de première visite. Les phrases et les libellés sont dans shared/textes/aides.ts : ici on ne
// garde que leurs clés (aide.<id>.phrase, aide.<id>.bouton, besoin.<profil>.<n>, reperes.<écran>.<n>).
// Le serveur s'en sert pour reconnaître les aides qu'il accepte de journaliser (server/routes/aides.ts).
import type { Droit } from "./schema/ext-profils";

/** « equipe » : la direction et la vie scolaire (hors compte de campus). */
export type ProfilAide = "etudiant" | "formateur" | "equipe";

export type Declencheur =
  /** Ni pointeur, ni clavier, ni saisie, ni défilement pendant ce nombre de secondes (page visible). */
  | { type: "inactivite"; secondes: number }
  /** Au moins trois passages entre ces motifs (syntaxe wouter) en moins d'une minute, dont un deux fois. */
  | { type: "va-et-vient"; entre: string[] }
  /** Une erreur d'API connue. `url` est la source d'une RegExp ; `methode` : seulement pour ce verbe (GET : une page qui se charge). */
  | { type: "erreur"; statut: number[]; url?: string; code?: string; methode?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" };

/** `libelle` est une clé de shared/textes/aides.ts. */
export type ActionAide = { libelle: string } & (
  | { type: "lien"; href: string } // peut contenir :coursId (pris dans la dernière page de cours visitée)
  | { type: "demarrer" }
  | { type: "seance-a-confirmer" }
  | { type: "reunion" }
  | { type: "whatsapp" }
  | { type: "cibler"; selecteur: string }
);

type ActionSansLibelle =
  | { type: "lien"; href: string }
  | { type: "demarrer" }
  | { type: "seance-a-confirmer" }
  | { type: "reunion" }
  | { type: "whatsapp" }
  | { type: "cibler"; selecteur: string };

export type Aide = {
  id: string;
  pour: ProfilAide[];
  /** Droit demandé, pour l'équipe seulement (la direction a tous les droits). */
  droit?: Droit;
  /** Motifs wouter des pages où l'aide peut apparaître ; « * » : toutes. */
  pages: string[];
  declencheur: Declencheur;
  /** « a-confirmer » : seulement s'il reste un cours à confirmer. */
  condition?: "a-confirmer";
  /** Clé du texte de la phrase. */
  phrase: string;
  action: ActionAide;
};

type EntreeAide = Omit<Aide, "phrase" | "action"> & { action: ActionSansLibelle };

function aide(a: EntreeAide): Aide {
  return { ...a, phrase: `aide.${a.id}.phrase`, action: { ...a.action, libelle: `aide.${a.id}.bouton` } };
}

const COURS = "/enseigner/mon-cours/:coursId";

export const AIDES: Aide[] = [
  aide({
    id: "demarrer.hesite",
    pour: ["formateur"],
    pages: ["/enseigner", COURS],
    declencheur: { type: "inactivite", secondes: 40 },
    action: { type: "demarrer" },
  }),
  aide({
    id: "confirmer.oubli",
    pour: ["formateur", "equipe"],
    droit: "animer",
    pages: ["/enseigner", "/enseigner/plus", "/mes-seances", "/pilotage"],
    declencheur: { type: "inactivite", secondes: 40 },
    condition: "a-confirmer",
    action: { type: "seance-a-confirmer" },
  }),
  aide({
    id: "devoir.donner",
    pour: ["formateur"],
    pages: [COURS, `${COURS}/videos-examens`, "/enseigner/plus"],
    declencheur: { type: "va-et-vient", entre: [COURS, `${COURS}/videos-examens`, "/enseigner/plus"] },
    action: { type: "lien", href: "/enseigner/devoirs/nouveau?cours=:coursId" },
  }),
  aide({
    id: "copies.chercher",
    pour: ["formateur", "equipe"],
    droit: "notes",
    pages: ["/enseigner/plus", "/corrections", "/enseigner/devoirs/:id"],
    declencheur: { type: "va-et-vient", entre: ["/enseigner/plus", "/corrections", "/enseigner/devoirs/:id"] },
    action: { type: "lien", href: "/corriger" },
  }),
  aide({
    id: "presents.formateur",
    pour: ["formateur"],
    pages: ["/enseigner/plus", "/mes-seances", COURS],
    declencheur: { type: "va-et-vient", entre: ["/enseigner/plus", "/mes-seances", COURS] },
    action: { type: "lien", href: "/mes-seances" },
  }),
  aide({
    id: "presences.equipe",
    pour: ["equipe"],
    droit: "presences_voir",
    pages: ["/pilotage", "/pilotage/etudiants", "/pilotage/presences", "/pilotage/suivi"],
    declencheur: { type: "va-et-vient", entre: ["/pilotage", "/pilotage/etudiants", "/pilotage/presences", "/pilotage/suivi"] },
    action: { type: "lien", href: "/pilotage/presences" },
  }),
  aide({
    id: "salle.lien",
    pour: ["equipe"],
    droit: "outils_campus",
    pages: ["/pilotage", "/pilotage/classes", "/pilotage/rentree"],
    declencheur: { type: "va-et-vient", entre: ["/pilotage", "/pilotage/classes", "/pilotage/rentree"] },
    action: { type: "lien", href: "/pilotage/salles" },
  }),
  aide({
    id: "acces.refuse",
    // Formateur seulement, et seulement à la lecture d'un cours : la direction voit tous les cours, un 403 de la vie
    // scolaire vient de son profil, et un 403 sur une action (« seul le formateur peut faire cela ») n'a rien à voir.
    pour: ["formateur"],
    pages: ["*"],
    declencheur: { type: "erreur", statut: [403], url: "^/api/(cours|seances)/", methode: "GET" },
    action: { type: "whatsapp" },
  }),
  aide({
    id: "etudiant.lien-salle",
    pour: ["etudiant"],
    pages: ["*"],
    declencheur: { type: "erreur", statut: [410], url: "^/api/ecran/entrer" },
    action: { type: "lien", href: "/direct" },
  }),
  aide({
    id: "etudiant.rendre",
    pour: ["etudiant"],
    pages: ["/devoirs/:id"],
    declencheur: { type: "inactivite", secondes: 40 },
    action: { type: "cibler", selecteur: '[data-aide="rendre"]' },
  }),
];

export const IDS_AIDES: readonly string[] = AIDES.map((a) => a.id);

// ── « Besoin d'aide ? » : six gros boutons, rien d'autre ─────────────────────

export type ChoixBesoin = { n: number; action: ActionAide; droit?: Droit };

const choix = (profil: ProfilAide, n: number, action: ActionSansLibelle, droit?: Droit): ChoixBesoin => ({
  n,
  droit,
  action: { ...action, libelle: `besoin.${profil}.${n}` },
});

export const BESOIN: Record<ProfilAide, ChoixBesoin[]> = {
  formateur: [
    choix("formateur", 1, { type: "demarrer" }),
    choix("formateur", 2, { type: "seance-a-confirmer" }),
    choix("formateur", 3, { type: "lien", href: "/enseigner/devoirs/nouveau" }),
    choix("formateur", 4, { type: "lien", href: "/corriger" }),
    choix("formateur", 5, { type: "lien", href: "/mes-seances" }),
    choix("formateur", 6, { type: "reunion" }),
  ],
  equipe: [
    choix("equipe", 1, { type: "lien", href: "/pilotage/salles" }, "outils_campus"),
    choix("equipe", 2, { type: "lien", href: "/pilotage/etudiants" }, "nouveau_code"),
    choix("equipe", 3, { type: "lien", href: "/pilotage/presences" }, "presences_voir"),
    choix("equipe", 4, { type: "lien", href: "/pilotage/comptes" }, "comptes_voir"),
    choix("equipe", 5, { type: "lien", href: "/regie" }, "animer"),
    choix("equipe", 6, { type: "reunion" }),
  ],
  etudiant: [
    choix("etudiant", 1, { type: "lien", href: "/direct" }),
    choix("etudiant", 2, { type: "lien", href: "/devoirs" }),
    choix("etudiant", 3, { type: "lien", href: "/notes" }),
    choix("etudiant", 4, { type: "lien", href: "/cours" }),
    choix("etudiant", 5, { type: "lien", href: "/messages" }),
    choix("etudiant", 6, { type: "whatsapp" }),
  ],
};

// ── Repères de première visite (au plus trois par écran) ─────────────────────

export type EcranRepere = "enseigner" | "accueil";
export type Repere = { cle: string; selecteur: string | null };

export const REPERES: Record<EcranRepere, Repere[]> = {
  enseigner: [
    { cle: "reperes.enseigner.1", selecteur: "[data-demarrer-un-cours]" },
    { cle: "reperes.enseigner.2", selecteur: "[data-reunion-equipe]" },
    { cle: "reperes.enseigner.3", selecteur: "[data-lien-plus]" },
  ],
  accueil: [
    { cle: "reperes.accueil.1", selecteur: '[aria-labelledby="titre-a-faire"]' },
    { cle: "reperes.accueil.2", selecteur: '[aria-labelledby="titre-mes-cours"]' },
    { cle: "reperes.accueil.3", selecteur: null },
  ],
};

export type TypeEvenementAide = "montree" | "suivie" | "fermee" | "masquee" | "repere_vu";
export const TYPES_EVENEMENT_AIDE = ["montree", "suivie", "fermee", "masquee", "repere_vu"] as const satisfies readonly TypeEvenementAide[];

/** Une aide que le serveur accepte de journaliser : une du registre, une ligne de la feuille, un repère. */
export function aideConnue(id: string): boolean {
  return IDS_AIDES.includes(id) || /^besoin\.[1-6]$/.test(id) || /^reperes\.(enseigner|accueil)$/.test(id);
}
