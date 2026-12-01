// Textes de l'agent de rangement (chantier 3) : les phrases des constats, les notifications, l'écran « À ranger » et
// le résumé de la semaine. Personnel uniquement : vouvoiement. Jamais de tiret long.
import { creerTextes } from "./index";

export const t = creerTextes({
  // ── Phrases des constats ─────────────────────────────────────────────────
  "regle.cours-sans-classe": "Le cours « {titre} » n'a aucune classe : ses étudiants ne le voient pas.",
  "regle.cours-commence-sans-classe": "Votre cours « {titre} » commence à {heure} et n'a aucune classe : personne ne le verra.",
  "regle.seance-a-confirmer": "Le cours du {jour} attend votre réponse : rien n'est parti aux étudiants.",
  "regle.seance-a-confirmer.ia": " Le campus pense que c'est bien ce cours.",
  "regle.seance-a-confirmer-direction": "{nom} n'a pas dit ce qu'était le cours du {jour} ({titre}).",
  "regle.classe-sans-animateur": "La classe « {titre} » est ouverte depuis {heure} et personne ne l'anime.",
  "regle.chevauchement": "{nom} a deux cours en même temps le {jour} à {heure} : {a} et {b}.",
  "regle.cours-doublon": "Les cours « {a} » et « {b} » de {nom} semblent être le même.",
  "regle.entrees-anonymes": "Hier à {campus}, {n} étudiants sur {total} ont suivi sans se connecter : ils ne sont comptés nulle part.",
  "regle.formateur-sans-cours": "{nom} a fait cours le {jour} mais n'est rattaché à aucun cours.",
  "regle.copies-a-corriger": "{n} copies de « {devoir} » attendent leur note depuis {jours} jours.",
  "regle.copies-a-corriger.une": "Une copie de « {devoir} » attend sa note depuis {jours} jours.",
  "regle.cours-sans-seance": "Le cours « {titre} » est publié mais n'a eu aucune séance depuis 30 jours.",
  "regle.jamais-connectes": "{n} étudiants de {classe} ne se sont jamais connectés.",
  "regle.jamais-connectes.un": "Un étudiant de {classe} ne s'est jamais connecté.",
  "regle.sans-classe": "{n} étudiants de {campus} n'ont pas de classe : ils ne voient aucun cours.",
  "regle.sans-classe.un": "Un étudiant de {campus} n'a pas de classe : il ne voit aucun cours.",

  // ── Boutons ──────────────────────────────────────────────────────────────
  "bouton.ajouter-classes": "Ajouter {classes}",
  "bouton.choisir-classe": "Choisir la classe",
  "bouton.oui-cetait": "Oui, c'était {cours}",
  "bouton.cetait": "C'était {cours}",
  "bouton.corriger": "Corriger",
  "bouton.entrer": "Entrer dans la classe",
  "bouton.emploi-du-temps": "Voir l'emploi du temps",
  "bouton.archiver": "Archiver « {titre} »",
  "bouton.voir-cours": "Voir les cours",
  "bouton.envoyer-lien-salle": "Envoyer le lien de la salle",
  "bouton.ajouter-au-cours": "L'ajouter à « {titre} »",
  "bouton.voir-professeurs": "Voir les professeurs",
  "bouton.corriger-copies": "Corriger les copies",
  "bouton.archiver-court": "Archiver",
  "bouton.garder": "Le garder",
  "bouton.imprimer-fiches": "Imprimer leurs fiches",
  "bouton.ranger": "Les ranger",

  // ── Notifications ────────────────────────────────────────────────────────
  "notif.urgent.titre": "À ranger tout de suite",
  "notif.matin.titre.un": "1 chose à ranger",
  "notif.matin.titre.n": "{n} choses à ranger",
  "notif.matin.reste": " Et {n} autre(s).",
  "notif.semaine.titre": "Le rangement de la semaine",
  "notif.semaine.corps": "{x} choses rangées toutes seules, {y} en attente.",

  // ── Écran « À ranger » ───────────────────────────────────────────────────
  "page.titre": "À ranger",
  "page.sousTitre": "Un geste par ligne. Le campus fait le reste.",
  "page.essai": "Essai : personne d'autre ne voit cette page et rien n'est envoyé.",
  "page.vide.titre": "Rien à ranger. Merci !",
  "page.vide.texte": "Quand le campus verra quelque chose de travers, la question apparaîtra ici.",
  "page.vide.retour": "Retour à l'accueil",
  "page.plusTard": "Plus tard",
  "page.pasPourMoi": "Ce n'est pas pour moi",
  "page.rangeMerci": "C'est rangé. Merci !",
  "page.erreur": "Le campus n'a pas pu charger la liste. Réessayez dans un instant.",
  "page.essaiBadge": "Essai",
  "compteur.un": "1 chose à ranger",
  "compteur.n": "{n} choses à ranger",

  // ── Résumé de la semaine ─────────────────────────────────────────────────
  "semaine.titre": "Le rangement de la semaine",
  "semaine.sousTitre": "Ce que le campus a rangé tout seul, ce qui attend encore, et ce que l'équipe utilise.",
  "semaine.vide": "Aucun résumé pour le moment. Le premier arrive le lundi matin.",
  "semaine.rangeTout": "Rangé tout seul",
  "semaine.bloque": "Bloqué depuis plus de 48 heures",
  "semaine.bloque.vide": "Rien ne traîne depuis plus de 48 heures.",
  "semaine.adoption": "Ce que l'équipe utilise",
  "semaine.annuler": "Annuler",
  "semaine.annulee": "C'est annulé.",
  "semaine.avant": "semaine d'avant : {n}",
  "semaine.aides.vide": "Aides à l'écran : pas encore de mesure.",
});
