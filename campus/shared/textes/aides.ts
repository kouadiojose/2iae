// Textes de l'aide dans l'écran (chantier 4) : cartes d'aide, « Besoin d'aide ? », repères de première
// visite. Personnel vouvoyé, étudiants tutoyés. Les clés viennent de shared/aides.ts.
import { creerTextes } from "./index";

export const t = creerTextes({
  // ── Cartes d'aide ──────────────────────────────────────────────────────────
  "carte.fermer": "Fermer",
  "carte.masquer": "Ne plus me le proposer",

  "aide.demarrer.hesite.phrase": "Vous voulez commencer votre cours ?",
  "aide.demarrer.hesite.bouton": "Démarrer un cours",
  "aide.confirmer.oubli.phrase": "Un cours attend votre réponse : était-ce le bon cours ?",
  "aide.confirmer.oubli.bouton": "Répondre",
  "aide.devoir.donner.phrase": "Vous cherchez à donner un devoir ?",
  "aide.devoir.donner.bouton": "Donner un devoir",
  "aide.copies.chercher.phrase": "Vous cherchez les copies à corriger ?",
  "aide.copies.chercher.bouton": "Corriger les copies",
  "aide.presents.formateur.phrase": "Vous voulez savoir qui était là ?",
  "aide.presents.formateur.bouton": "Voir mes séances",
  "aide.presences.equipe.phrase": "Vous cherchez qui était présent ?",
  "aide.presences.equipe.bouton": "Voir les présences",
  "aide.salle.lien.phrase": "Vous cherchez le lien de la salle à envoyer ?",
  "aide.salle.lien.bouton": "Les salles du jour",
  "aide.acces.refuse.phrase": "Ce cours n'est pas dans vos cours. La vie scolaire peut vous y ajouter.",
  "aide.acces.refuse.bouton": "Écrire à la vie scolaire",
  "aide.etudiant.lien-salle.phrase": "Ce lien de salle ne marche plus. Ton cours t'attend dans le campus.",
  "aide.etudiant.lien-salle.bouton": "Aller au direct",
  "aide.etudiant.rendre.phrase": "Tu veux rendre ton devoir ?",
  "aide.etudiant.rendre.bouton": "Rendre mon devoir",

  // ── « Besoin d'aide ? » ────────────────────────────────────────────────────
  "besoin.menu": "Besoin d'aide ?",
  "menu.whatsapp": "Écrire à la vie scolaire (WhatsApp)",
  "besoin.titre": { tu: "Que veux-tu faire ?", vous: "Que voulez-vous faire ?" },
  "besoin.formateur.1": "Démarrer un cours",
  "besoin.formateur.2": "Dire quel cours c'était",
  "besoin.formateur.3": "Donner un devoir",
  "besoin.formateur.4": "Corriger les copies",
  "besoin.formateur.5": "Voir qui était là",
  "besoin.formateur.6": "Faire une réunion",
  "besoin.equipe.1": "Envoyer le lien de la salle",
  "besoin.equipe.2": "Donner un nouveau code à un étudiant",
  "besoin.equipe.3": "Voir les présences",
  "besoin.equipe.4": "Imprimer des fiches de connexion",
  "besoin.equipe.5": "Ouvrir la régie des cours",
  "besoin.equipe.6": "Faire une réunion",
  "besoin.etudiant.1": "Rejoindre le cours en direct",
  "besoin.etudiant.2": "Rendre un devoir",
  "besoin.etudiant.3": "Voir mes notes",
  "besoin.etudiant.4": "Revoir un cours",
  "besoin.etudiant.5": "Écrire à mon formateur",
  "besoin.etudiant.6": "Parler à la vie scolaire",
  "action.rien": "Il n'y a rien à confirmer pour le moment.",

  // ── Repères de première visite ─────────────────────────────────────────────
  "reperes.compteur": "{n}/{total}",
  "reperes.suivant": "Suivant",
  "reperes.compris": "Compris",
  "reperes.plusMontrer": "Ne plus montrer",
  "reperes.enseigner.1": "Votre cours commence ? Touchez ici. Le campus devine lequel ; vous corrigerez à la fin si besoin.",
  "reperes.enseigner.2": "Une réunion de l'équipe ? Ce bouton. Rien n'arrive aux étudiants.",
  "reperes.enseigner.3": "Copies à corriger, séances passées, réglages : tout est ici.",
  "reperes.accueil.1": "Ici, la prochaine chose à faire. Un bouton, c'est tout.",
  "reperes.accueil.2": "Tes cours : leçons, replays et devoirs.",
  "reperes.accueil.3": "En salle, ouvre le lien de la salle et connecte-toi avec ton matricule : tu seras compté présent.",

  // ── Écrans vides et erreurs ────────────────────────────────────────────────
  "vide.voirDevoir": "Voir le devoir",
  "vide.retourAccueil": "Retour à l'accueil",
  "vide.demarrer": "Démarrer un cours",
  "erreur.recharger": "Recharger la page",
});
