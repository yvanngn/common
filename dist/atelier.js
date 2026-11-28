/* Atelier de textes (généré par tools/build-plain.mjs depuis atelier-textes/client). Ne pas éditer. */
window.ATELIER = (() => {
// Côté jeu : charge les modifications des textes et les applique aux données du jeu.
// Le build embarque les textes d'origine ; au démarrage, le jeu demande les modifications.
// Sans réseau (ou si l'API ne répond pas), le jeu garde ses textes d'origine : rien ne casse.
//
//   import { chargerTextes, appliquerTextes } from './atelier.mjs';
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
//   ouvrirEditeur({ jeu, registre, modifs, appliquer, base })
//     registre : [{ cle, defaut }] (généré au build depuis les appels TX)
//     modifs   : objet des modifications en cours (mis à jour après chaque enregistrement)
//     appliquer(cle, valeur|null) : met le texte à jour dans le jeu sans recharger la page
//
// Pas de dépendance, styles en ligne : le menu du jeu n'a pas besoin de CSS supplémentaire.

const ECHAP = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Texte affiché pour une clé : la modification si elle existe, sinon le défaut. */
function valeurAffichee(cle, defaut, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle) ? modifs[cle] : defaut;
}

function estModifie(cle, modifs) {
  return Object.prototype.hasOwnProperty.call(modifs, cle);
}

/** Filtre le registre par mot (insensible à la casse, sur la clé et le texte). */
function filtrer(registre, recherche) {
  const r = String(recherche || "").trim().toLowerCase();
  if (!r) return registre;
  return registre.filter((e) => e.cle.toLowerCase().includes(r) || String(e.defaut).toLowerCase().includes(r));
}

function ouvrirEditeur({ jeu, registre, modifs, appliquer, base = "/atelier/api", titre = "Textes du jeu" }) {
  const ov = document.createElement("div");
  ov.id = "atelierEditeur";
  ov.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.85);display:flex;align-items:flex-start;justify-content:center;padding:16px;overflow:auto;font:14px/1.4 system-ui,sans-serif;color:#f3ece1";
  const boite = document.createElement("div");
  boite.style.cssText = "background:#17141d;border:1px solid #2a2433;border-radius:10px;width:min(820px,100%);padding:16px;display:grid;gap:10px";
  ov.appendChild(boite);
  document.body.appendChild(ov);

  let mdp = "";
  const fermer = () => ov.remove();
  const msg = (t, ok = false) => {
    const el = boite.querySelector("#atMsg");
    if (el) {
      el.textContent = t;
      el.style.color = ok ? "#9fe2a8" : "#ff9a8a";
    }
  };

  function vueConnexion(erreur) {
    boite.innerHTML = `<b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b>
      <p style="margin:0;color:#a79cad">Mot de passe de l'éditeur.</p>
      <input id="atPwd" type="password" autocomplete="current-password" style="font:inherit;padding:8px;border-radius:6px;border:1px solid #2a2433;background:#0e0c12;color:#f3ece1">
      <div style="display:flex;gap:8px"><button id="atOk" style="${BTN}">Entrer</button><button id="atX" style="${BTN2}">Fermer</button></div>
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#ff9a8a">${erreur ? "Mot de passe incorrect." : ""}</p>`;
    const entrer = async () => {
      const v = boite.querySelector("#atPwd").value;
      try {
        const r = await fetch(`${base}/auth`, { headers: { "X-Atelier-Password": v } });
        if (!r.ok) return vueConnexion(true);
        mdp = v;
        vueListe();
      } catch {
        msg("Serveur injoignable.");
      }
    };
    boite.querySelector("#atOk").onclick = entrer;
    boite.querySelector("#atPwd").onkeydown = (e) => { if (e.key === "Enter") entrer(); };
    boite.querySelector("#atX").onclick = fermer;
    boite.querySelector("#atPwd").focus();
  }

  function vueListe(recherche = "", cleOuverte = null) {
    const liste = filtrer(registre, recherche);
    const lignes = liste
      .map((e) => {
        const ouvert = e.cle === cleOuverte;
        const cur = valeurAffichee(e.cle, e.defaut, modifs);
        const mod = estModifie(e.cle, modifs);
        return `<div data-k="${ECHAP(e.cle)}" style="border:1px solid ${mod ? "#f5b841" : "#2a2433"};border-radius:6px;padding:8px;display:grid;gap:6px">
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:.78rem;color:#a79cad"><span>${ECHAP(e.cle)}</span><span>${mod ? "modifié" : ""}</span></div>
          <div style="${ouvert ? "" : "white-space:nowrap;overflow:hidden;text-overflow:ellipsis"}" class="apercu">${ECHAP(Array.isArray(cur) ? cur.join(" / ") : cur)}</div>
          ${ouvert ? `<textarea rows="3" style="font:inherit;padding:6px;border-radius:6px;border:1px solid #2a2433;background:#0e0c12;color:#f3ece1">${ECHAP(Array.isArray(cur) ? cur.join("\n") : cur)}</textarea>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button data-act="save" style="${BTN}">Enregistrer</button>
            ${mod ? `<button data-act="reset" style="${BTN2}">Revenir au texte d'origine</button>` : ""}
            <button data-act="close" style="${BTN2}">Fermer</button>
          </div>
          <div style="font-size:.78rem;color:#a79cad">Texte d'origine : ${ECHAP(e.defaut)}</div>` : ""}
        </div>`;
      })
      .join("");
    boite.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <b style="font-size:1.05rem">✏️ ${ECHAP(titre)}</b><button id="atX" style="${BTN2}">Fermer</button></div>
      <input id="atFind" type="search" placeholder="Chercher un mot…" value="${ECHAP(recherche)}" style="font:inherit;padding:8px;border-radius:6px;border:1px solid #2a2433;background:#0e0c12;color:#f3ece1">
      <p id="atMsg" style="margin:0;min-height:1.4em;color:#9fe2a8"></p>
      <div style="display:grid;gap:8px;max-height:60vh;overflow:auto">${lignes || '<p style="color:#a79cad">Aucun texte ne correspond.</p>'}</div>`;
    boite.querySelector("#atX").onclick = fermer;
    const find = boite.querySelector("#atFind");
    find.oninput = () => vueListe(find.value, cleOuverte);
    boite.querySelectorAll("[data-k]").forEach((bloc) => {
      const k = bloc.dataset.k;
      if (k === cleOuverte) {
        bloc.querySelector('[data-act="close"]').onclick = () => vueListe(recherche, null);
        const r = bloc.querySelector('[data-act="reset"]');
        if (r) r.onclick = () => enregistrer(k, null, recherche);
        bloc.querySelector('[data-act="save"]').onclick = () => {
          const brut = bloc.querySelector("textarea").value;
          const e = registre.find((x) => x.cle === k);
          const v = Array.isArray(e.defaut) ? brut.split("\n").filter((l) => l.trim() !== "") : brut.trim();
          enregistrer(k, v, recherche);
        };
      } else {
        bloc.querySelector(".apercu").parentElement.style.cursor = "pointer";
        bloc.onclick = () => vueListe(recherche, k);
      }
    });
    if (cleOuverte) boite.querySelector(`[data-k="${CSS.escape(cleOuverte)}"] textarea`)?.focus();
  }

  async function enregistrer(cle, v, recherche) {
    const url = `${base}/textes/${encodeURIComponent(jeu)}/${encodeURIComponent(cle)}`;
    try {
      const r =
        v === null
          ? await fetch(url, { method: "DELETE", headers: { "X-Atelier-Password": mdp } })
          : await fetch(url, {
              method: "PUT",
              headers: { "Content-Type": "application/json", "X-Atelier-Password": mdp },
              body: JSON.stringify({ v }),
            });
      if (r.status === 401) {
        mdp = "";
        return vueConnexion(true);
      }
      if (!r.ok) {
        const d = await r.json().catch(() => ({}));
        return msgListe(d.error || `Échec (${r.status})`);
      }
      if (v === null) delete modifs[cle];
      else modifs[cle] = v;
      appliquer(cle, v);
      vueListe(recherche, null);
      msgListe("Enregistré. Le changement est visible dans le jeu.", true);
    } catch {
      msgListe("Serveur injoignable.");
    }
  }

  function msgListe(t, ok = false) {
    const el = boite.querySelector("#atMsg");
    if (el) {
      el.textContent = t;
      el.style.color = ok ? "#9fe2a8" : "#ff9a8a";
    }
  }

  vueConnexion(false);
  return { fermer };
}

const BTN = "font:inherit;font-weight:600;padding:7px 12px;border:0;border-radius:6px;background:#f5b841;color:#1a1410;cursor:pointer";
const BTN2 = "font:inherit;padding:7px 12px;border:1px solid #2a2433;border-radius:6px;background:transparent;color:#f3ece1;cursor:pointer";

return { creerTextes, valeurValide, ouvrirEditeur, valeurAffichee, estModifie, filtrer, chargerTextes, appliquerTextes, appliquerDans };
})();
