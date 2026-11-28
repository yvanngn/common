import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../index.mjs";
import { MemoryStore } from "../store.mjs";
import { hacher } from "../hash.mjs";

const MDP = "mdp-de-test";

async function start() {
  const store = new MemoryStore();
  const server = createApp({ store, password: MDP });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, store, close: () => new Promise((r) => server.close(r)) };
}

const envoyer = (base, methode, chemin, corps, mdp = MDP) =>
  fetch(`${base}${chemin}`, {
    method: methode,
    headers: { "Content-Type": "application/json", "X-Common-Password": mdp },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });

test("les empreintes validées sont publiques et s'ajoutent en bloc", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.deepEqual(await (await fetch(`${s.base}/api/valides/farmwest`)).json(), []);
  const h = [hacher("Bonjour."), hacher("Salut.")];
  assert.equal((await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: h })).status, 200);
  const lues = await (await fetch(`${s.base}/api/valides/farmwest`)).json();
  assert.deepEqual(lues.sort(), [...h].sort());
});

test("retirer une empreinte la rend de nouveau à valider", async (t) => {
  const s = await start();
  t.after(s.close);
  const h = hacher("Bonjour.");
  await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: [h] });
  await envoyer(s.base, "PUT", "/api/valides/farmwest", { retirer: [h] });
  assert.deepEqual(await (await fetch(`${s.base}/api/valides/farmwest`)).json(), []);
});

test("écriture des validations refusée sans mot de passe", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: ["abc"] }, "mauvais")).status, 401);
  assert.deepEqual(await (await fetch(`${s.base}/api/valides/farmwest`)).json(), []);
});

test("empreintes mal formées refusées", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.equal((await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: ["<script>"] })).status, 400);
  assert.equal((await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: "abc" })).status, 400);
});

test("valider un texte par PUT le valide aussi par empreinte", async (t) => {
  const s = await start();
  t.after(s.close);
  const r = await envoyer(s.base, "PUT", "/api/textes/day-life/chambre.reveil", { v: ["Une.", "Deux."], valide: true });
  assert.equal(r.status, 200);
  const lues = await (await fetch(`${s.base}/api/valides/day-life`)).json();
  assert.ok(lues.includes(hacher("Une.")) && lues.includes(hacher("Deux.")));
});

test("les validations sont séparées par jeu", async (t) => {
  const s = await start();
  t.after(s.close);
  await envoyer(s.base, "PUT", "/api/valides/farmwest", { ajouter: [hacher("Bonjour.")] });
  assert.deepEqual(await (await fetch(`${s.base}/api/valides/low-kanta`)).json(), []);
});
