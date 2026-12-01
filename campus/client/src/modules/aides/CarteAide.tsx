// La petite carte d'aide : une phrase, un bouton qui fait la chose, une croix, « Ne plus me le proposer ».
// Elle ne bloque rien, ne prend pas le focus, et disparaît seule au bout de 20 secondes.
import { useEffect } from "react";
import { X } from "lucide-react";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/aides";
import type { Aide } from "@shared/aides";

export const DUREE_CARTE_MS = 20_000;

export function CarteAide({
  aide,
  onSuivre,
  onFermer,
  onMasquer,
  onExpirer,
}: {
  aide: Aide;
  onSuivre: () => void;
  onFermer: () => void;
  onMasquer: () => void;
  onExpirer: () => void;
}) {
  const tx = useTextes(t);
  useEffect(() => {
    const id = window.setTimeout(onExpirer, DUREE_CARTE_MS);
    return () => window.clearTimeout(id);
    // Le minuteur part une fois par carte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aide.id]);

  return (
    <div
      role="status"
      aria-live="polite"
      data-carte-aide={aide.id}
      className="fixed bottom-28 right-4 z-[45] flex w-[calc(100%-2rem)] max-w-[360px] flex-col gap-3 rounded-[20px] bg-creme p-5 shadow-carte lg:bottom-6 lg:right-6"
    >
      <button type="button" onClick={onFermer} aria-label={tx("carte.fermer")} className="absolute right-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-full text-texte-doux hover:bg-white hover:text-encre">
        <X className="h-5 w-5" aria-hidden />
      </button>
      <p className="pr-10 text-[18px] font-bold leading-snug text-encre">{tx(aide.phrase as never)}</p>
      <button type="button" onClick={onSuivre} className="min-h-[56px] rounded-[16px] bg-orange px-5 text-[18px] font-black text-encre hover:bg-encre hover:text-white">
        {tx(aide.action.libelle as never)}
      </button>
      <button type="button" onClick={onMasquer} className="-my-2 min-h-[44px] self-start text-[14px] font-semibold text-texte-doux underline underline-offset-4 hover:text-encre">
        {tx("carte.masquer")}
      </button>
    </div>
  );
}
