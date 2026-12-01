// MODE HORS LIGNE du campus numérique.
//
// Mode posé le 1er décembre 2026 à la demande du propriétaire.
// Pour remettre le campus en ligne : passer HORS_LIGNE à false, puis déployer
// avec `bash campus/scripts/deployer.sh` (jamais autrement).
//
// Tant que HORS_LIGNE vaut true :
//   - tout le campus répond 503 (page « hors ligne » pour les navigations, JSON pour le reste),
//     sauf GET /api/health (sonde Railway et script de déploiement) et GET /api/public/* (données
//     publiques lues par www.2iae.com) ;
//   - /sw.js est remplacé par un service worker de nettoyage : les applications déjà installées
//     (navigateur, application Android) oublient leur cache et arrivent sur la page hors ligne ;
//   - aucune tâche de fond ne démarre (rappels, e-mails, notifications, ouverture des classes...) ;
//   - les migrations de la base passent normalement (script séparé, lancé avant le serveur).
//
// C'est une constante du code et non une variable Railway : changer une variable redéploie le service.
import type { IncomingMessage, Server } from "http";
import type { Duplex } from "stream";
import type { Express, NextFunction, Request, Response } from "express";

export const HORS_LIGNE = true;

const MESSAGE = "Le campus numérique est momentanément indisponible.";

const PAGE = `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#FBF5EC">
<title>Campus numérique · hors ligne</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;min-height:100%}
body{min-height:100vh;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:32px 24px;background:#FBF5EC;color:#22180F;font-family:system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:center}
main{width:100%;max-width:460px}
svg{width:min(240px,62vw);height:auto;display:block;margin:0 auto 28px}
h1{margin:0 0 14px;font-size:clamp(28px,8vw,38px);line-height:1.1;font-weight:800;letter-spacing:-.01em}
p{margin:0 0 8px;font-size:18px;line-height:1.5}
p.fin{color:#E4793A;font-weight:700}
</style>
</head>
<body>
<main>
<svg viewBox="0 0 240 180" role="img" aria-label="Nuage barré : service hors ligne" xmlns="http://www.w3.org/2000/svg">
<path d="M64 140h112a38 38 0 0 0 5-75.7A56 56 0 0 0 73 52a44 44 0 0 0-9 88z" fill="#FFFFFF" stroke="#22180F" stroke-width="7" stroke-linejoin="round"/>
<path d="M62 24L186 158" stroke="#FBF5EC" stroke-width="22" stroke-linecap="round"/>
<path d="M62 24L186 158" stroke="#E4793A" stroke-width="9" stroke-linecap="round"/>
</svg>
<h1>Campus numérique hors ligne</h1>
<p>${MESSAGE}</p>
<p class="fin">Merci de votre patience.</p>
</main>
</body>
</html>
`;

/** Service worker de remplacement : il vide tout, se retire et recharge les fenêtres ouvertes. */
const SW_NETTOYAGE = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const noms = await caches.keys();
        await Promise.all(noms.map((n) => caches.delete(n)));
      } catch (e) {}
      try {
        await self.registration.unregister();
      } catch (e) {}
      try {
        const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        await Promise.all(fenetres.map((c) => c.navigate(c.url).catch(() => undefined)));
      } catch (e) {}
    })(),
  );
});
`;

/** Ce qui reste servi : la sonde de santé et les données publiques en lecture seule. */
function estAutorise(req: Request): boolean {
  const lecture = req.method === "GET" || req.method === "HEAD";
  if (lecture && req.path === "/api/health") return true;
  // L'appel CORS préalable (OPTIONS) du site vitrine sur les données publiques.
  if ((lecture || req.method === "OPTIONS") && req.path.startsWith("/api/public/")) return true;
  return false;
}

function intercepteur(req: Request, res: Response, next: NextFunction) {
  if (estAutorise(req)) return next();
  res.setHeader("Cache-Control", "no-store");
  if ((req.method === "GET" || req.method === "HEAD") && req.path === "/sw.js") {
    res.status(200).type("application/javascript").send(SW_NETTOYAGE);
    return;
  }
  res.setHeader("Retry-After", "3600");
  if (String(req.headers.accept || "").includes("text/html")) {
    res.status(503).type("html").send(PAGE);
  } else {
    res.status(503).json({ message: MESSAGE });
  }
}

/** À brancher en tout premier : avant fichiers statiques, sessions, routes et temps réel. */
export function brancherHorsLigne(app: Express, serveur: Server) {
  if (!HORS_LIGNE) return;
  console.log("⛔ MODE HORS LIGNE : tout est en 503 sauf /api/health et /api/public/* (server/hors-ligne.ts).");
  app.use(intercepteur);
  // Aucune montée en WebSocket (rechargement à chaud de Vite en développement).
  serveur.on("upgrade", (_req: IncomingMessage, socket: Duplex) => {
    socket.destroy();
  });
}
