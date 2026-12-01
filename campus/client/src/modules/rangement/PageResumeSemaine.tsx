// /pilotage/rangement : le résumé de la semaine de l'agent de rangement (server/rangement/semaine.ts).
// Trois parties : rangé tout seul (avec « Annuler » à côté de chaque correction), bloqué, ce que l'équipe utilise.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Page, EnTetePage } from "@/components/layout/coquille";
import { Bouton } from "@/components/ui/bouton";
import { Carte } from "@/components/ui/carte";
import { Chargement, Chiffre, EtatVide, Erreur } from "@/components/ui/divers";
import { toast, toastErreur } from "@/components/ui/toast";
import { post } from "@/lib/api";
import { rafraichir } from "@/lib/queryClient";
import { dateCourte } from "@/lib/dates";
import { useMoiConnecte } from "@/lib/auth";
import { useTextes } from "@/lib/textes";
import { t } from "@shared/textes/rangement";
import type { Chiffre2, ContenuResume, ResumesDto } from "@shared/rangement";

const detailAvant = (c: Chiffre2, avant: string) => avant.replace("{n}", String(c.semainePrecedente));

function Section({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[22px] font-black tracking-serre">{titre}</h2>
      {children}
    </section>
  );
}

export default function PageResumeSemaine() {
  const tx = useTextes(t);
  const moi = useMoiConnecte();
  const liste = useQuery<ResumesDto>({ queryKey: ["/api/rangement/semaines"] });
  const [choix, setChoix] = useState<string | null>(null);
  const semaine = choix ?? liste.data?.semaines[0]?.semaine ?? null;
  const resume = useQuery<ContenuResume>({ queryKey: ["/api/rangement/semaine", semaine ?? ""], enabled: Boolean(semaine) });
  useEffect(() => setChoix(null), [liste.data?.semaines.length]);
  const r = resume.data;
  const avant = tx("semaine.avant");

  const annuler = async (journalId: number) => {
    try {
      await post(`/api/rangement/corrections/${journalId}/annuler`);
      toast(tx("semaine.annulee"));
      await rafraichir("/api/rangement/semaine");
    } catch (e) {
      toastErreur(e);
    }
  };

  return (
    <Page className="gap-6">
      <EnTetePage titre={tx("semaine.titre")} sousTitre={tx("semaine.sousTitre")} />
      {liste.isLoading ? (
        <Chargement lignes={3} />
      ) : liste.error ? (
        <Erreur message="Le résumé n'a pas pu être chargé." reessayer={() => void liste.refetch()} />
      ) : !liste.data?.semaines.length ? (
        <EtatVide titre={tx("semaine.vide")} />
      ) : (
        <>
          <label className="flex flex-wrap items-center gap-3 text-[16px] font-bold">
            Semaine
            <select className="min-h-[48px] rounded-xl border border-ligne bg-white px-4" value={semaine ?? ""} onChange={(e) => setChoix(e.target.value)}>
              {liste.data.semaines.map((s) => (
                <option key={s.semaine} value={s.semaine}>
                  {s.du ? `du ${dateCourte(s.du)}` : s.semaine}
                </option>
              ))}
            </select>
          </label>
          {resume.isLoading || !r ? (
            <Chargement lignes={3} />
          ) : (
            <>
              {r.simulation && <p className="rounded-2xl border-2 border-orange bg-orange-clair px-5 py-3 text-[16px] font-bold">{tx("semaine.essai")}</p>}

              <Section titre={tx("semaine.rangeTout")}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Chiffre valeur={r.rangeTout.total.cetteSemaine} libelle="Total" detail={detailAvant(r.rangeTout.total, avant)} ton="succes" />
                  {r.rangeTout.parType.map((x) => (
                    <Chiffre key={x.type} valeur={x.chiffre.cetteSemaine} libelle={x.libelle} detail={detailAvant(x.chiffre, avant)} />
                  ))}
                </div>
                {r.rangeTout.corrections.length > 0 && (
                  <Carte className="flex flex-col gap-2">
                    {r.rangeTout.corrections.map((c) => (
                      <div key={c.journalId} className="flex flex-wrap items-center justify-between gap-3 border-b border-ligne py-2 last:border-b-0">
                        <span className="text-[16px]">
                          {c.resume} <span className="text-texte-gris">({dateCourte(c.le)})</span>
                        </span>
                        {moi.role === "admin" && c.annulable && (
                          <Bouton variante="contour" taille="sm" onClick={() => void annuler(c.journalId)}>
                            {tx("semaine.annuler")}
                          </Bouton>
                        )}
                      </div>
                    ))}
                  </Carte>
                )}
              </Section>

              <Section titre={tx("semaine.bloque")}>
                {r.bloque.personnes.length === 0 ? (
                  <p className="text-[17px] text-texte-doux">{tx("semaine.bloque.vide")}</p>
                ) : (
                  <Carte className="flex flex-col gap-2">
                    {r.bloque.personnes.map((p) => (
                      <div key={p.personne} className="border-b border-ligne py-2 last:border-b-0">
                        <p className="text-[17px] font-bold">
                          {p.personne} : {p.nombre}
                        </p>
                        <p className="text-[15px] text-texte-doux">{p.plusAncien}</p>
                      </div>
                    ))}
                  </Carte>
                )}
              </Section>

              <Section titre={tx("semaine.adoption")}>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Chiffre valeur={r.adoption.demarrerUnCours.cetteSemaine} libelle="« Démarrer un cours »" detail={detailAvant(r.adoption.demarrerUnCours, avant)} />
                  <Chiffre valeur={r.adoption.ouvertureAutoAnimee.cetteSemaine} libelle="Ouverture automatique, animée" detail={detailAvant(r.adoption.ouvertureAutoAnimee, avant)} />
                  <Chiffre valeur={r.adoption.autresDemarrages.cetteSemaine} libelle="Autres démarrages" detail={detailAvant(r.adoption.autresDemarrages, avant)} />
                  <Chiffre
                    valeur={r.adoption.partIdentifies.cetteSemaine === null ? "-" : `${r.adoption.partIdentifies.cetteSemaine} %`}
                    libelle="Étudiants identifiés"
                    detail={`${r.adoption.identifies.cetteSemaine} identifiés, ${r.adoption.anonymes.cetteSemaine} anonymes`}
                  />
                  <Chiffre
                    valeur={r.adoption.delaiMedianMinutes.cetteSemaine === null ? "-" : `${r.adoption.delaiMedianMinutes.cetteSemaine} min`}
                    libelle="Délai pour répondre « C'était… ? »"
                    detail={r.adoption.delaiMedianMinutes.semainePrecedente === null ? undefined : `semaine d'avant : ${r.adoption.delaiMedianMinutes.semainePrecedente} min`}
                  />
                  <Chiffre valeur={r.adoption.reunionsSurCours.cetteSemaine} libelle="Réunions tenues sur un lien de cours" detail={detailAvant(r.adoption.reunionsSurCours, avant)} />
                </div>
                <Carte className="flex flex-col gap-1">
                  <h3 className="text-[17px] font-black">Questions posées et réglées</h3>
                  {r.adoption.constats.length === 0 ? (
                    <p className="text-[15px] text-texte-doux">Aucune question cette semaine.</p>
                  ) : (
                    r.adoption.constats.map((c) => (
                      <p key={c.personne} className="text-[16px]">
                        {c.personne} : {c.ouverts} posées, {c.fermes} réglées
                      </p>
                    ))
                  )}
                </Carte>
                {r.adoption.aides.length === 0 ? (
                  <p className="text-[16px] text-texte-doux">{tx("semaine.aides.vide")}</p>
                ) : (
                  <Carte className="flex flex-col gap-1">
                    <h3 className="text-[17px] font-black">Aides à l'écran</h3>
                    {r.adoption.aides.map((a) => (
                      <p key={a.aide} className="text-[16px]">
                        {a.aide} : {a.montree} montrées, {a.suivie} suivies, {a.fermee} fermées, {a.masquee} masquées
                      </p>
                    ))}
                  </Carte>
                )}
              </Section>
            </>
          )}
        </>
      )}
    </Page>
  );
}
