import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createAcces } from "../acces.mjs";

async function start(mots, secret = "secret-test-long") {
  const gate = createAcces({ mots, secret });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://local");
    if (!(await gate(req, res, url))) { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise((r) => server.close(r)) };
}

const connexion = (base, app, mdp) =>
  fetch(`${base}/api/acces/${app}/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ mot_de_passe: mdp }).toString(),
  });

const cookieDe = (r) => (r.headers.get("set-cookie") || "").split(";")[0];

test("page de connexion affichée", async (t) => {
  const s = await start({ noel: "comtam" });
  t.after(s.close);
  const r = await fetch(`${s.base}/api/acces/noel/login`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /name="mot_de_passe"/);
});

test("mauvais mot de passe : pas de cookie, retour au formulaire avec erreur", async (t) => {
  const s = await start({ noel: "comtam" });
  t.after(s.close);
  const r = await connexion(s.base, "noel", "faux");
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/api/acces/noel/login?erreur=1");
  assert.equal(r.headers.get("set-cookie"), null);
  const check = await fetch(`${s.base}/api/acces/noel/check`);
  assert.equal(check.status, 401);
});

test("bon mot de passe : cookie signé, check accepté, redirection vers le jeu", async (t) => {
  const s = await start({ noel: "comtam" });
  t.after(s.close);
  const r = await connexion(s.base, "noel", "comtam");
  assert.equal(r.status, 303);
  assert.equal(r.headers.get("location"), "/noel-vietnam/");
  const set = r.headers.get("set-cookie");
  assert.match(set, /HttpOnly/);
  assert.match(set, /SameSite=Lax/);
  const check = await fetch(`${s.base}/api/acces/noel/check`, { headers: { Cookie: cookieDe(r) } });
  assert.equal(check.status, 204);
});

test("cookie falsifié ou d'un autre jeu refusé", async (t) => {
  const s = await start({ noel: "comtam", witchrok: "bunrok" });
  t.after(s.close);
  const r = await connexion(s.base, "noel", "comtam");
  const bon = cookieDe(r); // acces_noel=exp.sig
  const falsifie = bon.slice(0, -1) + (bon.endsWith("0") ? "1" : "0");
  assert.equal((await fetch(`${s.base}/api/acces/noel/check`, { headers: { Cookie: falsifie } })).status, 401);
  // le cookie de noel ne donne pas accès à witchrok
  const enCroix = bon.replace("acces_noel=", "acces_witchrok=");
  assert.equal((await fetch(`${s.base}/api/acces/witchrok/check`, { headers: { Cookie: enCroix } })).status, 401);
});

test("cookie expiré refusé", async (t) => {
  let t0 = 1_700_000_000_000;
  const gate = createAcces({ mots: { noel: "comtam" }, secret: "secret-test-long", now: () => t0 });
  const server = createServer(async (req, res) => { if (!(await gate(req, res, new URL(req.url, "http://l")))) res.end(); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => server.close(r)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const r = await connexion(base, "noel", "comtam");
  const cookie = cookieDe(r);
  t0 += 8 * 24 * 3600 * 1000; // huit jours plus tard
  assert.equal((await fetch(`${base}/api/acces/noel/check`, { headers: { Cookie: cookie } })).status, 401);
});

test("jeu sans mot de passe configuré : fermé, message d'indisponibilité", async (t) => {
  const s = await start({ noel: "" });
  t.after(s.close);
  const page = await (await fetch(`${s.base}/api/acces/noel/login`)).text();
  assert.match(page, /indisponible/);
  assert.equal((await connexion(s.base, "noel", "")).headers.get("set-cookie"), null);
});

test("blocage après trop d'échecs", async (t) => {
  const s = await start({ noel: "comtam" });
  t.after(s.close);
  for (let i = 0; i < 10; i++) await connexion(s.base, "noel", "faux");
  const r = await connexion(s.base, "noel", "comtam");
  assert.equal(r.headers.get("set-cookie"), null, "même le bon mot de passe est refusé après 10 échecs");
});

test("déconnexion efface le cookie ; application inconnue ignorée", async (t) => {
  const s = await start({ noel: "comtam" });
  t.after(s.close);
  const out = await fetch(`${s.base}/api/acces/noel/logout`, { redirect: "manual" });
  assert.match(out.headers.get("set-cookie"), /Max-Age=0/);
  assert.equal((await fetch(`${s.base}/api/acces/autre/login`)).status, 404);
});

test("cocotte : même mécanisme, mot de passe dédié", async (t) => {
  const s = await start({ noel: "comtam", cocotte: "ggcocotte" });
  t.after(s.close);
  assert.equal((await connexion(s.base, "cocotte", "comtam")).headers.get("set-cookie"), null);
  const r = await connexion(s.base, "cocotte", "ggcocotte");
  assert.equal(r.headers.get("location"), "/cocotte/");
  assert.equal((await fetch(`${s.base}/api/acces/cocotte/check`, { headers: { Cookie: cookieDe(r) } })).status, 204);
  assert.equal((await fetch(`${s.base}/api/acces/noel/check`, { headers: { Cookie: cookieDe(r) } })).status, 401);
});
