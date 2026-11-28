import { test } from "node:test";
import assert from "node:assert/strict";
import { appliquerTextes, appliquerDans, chargerTextes } from "../chargement.mjs";

test("appliquerTextes : seules les clés connues sont appliquées, une erreur n'arrête pas le reste", () => {
  const recu = {};
  const n = appliquerTextes(
    { a: "un", b: "deux", c: "trois" },
    { a: (v) => (recu.a = v), b: () => { throw new Error("boum"); }, c: (v) => (recu.c = v) },
  );
  assert.equal(n, 2);
  assert.deepEqual(recu, { a: "un", c: "trois" });
});

test("appliquerDans : écrit au chemin pointé, ignore les chemins inconnus", () => {
  const racine = { chambre: { reveil: "ancien" }, cuisine: {} };
  const n = appliquerDans({ "chambre.reveil": "nouveau", "cuisine.inconnu": "x", "autre.truc": "y" }, racine);
  assert.equal(n, 1);
  assert.equal(racine.chambre.reveil, "nouveau");
  assert.equal("inconnu" in racine.cuisine, false);
});

test("chargerTextes : réseau absent -> objet vide, jamais d'exception", async () => {
  const d = await chargerTextes("day-life", "http://127.0.0.1:9/api", { timeout: 500 });
  assert.deepEqual(d, {});
});
