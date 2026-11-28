// Logique pure de l'éditeur (sans DOM ni réseau) : empreintes des textes, statut par ligne, filtres au niveau du champ,
// résumé par salle. Testée seule (client/test/logique.test.mjs).
//
// Une ligne est « validée » quand son empreinte est dans l'ensemble `valides` (texte relu une fois, quel que soit le
// champ où il se trouve). Un champ est « nouveau » tant qu'une de ses lignes ne l'est pas.

/** Empreinte courte d'un texte. Même formule que farmwest (src/core/hash.js) : les validations déjà saisies restent valables. */
export function hacher(texte) {
  let h = 5381;
  const s = String(texte ?? "").normalize("NFC").trim();
  for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
}

/**
 * 28/11 : empreinte d'une validation PROPRE à un champ (clé + texte). Deux champs qui contiennent exactement le même texte
 * ne se valident plus ensemble. Les anciennes validations (empreinte du texte seul, ci-dessus) restent valables partout.
 */
export const hacherCle = (cle, texte) => hacher(String(cle ?? "") + "\u0001" + String(texte ?? ""));

/** Salle d'un texte : le premier segment de sa clé (« chambre.porte.examiner » -> « chambre »). */
export function salleDe(cle) {
  const i = cle.indexOf(".");
  return i > 0 ? cle.slice(0, i) : "autres";
}

export const lignesDe = (valeur) => (Array.isArray(valeur) ? valeur : [String(valeur ?? "")]);
export const estVide = (t) => String(t ?? "").trim() === "";

/** Une ligne est nouvelle si elle est non vide et que son empreinte n'a jamais été validée. */
export const estValidee = (texte, valides, cle) => valides.has(hacher(texte)) || (cle != null && valides.has(hacherCle(cle, texte)));
export const estNouvelle = (texte, valides, cle) => !estVide(texte) && !estValidee(texte, valides, cle);

export function lignesNouvelles(valeur, valides, cle) {
  return lignesDe(valeur).filter((t) => estNouvelle(t, valides, cle));
}

/** « valide » seulement si toutes les lignes non vides sont validées ; sinon « nouveau ». */
export function statutChamp(valeur, valides, cle) {
  return lignesNouvelles(valeur, valides, cle).length > 0 ? "nouveau" : "valide";
}

/** Filtres au niveau du champ (pas de la ligne : l'enregistrement se fait par index de ligne). */
export function champVisible(valeur, valides, { cacherValides = true, nouveauxSeuls = false, cle } = {}) {
  const nouveau = lignesNouvelles(valeur, valides, cle).length > 0;
  if (cacherValides && !nouveau) return false;
  if (nouveauxSeuls && !nouveau) return false;
  return true;
}

/** Filtre le registre par mot (clé ou texte d'origine, insensible à la casse). */
export function filtrer(registre, recherche) {
  const r = String(recherche || "").trim().toLowerCase();
  if (!r) return registre;
  return registre.filter((e) => e.cle.toLowerCase().includes(r) || lignesDe(e.defaut).join(" ").toLowerCase().includes(r));
}

/**
 * Résumé par salle : nombre de lignes, de lignes à valider, et répartition par catégorie (champ `categorie` du registre).
 * `seuil` > 0 : les salles avec moins de lignes que ça sont signalées « faibles ».
 */
export function resume(registre, valeurDe, valides, seuil = 0) {
  const salles = new Map();
  for (const e of registre) {
    const nom = e.salle || salleDe(e.cle);
    if (!salles.has(nom)) salles.set(nom, { nom, total: 0, nouveaux: 0, categories: {} });
    const s = salles.get(nom);
    const lignes = lignesDe(valeurDe(e)).filter((t) => !estVide(t));
    const cat = e.categorie || "autre";
    s.total += lignes.length;
    s.nouveaux += lignesNouvelles(valeurDe(e), valides, e.cle).length;
    s.categories[cat] = (s.categories[cat] || 0) + lignes.length;
  }
  return [...salles.values()].map((s) => ({ ...s, faible: seuil > 0 && s.total < seuil }));
}
