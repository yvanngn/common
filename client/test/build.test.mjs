import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { construire } from "../../tools/build.mjs";

test("le fichier produit est un script classique qui expose window.COMMON", () => {
  const ctx = { window: {}, document: {}, fetch: async () => ({}), console };
  vm.createContext(ctx);
  vm.runInContext(construire(), ctx);
  const A = ctx.window.COMMON;
  assert.equal(typeof A.creerTextes, "function");
  assert.equal(typeof A.ouvrirEditeur, "function");
  const tx = A.creerTextes("day-life");
  assert.equal(tx.TX("k", "défaut"), "défaut");
});
