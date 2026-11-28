// Côté jeu : fonction TX(clé, défaut) qui renvoie la modification de l'éditeur si elle existe,
// sinon le texte d'origine. Sans réseau, TX renvoie toujours le texte d'origine.
//
//   const tx = creerTextes('day-life');
//   tx.TX('chambre.armoire.deja_ouverte', "Elle est déjà ouverte.")
//   await tx.charger();   // au démarrage, pour récupérer les modifications (non bloquant)

import { chargerTextes } from "./chargement.mjs";

/** Une modification n'est retenue que si c'est un texte (chaîne) ou une liste de chaînes non vide. */
export function valeurValide(v) {
  if (typeof v === "string") return v.trim() !== "";
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x.trim() !== "");
}

export function creerTextes(jeu, base = "/atelier/api") {
  const modifs = {};
  return {
    jeu,
    modifs,
    TX(cle, defaut) {
      const v = Object.prototype.hasOwnProperty.call(modifs, cle) ? modifs[cle] : undefined;
      return valeurValide(v) ? v : defaut;
    },
    async charger(timeout = 4000) {
      const d = await chargerTextes(jeu, base, { timeout });
      for (const k of Object.keys(modifs)) delete modifs[k];
      Object.assign(modifs, d);
      return modifs;
    },
  };
}
