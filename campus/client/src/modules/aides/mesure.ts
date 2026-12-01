// Mesure de l'aide dans l'écran : une file d'événements envoyée par lots toutes les 10 secondes, et à la
// fermeture de la page (sendBeacon). Le serveur écrit au journal (server/routes/aides.ts).
import { post } from "@/lib/api";
import { queryClient, rafraichir } from "@/lib/queryClient";
import type { TypeEvenementAide } from "@shared/aides";
import type { Moi } from "@shared/schema";

type Evenement = { aide: string; type: TypeEvenementAide; page: string };

const file: Evenement[] = [];
let minuteur: number | null = null;

function lot(): Evenement[] {
  return file.splice(0, 20);
}

/** Envoie ce qui attend, tout de suite. */
export async function envoyerMaintenant(): Promise<void> {
  const evenements = lot();
  if (!evenements.length) return;
  try {
    await post("/api/aides/evenements", { evenements });
  } catch {
    /* la mesure ne gêne jamais personne */
  }
  if (file.length) void envoyerMaintenant();
}

function envoyerALaFermeture() {
  const evenements = lot();
  if (!evenements.length) return;
  const corps = JSON.stringify({ evenements });
  try {
    if (navigator.sendBeacon?.("/api/aides/evenements", new Blob([corps], { type: "application/json" }))) return;
  } catch {
    /* on retombe sur post */
  }
  void post("/api/aides/evenements", { evenements }).catch(() => undefined);
}

function demarrer() {
  if (minuteur !== null || typeof window === "undefined") return;
  minuteur = window.setInterval(() => void envoyerMaintenant(), 10_000);
  window.addEventListener("pagehide", envoyerALaFermeture);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") envoyerALaFermeture();
  });
}

/** Note un événement (envoyé au prochain lot). */
export function noter(aide: string, type: TypeEvenementAide) {
  demarrer();
  file.push({ aide, type, page: window.location.pathname.slice(0, 120) });
  if (file.length > 100) file.splice(0, file.length - 100);
}

/**
 * « Ne plus me le proposer » et « repère vu » : on le retient tout de suite dans la fiche en mémoire (pour que rien
 * ne revienne), on envoie sans attendre le lot, puis on relit la fiche auprès du serveur.
 */
export async function retenir(cle: "aidesMasquees" | "reperesVus", valeur: string) {
  queryClient.setQueryData<Moi | null>(["/api/auth/moi"], (m) =>
    m ? { ...m, preferences: { ...m.preferences, [cle]: [...new Set([...(m.preferences?.[cle] ?? []), valeur])] } } : m,
  );
  await envoyerMaintenant();
  await rafraichir("/api/auth/moi");
}

// Les repères de première visite occupent l'écran : aucune carte d'aide pendant ce temps.
let reperesAffiches = false;
export const definirReperesAffiches = (v: boolean) => {
  reperesAffiches = v;
};
export const reperesSontAffiches = () => reperesAffiches;
