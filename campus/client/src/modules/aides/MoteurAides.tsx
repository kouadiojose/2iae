// Le moteur de l'aide dans l'écran : trois signaux sans coût (hésitation, va-et-vient, erreur connue) qui
// montrent UNE petite carte, jamais deux, jamais sur le live ni pendant une interrogation.
// Limites : 3 minutes entre deux cartes (sauf erreur), 30 minutes entre deux passages de la même aide (erreur
// comprise), 2 fois par jour pour chaque aide, jamais une aide masquée, jamais par-dessus une fenêtre ouverte.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useMoi } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";
import { get } from "@/lib/api";
import { estProfilCampus, peut, type Moi } from "@shared/schema";
import { AIDES, type Aide, type ProfilAide } from "@shared/aides";
import { CarteAide } from "./CarteAide";
import { actionPossible, coursIdDe, useActionsAide } from "./actions";
import { estRetenu, noter, reperesSontAffiches, retenir } from "./mesure";

/** Pages où rien n'apparaît jamais (le live, la salle, l'espace du campus, les réunions, les relevés, les interrogations, la correction d'une copie, l'entrée et la connexion). */
// S'y ajoutent les autres écrans de cours en direct ou d'appareil de salle (visio, régie, émargement, invité) et
// les pages à imprimer.
const EXCLUES =
  /^\/(live|salle|mon-campus|reunion|releve|quiz|bienvenue|connexion|visio|regie|emargement|invite|rejoindre|pilotage\/visio|pilotage\/reunion)(\/|$)|^\/corriger\/\d+|\/imprimer\/?$/;

const ECART_MIN_MS = 3 * 60_000;
/** Entre deux passages de la même carte (même pour une erreur qui se répète). */
const ECART_MEME_AIDE_MS = 30 * 60_000;
const PAR_JOUR = 2;
const FENETRE_VA_ET_VIENT_MS = 60_000;

