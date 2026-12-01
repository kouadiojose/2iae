// « Besoin d'aide ? » : six gros boutons pour les six choses qu'on demande le plus, rien d'autre.
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Fenetre } from "@/components/ui/fenetre";
import { lienAide } from "@/components/layout/coquille";
import { useMoiConnecte } from "@/lib/auth";
import { useTextes } from "@/lib/textes";
import { peut } from "@shared/schema";
import { t } from "@shared/textes/aides";
import { BESOIN } from "@shared/aides";
import { actionPossible, coursIdDe, useActionsAide } from "./actions";
import { profilAideDe } from "./MoteurAides";
import { noter } from "./mesure";

export function FenetreBesoinAide({ ouverte, onFermer }: { ouverte: boolean; onFermer: () => void }) {
  const moi = useMoiConnecte();
  const tx = useTextes(t);
  const executer = useActionsAide(moi);
  const profil = profilAideDe(moi);
  const { data: attente } = useQuery<{ seances: unknown[] }>({
    queryKey: ["/api/enseigner/a-confirmer"],
    enabled: ouverte && profil === "formateur",
  });
  if (!profil) return null;

  const choix = BESOIN[profil].filter((c) => {
    if (c.droit && !peut(moi, c.droit)) return false;
    if (c.action.type === "seance-a-confirmer" && attente && attente.seances.length === 0) return false;
    if (c.action.type === "whatsapp" && !lienAide(moi)) return false;
    return actionPossible(c.action, moi);
  });

  return (
    <Fenetre ouverte={ouverte} onFermer={onFermer} titre={tx("besoin.titre")}>
      <ul className="flex flex-col gap-3 pb-3" data-besoin-aide>
        {choix.map((c) => (
          <li key={c.n}>
            <button
              type="button"
              onClick={() => {
                noter(`besoin.${c.n}`, "suivie");
                onFermer();
                void executer(c.action, coursIdDe(window.location.pathname));
              }}
              className="flex min-h-[64px] w-full items-center justify-between gap-3 rounded-[18px] bg-creme px-5 py-3 text-left text-[19px] font-extrabold text-encre hover:bg-orange-clair"
            >
              {tx(c.action.libelle as never)}
              <ChevronRight className="h-5 w-5 shrink-0 text-orange-fonce" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </Fenetre>
  );
}
