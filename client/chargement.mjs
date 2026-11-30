// Côté jeu : charge les modifications des textes et les applique aux données du jeu.
// Le build embarque les textes d'origine ; au démarrage, le jeu demande les modifications.
// Sans réseau (ou si l'API ne répond pas), le jeu garde ses textes d'origine : rien ne casse.
//
//   import { chargerTextes, appliquerTextes } from './chargement.mjs';
//   const modifs = await chargerTextes('day-life', '/atelier/api');
//   appliquerTextes(modifs, { 'chambre.reveil': (v) => { scene.reveil = v; } });
//
// Pour un jeu d'une seule page, `appliquerTextes` reçoit une fonction par clé, ou un objet à modifier en place
// (voir appliquerDans).

export async function chargerTextes(jeu, base = "/atelier/api", { timeout = 4000 } = {}) {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(`${base}/textes/${encodeURIComponent(jeu)}`, { signal: ctl.signal, cache: "no-store" });
    if (!r.ok) return {};
    const data = await r.json();
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  } finally {
    clearTimeout(minuteur);
  }
}

/** Applique les modifications à l'aide d'une table { clé: (valeur) => void }. Les clés inconnues sont ignorées. */
export function appliquerTextes(modifs, setters) {
  let n = 0;
  for (const [cle, v] of Object.entries(modifs)) {
    const f = setters[cle];
    if (typeof f === "function") {
      try {
        f(v);
        n++;
      } catch {
        // une modification mal formée ne doit pas bloquer le jeu
      }
    }
  }
  return n;
}

/** Variante : écrit la valeur au chemin pointé dans un objet (ex. « chambre.reveil »). */
export function appliquerDans(modifs, racine) {
  let n = 0;
  for (const [cle, v] of Object.entries(modifs)) {
    const morceaux = cle.split(".");
    const dernier = morceaux.pop();
    const parent = morceaux.reduce((o, m) => (o && typeof o === "object" ? o[m] : undefined), racine);
    if (parent && typeof parent === "object" && dernier in parent) {
      parent[dernier] = v;
      n++;
    }
  }
  return n;
}

/**
 * Prix des objets modifiés depuis l'éditeur (jeux qui ont des objets et des prix) : { id: prix }.
 * Sans réseau, le jeu garde les prix d'origine de son build.
 *   const prix = await chargerPrix('farmwest', '/atelier/api'); for (const [id, p] of Object.entries(prix)) if (ITEMS[id]) ITEMS[id].p = p;
 */
export async function chargerPrix(jeu, base = "/atelier/api", { timeout = 4000 } = {}) {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(`${base}/prix/${encodeURIComponent(jeu)}`, { signal: ctl.signal, cache: "no-store" });
    if (!r.ok) return {};
    const data = await r.json();
    return data && typeof data === "object" && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  } finally {
    clearTimeout(minuteur);
  }
}
