// Accès par mot de passe aux jeux protégés de zedtk.com (formulaire, cookie signé).
//
// Flux :
//   1. nginx demande à /api/acces/<jeu>/check si le cookie est valide (sous-requête interne).
//   2. Sinon, nginx envoie le visiteur sur /atelier/api/acces/<jeu>/login (formulaire).
//   3. Le mot de passe bon pose un cookie signé (HMAC, valable 7 jours), puis redirige vers le jeu.
//
// Variables d'environnement (voir server/main.mjs) :
//   ACCES_NOEL_PASSWORD, ACCES_WITCHROK_PASSWORD, ACCES_COCOTTE_PASSWORD   mots de passe des jeux
//   ACCES_SECRET                                                          clé de signature des cookies

import { createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const JEUX_PROTEGES = {
  noel: { titre: "Un Noël au Vietnam", chemin: "/noel-vietnam/" },
  witchrok: { titre: "Witch'rok", chemin: "/witchrok/" },
  cocotte: { titre: "La cocotte à Gégé", chemin: "/cocotte/" },
};

const DUREE_S = 7 * 24 * 3600;
const MAX_ECHECS = 10; // par adresse et par fenêtre
const FENETRE_MS = 15 * 60 * 1000;

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest();
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function signer(secret, app, exp) {
  return createHmac("sha256", secret).update(`${app}.${exp}`).digest("hex");
}

function lireCookie(req, nom) {
  const brut = req.headers.cookie || "";
  for (const morceau of brut.split(";")) {
    const i = morceau.indexOf("=");
    if (i > 0 && morceau.slice(0, i).trim() === nom) return morceau.slice(i + 1).trim();
  }
  return null;
}

function lireCorps(req, limite = 4096) {
  return new Promise((ok, ko) => {
    const morceaux = [];
    let taille = 0;
    req.on("data", (c) => {
      taille += c.length;
      if (taille > limite) {
        ko(new Error("corps trop long"));
        req.destroy();
        return;
      }
      morceaux.push(c);
    });
    req.on("end", () => ok(Buffer.concat(morceaux).toString("utf8")));
    req.on("error", ko);
  });
}

function page(app, erreur, indisponible) {
  const info = JEUX_PROTEGES[app];
  const message = indisponible
    ? "Accès momentanément indisponible."
    : erreur
      ? "Mot de passe incorrect."
      : "";
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>${esc(info.titre)}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0e0c12;color:#f3ece1;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
  form{width:min(320px,88vw);display:grid;gap:12px;padding:28px;background:#17141d;border:1px solid #2a2433;border-radius:14px;text-align:center}
  h1{font-size:1.2rem;margin:0 0 4px;color:#f5b841}
  p{margin:0;color:#a79cad;font-size:.92rem}
  input{font:inherit;padding:10px 12px;border-radius:8px;border:1px solid #2a2433;background:#0e0c12;color:#f3ece1;text-align:center}
  button{font:inherit;font-weight:600;padding:10px;border:0;border-radius:8px;background:#f5b841;color:#1a1410;cursor:pointer}
  .erreur{color:#ff9a8a;min-height:1.4em;font-size:.92rem;margin:0}
</style></head>
<body>
<form method="post" action="">
  <h1>${esc(info.titre)}</h1>
  <p>Entrez le mot de passe de la famille.</p>
  <input type="password" name="mot_de_passe" autocomplete="current-password" required autofocus aria-label="Mot de passe">
  <button type="submit">Entrer</button>
  <p class="erreur" role="alert">${esc(message)}</p>
</form>
</body></html>`;
}

/**
 * @param {object} options
 * @param {Record<string, string|undefined>} options.mots  mot de passe par jeu (absent = jeu fermé)
 * @param {string} options.secret  clé de signature des cookies
 * @param {() => number} [options.now]
 */
export function createAcces({ mots, secret, now = () => Date.now() }) {
  const echecs = new Map();
  const hachesMots = Object.fromEntries(
    Object.entries(mots || {}).filter(([, v]) => v).map(([k, v]) => [k, sha256(v)]),
  );
  const cle = secret || randomBytes(32).toString("hex"); // sans secret fixe, les cookies expirent au redémarrage

  function cookieValide(req, app) {
    const val = lireCookie(req, `acces_${app}`);
    if (!val) return false;
    const [exp, sig] = val.split(".");
    const e = Number(exp);
    if (!Number.isFinite(e) || e * 1000 < now() || !sig) return false;
    const attendu = signer(cle, app, exp);
    return sig.length === attendu.length && timingSafeEqual(Buffer.from(sig), Buffer.from(attendu));
  }

  function poseCookie(app) {
    const exp = Math.floor(now() / 1000) + DUREE_S;
    return `acces_${app}=${exp}.${signer(cle, app, exp)}; Path=/; Max-Age=${DUREE_S}; HttpOnly; Secure; SameSite=Lax`;
  }

  /** Renvoie true si la requête a été traitée. */
  return async function handle(req, res, url) {
    const m = url.pathname.match(/^\/api\/acces\/([a-z]+)\/(login|check|logout)$/);
    if (!m) return false;
    const [, app, action] = m;
    if (!JEUX_PROTEGES[app]) return false;
    const ouvert = Boolean(hachesMots[app]);

    if (action === "check" && req.method === "GET") {
      res.writeHead(ouvert && cookieValide(req, app) ? 204 : 401, { "Cache-Control": "no-store" });
      res.end();
      return true;
    }

    if (action === "logout" && req.method === "GET") {
      res.writeHead(303, {
        Location: `/api/acces/${app}/login`,
        "Set-Cookie": `acces_${app}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
      });
      res.end();
      return true;
    }

    if (action === "login" && req.method === "GET") {
      const erreur = url.searchParams.get("erreur") === "1";
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(page(app, erreur, !ouvert));
      return true;
    }

    if (action === "login" && req.method === "POST") {
      const ip = req.socket.remoteAddress || "?";
      const f = echecs.get(ip);
      const bloque = f && now() - f.depuis < FENETRE_MS && f.n >= MAX_ECHECS;
      let ok = false;
      if (ouvert && !bloque) {
        const corps = new URLSearchParams(await lireCorps(req).catch(() => ""));
        const saisi = corps.get("mot_de_passe") || "";
        ok = timingSafeEqual(sha256(saisi), hachesMots[app]);
      }
      if (!ok) {
        const cur = echecs.get(ip);
        if (!cur || now() - cur.depuis >= FENETRE_MS) echecs.set(ip, { n: 1, depuis: now() });
        else cur.n++;
        res.writeHead(303, { Location: `/api/acces/${app}/login?erreur=1` });
        res.end();
        return true;
      }
      echecs.delete(ip);
      res.writeHead(303, { Location: JEUX_PROTEGES[app].chemin, "Set-Cookie": poseCookie(app) });
      res.end();
      return true;
    }

    res.writeHead(405);
    res.end();
    return true;
  };
}
