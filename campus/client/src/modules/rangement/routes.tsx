// Agent de rangement (chantier 3) : « À ranger » (une ligne, un geste) et le résumé de la semaine de la direction.
import { lazy } from "react";
import type { DefRoute } from "@/routes-types";

export const routes: DefRoute[] = [
  { chemin: "/a-ranger", page: lazy(() => import("./PageARanger")), acces: ["formateur", "admin", "vie_scolaire"] },
  { chemin: "/pilotage/rangement", page: lazy(() => import("./PageResumeSemaine")), acces: ["admin", "vie_scolaire"], droit: "suivi" },
];
