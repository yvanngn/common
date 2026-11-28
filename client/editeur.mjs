// Éditeur des textes du jeu, ouvert depuis le menu. Protégé par le mot de passe de l'éditeur (vérifié par l'API).
//
//   ouvrirEditeur({ jeu, registre, modifs, appliquer, base, titre })
//     registre : [{ cle, defaut }] (généré au build depuis les appels TX)
//     modifs   : objet des modifications publiées (mis à jour après chaque action)
//     appliquer(cle, valeur|null) : met le texte à jour dans le jeu sans recharger la page
//
// Mise en page : à gauche les textes regroupés par salle (premier segment de la clé), à droite le texte
// sélectionné : modifier, enregistrer, valider, supprimer la modification.
// Statuts : « nouveau » (à valider) et « valide ». Une clé sans ligne en base est « nouveau ».
// Filtres : « cacher les validés » (activé par défaut) et « nouveaux seulement ».
// Pas de dépendance, styles en ligne : le menu du jeu n'a pas besoin de CSS supplémentaire.

const ECHAP = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Texte affiché pour une clé : la modification si elle existe, sinon le défaut. */
export function valeurAffichee(cle, defaut, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle) ? modifs[cle] : defaut;
}

export function estModifie(cle, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle);
}

/** Salle d'un texte : le premier segment de sa clé (« chambre.porte.examiner » -> « chambre »). */
export function salleDe(cle) {
  const i = cle.indexOf(".");
  return i > 0 ? cle.slice(0, i) : "autres";
}

