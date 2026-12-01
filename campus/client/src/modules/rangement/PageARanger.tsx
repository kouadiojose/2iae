// /a-ranger : ce que le campus a vu de travers, une phrase et un bouton par ligne (server/rangement, chantier 3).
// Le bouton orange fait le geste prérempli ; « Plus tard » repousse d'un jour ; « Ce n'est pas pour moi » ferme la ligne.
// Pendant l'essai (simulation), la direction voit les boutons tels qu'ils seront, mais ils ne font rien : confirmer une
// séance depuis ici enverrait replays et devoirs aux étudiants.
import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Page, EnTetePage } from "@/components/layout/coquille";
import { Bouton, LienBouton } from "@/components/ui/bouton";
import { Chargement, EtatVide, Erreur } from "@/components/ui/divers";
import { toast, toastErreur } from "@/components/ui/toast";
import { api, post, ErreurApi } from "@/lib/api";
import { rafraichir } from "@/lib/queryClient";
import { useMoiConnecte } from "@/lib/auth";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/rangement";
import type { ActionRangement, ConstatDto, MesConstatsDto } from "@shared/rangement";

export default function PageARanger() {
  const tx = useTextes(t);
  const moi = useMoiConnecte();
  const { data, error, refetch, isLoading } = useQuery<MesConstatsDto>({ queryKey: ["/api/rangement/mes-constats"] });
  const [, naviguer] = useLocation();
  const [enCours, setEnCours] = useState<number | null>(null);

  const apres = async (message?: string) => {
    if (message) toast(message);
    await rafraichir("/api/rangement", "/api/enseigner/a-confirmer");
  };

  const lancer = async (c: ConstatDto, bouton: "principal" | "secondaire") => {
    const action: ActionRangement | null = bouton === "principal" ? c.action : c.actionSecondaire;
    if (!action || enCours !== null) return;
    setEnCours(c.id);
    try {
      if (action.type === "api") {
        await api(action.url, { methode: action.methode, corps: action.corps ?? {} });
        await post(`/api/rangement/constats/${c.id}/fait`);
        await apres(tx("page.rangeMerci"));
      } else if (action.type === "interne") {
        await post(`/api/rangement/constats/${c.id}/agir`, { bouton });
        await apres(action.nom === "ignorer" ? undefined : tx("page.rangeMerci"));
      } else {
        // Un lien : on y va, puis on ferme la ligne (le campus la rouvrirait si le désordre revenait).
        await post(`/api/rangement/constats/${c.id}/fait`).catch(() => undefined);
        await rafraichir("/api/rangement");
        naviguer(action.href);
      }
    } catch (e) {
      // Cours sans classe : la confirmation se termine dans la classe, où l'on choisit pour qui c'était.
      const seance = action.type === "api" ? /\/api\/seances\/(\d+)\/confirmation/.exec(action.url) : null;
      if (e instanceof ErreurApi && seance && e.statut === 409 && (e.details as { code?: string } | undefined)?.code === "sans_classe") {
        naviguer(`/live/${seance[1]}`);
      } else {
        toastErreur(e);
      }
    } finally {
      setEnCours(null);
    }
  };

  const simple = async (c: ConstatDto, chemin: "plus-tard" | "ignorer") => {
    if (enCours !== null) return;
    setEnCours(c.id);
    try {
      await post(`/api/rangement/constats/${c.id}/${chemin}`);
      await apres();
    } catch (e) {
      toastErreur(e);
    } finally {
      setEnCours(null);
    }
  };

  return (
    <Page className="gap-5">
      <EnTetePage titre={tx("page.titre")} sousTitre={tx("page.sousTitre")} />
      {data?.simulation && moi.role === "admin" && (
        <p className="rounded-2xl border-2 border-orange bg-orange-clair px-5 py-3 text-[17px] font-bold" role="status">
          {tx("page.essai")}
        </p>
      )}
      {isLoading ? (
        <Chargement lignes={3} />
      ) : error || !data ? (
        <Erreur message={tx("page.erreur")} reessayer={() => void refetch()} />
      ) : data.constats.length === 0 ? (
        <EtatVide titre={tx("page.vide.titre")} texte={tx("page.vide.texte")} action={<LienBouton href="/">{tx("page.vide.retour")}</LienBouton>} />
      ) : (
        <ul className="flex flex-col gap-4">
          {data.constats.map((c) => {
            const pasLeMien = c.destinataire !== undefined;
            const essai = c.simulation;
            return (
              <li key={c.id} className={`flex flex-col gap-4 rounded-[24px] border bg-white p-5 shadow-carte ${c.gravite === "urgent" ? "border-2 border-orange" : "border-ligne"}`} data-constat={c.regle}>
                {c.simulation && (
                  <p className="font-mono text-xs uppercase tracking-wider text-texte-gris">
                    {tx("page.essaiBadge")}
                    {pasLeMien ? ` · ${c.destinataire}` : ""}
                  </p>
                )}
                <p className="text-[22px] font-bold leading-snug text-encre">{c.phrase}</p>
                {!pasLeMien && (
                  <>
                    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                      <Bouton
                        taille="lg"
                        className="min-h-[64px] w-full text-[20px] font-black sm:w-auto"
                        chargement={enCours === c.id}
                        disabled={essai}
                        title={essai ? tx("page.essai.bouton") : undefined}
                        onClick={() => void lancer(c, "principal")}
                      >
                        {c.action.libelle}
                      </Bouton>
                      {c.actionSecondaire && (
                        <Bouton
                          variante="contour"
                          taille="lg"
                          className="min-h-[64px] w-full text-[18px] sm:w-auto"
                          disabled={essai || enCours === c.id}
                          title={essai ? tx("page.essai.bouton") : undefined}
                          onClick={() => void lancer(c, "secondaire")}
                        >
                          {c.actionSecondaire.libelle}
                        </Bouton>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-6 gap-y-1">
                      <button type="button" className="min-h-[44px] text-[16px] font-bold text-texte-doux underline underline-offset-4" onClick={() => void simple(c, "plus-tard")}>
                        {tx("page.plusTard")}
                      </button>
                      <button type="button" className="min-h-[44px] text-[16px] font-bold text-texte-doux underline underline-offset-4" onClick={() => void simple(c, "ignorer")}>
                        {tx("page.pasPourMoi")}
                      </button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
