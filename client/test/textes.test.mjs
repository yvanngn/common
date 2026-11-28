import { test } from "node:test";
import assert from "node:assert/strict";
import { creerTextes, valeurValide } from "../textes.mjs";
import { valeurAffichee, estModifie } from "../editeur.mjs";
import { filtrer } from "../logique.mjs";

test("TX renvoie le texte d'origine sans modification", () => {
  const tx = creerTextes("day-life");
  assert.equal(tx.TX("a.b", "Bonjour."), "Bonjour.");
});

test("TX renvoie la modification quand elle existe", () => {
  const tx = creerTextes("day-life");
  tx.modifs["a.b"] = "Salut.";
  assert.equal(tx.TX("a.b", "Bonjour."), "Salut.");
});

test("une modification vide ou mal typée est ignorée", () => {
  const tx = creerTextes("day-life");
  tx.modifs["a"] = "   ";
  tx.modifs["b"] = 42;
  tx.modifs["c"] = [];
  assert.equal(tx.TX("a", "x"), "x");
  assert.equal(tx.TX("b", "x"), "x");
  assert.equal(tx.TX("c", "x"), "x");
});

test("valeurValide : chaînes et listes non vides", () => {
  assert.equal(valeurValide("ok"), true);
  assert.equal(valeurValide(["ok", "oui"]), true);
  assert.equal(valeurValide(["ok", ""]), false);
  assert.equal(valeurValide(null), false);
});

test("valeurAffichee et estModifie", () => {
  const m = { "x.y": "nouveau" };
  assert.equal(valeurAffichee("x.y", "ancien", m), "nouveau");
  assert.equal(valeurAffichee("x.z", "ancien", m), "ancien");
  assert.equal(estModifie("x.y", m), true);
  assert.equal(estModifie("x.z", m), false);
});

test("filtrer : clé ou texte, sans casse", () => {
  const reg = [
    { cle: "chambre.armoire", defaut: "Ma grande armoire." },
    { cle: "couloir.porte", defaut: "La porte." },
  ];
  assert.equal(filtrer(reg, "ARMOIRE").length, 1);
  assert.equal(filtrer(reg, "porte").length, 1);
  assert.equal(filtrer(reg, "").length, 2);
});
