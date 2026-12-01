// La pastille « 3 choses à ranger » de l'accueil du formateur et du tableau de pilotage. Cachée quand il n'y a rien.
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { ListChecks } from "lucide-react";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/rangement";

export function CompteurARanger({ className }: { className?: string }) {
  const tx = useTextes(t);
  const { data } = useQuery<{ n: number }>({ queryKey: ["/api/rangement/compteur"], retry: false });
  const n = data?.n ?? 0;
  if (n <= 0) return null;
  return (
    <Link
      href="/a-ranger"
      className={`inline-flex min-h-[48px] w-fit items-center gap-2 rounded-full border-2 border-orange bg-orange-clair px-5 py-2 text-[18px] font-black text-encre no-underline ${className ?? ""}`}
      data-compteur-a-ranger
    >
      <ListChecks className="h-5 w-5" aria-hidden="true" />
      {n === 1 ? tx("compteur.un") : tx("compteur.n", { v: { n } })}
    </Link>
  );
}
