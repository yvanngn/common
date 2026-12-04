/* Common (généré par tools/build.mjs depuis common/client). Ne pas éditer. */
window.COMMON = (() => {
// Logique pure de l'éditeur (sans DOM ni réseau) : empreintes des textes, statut par ligne, filtres au niveau du champ,
// résumé par salle. Testée seule (client/test/logique.test.mjs).
//
// Une ligne est « validée » quand son empreinte est dans l'ensemble `valides` (texte relu une fois, quel que soit le
// champ où il se trouve). Un champ est « nouveau » tant qu'une de ses lignes ne l'est pas.

/** Empreinte courte d'un texte. Même formule que farmwest (src/core/hash.js) : les validations déjà saisies restent valables. */
function hacher(texte) {
  let h = 5381;
  const s = String(texte ?? "").normalize("NFC").trim();
  for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
}

/**
 * 28/11 : empreinte d'une validation PROPRE à un champ (clé + texte). Deux champs qui contiennent exactement le même texte
 * ne se valident plus ensemble. Les anciennes validations (empreinte du texte seul, ci-dessus) restent valables partout.
 */
const hacherCle = (cle, texte) => hacher(String(cle ?? "") + "\u0001" + String(texte ?? ""));

/** Salle d'un texte : le premier segment de sa clé (« chambre.porte.examiner » -> « chambre »). */
function salleDe(cle) {
  const i = cle.indexOf(".");
  return i > 0 ? cle.slice(0, i) : "autres";
}

const lignesDe = (valeur) => (Array.isArray(valeur) ? valeur : [String(valeur ?? "")]);
const estVide = (t) => String(t ?? "").trim() === "";

/** Une ligne est nouvelle si elle est non vide et que son empreinte n'a jamais été validée. */
const estValidee = (texte, valides, cle) => valides.has(hacher(texte)) || (cle != null && valides.has(hacherCle(cle, texte)));
const estNouvelle = (texte, valides, cle) => !estVide(texte) && !estValidee(texte, valides, cle);

function lignesNouvelles(valeur, valides, cle) {
  return lignesDe(valeur).filter((t) => estNouvelle(t, valides, cle));
}

/** « valide » seulement si toutes les lignes non vides sont validées ; sinon « nouveau ». */
function statutChamp(valeur, valides, cle) {
  return lignesNouvelles(valeur, valides, cle).length > 0 ? "nouveau" : "valide";
}

/** Filtres au niveau du champ (pas de la ligne : l'enregistrement se fait par index de ligne). */
function champVisible(valeur, valides, { cacherValides = true, nouveauxSeuls = false, cle } = {}) {
  const nouveau = lignesNouvelles(valeur, valides, cle).length > 0;
  if (cacherValides && !nouveau) return false;
  if (nouveauxSeuls && !nouveau) return false;
  return true;
}

/** Filtre le registre par mot (clé ou texte d'origine, insensible à la casse). */
function filtrer(registre, recherche) {
  const r = String(recherche || "").trim().toLowerCase();
  if (!r) return registre;
  return registre.filter((e) => e.cle.toLowerCase().includes(r) || lignesDe(e.defaut).join(" ").toLowerCase().includes(r));
}

/**
 * Résumé par salle : nombre de lignes, de lignes à valider, et répartition par catégorie (champ `categorie` du registre).
 * `seuil` > 0 : les salles avec moins de lignes que ça sont signalées « faibles ».
 */
function resume(registre, valeurDe, valides, seuil = 0) {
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

async function chargerTextes(jeu, base = "/atelier/api", { timeout = 4000 } = {}) {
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
function appliquerTextes(modifs, setters) {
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
function appliquerDans(modifs, racine) {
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
async function chargerPrix(jeu, base = "/atelier/api", { timeout = 4000 } = {}) {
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


// Côté jeu : fonction TX(clé, défaut) qui renvoie la modification de l'éditeur si elle existe,
// sinon le texte d'origine. Sans réseau, TX renvoie toujours le texte d'origine.
//
//   const tx = creerTextes('day-life');
//   tx.TX('chambre.armoire.deja_ouverte', "Elle est déjà ouverte.")
//   await tx.charger();   // au démarrage, pour récupérer les modifications (non bloquant)


/** Une modification n'est retenue que si c'est un texte (chaîne) ou une liste de chaînes non vide. */
function valeurValide(v) {
  if (typeof v === "string") return v.trim() !== "";
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x.trim() !== "");
}

function creerTextes(jeu, base = "/atelier/api") {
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


// Éditeur des textes du jeu, ouvert depuis le menu. Protégé par le mot de passe de l'éditeur (vérifié par l'API).
//
//   ouvrirEditeur({ jeu, registre, modifs, appliquer, base, titre, seuil })
//     registre : [{ cle, defaut, salle?, categorie? }] (défaut : chaîne ou liste de chaînes ; généré au build pour les jeux
//                à appels TX, ou construit par le jeu à partir de ses données : voir farmwest)
//     modifs   : objet des modifications publiées (mis à jour après chaque action)
//     appliquer(cle, valeur|null) : met le texte à jour dans le jeu sans recharger la page
//     seuil    : (facultatif) salles qui ont moins de lignes que ça sont signalées dans le résumé
//     prix     : (facultatif, seulement pour les jeux qui ont des objets et des prix) { objets, icone, appliquer, devise }
//                  objets : [{ id, nom, prix (prix d'origine du build), icone?, categorie? }]
//                  icone(id) : HTML de l'icône telle qu'elle apparaît dans le jeu (sinon objet.icone, émoji ou HTML)
//                  appliquer(id, prix|null) : met le prix à jour dans le jeu (null = retour au prix d'origine)
//                  devise : texte après le prix (« 💰 » par défaut)
//                Sans cette option, l'onglet « 💰 Prix » n'apparaît pas : les autres jeux n'ont rien de changé.
//
// Mise en page : à gauche les textes regroupés par salle, à droite le texte sélectionné : une ligne par réplique,
// avec son statut (🆕 à valider, ✔ validé), la validation ligne par ligne (✅) ou en bloc, la suppression de ligne,
// l'enregistrement et le retour au texte d'origine. Vues : « 🆕 À valider » (seulement les textes non relus) et
// « 📊 Résumé » (lignes par salle). Filtres : « Cacher les validés » (activé par défaut) et « Nouveaux seulement ».
// Un texte est validé par son empreinte (logique.mjs) : une réplique relue une fois ne redemande pas de validation.
// Pas de dépendance, styles en ligne : le menu du jeu n'a pas besoin de CSS supplémentaire.


const ECHAP = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Texte affiché pour une clé : la modification si elle existe, sinon le défaut. */
function valeurAffichee(cle, defaut, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle) ? modifs[cle] : defaut;
}

function estModifie(cle, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle);
}

const BTN = "font:inherit;font-weight:600;padding:7px 12px;border:0;border-radius:6px;background:#f5b841;color:#1a1410;cursor:pointer";
const BTN2 = "font:inherit;padding:7px 12px;border:1px solid #2a2433;border-radius:6px;background:transparent;color:#f3ece1;cursor:pointer";
const CHAMP = "font:inherit;padding:8px;border-radius:6px;border:1px solid #2a2433;background:#0e0c12;color:#f3ece1;box-sizing:border-box;width:100%";
const STYLE_ID = "commonEditeurStyle";

function ajouterStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const st = document.createElement("style");
  st.id = STYLE_ID;
  st.textContent = "@media (max-width:720px){#commonEditeurCorps{grid-template-columns:1fr !important}}";
  document.head.appendChild(st);
}

function ouvrirEditeur({ jeu, registre, modifs, appliquer, base = "/atelier/api", titre = "Textes du jeu", seuil = 0, prix = null }) {
  ajouterStyle();
  const ov = document.createElement("div");
  ov.id = "atelierEditeur";
  ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow:auto;font:14px/1.4 system-ui,sans-serif;color:#f3ece1";
  const boite = document.createElement("div");
  boite.style.cssText = "background:#17141d;border:1px solid #2a2433;border-radius:10px;width:min(1000px,100%);padding:14px;display:grid;gap:10px";
  ov.appendChild(boite);
  document.body.appendChild(ov);

  let mdp = "";
  let etat = {};            // clé -> { v, statut, par, quand } (modifications publiées)
  let valides = new Set();  // empreintes des textes relus
  let sel = null;
  let vue = "textes";       // « textes » | « nouveaux » (À valider) | « resume » | « prix » (seulement si l'option prix est donnée)
  let prixEtat = {};        // id -> prix modifié (jeux à objets)
  let cacherValides = true;
  let nouveauxSeuls = false;
  let recherche = "";
  const salles = new Map(); // salle -> ouverte ?
  const brouillon = new Map(); // clé -> lignes saisies et pas encore enregistrées
  const entree = (cle) => registre.find((x) => x.cle === cle);
  const fermer = () => {
    if (brouillon.size && !confirm("Des textes ne sont pas enregistrés. Fermer quand même ?")) return;
    ov.remove();
  };

  const modifDe = (cle) => Boolean(etat[cle] && etat[cle].v !== null && etat[cle].v !== undefined);
  const valeurDe = (e) => (modifDe(e.cle) ? etat[e.cle].v : e.defaut);
  const estListe = (e) => Array.isArray(e.defaut);
  const courante = (e) => (brouillon.has(e.cle) ? brouillon.get(e.cle).slice() : lignesDe(valeurDe(e)).slice());
  const envoiDe = (e, lignes) => (estListe(e) ? lignes.map((t) => t.trim()).filter(Boolean) : String(lignes[0] ?? "").trim());
  const versTexte = (v) => (Array.isArray(v) ? v.join("\n") : String(v ?? ""));
  const memeTexte = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const nouveauxDe = (e) => lignesNouvelles(valeurDe(e), valides, e.cle).length;

  function msg(t, ok = false) {
    const el = boite.querySelector("#atMsg");
    if (el) {
      el.textContent = t;
      el.style.color = ok ? "#9fe2a8" : "#ff9a8a";
    }
  }

  /** Appel à l'API ; une erreur de mot de passe renvoie à l'écran de connexion. */
  async function api(methode, chemin, corps) {
    let r;
    try {
      r = await fetch(base + chemin, {
        method: methode,
        cache: "no-store",
        headers: corps ? { "Content-Type": "application/json", "X-Common-Password": mdp } : { "X-Common-Password": mdp },
        body: corps ? JSON.stringify(corps) : undefined,
      });
    } catch {
      throw Object.assign(new Error("Serveur injoignable."), { serveur: true });
    }
    if (r.status === 401) {
      mdp = "";
      vueConnexion(true);
      throw Object.assign(new Error("connexion"), { connexion: true });
    }
    if (!r.ok) {
      const d = await r.json().catch(() => ({}));
      throw new Error(d.error || `Échec (${r.status})`);
    }
    return r.status === 200 ? r.json().catch(() => ({})) : {};
  }

  /** Lance une action et affiche son résultat ; les erreurs de connexion sont déjà gérées par api(). */
  async function action(fn) {
    try {
      return await fn();
    } catch (err) {
      if (!err.connexion) msg(err.message);
      return undefined;
    }
  }

  async function chargerEtat() {
    const [r1, r2] = await Promise.all([
      fetch(`${base}/etat/${encodeURIComponent(jeu)}`, { cache: "no-store" }),
      fetch(`${base}/valides/${encodeURIComponent(jeu)}`, { cache: "no-store" }),
    ]);
    etat = r1.ok ? await r1.json() : {};
    valides = new Set(r2.ok ? await r2.json() : []);
    if (prix) {
      const r3 = await fetch(`${base}/prix/${encodeURIComponent(jeu)}`, { cache: "no-store" }).catch(() => null);
      prixEtat = r3 && r3.ok ? await r3.json() : {};
    }
  }

  // --- Onglet « Prix » (jeux à objets) : générique, le service ne connaît pas les objets du jeu.
  const prixDe = (o) => (Object.prototype.hasOwnProperty.call(prixEtat, o.id) ? prixEtat[o.id] : o.prix);
  const iconeDe = (o) => {
    const h = prix.icone ? prix.icone(o.id) : o.icone;
    return h || o.icone || "❔";
  };
  function colonnePrix() {
    const q = recherche.trim().toLowerCase();
    const liste = prix.objets.filter((o) => !q || `${o.nom} ${o.id} ${o.categorie || ""}`.toLowerCase().includes(q));
    const dev = ECHAP(prix.devise || "💰");
    const nbMod = prix.objets.filter((o) => Object.prototype.hasOwnProperty.call(prixEtat, o.id)).length;
    return `<div style="display:grid;gap:8px">
      <div style="font-size:.85rem;color:#a79cad">Prix des objets, avec leur icône telle qu'elle apparaît dans le jeu. ${nbMod} prix modifié${nbMod > 1 ? "s" : ""} · ${liste.length} objet${liste.length > 1 ? "s" : ""} affiché${liste.length > 1 ? "s" : ""}. Entrée ou clic ailleurs pour enregistrer.</div>
      <div style="max-height:calc(100vh - 260px);overflow:auto"><table style="width:100%;border-collapse:collapse;font-size:.9rem">
        <thead><tr style="text-align:left;color:#a79cad;position:sticky;top:0;background:#17141d"><th style="padding:4px">Icône</th><th>Objet</th><th>Origine</th><th>Prix</th><th></th></tr></thead>
        <tbody>${liste.map((o) => {
          const mod = Object.prototype.hasOwnProperty.call(prixEtat, o.id);
          return `<tr style="border-top:1px solid #2a2433"><td style="padding:4px;width:44px;font-size:1.4rem;line-height:1">${iconeDe(o)}</td>
            <td>${ECHAP(o.nom)}<div style="font-size:.72rem;color:#a79cad">${ECHAP(o.id)}${o.categorie ? " · " + ECHAP(o.categorie) : ""}</div></td>
            <td style="color:#a79cad">${ECHAP(o.prix)} ${dev}</td>
            <td><input type="number" min="0" step="1" data-prix="${ECHAP(o.id)}" value="${ECHAP(prixDe(o))}" style="${CHAMP};width:90px;${mod ? "border-color:#f5b841" : ""}"> ${dev}</td>
            <td>${mod ? `<button data-prix-origine="${ECHAP(o.id)}" title="Revenir au prix d'origine" style="${BTN2}">↩️</button>` : ""}</td></tr>`;
        }).join("")}</tbody></table></div></div>`;
  }
  async function enregistrerPrix(id, texte) {
    const o = prix.objets.find((x) => x.id === id);
    const v = Number(texte);
    if (!o || texte === "" || !Number.isFinite(v) || v < 0) return msg("Prix invalide.");
    const ok = await action(async () => {
      if (v === o.prix) await api("DELETE", `/prix/${encodeURIComponent(jeu)}/${encodeURIComponent(id)}`);
      else await api("PUT", `/prix/${encodeURIComponent(jeu)}/${encodeURIComponent(id)}`, { v });
      await chargerEtat();
      prix.appliquer(id, Object.prototype.hasOwnProperty.call(prixEtat, id) ? prixEtat[id] : null);
      return true;
    });
    if (ok) { vueEditeur(); msg(`Prix de « ${o.nom} » enregistré.`, true); }
  }

  function appliqueLocal(cle) {
    if (modifDe(cle)) modifs[cle] = etat[cle].v;
    else delete modifs[cle];
    appliquer(cle, modifDe(cle) ? etat[cle].v : null);
  }

  function vueConnexion(erreur) {
    boite.innerHTML = `<b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b>
      <p style="margin:0;color:#a79cad">Code de l'éditeur (chiffres).</p>
      <input id="atPwd" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" style="${CHAMP};-webkit-text-security:disc">   <!-- 05/12 : masqué sans type="password" (Chrome alertait sur un « mot de passe divulgué ») -->
      <div style="display:flex;gap:8px"><button id="atOk" style="${BTN}">Entrer</button><button id="atX" style="${BTN2}">Fermer</button></div>
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#ff9a8a">${erreur ? "Mot de passe incorrect." : ""}</p>`;
    const entrer = async () => {
      const v = boite.querySelector("#atPwd").value;
      try {
        const r = await fetch(`${base}/auth`, { headers: { "X-Common-Password": v }, cache: "no-store" });
        if (!r.ok) return vueConnexion(true);
        mdp = v;
        await chargerEtat();
        vueEditeur();
      } catch {
        msg("Serveur injoignable.");
      }
    };
    boite.querySelector("#atOk").onclick = entrer;
    boite.querySelector("#atPwd").onkeydown = (e) => {
      if (e.key === "Enter") entrer();
    };
    boite.querySelector("#atX").onclick = fermer;
    boite.querySelector("#atPwd").focus();
  }

  const visibleGauche = (e) =>
    champVisible(valeurDe(e), valides, {
      cle: e.cle,
      cacherValides: vue === "nouveaux" ? false : cacherValides,
      nouveauxSeuls: vue === "nouveaux" || nouveauxSeuls,
    });

  function colonneGauche() {
    const groupes = new Map();
    for (const e of filtrer(registre, recherche)) {
      const s = e.salle || salleDe(e.cle);
      if (!groupes.has(s)) groupes.set(s, []);
      groupes.get(s).push(e);
    }
    return [...groupes.entries()]
      .map(([s, items]) => {
        const aff = items.filter(visibleGauche);
        if (!aff.length && (vue === "nouveaux" || nouveauxSeuls || cacherValides)) return "";
        const ouverte = recherche.trim() !== "" || vue === "nouveaux" || salles.get(s) === true;
        return `<div style="border:1px solid #2a2433;border-radius:8px;overflow:hidden">
          <button data-salle="${ECHAP(s)}" style="${BTN2};border:0;border-radius:0;width:100%;text-align:left;display:flex;justify-content:space-between">
            <span>${ouverte ? "▾" : "▸"} ${ECHAP(s)}</span><span style="color:#a79cad">${aff.length}/${items.length}</span></button>
          ${ouverte ? aff.map((e) => {
            const nouv = nouveauxDe(e) > 0;
            const cur = versTexte(brouillon.has(e.cle) ? brouillon.get(e.cle) : valeurDe(e));
            return `<button data-cle="${ECHAP(e.cle)}" style="display:grid;gap:2px;width:100%;text-align:left;border:0;border-top:1px solid #2a2433;padding:7px 9px;background:${e.cle === sel ? "#2a2433" : "transparent"};color:#f3ece1;cursor:pointer;font:inherit">
              <span style="font-size:.75rem;color:#a79cad">${nouv ? "🆕 " : "✔ "}${ECHAP(e.cle)}${modifDe(e.cle) ? " · modifié" : ""}${brouillon.has(e.cle) ? " · non enregistré" : ""}</span>
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ECHAP(cur)}</span></button>`;
          }).join("") : ""}
        </div>`;
      })
      .join("") || '<p style="color:#a79cad;margin:0">Aucun texte ne correspond.</p>';
  }

  /** Une ligne par réplique : statut, texte modifiable, validation (✅) et suppression (listes seulement). */
  function colonneTexte(e) {
    const lignes = courante(e);
    const liste = estListe(e);
    const nouv = lignes.map((t) => estNouvelle(t, valides, e.cle));
    const nb = nouv.filter(Boolean).length;
    const enAttente = brouillon.has(e.cle);
    const ligneHtml = (t, i) => `<div style="display:grid;grid-template-columns:auto 1fr auto auto;gap:6px;align-items:start">
        <span title="${nouv[i] ? "À valider" : "Validé"}" style="padding-top:8px">${nouv[i] ? "🆕" : "✔"}</span>
        <textarea data-ligne="${i}" rows="${Math.min(6, 1 + Math.ceil(String(t).length / 60))}" style="${CHAMP}">${ECHAP(t)}</textarea>
        ${nouv[i] ? `<button data-ok="${i}" title="Je valide cette réplique" style="${BTN}">✅</button>` : "<span></span>"}
        ${liste ? `<button data-del="${i}" title="Supprimer la ligne" style="${BTN2}">🗑️</button>` : "<span></span>"}</div>`;
    return `<div style="display:grid;gap:8px;align-content:start">
        <div style="font-size:.78rem;color:#a79cad">${ECHAP(e.cle)} · ${nb ? `🆕 ${nb} à valider` : "✔ validé"}${modifDe(e.cle) ? " · modifié" : ""}${enAttente ? " · non enregistré" : ""}</div>
        <div style="font-size:.85rem;color:#a79cad">Texte d'origine : <span style="color:#f3ece1">${ECHAP(versTexte(e.defaut))}</span></div>
        ${lignes.map(ligneHtml).join("")}
        ${liste ? `<button data-add="1" style="${BTN2};justify-self:start">＋ Ajouter une ligne</button>` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button data-act="enregistrer" style="${BTN2}" ${enAttente ? "" : "disabled"}>💾 Enregistrer</button>
          ${nb ? `<button data-act="valider" style="${BTN}">✅ ${liste && nb > 1 ? `Tout valider (${nb})` : "Valider"}</button>` : ""}
          ${modifDe(e.cle) ? `<button data-act="origine" style="${BTN2}">↩️ Texte d'origine</button>` : ""}
        </div></div>`;
  }

  /** Vue « 📊 Résumé » : lignes par salle, à valider et par catégorie ; ⚠️ sous le seuil. */
  function colonneResume() {
    const rows = resume(registre, valeurDe, valides, seuil).sort((a, b) => a.total - b.total);
    return `<div style="display:grid;gap:8px">
      <div style="font-size:.85rem;color:#a79cad">Lignes par salle. Une ligne à valider est une réplique pas encore relue.${seuil ? ` ⚠️ = moins de ${seuil} lignes.` : ""}</div>
      <table style="width:100%;border-collapse:collapse;font-size:.85rem">
        <thead><tr style="text-align:left;color:#a79cad"><th style="padding:4px">Salle</th><th>Lignes</th><th>À valider</th><th>Catégories</th></tr></thead>
        <tbody>${rows.map((r) => `<tr data-salle-res="${ECHAP(r.nom)}" style="cursor:pointer;border-top:1px solid #2a2433${r.faible ? ";color:#ffb3a3" : ""}">
          <td style="padding:4px">${r.faible ? "⚠️ " : ""}${ECHAP(r.nom)}</td><td>${r.total}</td><td>${r.nouveaux}</td>
          <td>${Object.entries(r.categories).map(([c, n]) => `${ECHAP(c)} ${n}`).join(" · ")}</td></tr>`).join("")}</tbody>
      </table></div>`;
  }

  function vueEditeur() {
    const tous = registre;
    const nbNouveaux = tous.reduce((n, e) => n + nouveauxDe(e), 0);
    const nbLignes = tous.reduce((n, e) => n + lignesDe(valeurDe(e)).filter((t) => !estVide(t)).length, 0);
    const e = entree(sel);
    const droite = vue === "resume" ? colonneResume()
      : e ? colonneTexte(e)
      : '<p style="color:#a79cad;margin:0">Choisissez un texte à gauche.</p>';

    // 28/11 : on garde la position de défilement de la colonne de gauche (et de la boîte) : sinon ouvrir une salle remontait tout en haut.
    const g0 = boite.querySelector("#atGauche"), haut = g0 ? g0.scrollTop : 0, hautBoite = boite.scrollTop;
    boite.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b>
        <span style="font-size:.85rem;color:#a79cad">🆕 ${nbNouveaux} à valider · ✔ ${nbLignes - nbNouveaux} validées</span>
        <button id="atX" style="${BTN2}">Fermer</button></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input id="atFind" type="search" placeholder="Chercher…" value="${ECHAP(recherche)}" style="${CHAMP};width:auto;flex:1;min-width:180px">
        <button id="atVueNouv" style="${vue === "nouveaux" ? BTN : BTN2}">🆕 À valider (${nbNouveaux})</button>
        <button id="atVueRes" style="${vue === "resume" ? BTN : BTN2}">📊 Résumé</button>
        ${prix ? `<button id="atVuePrix" style="${vue === "prix" ? BTN : BTN2}">💰 Prix</button>` : ""}
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="atCacher" ${cacherValides ? "checked" : ""}> Cacher les validés</label>
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="atNouv" ${nouveauxSeuls ? "checked" : ""}> Nouveaux seulement</label>
      </div>
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#9fe2a8"></p>
      ${vue === "prix" && prix ? `<div style="border:1px solid #2a2433;border-radius:8px;padding:12px">${colonnePrix()}</div>` : `<div id="commonEditeurCorps" style="display:grid;grid-template-columns:minmax(260px,2fr) 3fr;gap:12px;align-items:start">
        <div id="atGauche" style="display:grid;gap:8px;align-content:start;max-height:calc(100vh - 230px);min-height:200px;overflow:auto;padding-right:4px">${colonneGauche()}</div>
        <div style="border:1px solid #2a2433;border-radius:8px;padding:12px;position:sticky;top:0">${droite}</div>
      </div>`}`;
    { const g1 = boite.querySelector("#atGauche"); if (g1) g1.scrollTop = haut; boite.scrollTop = hautBoite; }
    boite.querySelector("#atX").onclick = fermer;
    boite.querySelector("#atVueNouv").onclick = () => {
      vue = vue === "nouveaux" ? "textes" : "nouveaux";
      vueEditeur();
    };
    boite.querySelector("#atVueRes").onclick = () => {
      vue = vue === "resume" ? "textes" : "resume";
      vueEditeur();
    };
    const vp = boite.querySelector("#atVuePrix");
    if (vp) vp.onclick = () => {
      vue = vue === "prix" ? "textes" : "prix";
      vueEditeur();
    };
    const find = boite.querySelector("#atFind");
    find.oninput = (ev) => {
      recherche = ev.target.value;
      vueEditeur();
      boite.querySelector("#atFind").focus();
    };
    boite.querySelector("#atCacher").onchange = (ev) => {
      cacherValides = ev.target.checked;
      vueEditeur();
    };
    boite.querySelector("#atNouv").onchange = (ev) => {
      nouveauxSeuls = ev.target.checked;
      vueEditeur();
    };
  }

  // Délégation : les boutons sont recréés à chaque affichage.
  boite.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.dataset.ligne === undefined || !sel) return;
    const e = entree(sel);
    const lignes = courante(e);
    lignes[+t.dataset.ligne] = t.value;
    brouillon.set(e.cle, lignes);
    const b = boite.querySelector('[data-act="enregistrer"]');
    if (b) b.disabled = false;
    msg("");
  });

  boite.addEventListener("change", (ev) => {
    const t = ev.target;
    if (prix && t.dataset && t.dataset.prix !== undefined) enregistrerPrix(t.dataset.prix, t.value);
  });

  boite.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button, [data-salle-res]");
    if (!b) return;
    const d = b.dataset;
    if (d.prixOrigine !== undefined && prix) {
      const o = prix.objets.find((x) => x.id === d.prixOrigine);
      return o && enregistrerPrix(o.id, String(o.prix));
    }
    if (d.salle !== undefined) {
      salles.set(d.salle, salles.get(d.salle) !== true);
      return vueEditeur();
    }
    if (d.salleRes !== undefined) {
      vue = "textes";
      salles.set(d.salleRes, true);
      sel = registre.find((x) => (x.salle || salleDe(x.cle)) === d.salleRes)?.cle ?? null;
      return vueEditeur();
    }
    if (d.cle !== undefined) {
      sel = d.cle;
      return vueEditeur();
    }
    const e = entree(sel);
    if (!e) return;
    if (d.ok !== undefined) return valider(e, [+d.ok]);
    if (d.del !== undefined) {
      const lignes = courante(e);
      lignes.splice(+d.del, 1);
      brouillon.set(e.cle, lignes);
      return vueEditeur();
    }
    if (d.add !== undefined) {
      brouillon.set(e.cle, courante(e).concat([""]));
      vueEditeur();
      const zones = boite.querySelectorAll("textarea[data-ligne]");
      zones[zones.length - 1]?.focus();
      return;
    }
    if (d.act === "enregistrer") return enregistrer(e);
    if (d.act === "valider") return valider(e, null);
    if (d.act === "origine") return supprimer(e);
  });

  /**
   * Enregistre les lignes saisies (sans valider). Renvoie « ok », « rien » (saisie identique au texte d'origine,
   * rien à envoyer) ou « erreur » (affichée).
   */
  async function enregistrer(e) {
    const envoi = envoiDe(e, courante(e));
    if (memeTexte(envoi, e.defaut)) {
      brouillon.delete(e.cle);
      if (modifDe(e.cle)) await retablir(e);
      else {
        vueEditeur();
        msg("Aucune modification à enregistrer.");
      }
      return "rien";
    }
    const ok = await action(async () => {
      await api("PUT", `/textes/${encodeURIComponent(jeu)}/${encodeURIComponent(e.cle)}`, { v: envoi, valide: false });
      await chargerEtat();
      brouillon.delete(e.cle);
      appliqueLocal(e.cle);
      return true;
    });
    if (!ok) return "erreur";
    vueEditeur();
    msg("Enregistré : à valider.", true);
    return "ok";
  }

  /** Valide des lignes (toutes les nouvelles si indices est null) : enregistre d'abord une saisie en cours. */
  async function valider(e, indices) {
    // 28/11 : valider UNE ligne ne doit valider que cette ligne. On relève son texte avant d'enregistrer le brouillon
    // (l'enregistrement peut retirer des lignes vides et décaler les index) ; avant, le brouillon faisait tout valider.
    let ciblesChoisies = indices ? indices.map((i) => courante(e)[i]) : null;
    if (brouillon.has(e.cle)) {
      if ((await enregistrer(e)) === "erreur") return;
    }
    const lignes = lignesDe(valeurDe(e));
    const cibles = ciblesChoisies || lignes;
    // 28/11 : validation propre au champ (clé + texte), pour ne pas valider les champs qui ont le même texte.
    const empreintes = cibles.filter((t) => estNouvelle(t, valides, e.cle)).map((t) => hacherCle(e.cle, t));
    if (!empreintes.length) return msg("Rien à valider.");
    const ok = await action(async () => {
      await api("PUT", `/valides/${encodeURIComponent(jeu)}`, { ajouter: [...new Set(empreintes)] });
      await chargerEtat();
      return true;
    });
    if (ok) {
      vueEditeur();
      msg(empreintes.length > 1 ? `${empreintes.length} textes validés.` : "Texte validé.", true);
    }
  }

  /** Retour au texte d'origine (sans demander confirmation) : supprime la modification publiée. */
  async function retablir(e) {
    const ok = await action(async () => {
      await api("DELETE", `/textes/${encodeURIComponent(jeu)}/${encodeURIComponent(e.cle)}`);
      await chargerEtat();
      appliqueLocal(e.cle);
      return true;
    });
    if (ok) {
      vueEditeur();
      msg("Modification supprimée : retour au texte d'origine.", true);
    }
  }

  /** Bouton « ↩️ Texte d'origine », avec confirmation. */
  async function supprimer(e) {
    if (!confirm("Revenir au texte d’origine ?")) return;
    brouillon.delete(e.cle);
    await retablir(e);
  }

  vueConnexion(false);
  return { fermer };
}

return { creerTextes, valeurValide, ouvrirEditeur, valeurAffichee, estModifie, filtrer, chargerTextes, chargerPrix, appliquerTextes, appliquerDans, salleDe, hacher, estNouvelle, lignesNouvelles, statutChamp, champVisible, resume };
})();
