// Ce que fait le bouton d'une carte d'aide ou d'une ligne de « Besoin d'aide ? ».
import { useCallback } from "react";
import { useLocation } from "wouter";
import { get, post } from "@/lib/api";
import { rafraichir } from "@/lib/queryClient";
import { toast, toastErreur } from "@/components/ui/toast";
import { lienAide } from "@/components/layout/coquille";
import { useDemarrerUnCours } from "@/modules/live/demarrer";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/aides";
import type { ActionAide } from "@shared/aides";
import type { Moi } from "@shared/schema";

/** Le numéro du dernier cours visité (/enseigner/mon-cours/12…), ou null. */
export function coursIdDe(chemin: string): string | null {
  return /^\/enseigner\/mon-cours\/(\d+)/.exec(chemin)?.[1] ?? null;
}

/** Remplace :coursId ; sans cours connu, retire le paramètre qui le portait. */
export function resoudreLien(href: string, coursId: string | null): string {
  if (coursId) return href.replace(":coursId", coursId);
  return href.replace(/[?&][^=&]+=:coursId/, "");
}

/** L'action peut-elle se faire maintenant ? (avant de proposer la carte) */
export function actionPossible(action: ActionAide, moi: Moi): boolean {
  if (action.type === "whatsapp") return Boolean(lienAide(moi));
  if (action.type === "cibler") return Boolean(document.querySelector(action.selecteur));
  return true;
}

function cibler(selecteur: string) {
  const el = document.querySelector<HTMLElement>(selecteur);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.focus({ preventScroll: true });
  const avant = { outline: el.style.outline, offset: el.style.outlineOffset };
  el.style.outline = "4px solid #E4793A";
  el.style.outlineOffset = "4px";
  window.setTimeout(() => {
    el.style.outline = avant.outline;
    el.style.outlineOffset = avant.offset;
  }, 2000);
}

export function useActionsAide(moi: Moi) {
  const [, naviguer] = useLocation();
  const { demarrer } = useDemarrerUnCours();
  const tx = useTextes(t);

  /** `coursId` : le dernier cours visité, pour les liens qui en portent un. */
  return useCallback(
    async (action: ActionAide, coursId: string | null = null) => {
      try {
        switch (action.type) {
          case "lien":
            naviguer(resoudreLien(action.href, coursId));
            return;
          case "demarrer":
            await demarrer();
            return;
          case "seance-a-confirmer": {
            const r = await get<{ seances: { id: number }[] }>("/api/enseigner/a-confirmer");
            if (!r.seances.length) {
              toast(tx("action.rien"), "info");
              return;
            }
            naviguer(`/live/${r.seances[0].id}`);
            return;
          }
          case "reunion": {
            const r = await post<{ seanceId: number }>("/api/reunions-equipe/demarrer", {});
            await rafraichir("/api/seances", "/api/live/en-cours");
            naviguer(`/live/${r.seanceId}`);
            return;
          }
          case "whatsapp": {
            const lien = lienAide(moi);
            if (lien) window.open(lien, "_blank", "noopener");
            return;
          }
          case "cibler":
            cibler(action.selecteur);
            return;
        }
      } catch (e) {
        toastErreur(e);
      }
    },
    [naviguer, demarrer, moi, tx],
  );
}
