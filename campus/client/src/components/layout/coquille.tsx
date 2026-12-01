// Coquille de l'application connectée : en-tête (ordinateur), barre
// d'onglets (téléphone), cloche de notifications, bouton « Rejoindre le live ».
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Bell, BookImage, LogOut, User, WifiOff, Settings2, HelpCircle, MessageCircleQuestion, LifeBuoy, CloudUpload, ChevronDown, Repeat, LayoutGrid } from "lucide-react";
import { useMoiConnecte, seDeconnecter, basculerCasquette } from "@/lib/auth";
import { useTousEvenements } from "@/lib/flux";
import { queryClient, rafraichir } from "@/lib/queryClient";
import { navigationDe, estActif, ongletsTelephone, type ElementNav } from "@/navigation";
import { maintenantServeur } from "@/lib/horloge";
import { cn, nomComplet } from "@/lib/utils";
import { Avatar } from "@/components/ui/divers";
import { Menu, ElementMenu, SeparateurMenu } from "@/components/ui/menu";
import { PanneauNotifications } from "./notifications";
import { useFileEnvoi, relancerEnvoi, abandonnerEnvoi } from "@/lib/file-envoi";
import { toast } from "@/components/ui/toast";
import { InstallationMobile } from "@/modules/pwa/InstallationMobile";
import { manuelsDuRole } from "@/modules/manuels/manuels";
import { useTextes } from "@/lib/textes";
import { t as textesManuels } from "@shared/textes/manuels";
import { t as textesAides } from "@shared/textes/aides";
import { FenetreBesoinAide } from "@/modules/aides/FenetreBesoinAide";
import { LIBELLES_ROLES, estProfilCampus, estProfilRegie, libelleProfil } from "@shared/schema";
import { classeOuverteEnAvance } from "@shared/ouverture";
import type { EnCours, CompteurNotifications } from "@shared/api";

/**
 * `compacte` : sur téléphone, le logo seul (l'en-tête du campus garde la place des boutons Plus, Live, cloche) ; de même
 * de 1024 à 1279 px, où la barre de navigation s'affiche : sinon l'en-tête du personnel déborde à 1024 px (la cloche et
 * l'avatar coupés à droite, « Campus numérique » recouvert par les entrées). Dès 1280 px, le libellé revient.
 */
export function Marque({ sousTitre = true, sombre = false, compacte = false }: { sousTitre?: boolean; sombre?: boolean; compacte?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-3 no-underline" aria-label="Campus numérique 2IAE, accueil">
      {/* Sur fond sombre : l'ovale détouré (sans rectangle blanc autour). */}
      <img src={sombre ? "/marque-2iae-detouree.png" : "/marque-2iae.png"} alt="" className="h-9 w-auto sm:h-10" />
      <span className={cn("flex flex-col border-l pl-3", sombre ? "border-nuit-ligne" : "border-ligne-forte", compacte && "hidden sm:flex lg:hidden xl:flex")}>
        <span className={cn("whitespace-nowrap text-[15px] font-extrabold leading-tight tracking-[-0.01em]", sombre ? "text-white" : "text-encre")}>Campus numérique</span>
        {sousTitre && <span className={cn("font-mono text-[11px]", sombre ? "text-nuit-gris" : "text-texte-gris")}>Groupe 2IAE International</span>}
      </span>
    </Link>
  );
}

function useEnCours() {
  return useQuery<EnCours>({ queryKey: ["/api/live/en-cours"], refetchInterval: 60_000, staleTime: 20_000 });
}

function useCompteur() {
  return useQuery<CompteurNotifications>({ queryKey: ["/api/notifications/compteur"], refetchInterval: 120_000 });
}

/**
 * « Rejoindre le live ». compact : « Live » (téléphone). colonne : le point rouge et « Live » dessous, comme « Plus »,
 * quand la bascule de casquette prend aussi sa place dans l'en-tête d'un téléphone (360 px).
 */
