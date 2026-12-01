// Le moteur de l'aide dans l'écran : trois signaux sans coût (hésitation, va-et-vient, erreur connue) qui
// montrent UNE petite carte, jamais deux, jamais sur le live ni pendant une interrogation.
// Limites : 3 minutes entre deux cartes (sauf erreur), 2 fois par jour pour chaque aide, jamais une aide masquée.
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useMoi } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";
import { get } from "@/lib/api";
import { estProfilCampus, peut, type Moi } from "@shared/schema";
import { AIDES, type Aide, type ProfilAide } from "@shared/aides";
import { CarteAide } from "./CarteAide";
import { actionPossible, coursIdDe, useActionsAide } from "./actions";
import { noter, reperesSontAffiches, retenir } from "./mesure";

/** Pages où rien n'apparaît jamais (le live, la salle, l'espace du campus, les réunions, les relevés, les interrogations, la correction d'une copie, l'entrée et la connexion). */
const EXCLUES = /^\/(live|salle|mon-campus|reunion|releve|quiz|bienvenue|connexion)(\/|$)|^\/corriger\/\d+/;

const ECART_MIN_MS = 3 * 60_000;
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
  return !(moi.preferences?.aidesMasquees ?? []).includes(a.id);
}

// ── Mémoire du jour (localStorage, par personne) ─────────────────────────────

type Memoire = { jour: string; compte: Record<string, number>; dernier: number };
const jourDuJour = () => new Date().toISOString().slice(0, 10);

function lire(uid: number): Memoire {
  try {
    const m = JSON.parse(localStorage.getItem(`campus.aides.${uid}`) ?? "null") as Memoire | null;
    if (m && typeof m === "object") return { jour: m.jour, compte: m.jour === jourDuJour() ? (m.compte ?? {}) : {}, dernier: Number(m.dernier) || 0 };
  } catch {
    /* stockage absent ou illisible */
  }
  return { jour: jourDuJour(), compte: {}, dernier: 0 };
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
    if (carteRef.current || reperesSontAffiches()) return;
    if (EXCLUES.test(cheminRef.current) || !eligible(a, m)) return;
    const mem = lire(m.id);
    if ((mem.compte[a.id] ?? 0) >= PAR_JOUR) return;
    if (!erreur && Date.now() - mem.dernier < ECART_MIN_MS) return;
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
    if (carteRef.current || reperesSontAffiches() || EXCLUES.test(cheminRef.current)) return;
    ecrire(m.id, { jour: jourDuJour(), compte: { ...mem.compte, [a.id]: (mem.compte[a.id] ?? 0) + 1 }, dernier: Date.now() });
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

  // Hésitation : rien touché pendant N secondes, page visible.
  useEffect(() => {
    if (!active) return;
    const remettre = () => {
      idle.current.ecoule = 0;
      idle.current.essayees.clear();
    };
    const evenements = ["pointerdown", "keydown", "input", "wheel", "touchstart", "scroll"] as const;
    for (const e of evenements) window.addEventListener(e, remettre, { capture: true, passive: true });
    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      idle.current.ecoule += 1;
      if (montreCetteVisite.current || carteRef.current) return;
      for (const a of AIDES) {
        const d = a.declencheur;
        if (d.type !== "inactivite" || idle.current.ecoule < d.secondes || idle.current.essayees.has(a.id)) continue;
        if (!surUnePage(a, cheminRef.current) || !eligible(a, moiRef.current)) continue;
        idle.current.essayees.add(a.id);
        void proposer(a);
      }
    }, 1000);
    return () => {
      for (const e of evenements) window.removeEventListener(e, remettre, { capture: true });
      window.clearInterval(id);
    };
  }, [active, proposer]);

  // Erreur connue de l'API.
  useEffect(() => {
    if (!active) return;
    const ecouter = (ev: Event) => {
      const d = (ev as CustomEvent<{ statut: number; code: string | null; url: string }>).detail;
      if (!d) return;
      for (const a of AIDES) {
        const dec = a.declencheur;
        if (dec.type !== "erreur" || !dec.statut.includes(d.statut)) continue;
        if (dec.url && !new RegExp(dec.url).test(String(d.url ?? ""))) continue;
        if (dec.code && dec.code !== d.code) continue;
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
