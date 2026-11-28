// Common : services communs aux jeux de zedtk.com (textes éditables, accès par mot de passe).
//
//   GET    /api/textes/:jeu              -> { clé: valeur }   (public : les jeux lisent leurs modifications)
//   GET    /api/etat/:jeu                -> { clé: { v, statut, par, quand } }   (public : pour l'éditeur)
//   PUT    /api/textes/:jeu/:clé         -> 200 (auth)       corps JSON { "v": "texte", "valide": bool }  (v peut être une liste ;
//                                                             v null seulement avec valide: true)
//   DELETE /api/textes/:jeu/:clé         -> 200 (auth)       retour à la valeur d'origine du build
//   GET    /api/auth                     -> 200 si le mot de passe est bon (auth)
//   /api/acces/<jeu>/(login|check|logout)  accès par mot de passe aux jeux protégés (voir acces.mjs)
//
// Auth : en-tête X-Common-Password (X-Atelier-Password accepté pendant la transition), comparé à COMMON_PASSWORD
// (ou ATELIER_PASSWORD si COMMON_PASSWORD est absent). Sans mot de passe, l'écriture est refusée.
// Les jeux sont des pages statiques : elles n'appellent que la lecture, et l'éditeur seul écrit.

import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";

const JEU_RE = /^[a-z0-9-]{1,40}$/;
const CLE_RE = /^[A-Za-z0-9_.\-]{1,200}$/;
const MAX_CORPS = 64 * 1024;
const MAX_ECHECS = 20;
const FENETRE_MS = 15 * 60 * 1000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const sha256 = (s) => createHash("sha256").update(s, "utf8").digest();

/** Valide une valeur de texte : une chaîne, ou une liste de chaînes (répliques). */
export function validerValeur(v) {
  if (typeof v === "string") {
    if (v.length > 600) throw new HttpError(400, "texte trop long (600 caractères au maximum)");
    return v;
  }
  if (Array.isArray(v) && v.length <= 300 && v.every((x) => typeof x === "string" && x.length <= 600)) return v;
  throw new HttpError(400, "valeur invalide : un texte ou une liste de textes");
}

function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

function lireCorps(req) {
  return new Promise((ok, ko) => {
    const morceaux = [];
    let taille = 0;
    req.on("data", (c) => {
      taille += c.length;
      if (taille > MAX_CORPS) {
        ko(new HttpError(413, "corps trop volumineux"));
        req.destroy();
        return;
      }
      morceaux.push(c);
    });
    req.on("end", () => ok(Buffer.concat(morceaux).toString("utf8")));
    req.on("error", ko);
  });
}

export function createApp({ store, password, acces = null, now = () => Date.now() }) {
  const attendu = password ? sha256(password) : null;
  const echecs = new Map();

  function verifier(req) {
    if (!attendu) throw new HttpError(503, "écriture désactivée : COMMON_PASSWORD non défini");
    const ip = req.socket.remoteAddress || "?";
    const f = echecs.get(ip);
    if (f && now() - f.depuis < FENETRE_MS && f.n >= MAX_ECHECS) throw new HttpError(429, "trop de tentatives");
    const donne = req.headers["x-common-password"] ?? req.headers["x-atelier-password"];
    const ok = typeof donne === "string" && timingSafeEqual(sha256(donne), attendu);
    if (!ok) {
      const cur = echecs.get(ip);
      if (!cur || now() - cur.depuis >= FENETRE_MS) echecs.set(ip, { n: 1, depuis: now() });
      else cur.n++;
      throw new HttpError(401, "mot de passe incorrect");
    }
    echecs.delete(ip);
    return "éditeur";
  }

  async function route(req, res, url) {
    if (url.pathname === "/api/auth" && req.method === "GET") {
      verifier(req);
      return json(res, 200, { ok: true });
    }
    const etat = url.pathname.match(/^\/api\/etat\/([^/]+)$/);
    if (etat && req.method === "GET") {
      const jeu = decodeURIComponent(etat[1]);
      if (!JEU_RE.test(jeu)) throw new HttpError(404, "jeu inconnu");
      return json(res, 200, await store.etat(jeu));
    }
    const m = url.pathname.match(/^\/api\/textes\/([^/]+)(?:\/([^/]+))?$/);
    if (!m) throw new HttpError(404, "introuvable");
    const jeu = decodeURIComponent(m[1]);
    const cle = m[2] === undefined ? undefined : decodeURIComponent(m[2]);
    if (!JEU_RE.test(jeu)) throw new HttpError(404, "jeu inconnu");
    if (cle !== undefined && !CLE_RE.test(cle)) throw new HttpError(400, "clé invalide");

    if (cle === undefined && req.method === "GET") {
      return json(res, 200, await store.all(jeu));
    }
    if (cle !== undefined && (req.method === "PUT" || req.method === "DELETE")) {
      const par = verifier(req);
      if (req.method === "DELETE") {
        await store.remove(jeu, cle);
        return json(res, 200, { ok: true });
      }
      let corps;
      try {
        corps = JSON.parse(await lireCorps(req));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        throw new HttpError(400, "JSON invalide");
      }
      const valide = corps && corps.valide === true;
      // v null n'est accepté que pour valider un texte sans modification (il garde le texte d'origine)
      if (corps && corps.v === null && !valide) throw new HttpError(400, "valeur nulle : valider le texte ou le supprimer");
      const v = corps && corps.v === null ? null : validerValeur(corps && corps.v);
      await store.set(jeu, cle, { v, statut: valide ? "valide" : "nouveau" }, par);
      return json(res, 200, { ok: true, k: cle, statut: valide ? "valide" : "nouveau" });
    }
    throw new HttpError(405, "méthode non permise");
  }

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      if (acces && url.pathname.startsWith("/api/acces/") && (await acces(req, res, url))) return;
      if (!url.pathname.startsWith("/api/")) throw new HttpError(404, "introuvable");
      await route(req, res, url);
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(e);
      if (res.headersSent) return res.end();
      json(res, status, { error: status === 500 ? "erreur serveur" : e.message });
    }
  });
}