function BoutonDirect({ compact, colonne }: { compact?: boolean; colonne?: boolean }) {
  const { data } = useEnCours();
  if (!data?.enDirect) return null;
  if (colonne) {
    return (
      <Link
        href={`/live/${data.enDirect.id}`}
        aria-label="Rejoindre le live"
        className="flex shrink-0 flex-col items-center rounded-xl px-1.5 py-1 text-direct no-underline hover:bg-creme hover:text-direct"
      >
        <span className="grid h-[22px] w-[22px] place-items-center rounded-full bg-encre">
          <span className="point-direct" />
        </span>
        <span className="text-[11px] font-bold leading-tight">Live</span>
      </Link>
    );
  }
  return (
    <Link
      href={`/live/${data.enDirect.id}`}
      className={cn(
        "flex items-center gap-2 rounded-full bg-encre font-bold text-white no-underline transition-colors hover:bg-orange hover:text-encre",
        compact ? "px-3 py-2 text-[13px]" : "px-[18px] py-2.5 text-sm",
      )}
    >
      <span className="point-direct" />
      {compact ? "Live" : "Rejoindre le live"}
    </Link>
  );
}

function Cloche() {
  const [ouvert, setOuvert] = useState(false);
  const { data } = useCompteur();
  const n = data?.nonLues ?? 0;
  return (
    <>
      <button
        onClick={() => setOuvert(true)}
        className="relative rounded-full p-2.5 text-texte-doux hover:bg-creme hover:text-encre"
        aria-label={n ? `Notifications : ${n} non lue${n > 1 ? "s" : ""}` : "Notifications"}
      >
        <Bell className="h-[22px] w-[22px]" />
        {n > 0 && (
          <span className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-direct px-1 font-mono text-[10px] font-bold text-white">
            {n > 99 ? "99+" : n}
          </span>
        )}
      </button>
      <PanneauNotifications ouvert={ouvert} onFermer={() => setOuvert(false)} />
    </>
  );
}

/**
 * Double casquette : la bascule reste visible dans l'en-tête (« ⇄ Direction »), libellé compris sur téléphone (13 octobre
 * 2026 : l'icône seule ne disait pas où elle menait). Libellé court du rôle ; le campus de la vie scolaire reste dans
 * l'infobulle et le nom annoncé. Elle mène à l'accueil de l'autre casquette, sauf sur une page de l'autre casquette
 * (« Cette page est dans votre espace Direction », resterSurPage) : comme le bouton de la page, elle rouvre cette page.
 */
function BoutonCasquette({ resterSurPage }: { resterSurPage: boolean }) {
  const moi = useMoiConnecte();
  const [envoi, setEnvoi] = useState(false);
  if (!moi.casquette) return null;
  return (
    <button
      type="button"
      disabled={envoi}
      onClick={() => {
        setEnvoi(true);
        basculerCasquette(resterSurPage ? window.location.pathname + window.location.search + window.location.hash : undefined).catch((e) => {
          setEnvoi(false);
          toast((e as Error).message, "erreur");
        });
      }}
      // Téléphone : l'icône et le libellé dessous, comme « Plus » à côté (la place manque pour une pastille) ; ordinateur : pastille.
      className="flex shrink-0 flex-col items-center whitespace-nowrap rounded-xl bg-orange-pale px-1.5 py-1 text-encre hover:bg-orange-clair disabled:opacity-60 sm:flex-row sm:gap-1.5 sm:rounded-full sm:border sm:border-ligne sm:bg-transparent sm:px-3.5 sm:py-2 sm:hover:border-orange sm:hover:bg-orange-pale"
      title={`Passer en ${moi.casquette.libelle}`}
      aria-label={`Passer en ${moi.casquette.libelle}`}
    >
      <Repeat className="h-[22px] w-[22px] shrink-0 text-orange-fonce sm:h-4 sm:w-4" />
      <span className="text-[11px] font-bold leading-tight sm:text-[13px]">{LIBELLES_ROLES[moi.casquette.role]}</span>
    </button>
  );
}

