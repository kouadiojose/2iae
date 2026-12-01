// Enregistrement de toutes les routes de l'API, module par module.
import type { Express } from "express";
import { enregistrerAuth } from "./auth";
import { enregistrerCompte } from "./compte";
import { enregistrerAccueil } from "./accueil";
import { enregistrerCours } from "./cours";
import { enregistrerMediatheque } from "./mediatheque";
import { enregistrerLive } from "./live";
import { enregistrerRegie } from "./regie";
import { enregistrerEspaceCampus } from "./espace-campus";
import { enregistrerRessourcesSeance } from "./ressources-seance";
import { enregistrerEvaluations } from "./evaluations";
import { enregistrerCopiesDirect } from "./copies-direct";
import { enregistrerDevoirsDirect } from "./devoirs-direct";
import { enregistrerMessages } from "./messages";
import { enregistrerAnnonces } from "./annonces";
import { enregistrerAgenda } from "./agenda";
import { enregistrerAdmin } from "./admin";
import { enregistrerIa } from "./ia";
import { enregistrerBibliotheque } from "./bibliotheque";
import { enregistrerLibres } from "./libres";
import { enregistrerCoursComplets } from "./cours-complets";
// Plan d'engagement (campus/ENGAGEMENT.md) : fichiers posés vides par le socle commun (C0), un par chantier.
import { enregistrerEnvois } from "./envois";
import { enregistrerPilotageEngagement } from "./pilotage-engagement";
import { enregistrerRevision } from "./revision";
import { enregistrerObjectif } from "./objectif";
import { enregistrerEnseignerSuivi } from "./enseigner-suivi";
import { enregistrerProgression } from "./progression";
import { enregistrerRelancesAuto } from "./relances-auto";
import { enregistrerCorriges } from "./corriges";
import { enregistrerCorrectionsCopies } from "./corrections-copies";
import { enregistrerFil } from "./fil";
import { enregistrerParticipationDirect } from "./participation-direct";
import { enregistrerPublic } from "./public";
import { enregistrerPush } from "./push";
import { enregistrerProgramme } from "./programme";
import { enregistrerLancement } from "./lancement";
import { enregistrerSalles } from "./salles";
import { enregistrerShowreel } from "./showreel";
import { enregistrerEquipe } from "./equipe";
import { enregistrerInscriptionEtudiants } from "./inscription-etudiants";
import { enregistrerFormateurs } from "./formateurs";
import { enregistrerAndroid } from "./android";
import { enregistrerInvite } from "./live-invite";
import { enregistrerReunions } from "./reunions";
import { enregistrerCrm } from "./crm";
import { enregistrerScolarite } from "./scolarite";
import { enregistrerVisioCampus } from "../visio-campus";
import { enregistrerRangement } from "./rangement";
import { enregistrerAides } from "./aides";
import { enregistrerTravauxIa } from "./travaux-ia";
import { enregistrerProfesseurs } from "./professeurs";
import { enregistrerMur } from "./mur";
import { enregistrerEspaceProf } from "./espace-prof";
import { filtreCompteCampus } from "../campus-filtre";

export function enregistrerRoutes(app: Express) {
  // Compte de campus (écran des salles d'un campus) : refus par défaut, avant toutes les routes (campus-filtre.ts).
  app.use("/api", filtreCompteCampus);
  enregistrerPublic(app);
  enregistrerAndroid(app);
  enregistrerAuth(app);
  enregistrerTravauxIa(app);
  enregistrerCompte(app);
  enregistrerAccueil(app);
  enregistrerCours(app);
  enregistrerMur(app); // le mur du cours (professeurs → étudiants, espace du campus en lecture)
  enregistrerEspaceProf(app); // blocs du professeur, « Vidéos et examens », examens proposés par l'IA
  enregistrerMediatheque(app);
  enregistrerRegie(app); // régie des cours (Chargé de cours) : AVANT live, ses intergiciels (garde, journal) passent en premier
  enregistrerLive(app);
  enregistrerEspaceCampus(app); // espace du campus (un compte par campus : carrés des cours, écran de la salle)
  enregistrerRessourcesSeance(app);
  enregistrerInvite(app);
  enregistrerReunions(app); // salle de réunion de l'administration : lien permanent, ouvert ou fermé par la direction
  enregistrerEvaluations(app);
  enregistrerCopiesDirect(app); // devoirs et copies dans le Studio, copie montrée à la classe
  enregistrerDevoirsDirect(app); // devoir donné en direct depuis le Studio, rendu depuis la classe
  enregistrerMessages(app);
  enregistrerAnnonces(app);
  enregistrerAgenda(app);
  enregistrerAdmin(app);
  enregistrerProfesseurs(app); // page « Professeurs » du pilotage
  enregistrerCrm(app);
  enregistrerScolarite(app);
  enregistrerIa(app);
  enregistrerBibliotheque(app);
  enregistrerLibres(app);
  enregistrerCoursComplets(app);
  // Plan d'engagement : chaque chantier remplit son fichier, l'index ne change plus.
  enregistrerEnvois(app); // C3
  enregistrerPilotageEngagement(app); // C8
  enregistrerRevision(app); // C1
  enregistrerObjectif(app); // C2
  enregistrerEnseignerSuivi(app); // C7
  enregistrerProgression(app); // C5
  enregistrerRelancesAuto(app); // C4
  enregistrerCorriges(app); // correction automatique : corrigés à valider (K1)
  enregistrerCorrectionsCopies(app); // correction automatique : copies, relectures, bilan (K2)
  enregistrerFil(app); // le travail du campus : fil des séances (S1)
  enregistrerParticipationDirect(app); // C6
  enregistrerPush(app);
  enregistrerProgramme(app);
  enregistrerLancement(app);
  enregistrerSalles(app); // salles de conférence d'un campus, « Les salles du jour »
  enregistrerShowreel(app);
  enregistrerEquipe(app);
  enregistrerInscriptionEtudiants(app);
  enregistrerFormateurs(app);
  enregistrerVisioCampus(app);
  enregistrerRangement(app); // agent de rangement (chantier 3)
  enregistrerAides(app); // aide dans l'écran : mesure (chantier 4)
}
