import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp, validerValeur } from "../index.mjs";
import { MemoryStore } from "../store.mjs";

const MDP = "mdp-de-test";

async function start(password = MDP) {
  const store = new MemoryStore();
  const server = createApp({ store, password });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, store, close: () => new Promise((r) => server.close(r)) };
}

const put = (base, chemin, corps, mdp = MDP) =>
  fetch(`${base}${chemin}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Common-Password": mdp },
    body: JSON.stringify(corps),
  });

test("lecture vide, puis écriture et relecture", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), {});
  assert.equal((await put(s.base, "/api/textes/day-life/chambre.reveil", { v: "Bonjour." })).status, 200);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), { "chambre.reveil": "Bonjour." });
});

test("liste de répliques acceptée", async (t) => {
  const s = await start();
  t.after(s.close);
  const r = await put(s.base, "/api/textes/cocotte/gege.intro", { v: ["Salut.", "Ça va ?"] });
  assert.equal(r.status, 200);
  assert.deepEqual((await (await fetch(`${s.base}/api/textes/cocotte`)).json())["gege.intro"], ["Salut.", "Ça va ?"]);
});

test("écriture refusée sans le bon mot de passe", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await put(s.base, "/api/textes/day-life/a", { v: "x" }, "faux")).status, 401);
  assert.equal((await fetch(`${s.base}/api/textes/day-life/a`, { method: "DELETE" })).status, 401);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), {});
});

test("sans COMMON_PASSWORD, l'écriture est désactivée (503)", async (t) => {
  const s = await start("");
  t.after(s.close);
  assert.equal((await put(s.base, "/api/textes/day-life/a", { v: "x" })).status, 503);
});

test("suppression : retour à la valeur d'origine", async (t) => {
  const s = await start();
  t.after(s.close);
  await put(s.base, "/api/textes/day-life/a", { v: "modifié" });
  const r = await fetch(`${s.base}/api/textes/day-life/a`, { method: "DELETE", headers: { "X-Common-Password": MDP } });
  assert.equal(r.status, 200);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), {});
});

test("jeu ou clé mal formés refusés", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/api/textes/..%2Fsecret`)).status, 404);
  assert.equal((await put(s.base, "/api/textes/day-life/a%20b", { v: "x" })).status, 400);
  assert.equal((await put(s.base, "/api/textes/Day_Life/a", { v: "x" })).status, 404);
});

test("valeurs trop longues ou mal typées refusées", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await put(s.base, "/api/textes/day-life/a", { v: "x".repeat(601) })).status, 400);
  assert.equal((await put(s.base, "/api/textes/day-life/a", { v: 42 })).status, 400);
  assert.equal((await put(s.base, "/api/textes/day-life/a", {})).status, 400);
  assert.equal((await put(s.base, "/api/textes/day-life/a", { v: ["ok", 3] })).status, 400);
});

test("mot de passe vérifié par /api/auth", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await fetch(`${s.base}/api/auth`, { headers: { "X-Common-Password": MDP } })).status, 200);
  assert.equal((await fetch(`${s.base}/api/auth`, { headers: { "X-Common-Password": "x" } })).status, 401);
});

test("validerValeur : cas de base", () => {
  assert.equal(validerValeur("ok"), "ok");
  assert.deepEqual(validerValeur(["a"]), ["a"]);
  assert.throws(() => validerValeur(null));
});

test("statuts : nouveau par défaut, validation sans modification, publication seulement des modifs", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await put(s.base, "/api/textes/day-life/chambre.porte", { v: "Ouverte." })).status, 200);
  assert.equal((await put(s.base, "/api/textes/day-life/chambre.lit", { v: null, valide: true })).status, 200);
  assert.equal((await put(s.base, "/api/textes/day-life/chambre.table", { v: null })).status, 400);
  const etat = await (await fetch(`${s.base}/api/etat/day-life`)).json();
  assert.equal(etat["chambre.porte"].statut, "nouveau");
  assert.equal(etat["chambre.lit"].statut, "valide");
  assert.equal(etat["chambre.lit"].v, null);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), { "chambre.porte": "Ouverte." });
});

test("valider une modification la marque validée ; supprimer revient au texte d'origine et à « nouveau »", async (t) => {
  const s = await start();
  t.after(s.close);
  await put(s.base, "/api/textes/day-life/chambre.porte", { v: "Ouverte." });
  await put(s.base, "/api/textes/day-life/chambre.porte", { v: "Ouverte !", valide: true });
  let etat = await (await fetch(`${s.base}/api/etat/day-life`)).json();
  assert.equal(etat["chambre.porte"].statut, "valide");
  assert.equal(etat["chambre.porte"].v, "Ouverte !");
  assert.equal((await fetch(`${s.base}/api/textes/day-life/chambre.porte`, { method: "DELETE", headers: { "X-Common-Password": MDP } })).status, 200);
  etat = await (await fetch(`${s.base}/api/etat/day-life`)).json();
  assert.equal(etat["chambre.porte"], undefined);
  assert.deepEqual(await (await fetch(`${s.base}/api/textes/day-life`)).json(), {});
});
