// Les repères de première visite : au plus trois bulles, une à la fois, accrochées à un élément de l'écran.
// Elles ne bloquent rien (ni voile, ni focus). « Compris » ou « Ne plus montrer » les retire pour toujours.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useMoi } from "@/lib/auth";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/aides";
import { REPERES, type EcranRepere } from "@shared/aides";
import type { Moi } from "@shared/schema";
import { definirReperesAffiches, estRetenu, noter, retenir } from "./mesure";

const DELAI_MS = 1500;
const ATTENTE_MAX_MS = 8000;

function ecranDe(chemin: string, moi: Moi): EcranRepere | null {
  if (chemin === "/enseigner" && moi.role === "formateur") return "enseigner";
  if (chemin === "/accueil" && moi.role === "etudiant" && moi.preferences?.visiteFaite) return "accueil";
  return null;
}

type Etape = { cle: string; selecteur: string | null };

export function Reperes() {
  const { moi } = useMoi();
  const [chemin] = useLocation();
  const ecran = moi ? ecranDe(chemin, moi) : null;
  const vu = Boolean(ecran && (moi?.preferences?.reperesVus?.includes(ecran) || estRetenu("reperesVus", ecran)));
  if (!moi || !ecran || vu) return null;
  return <Bulles key={ecran} ecran={ecran} />;
}

function Bulles({ ecran }: { ecran: EcranRepere }) {
  const tx = useTextes(t);
  const [etapes, setEtapes] = useState<Etape[] | null>(null);
  const [i, setI] = useState(0);

  // 1,5 s après le chargement : on garde les étapes dont la cible existe (on réessaie un peu : l'écran se charge).
  useEffect(() => {
    let fini = false;
    const debut = Date.now();
    const chercher = () => {
      const presentes = REPERES[ecran].filter((e) => e.selecteur === null || document.querySelector(e.selecteur));
      const avecCible = presentes.some((e) => e.selecteur !== null);
      if (avecCible) {
        fini = true;
        setEtapes(presentes);
        return;
      }
      if (Date.now() - debut < ATTENTE_MAX_MS) timer = window.setTimeout(chercher, 1000);
    };
    let timer = window.setTimeout(chercher, DELAI_MS);
    return () => {
      window.clearTimeout(timer);
      if (!fini) setEtapes(null);
    };
  }, [ecran]);

  useEffect(() => {
    definirReperesAffiches(Boolean(etapes?.length));
    return () => definirReperesAffiches(false);
  }, [etapes]);

  if (!etapes?.length) return null;
  const etape = etapes[i];
  const dernier = i === etapes.length - 1;

  const terminer = () => {
    noter(`reperes.${ecran}`, "repere_vu");
    setEtapes(null);
    void retenir("reperesVus", ecran);
  };

  return (
    <Bulle
      key={etape.cle}
      etape={etape}
      texte={tx(etape.cle as never)}
      compteur={tx("reperes.compteur", { v: { n: i + 1, total: etapes.length } })}
      suivant={dernier ? tx("reperes.compris") : tx("reperes.suivant")}
      plusMontrer={tx("reperes.plusMontrer")}
      onSuivant={() => (dernier ? terminer() : setI(i + 1))}
      onPlusMontrer={terminer}
    />
  );
}

type Position = { haut: number; gauche: number; largeur: number; cible: DOMRect | null };

function Bulle({
  etape,
  texte,
  compteur,
  suivant,
  plusMontrer,
  onSuivant,
  onPlusMontrer,
}: {
  etape: Etape;
  texte: string;
  compteur: string;
  suivant: string;
  plusMontrer: string;
  onSuivant: () => void;
  onPlusMontrer: () => void;
}) {
  const [pos, setPos] = useState<Position | null>(null);
  const bulle = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = etape.selecteur ? document.querySelector<HTMLElement>(etape.selecteur) : null;
    if (el) el.scrollIntoView({ block: "center" });
    const calculer = () => {
      const largeur = Math.min(320, window.innerWidth - 24);
      if (!etape.selecteur) {
        setPos({ haut: window.innerHeight / 2 - 90, gauche: (window.innerWidth - largeur) / 2, largeur, cible: null });
        return;
      }
      const cible = document.querySelector<HTMLElement>(etape.selecteur)?.getBoundingClientRect();
      if (!cible) return;
      // Hauteur réelle de la bulle (estimée au premier passage) ; le bas utile s'arrête à la barre d'onglets du téléphone.
      const hauteurBulle = bulle.current?.offsetHeight || 210;
      const barre = document.querySelector('nav[aria-label="Navigation"]')?.getBoundingClientRect();
      const basUtile = barre && barre.height > 0 && barre.top > 0 ? barre.top : window.innerHeight;
      // Sous la cible si la place suffit, sinon au-dessus ; une cible trop haute pour l'un et l'autre (une liste de
      // cours) garde son titre visible : la bulle se pose en bas de l'écran, au-dessus de la barre d'onglets.
      const haut =
        basUtile - cible.bottom >= hauteurBulle + 24
          ? cible.bottom + 12
          : cible.top >= hauteurBulle + 20
            ? cible.top - hauteurBulle - 12
            : Math.max(8, basUtile - hauteurBulle - 12);
      const gauche = Math.min(Math.max(12, cible.left + cible.width / 2 - largeur / 2), window.innerWidth - largeur - 12);
      setPos({ haut, gauche, largeur, cible });
    };
    calculer();
    // Après le défilement vers la cible.
    const apres = window.setTimeout(calculer, 350);
    window.addEventListener("resize", calculer);
    window.addEventListener("scroll", calculer, true);
    return () => {
      window.clearTimeout(apres);
      window.removeEventListener("resize", calculer);
      window.removeEventListener("scroll", calculer, true);
    };
  }, [etape.selecteur]);

  if (!pos) return null;
  return (
    <>
      {pos.cible && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[44] rounded-[24px] ring-4 ring-orange"
          style={{ top: pos.cible.top - 4, left: pos.cible.left - 4, width: pos.cible.width + 8, height: pos.cible.height + 8 }}
        />
      )}
      <div
        ref={bulle}
        role="status"
        aria-live="polite"
        data-repere={etape.cle}
        className="fixed z-[45] flex flex-col gap-3 rounded-[20px] bg-creme p-5 shadow-carte"
        style={{ top: pos.haut, left: pos.gauche, width: pos.largeur }}
      >
        <p className="text-[17px] font-bold leading-snug text-encre">{texte}</p>
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-xs text-texte-gris">{compteur}</span>
          <button type="button" onClick={onSuivant} className="min-h-[48px] rounded-[14px] bg-orange px-6 text-[17px] font-black text-encre hover:bg-encre hover:text-white">
            {suivant}
          </button>
        </div>
        <button type="button" onClick={onPlusMontrer} className="-my-2 min-h-[44px] self-start text-[14px] font-semibold text-texte-doux underline underline-offset-4 hover:text-encre">
          {plusMontrer}
        </button>
      </div>
    </>
  );
}