/** Un motif wouter (/enseigner/mon-cours/:coursId) comme expression régulière. */
function motifVersRegExp(motif: string): RegExp {
  const source = motif
    .split("/")
    .map((p) => (p.startsWith(":") ? "[^/]+" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${source}/?$`);
}
const correspond = (motif: string, chemin: string) => motif === "*" || motifVersRegExp(motif).test(chemin);
const surUnePage = (a: Aide, chemin: string) => a.pages.some((p) => correspond(p, chemin));

export function profilAideDe(moi: Moi): ProfilAide | null {
  if (moi.role === "salle" || estProfilCampus(moi)) return null;
  if (moi.role === "etudiant") return "etudiant";
  if (moi.role === "formateur") return "formateur";
  if (moi.role === "admin" || moi.role === "vie_scolaire") return "equipe";
  return null;
}

function eligible(a: Aide, moi: Moi): boolean {
  const profil = profilAideDe(moi);
  if (!profil || !a.pour.includes(profil)) return false;
  if (profil === "equipe" && a.droit && !peut(moi, a.droit)) return false;
  return !(moi.preferences?.aidesMasquees ?? []).includes(a.id) && !estRetenu("aidesMasquees", a.id);
}

/** Une fenêtre, un menu ou une boîte de dialogue est ouvert : aucune carte par-dessus. */
function fenetreOuverte(): boolean {
  return Boolean(document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], dialog[open]'));
}

/**
 * La personne est occupée même sans toucher l'écran : elle écrit (un champ a le focus), regarde une vidéo,
 * lit un document intégré (PDF, page externe) ou un long texte à l'écran, a sélectionné du texte ou a une
 * fenêtre ouverte.
 * Le temps d'inactivité ne compte pas pendant ce temps.
 */
function occupe(): boolean {
  if (fenetreOuverte()) return true;
  const actif = document.activeElement as HTMLElement | null;
  if (actif && (actif.isContentEditable || /^(INPUT|TEXTAREA|SELECT|IFRAME|VIDEO|AUDIO|EMBED|OBJECT)$/.test(actif.tagName))) return true;
  for (const m of document.querySelectorAll<HTMLMediaElement>("video, audio")) if (!m.paused && !m.ended) return true;
  for (const f of document.querySelectorAll<HTMLElement>("iframe, embed, object")) {
    const r = f.getBoundingClientRect();
    if (r.width > 120 && r.height > 120 && r.bottom > 0 && r.top < window.innerHeight) return true;
  }
  // Un long texte (consigne, leçon, annonce) occupe l'écran : on lit.
  for (const t of document.querySelectorAll<HTMLElement>(".prose-campus, article")) {
    const r = t.getBoundingClientRect();
    const visible = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
    if (visible > window.innerHeight * 0.3 && (t.textContent?.length ?? 0) > 300) return true;
  }
  const selection = window.getSelection?.();
  return Boolean(selection && !selection.isCollapsed && selection.toString().trim());
}

// ── Mémoire du jour (localStorage, par personne) ─────────────────────────────

/** `vues` : heure du dernier passage de chaque aide (pour l'écart entre deux passages de la même). */
type Memoire = { jour: string; compte: Record<string, number>; dernier: number; vues: Record<string, number> };
const jourDuJour = () => new Date().toISOString().slice(0, 10);

function lire(uid: number): Memoire {
  try {
    const m = JSON.parse(localStorage.getItem(`campus.aides.${uid}`) ?? "null") as Memoire | null;
    if (m && typeof m === "object")
      return {
        jour: m.jour,
        compte: m.jour === jourDuJour() && m.compte && typeof m.compte === "object" ? m.compte : {},
        dernier: Number(m.dernier) || 0,
        vues: m.vues && typeof m.vues === "object" ? m.vues : {},
      };
  } catch {
    /* stockage absent ou illisible */
  }
  return { jour: jourDuJour(), compte: {}, dernier: 0, vues: {} };
}
function ecrire(uid: number, m: Memoire) {
  try {
    localStorage.setItem(`campus.aides.${uid}`, JSON.stringify({ ...m, jour: jourDuJour() }));
  } catch {
    /* stockage plein ou interdit : l'aide se montre un peu plus souvent, sans plus */
  }
}

type Passage = { chemin: string; t: number };

export function MoteurAides() {
  const { moi } = useMoi();
  return moi ? <Moteur moi={moi} /> : null;
}

function Moteur({ moi }: { moi: Moi }) {
  const [chemin] = useLocation();
  const [carte, setCarte] = useState<Aide | null>(null);
  const executer = useActionsAide(moi);

  const moiRef = useRef(moi);
  moiRef.current = moi;
  const cheminRef = useRef(chemin);
  cheminRef.current = chemin;
  const carteRef = useRef<Aide | null>(null);
  carteRef.current = carte;
  const journalPages = useRef<Passage[]>([]);
  const coursRecent = useRef<string | null>(null);
  const idle = useRef({ ecoule: 0, essayees: new Set<string>() });
  const montreCetteVisite = useRef(false);

  const active = !EXCLUES.test(chemin) && profilAideDe(moi) !== null;

  /** Montre la carte si toutes les limites le permettent. */
  const proposer = useCallback(async (a: Aide, erreur = false) => {
    const m = moiRef.current;
    if (carteRef.current || reperesSontAffiches() || fenetreOuverte() || document.visibilityState !== "visible") return;
    if (EXCLUES.test(cheminRef.current) || !eligible(a, m)) return;
    const mem = lire(m.id);
    if ((mem.compte[a.id] ?? 0) >= PAR_JOUR) return;
    if (!erreur && Date.now() - mem.dernier < ECART_MIN_MS) return;
    if (Date.now() - (Number(mem.vues[a.id]) || 0) < ECART_MEME_AIDE_MS) return;
    if (!actionPossible(a.action, m)) return;
    if (a.condition === "a-confirmer") {
      try {
        const r = await queryClient.fetchQuery({ queryKey: ["/api/enseigner/a-confirmer"], queryFn: () => get<{ seances: unknown[] }>("/api/enseigner/a-confirmer"), staleTime: 20_000 });
        if (!r.seances.length) return;
      } catch {
        return;
      }
    }
    // Les attentes ci-dessus ont pu laisser passer une autre carte ou un changement de page.
    if (carteRef.current || reperesSontAffiches() || fenetreOuverte() || EXCLUES.test(cheminRef.current)) return;
    if (!erreur && occupe()) return;
    // Relu : un autre onglet a pu montrer une carte pendant l'attente.
    const memAJour = lire(m.id);
    if ((memAJour.compte[a.id] ?? 0) >= PAR_JOUR || Date.now() - (Number(memAJour.vues[a.id]) || 0) < ECART_MEME_AIDE_MS) return;
    const maintenant = Date.now();
    ecrire(m.id, {
      jour: jourDuJour(),
      compte: { ...memAJour.compte, [a.id]: (memAJour.compte[a.id] ?? 0) + 1 },
      dernier: maintenant,
      vues: { ...memAJour.vues, [a.id]: maintenant },
    });
    carteRef.current = a;
    noter(a.id, "montree");
    montreCetteVisite.current = true;
    setCarte(a);
  }, []);

  // Changement de page : une nouvelle visite, et le va-et-vient.
  useEffect(() => {
    idle.current = { ecoule: 0, essayees: new Set() };
    montreCetteVisite.current = false;
    // La carte d'une autre page s'efface tout de suite (le ref aussi : la vérification qui suit ne doit pas la voir).
    if (carteRef.current && carteRef.current.declencheur.type !== "erreur") {
      carteRef.current = null;
      setCarte(null);
    }
    const maintenant = Date.now();
    const log = journalPages.current;
    if (log[log.length - 1]?.chemin !== chemin) log.push({ chemin, t: maintenant });
    while (log.length > 30 || (log.length && maintenant - log[0].t > 5 * 60_000)) log.shift();
    const cours = coursIdDe(chemin);
    if (cours) coursRecent.current = cours;
    if (!active) return;
    for (const a of AIDES) {
      if (a.declencheur.type !== "va-et-vient" || !eligible(a, moi) || !surUnePage(a, chemin)) continue;
      const entre = a.declencheur.entre;
      const recents = log.filter((p) => maintenant - p.t <= FENETRE_VA_ET_VIENT_MS && entre.some((m) => correspond(m, p.chemin)));
      const motifs = recents.map((p) => entre.findIndex((m) => correspond(m, p.chemin)));
      const deuxFois = motifs.some((m, i) => motifs.indexOf(m) !== i);
      if (recents.length - 1 >= 3 && deuxFois) {
        void proposer(a);
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chemin, active]);

  // Hésitation : rien touché pendant N secondes, page visible, personne occupée à rien d'autre.
  // Seulement sur une page où une aide d'hésitation peut venir : ailleurs, ni écouteur ni minuteur.
  const hesitations = active ? AIDES.filter((a) => a.declencheur.type === "inactivite" && surUnePage(a, chemin) && eligible(a, moi)) : [];
  const cleHesitations = hesitations.map((a) => a.id).join(",");
  useEffect(() => {
    if (!cleHesitations) return;
    const ids = new Set(cleHesitations.split(","));
    const remettre = () => {
      idle.current.ecoule = 0;
    };
    const auRetour = () => {
      if (document.visibilityState === "visible") remettre();
    };
    const evenements = ["pointerdown", "keydown", "input", "wheel", "touchstart", "scroll"] as const;
    for (const e of evenements) window.addEventListener(e, remettre, { capture: true, passive: true });
    document.addEventListener("visibilitychange", auRetour);
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (montreCetteVisite.current || carteRef.current) return;
      if (occupe()) {
        idle.current.ecoule = 0;
        return;
      }
      idle.current.ecoule += 1;
      for (const a of AIDES) {
        const d = a.declencheur;
        if (!ids.has(a.id) || d.type !== "inactivite" || idle.current.ecoule < d.secondes || idle.current.essayees.has(a.id)) continue;
        if (!surUnePage(a, cheminRef.current) || !eligible(a, moiRef.current)) continue;
        // Une seule tentative par visite : la carte vient au plus une fois.
        idle.current.essayees.add(a.id);
        void proposer(a);
        break;
      }
    }, 1000);
    return () => {
      for (const e of evenements) window.removeEventListener(e, remettre, { capture: true });
      document.removeEventListener("visibilitychange", auRetour);
      window.clearInterval(id);
    };
  }, [cleHesitations, proposer]);

  // Erreur connue de l'API.
  useEffect(() => {
    if (!active) return;
    const ecouter = (ev: Event) => {
      const d = (ev as CustomEvent<{ statut: number; code: string | null; url: string; methode?: string }>).detail;
      if (!d || typeof d.statut !== "number") return;
      for (const a of AIDES) {
        const dec = a.declencheur;
        if (dec.type !== "erreur" || !dec.statut.includes(d.statut)) continue;
        if (dec.url && !new RegExp(dec.url).test(String(d.url ?? ""))) continue;
        if (dec.code && dec.code !== d.code) continue;
        if (dec.methode && dec.methode !== (d.methode ?? "GET")) continue;
        if (!surUnePage(a, cheminRef.current) || !eligible(a, moiRef.current)) continue;
        void proposer(a, true);
        break;
      }
    };
    window.addEventListener("campus:erreur-api", ecouter);
    return () => window.removeEventListener("campus:erreur-api", ecouter);
  }, [active, proposer]);

  useEffect(() => {
    if (!active) setCarte(null);
  }, [active]);

  if (!carte || !active) return null;
  return (
    <CarteAide
      aide={carte}
      onExpirer={() => setCarte(null)}
      onFermer={() => {
        noter(carte.id, "fermee");
        setCarte(null);
      }}
      onMasquer={() => {
        noter(carte.id, "masquee");
        setCarte(null);
        void retenir("aidesMasquees", carte.id);
      }}
      onSuivre={() => {
        noter(carte.id, "suivie");
        setCarte(null);
        void executer(carte.action, coursRecent.current);
      }}
    />
  );
}
