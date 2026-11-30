// Common : services communs aux jeux de zedtk.com (textes éditables, accès par mot de passe).
//
//   GET    /api/textes/:jeu              -> { clé: valeur }   (public : les jeux lisent leurs modifications)
//   GET    /api/etat/:jeu                -> { clé: { v, statut, par, quand } }   (public : pour l'éditeur)
//   PUT    /api/textes/:jeu/:clé         -> 200 (auth)       corps JSON { "v": "texte", "valide": bool }  (v peut être une liste ;
//                                                             v null seulement avec valide: true)
//   DELETE /api/textes/:jeu/:clé         -> 200 (auth)       retour à la valeur d'origine du build
//   GET    /api/valides/:jeu             -> [empreinte, ...]   (public : les textes relus, voir client/logique.mjs)
//   PUT    /api/valides/:jeu             -> 200 (auth)       corps { "ajouter": [...], "retirer": [...] } (empreintes)
//   GET    /api/prix/:jeu                -> { id: prix }     (public : les jeux qui ont des objets lisent leurs prix modifiés)
//   PUT    /api/prix/:jeu/:id            -> 200 (auth)       corps { "v": nombre >= 0 }
//   DELETE /api/prix/:jeu/:id            -> 200 (auth)       retour au prix d'origine du build
//   GET    /api/auth                     -> 200 si le mot de passe est bon (auth)
//   /api/acces/<jeu>/(login|check|logout)  accès par mot de passe aux jeux protégés (voir acces.mjs)
//
// Auth : en-tête X-Common-Password (X-Atelier-Password accepté pendant la transition), comparé à COMMON_PASSWORD
// (ou ATELIER_PASSWORD si COMMON_PASSWORD est absent). Sans mot de passe, l'écriture est refusée.
// Les jeux sont des pages statiques : elles n'appellent que la lecture, et l'éditeur seul écrit.

import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import { hacher } from "./hash.mjs";

const JEU_RE = /^[a-z0-9-]{1,40}$/;
const CLE_RE = /^[A-Za-z0-9_.\-]{1,200}$/;
const MAX_CORPS = 1024 * 1024;   // les listes d'empreintes (validations par ligne) peuvent être longues
const MAX_EMPREINTES = 20000;
const EMPREINTE_RE = /^[a-z0-9]{1,24}$/;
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

/** Corps JSON d'une requête (erreur 400 si ce n'est pas du JSON). */
async function lireJson(req) {
  try {
    return JSON.parse(await lireCorps(req)) || {};
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, "JSON invalide");
  }
}

/** Liste d'empreintes reçue du client : tableau de codes alphanumériques, absent = vide. */
function listeEmpreintes(l) {
  if (l === undefined) return [];
  if (!Array.isArray(l) || l.length > MAX_EMPREINTES || !l.every((h) => typeof h === "string" && EMPREINTE_RE.test(h))) {
    throw new HttpError(400, "empreintes invalides");
  }
  return [...new Set(l)];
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
    const valides = url.pathname.match(/^\/api\/valides\/([^/]+)$/);
    if (valides) {
      const jeu = decodeURIComponent(valides[1]);
      if (!JEU_RE.test(jeu)) throw new HttpError(404, "jeu inconnu");
      if (req.method === "GET") return json(res, 200, await store.validesDe(jeu));
      if (req.method === "PUT") {
        const par = verifier(req);
        const corps = await lireJson(req);
        const ajouter = listeEmpreintes(corps.ajouter);
        const retirer = listeEmpreintes(corps.retirer);
        if (ajouter.length + retirer.length > MAX_EMPREINTES) throw new HttpError(400, "trop d'empreintes en une fois");
        await store.validesAjouter(jeu, ajouter, par);
        await store.validesRetirer(jeu, retirer);
        return json(res, 200, { ok: true, ajoutees: ajouter.length, retirees: retirer.length });
      }
      throw new HttpError(405, "méthode non permise");
    }
    const px = url.pathname.match(/^\/api\/prix\/([^/]+)(?:\/([^/]+))?$/);
    if (px) {
      const jeu = decodeURIComponent(px[1]);
      const id = px[2] === undefined ? undefined : decodeURIComponent(px[2]);
      if (!JEU_RE.test(jeu)) throw new HttpError(404, "jeu inconnu");
      if (id !== undefined && !CLE_RE.test(id)) throw new HttpError(400, "objet invalide");
      if (id === undefined && req.method === "GET") return json(res, 200, await store.prixDe(jeu));
      if (id !== undefined && (req.method === "PUT" || req.method === "DELETE")) {
        const par = verifier(req);
        if (req.method === "DELETE") {
          await store.prixRemove(jeu, id);
          return json(res, 200, { ok: true });
        }
        const corps = await lireJson(req);
        const v = corps && corps.v;
        if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e9) throw new HttpError(400, "prix invalide : un nombre entre 0 et 1 000 000 000");
        await store.prixSet(jeu, id, Math.round(v * 100) / 100, par);
        return json(res, 200, { ok: true, id });
      }
      throw new HttpError(405, "méthode non permise");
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
      const corps = await lireJson(req);
      const valide = corps && corps.valide === true;
      // v null n'est accepté que pour valider un texte sans modification (il garde le texte d'origine)
      if (corps && corps.v === null && !valide) throw new HttpError(400, "valeur nulle : valider le texte ou le supprimer");
      const v = corps && corps.v === null ? null : validerValeur(corps && corps.v);
      await store.set(jeu, cle, { v, statut: valide ? "valide" : "nouveau" }, par);
      if (valide && v !== null) await store.validesAjouter(jeu, [].concat(v).map(hacher), par);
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
