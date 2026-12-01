// Réglages de l'agent de rangement : des constantes du code, jamais des variables Railway (changer une variable
// redéploie le service). Heures en UTC (Abidjan vit à l'heure GMT toute l'année).
//
// Pour passer en réel : RANGEMENT_SIMULATION = false, puis `bash campus/scripts/deployer.sh` (seulement quand
// HORS_LIGNE de server/hors-ligne.ts est repassé à false).
import type { IdRegle } from "@shared/rangement";

export const RANGEMENT_ACTIF: boolean = true;
/** Essai : les constats sont écrits (vus de la direction seule), aucune notification ne part, aucune correction n'est faite. */
export const RANGEMENT_SIMULATION: boolean = true;

export const REGLES_ACTIVES: Record<IdRegle, boolean> = {
  "cours-sans-classe": true,
  "cours-commence-sans-classe": true,
  "seance-a-confirmer": true,
  "seance-a-confirmer-direction": true,
  "classe-sans-animateur": true,
  chevauchement: true,
  "cours-doublon": true,
  "entrees-anonymes": true,
  "present-non-inscrit": true,
  "formateur-sans-cours": true,
  "copies-a-corriger": true,
  "cours-sans-seance": true,
  "jamais-connectes": true,
  "sans-classe": true,
};

/** Appels d'IA au plus par jour (lot du soir). */
export const IA_APPELS_PAR_JOUR = 20;
/** Une copie attend sa note depuis plus de ce nombre de jours après la date limite. */
export const JOURS_COPIES = 7;
export const HEURE_MATIN = 7;
export const MINUTE_MATIN = 30;
export const HEURE_IA = 17;
export const HEURE_SEMAINE = 7;