/** Filtre le registre par mot (insensible à la casse, sur la clé et le texte). */
export function filtrer(registre, recherche) {
  const r = String(recherche || "").trim().toLowerCase();
  if (!r) return registre;
  return registre.filter((e) => e.cle.toLowerCase().includes(r) || String(e.defaut).toLowerCase().includes(r));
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

export function ouvrirEditeur({ jeu, registre, modifs, appliquer, base = "/atelier/api", titre = "Textes du jeu" }) {
  ajouterStyle();
  const ov = document.createElement("div");
  ov.id = "atelierEditeur";
  ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow:auto;font:14px/1.4 system-ui,sans-serif;color:#f3ece1";
  const boite = document.createElement("div");
  boite.style.cssText = "background:#17141d;border:1px solid #2a2433;border-radius:10px;width:min(1000px,100%);padding:14px;display:grid;gap:10px";
  ov.appendChild(boite);
  document.body.appendChild(ov);

  let mdp = "";
  let etat = {};
  let sel = null;
  let cacherValides = true;
  let nouveauxSeuls = false;
  let recherche = "";
  const salles = new Map(); // salle -> ouverte ?
  const fermer = () => ov.remove();

  const statutDe = (cle) => (etat[cle] && etat[cle].statut) || "nouveau";
  const modifDe = (cle) => Boolean(etat[cle] && etat[cle].v !== null && etat[cle].v !== undefined);
  const valeurDe = (e) => (modifDe(e.cle) ? etat[e.cle].v : e.defaut);
  const versTexte = (v) => (Array.isArray(v) ? v.join("\n") : String(v ?? ""));
  const depuisTexte = (brut, defaut) => (Array.isArray(defaut) ? brut.split("\n").map((l) => l.trim()).filter(Boolean) : brut.trim());
  const memeTexte = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function visible(e) {
    if (cacherValides && statutDe(e.cle) === "valide") return false;
    if (nouveauxSeuls && statutDe(e.cle) !== "nouveau") return false;
    return true;
  }

  async function chargerEtat() {
    const r = await fetch(`${base}/etat/${encodeURIComponent(jeu)}`, { cache: "no-store" });
    etat = r.ok ? await r.json() : {};
  }

  function appliqueLocal(cle) {
    if (modifDe(cle)) modifs[cle] = etat[cle].v;
    else delete modifs[cle];
    appliquer(cle, modifDe(cle) ? etat[cle].v : null);
  }

  function msg(t, ok = false) {
    const el = boite.querySelector("#atMsg");
    if (el) {
      el.textContent = t;
      el.style.color = ok ? "#9fe2a8" : "#ff9a8a";
    }
  }

  function vueConnexion(erreur) {
    boite.innerHTML = `<b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b>
      <p style="margin:0;color:#a79cad">Mot de passe de l'éditeur.</p>
      <input id="atPwd" type="password" autocomplete="current-password" style="${CHAMP}">
      <div style="display:flex;gap:8px"><button id="atOk" style="${BTN}">Entrer</button><button id="atX" style="${BTN2}">Fermer</button></div>
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#ff9a8a">${erreur ? "Mot de passe incorrect." : ""}</p>`;
    const entrer = async () => {
      const v = boite.querySelector("#atPwd").value;
      try {
        const r = await fetch(`${base}/auth`, { headers: { "X-Common-Password": v } });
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

  function vueEditeur() {
    const liste = filtrer(registre, recherche);
    const groupes = new Map();
    for (const e of liste) {
      const s = salleDe(e.cle);
      if (!groupes.has(s)) groupes.set(s, []);
      groupes.get(s).push(e);
    }
    const nbNouveaux = registre.filter((e) => statutDe(e.cle) === "nouveau").length;
    const nbValides = registre.length - nbNouveaux;

    const colonneGauche = [...groupes.entries()]
      .map(([s, items]) => {
        const aff = items.filter(visible);
        const ouverte = recherche.trim() !== "" || salles.get(s) === true; // repliées par défaut ; ouvertes pendant une recherche
        return `<div style="border:1px solid #2a2433;border-radius:8px;overflow:hidden">
          <button data-salle="${ECHAP(s)}" style="${BTN2};border:0;border-radius:0;width:100%;text-align:left;display:flex;justify-content:space-between">
            <span>${ouverte ? "▾" : "▸"} ${ECHAP(s)}</span><span style="color:#a79cad">${aff.length}/${items.length}</span></button>
          ${ouverte ? aff.map((e) => {
            const nouv = statutDe(e.cle) === "nouveau";
            const cur = versTexte(valeurDe(e));
            return `<button data-cle="${ECHAP(e.cle)}" style="display:grid;gap:2px;width:100%;text-align:left;border:0;border-top:1px solid #2a2433;padding:7px 9px;background:${e.cle === sel ? "#2a2433" : "transparent"};color:#f3ece1;cursor:pointer;font:inherit">
              <span style="font-size:.75rem;color:#a79cad">${nouv ? "🆕 " : "✔ "}${ECHAP(e.cle)}${modifDe(e.cle) ? " · modifié" : ""}</span>
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${ECHAP(cur)}</span></button>`;
          }).join("") : ""}
        </div>`;
      })
      .join("") || '<p style="color:#a79cad;margin:0">Aucun texte ne correspond.</p>';

    const e = registre.find((x) => x.cle === sel);
    const droite = e
      ? `<div style="display:grid;gap:8px;align-content:start">
          <div style="font-size:.78rem;color:#a79cad">${ECHAP(e.cle)} · ${statutDe(e.cle) === "valide" ? "✔ validé" : "🆕 à valider"}${modifDe(e.cle) ? " · modifié" : ""}</div>
          <div style="font-size:.85rem;color:#a79cad">Texte d'origine : <span style="color:#f3ece1">${ECHAP(versTexte(e.defaut))}</span></div>
          <textarea id="atTexte" rows="${Array.isArray(e.defaut) ? 6 : 4}" style="${CHAMP}">${ECHAP(versTexte(valeurDe(e)))}</textarea>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button data-act="enregistrer" style="${BTN2}">Enregistrer</button>
            <button data-act="valider" style="${BTN}">Valider</button>
            ${modifDe(e.cle) ? `<button data-act="supprimer" style="${BTN2}">Supprimer la modification</button>` : ""}
          </div>
        </div>`
      : '<p style="color:#a79cad;margin:0">Choisissez un texte à gauche.</p>';

    boite.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b>
        <span style="font-size:.85rem;color:#a79cad">🆕 ${nbNouveaux} à valider · ✔ ${nbValides} validés</span>
        <button id="atX" style="${BTN2}">Fermer</button></div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input id="atFind" type="search" placeholder="Chercher…" value="${ECHAP(recherche)}" style="${CHAMP};width:auto;flex:1;min-width:180px">
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="atCacher" ${cacherValides ? "checked" : ""}> Cacher les validés</label>
        <label style="display:flex;gap:4px;align-items:center"><input type="checkbox" id="atNouv" ${nouveauxSeuls ? "checked" : ""}> Nouveaux seulement</label>
      </div>
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#9fe2a8"></p>
      <div id="commonEditeurCorps" style="display:grid;grid-template-columns:minmax(260px,2fr) 3fr;gap:12px;align-items:start">
        <div style="display:grid;gap:8px;align-content:start;max-height:calc(100vh - 230px);min-height:200px;overflow:auto;padding-right:4px">${colonneGauche}</div>
        <div style="border:1px solid #2a2433;border-radius:8px;padding:12px;position:sticky;top:0">${droite}</div>
      </div>`;

    boite.querySelector("#atX").onclick = fermer;
    boite.querySelector("#atFind").oninput = (ev) => {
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
    boite.querySelectorAll("[data-salle]").forEach((b) => {
      b.onclick = () => {
        const s = b.dataset.salle;
        salles.set(s, salles.get(s) !== true);
        vueEditeur();
      };
    });
    boite.querySelectorAll("[data-cle]").forEach((b) => {
      b.onclick = () => {
        sel = b.dataset.cle;
        vueEditeur();
      };
    });
    if (e) {
      boite.querySelectorAll("[data-act]").forEach((b) => {
        b.onclick = () => action(e, b.dataset.act);
      });
    }
  }

  async function action(e, act) {
    const texte = boite.querySelector("#atTexte").value;
    if (act === "supprimer") return supprimer(e);
    if (act === "enregistrer") {
      const v = depuisTexte(texte, e.defaut);
      if (memeTexte(v, e.defaut) && !modifDe(e.cle)) return msg("Aucune modification à enregistrer.");
      return envoyer(e, { v: memeTexte(v, e.defaut) ? null : v, valide: false }, "Enregistré : à valider.");
    }
    if (act === "valider") {
      const v = depuisTexte(texte, e.defaut);
      const sansChangement = memeTexte(v, e.defaut);
      return envoyer(e, { v: sansChangement ? null : v, valide: true }, "Validé. Le texte est publié.");
    }
  }

  async function envoyer(e, corps, ok) {
    const url = `${base}/textes/${encodeURIComponent(jeu)}/${encodeURIComponent(e.cle)}`;
    try {
      const r = await fetch(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "X-Common-Password": mdp },
        body: JSON.stringify(corps),
      });
      if (r.status === 401) {
        mdp = "";
        return vueConnexion(true);
      }
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        return msg(d.error || `Échec (${r.status})`);
      }
      await chargerEtat();
      appliqueLocal(e.cle);
      vueEditeur();
      msg(ok, true);
    } catch {
      msg("Serveur injoignable.");
    }
  }

  async function supprimer(e) {
    const url = `${base}/textes/${encodeURIComponent(jeu)}/${encodeURIComponent(e.cle)}`;
    try {
      const r = await fetch(url, { method: "DELETE", headers: { "X-Common-Password": mdp } });
      if (r.status === 401) {
        mdp = "";
        return vueConnexion(true);
      }
      if (!r.ok) return msg(`Échec (${r.status})`);
      await chargerEtat();
      appliqueLocal(e.cle);
      vueEditeur();
      msg("Modification supprimée : retour au texte d'origine.", true);
    } catch {
      msg("Serveur injoignable.");
    }
  }

  vueConnexion(false);
  return { fermer };
}
