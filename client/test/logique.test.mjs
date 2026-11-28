import { test } from "node:test";
import assert from "node:assert/strict";
import { hacher, hacherCle, salleDe, filtrer, estNouvelle, lignesNouvelles, statutChamp, champVisible, resume } from "../logique.mjs";

const v = new Set([hacher("Déjà relu."), hacher("Autre relu.")]);

test("l'empreinte ignore les espaces autour et les formes Unicode équivalentes", () => {
  assert.equal(hacher("  Bonjour.  "), hacher("Bonjour."));
  assert.equal(hacher("é"), hacher("é"));
  assert.notEqual(hacher("Bonjour."), hacher("Bonjour !"));
});

test("une ligne validée n'est plus nouvelle, une ligne vide n'est jamais à valider", () => {
  assert.equal(estNouvelle("Déjà relu.", v), false);
  assert.equal(estNouvelle("Nouveau.", v), true);
  assert.equal(estNouvelle("   ", v), false);
});

test("un champ est nouveau tant qu'une de ses lignes ne l'est pas validée", () => {
  assert.deepEqual(lignesNouvelles(["Déjà relu.", "Nouveau."], v), ["Nouveau."]);
  assert.equal(statutChamp(["Déjà relu.", "Nouveau."], v), "nouveau");
  assert.equal(statutChamp(["Déjà relu.", "Autre relu."], v), "valide");
  assert.equal(statutChamp("Déjà relu.", v), "valide");
});

test("les filtres s'appliquent au champ, pas à la ligne", () => {
  const tout = ["Déjà relu.", "Nouveau."];
  assert.equal(champVisible(tout, v), true);                                         // il reste une ligne à valider
  assert.equal(champVisible(["Déjà relu."], v), false);                              // cacher les validés
  assert.equal(champVisible(["Déjà relu."], v, { cacherValides: false }), true);
  assert.equal(champVisible(tout, v, { nouveauxSeuls: true }), true);
  assert.equal(champVisible(["Déjà relu."], v, { nouveauxSeuls: true }), false);
});

test("filtrer cherche dans la clé et dans le texte d'origine (listes comprises)", () => {
  const reg = [{ cle: "chambre.reveil", defaut: "Bonjour." }, { cle: "bar.x", defaut: ["Salut ami", "Ça va"] }];
  assert.deepEqual(filtrer(reg, "chambre").map((e) => e.cle), ["chambre.reveil"]);
  assert.deepEqual(filtrer(reg, "AMI").map((e) => e.cle), ["bar.x"]);
  assert.equal(filtrer(reg, "  ").length, 2);
});

test("salle = premier segment de la clé, « autres » sinon", () => {
  assert.equal(salleDe("chambre.porte.examiner"), "chambre");
  assert.equal(salleDe("seul"), "autres");
});

test("résumé par salle : lignes, à valider, catégories et seuil", () => {
  const reg = [
    { cle: "chat.a", defaut: ["Déjà relu.", "Nouveau.", "Deux."], categorie: "conversation" },
    { cle: "chat.b", defaut: "Seul.", categorie: "histoire", salle: "chat" },
    { cle: "bio.x", defaut: "Bio.", categorie: "bio" },
  ];
  const valeurDe = (e) => e.defaut;
  const r = resume(reg, valeurDe, v, 4);
  const chat = r.find((s) => s.nom === "chat");
  assert.equal(chat.total, 4);
  assert.equal(chat.nouveaux, 3);
  assert.deepEqual(chat.categories, { conversation: 3, histoire: 1 } );
  assert.equal(chat.faible, false);
  assert.equal(r.find((s) => s.nom === "bio").faible, true);
  assert.equal(resume(reg, valeurDe, v).every((s) => s.faible === false), true);
});

test("28/11 : une validation est propre à son champ ; les anciennes (texte seul) valent partout", () => {
  const vv = new Set([hacherCle("a.x", "Salut.")]);
  assert.equal(estNouvelle("Salut.", vv, "a.x"), false);
  assert.equal(estNouvelle("Salut.", vv, "b.y"), true, "même texte, autre champ : toujours à valider");
  assert.equal(estNouvelle("Salut.", new Set([hacher("Salut.")]), "b.y"), false, "ancienne validation : valable partout");
  assert.equal(lignesNouvelles(["Salut.", "Autre."], vv, "a.x").length, 1);
});
