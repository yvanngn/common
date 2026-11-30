import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../index.mjs";
import { MemoryStore } from "../store.mjs";

const MDP = "mdp-de-test";
async function start() {
  const server = createApp({ store: new MemoryStore(), password: MDP });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => server.close(r)) };
}
const envoyer = (base, methode, chemin, corps, mdp = MDP) =>
  fetch(`${base}${chemin}`, { method: methode, headers: { "Content-Type": "application/json", "X-Common-Password": mdp }, body: corps === undefined ? undefined : JSON.stringify(corps) });

test("prix : lecture publique, écriture protégée, retour au prix d'origine", async (t) => {
  const s = await start();
  t.after(s.close);
  assert.deepEqual(await (await fetch(`${s.base}/api/prix/farmwest`)).json(), {});
  assert.equal((await envoyer(s.base, "PUT", "/api/prix/farmwest/berry", { v: 9 }, "faux")).status, 401);
  assert.equal((await envoyer(s.base, "PUT", "/api/prix/farmwest/berry", { v: 9 })).status, 200);
  assert.equal((await envoyer(s.base, "PUT", "/api/prix/farmwest/crab", { v: 12.5 })).status, 200);
  assert.deepEqual(await (await fetch(`${s.base}/api/prix/farmwest`)).json(), { berry: 9, crab: 12.5 });
  assert.deepEqual(await (await fetch(`${s.base}/api/prix/autre`)).json(), {}, "un autre jeu n'a rien");
  assert.equal((await envoyer(s.base, "DELETE", "/api/prix/farmwest/berry")).status, 200);
  assert.deepEqual(await (await fetch(`${s.base}/api/prix/farmwest`)).json(), { crab: 12.5 });
});

test("prix : valeurs invalides refusées", async (t) => {
  const s = await start();
  t.after(s.close);
  for (const v of [-1, "12", null, 1e12, NaN]) assert.equal((await envoyer(s.base, "PUT", "/api/prix/farmwest/berry", { v })).status, 400, String(v));
  assert.equal((await envoyer(s.base, "PUT", "/api/prix/farmwest/a%20b", { v: 1 })).status, 400);
  assert.equal((await envoyer(s.base, "PUT", "/api/prix/Mauvais_Jeu!/x", { v: 1 })).status, 404);
});
