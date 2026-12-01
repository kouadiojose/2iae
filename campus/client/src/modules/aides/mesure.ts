// Mesure de l'aide dans l'écran : une file d'événements envoyée par lots toutes les 10 secondes, et à la
// fermeture de la page (sendBeacon). Le serveur écrit au journal (server/routes/aides.ts).
import { ErreurApi, post } from "@/lib/api";
import { queryClient, rafraichir } from "@/lib/queryClient";
import type { TypeEvenementAide } from "@shared/aides";
import type { Moi } from "@shared/schema";

type Evenement = { aide: string; type: TypeEvenementAide; page: string };

const file: Evenement[] = [];
let minuteur: number | null = null;

function lot(): Evenement[] {
  return file.splice(0, 20);
}

let envoiEnCours = false;

/**
 * Envoie ce qui attend, tout de suite. Vrai si tout est parti. Sans réseau (ou serveur indisponible), le lot
 * revient dans la file pour le prochain essai ; refusé par le serveur (4xx), il est abandonné.
 */
export async function envoyerMaintenant(): Promise<boolean> {
  if (envoiEnCours) return false;
  envoiEnCours = true;
  try {
    while (file.length) {
      const evenements = lot();
      try {
        await post("/api/aides/evenements", { evenements });
      } catch (e) {
        const statut = e instanceof ErreurApi ? e.statut : 0;
        if (statut === 0 || statut >= 500) {
          file.unshift(...evenements);
          if (file.length > 100) file.splice(100);
          return false;
        }
        /* refusé : la mesure ne gêne jamais personne */
      }
    }
    return true;
  } finally {
    envoiEnCours = false;
  }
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
  retenus.add(`${cle}:${valeur}`);
  queryClient.setQueryData<Moi | null>(["/api/auth/moi"], (m) =>
    m ? { ...m, preferences: { ...m.preferences, [cle]: [...new Set([...(m.preferences?.[cle] ?? []), valeur])] } } : m,
  );
  demarrer();
  // Relu seulement si le serveur l'a bien noté : sinon la fiche relue ferait revenir ce qu'on vient de retirer.
  if (await envoyerMaintenant()) await rafraichir("/api/auth/moi");
}

/** Ce qui a été retiré dans cet onglet, même si le serveur ne l'a pas encore noté (réseau coupé, fiche relue). */
const retenus = new Set<string>();
export const estRetenu = (cle: "aidesMasquees" | "reperesVus", valeur: string) => retenus.has(`${cle}:${valeur}`);

// Les repères de première visite occupent l'écran : aucune carte d'aide pendant ce temps.
let reperesAffiches = false;
export const definirReperesAffiches = (v: boolean) => {
  reperesAffiches = v;
};
export const reperesSontAffiches = () => reperesAffiches;