/** Lien WhatsApp vers la vie scolaire du site, message pré-rempli (nom, matricule, page). */
export function lienAide(moi: { prenom: string; nom: string; matricule: string | null; site: { whatsappVieScolaire: string | null } | null }) {
  const numero = moi.site?.whatsappVieScolaire?.replace(/\D/g, "");
  const texte = `Bonjour, je suis ${moi.prenom} ${moi.nom}${moi.matricule ? ` (matricule ${moi.matricule})` : ""}. J'ai besoin d'aide sur le campus numérique, page : ${window.location.pathname}`;
  return numero ? `https://wa.me/${numero}?text=${encodeURIComponent(texte)}` : null;
}

/** Téléphone : les pages hors de la barre du bas (le libellé annoncé dit lesquelles, pour chaque rôle). */
function MenuPlusTelephone({ elements, chemin }: { elements: ElementNav[]; chemin: string }) {
  const [, naviguer] = useLocation();
  if (!elements.length) return null;
  const actif = elements.some((el) => estActif(el, chemin));
  const apercu = elements
    .slice(0, 3)
    .map((el) => el.libelle.toLowerCase())
    .join(", ");
  return (
    <Menu
      align="end"
      declencheur={
        <button
          className={cn(
            "flex flex-col items-center rounded-xl px-2 py-1 text-texte-doux hover:bg-creme hover:text-encre",
            actif && "text-orange-fonce",
          )}
          aria-label={`Plus : ${apercu}${elements.length > 3 ? "…" : ""}`}
        >
          <LayoutGrid className="h-[22px] w-[22px]" />
          <span className="text-[11px] font-semibold leading-tight">Plus</span>
        </button>
      }
    >
      {elements.map((el) => {
        const Icone = el.icone;
        return (
          <ElementMenu key={el.href} icone={<Icone className="h-4 w-4" />} onSelect={() => naviguer(el.href)}>
            <span className={cn(estActif(el, chemin) && "text-orange-fonce")}>{el.libelle}</span>
          </ElementMenu>
        );
      })}
    </Menu>
  );
}

function MenuProfil() {
  const moi = useMoiConnecte();
  const [, naviguer] = useLocation();
  const txManuels = useTextes(textesManuels);
  const txAides = useTextes(textesAides);
  const [besoinOuvert, setBesoinOuvert] = useState(false);
  // Chargé du campus : ni profil, ni visite, ni manuel de l'équipe (son espace tient en gros carrés) ; se déconnecter.
  const campus = estProfilCampus(moi);
  const manuels = campus ? [] : manuelsDuRole(moi.role, estProfilRegie(moi));
  return (
    <>
    <Menu
      declencheur={
        <button className="rounded-full ring-offset-2 hover:ring-2 hover:ring-orange" aria-label="Mon compte">
          <Avatar prenom={moi.prenom} nom={moi.nom} photo={moi.photoUrl} taille={38} />
        </button>
      }
    >
      <div className="px-3 pb-2 pt-2">
        <div className="font-extrabold">{nomComplet(moi)}</div>
        <div className="font-mono text-xs text-texte-gris">
          {/* Vie scolaire : son profil (Scolarité, Secrétariat, Chargé de cours…), pas le nom générique du rôle. */}
          {moi.role === "vie_scolaire" ? libelleProfil(moi) : LIBELLES_ROLES[moi.role]}
          {moi.site ? ` · ${moi.site.nomCourt}` : ""}
        </div>
      </div>
      <SeparateurMenu />
      {moi.casquette && (
        <>
          <ElementMenu icone={<Repeat className="h-4 w-4" />} onSelect={() => void basculerCasquette().catch((e) => toast((e as Error).message, "erreur"))}>
            Passer en {moi.casquette.libelle}
          </ElementMenu>
          <SeparateurMenu />
        </>
      )}
      {!campus && (
        <>
          <ElementMenu icone={<User className="h-4 w-4" />} onSelect={() => naviguer("/profil")}>
            Mon profil
          </ElementMenu>
          <ElementMenu icone={<Settings2 className="h-4 w-4" />} onSelect={() => naviguer("/profil#preferences")}>
            Préférences et données
          </ElementMenu>
          <ElementMenu icone={<HelpCircle className="h-4 w-4" />} onSelect={() => naviguer("/bienvenue?visite=1")}>
            Revoir la visite guidée
          </ElementMenu>
        </>
      )}
      {/* Le manuel illustré (PDF public) de chacun, dans un nouvel onglet ; les deux pour la vie scolaire et la direction. */}
      {manuels.map((m) => (
        <ElementMenu key={m.id} icone={<BookImage className="h-4 w-4" />} onSelect={() => window.open(m.pdf, "_blank", "noopener")}>
          {manuels.length > 1 ? txManuels(m.id === "etudiants" ? "menu.etudiants" : "menu.formateurs") : txManuels("menu.mien")}
        </ElementMenu>
      ))}
      {!campus && (
        <ElementMenu icone={<LifeBuoy className="h-4 w-4" />} onSelect={() => setBesoinOuvert(true)}>
          {txAides("besoin.menu")}
        </ElementMenu>
      )}
      {lienAide(moi) && (
        <ElementMenu icone={<MessageCircleQuestion className="h-4 w-4" />} onSelect={() => window.open(lienAide(moi)!, "_blank", "noopener")}>
          {txAides("menu.whatsapp")}
        </ElementMenu>
      )}
      <SeparateurMenu />
      <ElementMenu icone={<LogOut className="h-4 w-4" />} danger onSelect={() => void seDeconnecter()}>
        Se déconnecter
      </ElementMenu>
    </Menu>
    {!campus && <FenetreBesoinAide ouverte={besoinOuvert} onFermer={() => setBesoinOuvert(false)} />}
    </>
  );
}

function BandeauHorsLigne() {
  const moi = useMoiConnecte();
  const [horsLigne, setHorsLigne] = useState(typeof navigator !== "undefined" && !navigator.onLine);
  useEffect(() => {
    const on = () => setHorsLigne(false);
    const off = () => setHorsLigne(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (!horsLigne) return null;
  return (
    <div className="flex items-center justify-center gap-2 bg-encre px-4 py-2 text-center text-[13px] font-semibold text-white">
      <WifiOff className="h-4 w-4 text-orange" />
      {moi.role === "etudiant"
        ? "Pas de réseau : tu consultes la dernière version enregistrée. Tout se remettra à jour au retour de la connexion."
        : "Pas de réseau : vous consultez la dernière version enregistrée. Tout se remettra à jour au retour de la connexion."}
    </div>
  );
}

/** « 2 envois en attente de réseau » et confirmation quand ils partent. */
function BandeauEnvois() {
  const elements = useFileEnvoi();
  useEffect(() => {
    const ok = (e: Event) => toast(`Envoyé automatiquement : ${(e as CustomEvent).detail.description}`);
    // Description coupée (« … ») ou déjà ponctuée : pas de point en plus (« maquis…. »).
    const ko = (e: Event) => {
      const { description, message } = (e as CustomEvent<{ description: string; message: string }>).detail;
      const d = String(description ?? "").trimEnd();
      toast(`Envoi refusé : ${d}${/[.…!?]$/.test(d) ? "" : "."} ${message}`, "erreur");
    };
    window.addEventListener("campus:envoi-reussi", ok);
    window.addEventListener("campus:envoi-refuse", ko);
    return () => {
      window.removeEventListener("campus:envoi-reussi", ok);
      window.removeEventListener("campus:envoi-refuse", ko);
    };
  }, []);
  if (!elements.length) return null;
  const enEchec = elements.filter((e) => e.echec);
  const enAttente = elements.filter((e) => !e.echec);
  return (
    <>
      {enAttente.length > 0 && (
        <div className="flex items-center justify-center gap-2 bg-orange px-4 py-2 text-center text-[13px] font-bold text-encre">
          <CloudUpload className="h-4 w-4 shrink-0" />
          {enAttente.length === 1 ? `1 envoi en attente de réseau : ${enAttente[0].description}` : `${enAttente.length} envois en attente de réseau`}. Ils partiront tout seuls.
        </div>
      )}
      {enEchec.map((e) => (
        <div key={e.cle} className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-danger-clair px-4 py-2 text-center text-[13px] font-semibold text-danger">
          <span>Envoi bloqué : {e.description}.</span>
          <button onClick={() => void relancerEnvoi(e.cle)} className="rounded-lg bg-white px-2.5 py-1 font-bold hover:bg-danger hover:text-white">
            Réessayer
          </button>
          <button
            onClick={() => {
              if (window.confirm(`Abandonner l'envoi « ${e.description} » ? Il sera supprimé de ce téléphone.`)) void abandonnerEnvoi(e.cle);
            }}
            className="underline underline-offset-2"
          >
            Abandonner
          </button>
        </div>
      ))}
    </>
  );
}

/** Rafraîchit les compteurs quand une notification ou un message arrive. */
function EcouteGlobale() {
  useTousEvenements((e) => {
    if (e.type === "notification") void rafraichir("/api/notifications");
    if (e.type === "message") void rafraichir("/api/notifications/compteur");
    // Démarrage ou fin d'un live : l'événement porte mon état « en cours » ; à défaut,
    // on relit, chacun après un délai aléatoire (pas tous au même instant).
    if (e.type === "live") {
      if (e.data?.enCours) queryClient.setQueryData<EnCours>(["/api/live/en-cours"], e.data.enCours);
      else setTimeout(() => void rafraichir("/api/live/en-cours"), Math.random() * 5000);
    }
  });
  return null;
}

/**
 * Entrées visibles dans l'en-tête (le reste va dans « Plus ») : l'équipe et le formateur ont des libellés plus longs ;
 * une de moins pendant un direct (« Rejoindre le live »). La bascule de casquette en retire une de plus, mais
 * seulement entre 1024 et 1279 px (ENTREES_XL_SEULEMENT) : dès 1280 px, tout tient comme avant.
 */
const navVisibles = (role: string, enDirect: boolean) => (role === "admin" || role === "vie_scolaire" || role === "formateur" ? 6 : 7) - (enDirect ? 1 : 0);
/** Avec la bascule de casquette : entrées de la barre de l'ordinateur visibles seulement dès 1280 px (dans « Plus » avant). */
const ENTREES_XL_SEULEMENT = 1;

/** « Ma classe » du formateur s'ouvre directement sur la classe à 45 minutes du début, comme le bouton de l'accueil. */
const AVANT_CLASSE_MS = 45 * 60_000;

/**
 * Adresse d'une entrée : l'onglet central (le direct) mène à la classe en direct ; pour le formateur, aussi à sa
 * prochaine classe dès 45 minutes avant le début (sinon à la page de l'onglet).
 */
function lienEntree(el: ElementNav, role: string, enCours: EnCours | undefined): string {
  if (!el.central) return el.href;
  if (enCours?.enDirect) return `/live/${enCours.enDirect.id}`;
  const p = enCours?.prochaine;
  if (role === "formateur" && p && new Date(p.debut).getTime() - AVANT_CLASSE_MS <= maintenantServeur()) return `/live/${p.id}`;
  return el.href;
}

/**
 * autreCasquette : la page affichée est « Cette page est dans votre espace … » (App.tsx, PageAutreCasquette) ; la bascule
 * de l'en-tête rouvre alors cette page au lieu de l'accueil de l'autre casquette.
 */
export function Coquille({ children, pleinEcran = false, autreCasquette = false }: { children: ReactNode; pleinEcran?: boolean; autreCasquette?: boolean }) {
  const moi = useMoiConnecte();
  const [chemin, naviguer] = useLocation();
  const nav = navigationDe(moi);
  const { onglets, plus } = ongletsTelephone(nav);
  const { data: enCours } = useEnCours();
  // Toutes les entrées visibles dès 1280 px ; avec la bascule de casquette, la ou les dernières passent dans « Plus » en dessous.
  const NAV_XL = navVisibles(moi.role, Boolean(enCours?.enDirect));
  const NAV_VISIBLES = NAV_XL - (moi.casquette ? ENTREES_XL_SEULEMENT : 0);
  const { data: compteur } = useCompteur();
  // Chargé du campus : ni « Rejoindre le live » (son live passe par les carrés de son campus), ni cloche.
  const campus = estProfilCampus(moi);

  useEffect(() => {
    document.documentElement.classList.toggle("donnees-reduites", Boolean(moi.preferences?.donneesReduites));
  }, [moi.preferences?.donneesReduites]);

  return (
    <div className="min-h-dvh bg-white">
      <EcouteGlobale />
      <BandeauHorsLigne />
      {/* Sur téléphone : proposition d'installer l'application (jamais pendant un live). */}
      {!pleinEcran && <InstallationMobile />}
      <BandeauEnvois />
      <header className="sticky top-0 z-30 border-b border-ligne-douce bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1320px] items-center gap-4 px-4 py-2.5 sm:px-7 sm:py-3">
          <Marque sousTitre={false} compacte />
          <nav className="hidden flex-1 justify-center gap-1 lg:flex" aria-label="Navigation principale">
            {nav.slice(0, NAV_XL).map((el, i) => {
              const actif = estActif(el, chemin);
              return (
                <Link
                  key={el.href}
                  // Ordinateur : seul « Ma classe » du formateur change d'adresse (les autres ont « Rejoindre le live »).
                  href={moi.role === "formateur" ? lienEntree(el, moi.role, enCours) : el.href}
                  className={cn(
                    "whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold no-underline transition-colors",
                    actif ? "bg-encre text-white hover:text-white" : "text-texte-doux hover:bg-creme hover:text-encre",
                    i >= NAV_VISIBLES && "hidden xl:block",
                  )}
                  aria-current={actif ? "page" : undefined}
                >
                  {el.libelle}
                  {el.href === "/messages" && compteur?.messagesNonLus ? (
                    <span className="ml-1.5 rounded-full bg-orange px-1.5 font-mono text-[11px] text-encre">{compteur.messagesNonLus}</span>
                  ) : null}
                </Link>
              );
            })}
            {nav.length > NAV_VISIBLES && (
              <Menu
                align="end"
                declencheur={
                  <button
                    className={cn(
                      "flex items-center gap-1 whitespace-nowrap rounded-full px-3.5 py-2 text-sm font-semibold transition-colors",
                      // Seulement les entrées retirées pour la bascule : « Plus » disparaît dès 1280 px, où elles sont visibles.
                      nav.length <= NAV_XL && "xl:hidden",
                      nav.slice(NAV_XL).some((el) => estActif(el, chemin))
                        ? "bg-encre text-white"
                        : nav.slice(NAV_VISIBLES, NAV_XL).some((el) => estActif(el, chemin))
                          ? "bg-encre text-white xl:bg-transparent xl:text-texte-doux xl:hover:bg-creme xl:hover:text-encre"
                          : "text-texte-doux hover:bg-creme hover:text-encre",
                    )}
                  >
                    Plus <ChevronDown className="h-4 w-4" />
                  </button>
                }
              >
                {nav.slice(NAV_VISIBLES).map((el, i) => {
                  const Icone = el.icone;
                  return (
                    <ElementMenu
                      key={el.href}
                      icone={<Icone className="h-4 w-4" />}
                      onSelect={() => naviguer(el.href)}
                      className={NAV_VISIBLES + i < NAV_XL ? "xl:hidden" : undefined}
                    >
                      <span className={cn(estActif(el, chemin) && "text-orange-fonce")}>{el.libelle}</span>
                    </ElementMenu>
                  );
                })}
              </Menu>
            )}
          </nav>
          {/* Double casquette sur téléphone : la bascule garde son libellé ; pour tenir en 360 px avec « Live », les boutons se
              serrent, « Live » passe en colonne, et il quitte l'en-tête quand la barre du bas l'a déjà (onglet central « En direct »). */}
          <div className={cn("ml-auto flex items-center gap-1.5 sm:gap-2 lg:ml-0", moi.casquette && "max-[399px]:gap-1")}>
            <div className="hidden sm:block">
              {!campus && <BoutonDirect />}
            </div>
            {!campus && !(moi.casquette && onglets.some((el) => el.central)) && (
              <div className="sm:hidden">
                <BoutonDirect compact colonne={Boolean(moi.casquette)} />
              </div>
            )}
            <BoutonCasquette resterSurPage={autreCasquette} />
            <div className="lg:hidden">
              <MenuPlusTelephone elements={plus} chemin={chemin} />
            </div>
            {!campus && <Cloche />}
            <MenuProfil />
          </div>
        </div>
      </header>

      <main className={cn(!pleinEcran && "pb-28 lg:pb-16")}>{children}</main>

      {/* Barre d'onglets du téléphone (masquée en plein écran : salle live) */}
      {!pleinEcran && onglets.length > 0 && (
        <nav className="bas-sur fixed inset-x-0 bottom-0 z-30 border-t border-ligne-douce bg-white/95 backdrop-blur-md lg:hidden" aria-label="Navigation">
          <div className="mx-auto flex max-w-lg items-end justify-around px-2 pt-1.5">
            {onglets.map((el) => {
              const actif = estActif(el, chemin);
              const Icone = el.icone;
              const direct = el.central && enCours?.enDirect;
              // Classe ouverte avant l'heure (le campus teste le son tôt le matin) : « Salle ouverte », pas « En direct ».
              const ouverteTot =
                direct && enCours?.enDirect
                  ? classeOuverteEnAvance({ statut: enCours.enDirect.statut, debut: enCours.enDirect.debut, demarreeLe: enCours.enDirect.demarreeLe ?? null, debutCours: enCours.enDirect.debutCours ?? null }, maintenantServeur())
                  : false;
              if (el.central) {
                return (
                  <Link key={el.href} href={lienEntree(el, moi.role, enCours)} className="-mt-5 flex flex-col items-center gap-1 no-underline" aria-current={actif ? "page" : undefined}>
                    <span
                      className={cn(
                        "grid h-14 w-14 place-items-center rounded-full shadow-carte ring-4 ring-white",
                        direct ? "bg-direct text-white" : actif ? "bg-orange text-encre" : "bg-encre text-white",
                      )}
                    >
                      <Icone className="h-6 w-6" />
                    </span>
                    <span className={cn("whitespace-nowrap pb-2 text-[11px] font-bold", direct ? "text-direct" : actif ? "text-orange-fonce" : "text-texte-gris")}>
                      {direct ? (ouverteTot ? "Salle ouverte" : "En direct") : el.libelle}
                    </span>
                  </Link>
                );
              }
              const badge = el.href === "/messages" ? compteur?.messagesNonLus : 0;
              return (
                <Link
                  key={el.href}
                  href={el.href}
                  className={cn("relative flex min-w-[60px] flex-col items-center gap-1 px-2 pb-2 pt-1 no-underline", actif ? "text-orange-fonce" : "text-texte-gris")}
                  aria-current={actif ? "page" : undefined}
                >
                  <Icone className="h-[22px] w-[22px]" strokeWidth={actif ? 2.4 : 1.8} />
                  <span className="text-center text-[11px] font-bold leading-tight">{el.libelleCourt ?? el.libelle}</span>
                  {badge ? (
                    <span className="absolute right-2 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-orange px-1 font-mono text-[10px] font-bold text-encre">
                      {badge}
                    </span>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

/** En-tête de page standard : étiquette mono, grand titre, actions. */
export function EnTetePage({
  etiquette,
  titre,
  sousTitre,
  actions,
  className,
}: {
  etiquette?: ReactNode;
  titre: ReactNode;
  sousTitre?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-5", className)}>
      <div className="flex min-w-0 flex-col gap-1.5">
        {etiquette && <span className="font-mono text-xs text-texte-gris">{etiquette}</span>}
        <h1 className="titre-page">{titre}</h1>
        {sousTitre && <p className="max-w-2xl text-base text-texte-pale">{sousTitre}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Conteneur standard des pages connectées. */
export function Page({ children, className, large }: { children: ReactNode; className?: string; large?: boolean }) {
  return <div className={cn("mx-auto flex w-full flex-col gap-6 px-4 pb-10 pt-6 sm:px-7 sm:pt-9", large ? "max-w-[1400px]" : "max-w-[1320px]", className)}>{children}</div>;
}
