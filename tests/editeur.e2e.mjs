// Test navigateur de l'éditeur (Playwright requis) : node tests/editeur.e2e.mjs
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
const ici = dirname(fileURLToPath(import.meta.url));
import { createApp } from "../server/index.mjs";
import { MemoryStore } from "../server/store.mjs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const MDP = "yvan";
const api = createApp({ store: new MemoryStore(), password: MDP });
const page = `<!DOCTYPE html><html><body><div id="zone"></div><script src="/common.js"></script>
<script>
const registre=[{cle:"chambre.reveil",defaut:"Bonjour."},{cle:"chambre.liste",defaut:["Une réplique.","Deux répliques."],categorie:"conversation"},{cle:"bar.x",defaut:"Salut ami."}];
const modifs={};
window.ouvrir=()=>COMMON.ouvrirEditeur({jeu:"e2e",registre,modifs,appliquer:(k,v)=>{window.dernier=[k,v];},base:"/api",titre:"Test",seuil:3});
</script></body></html>`;
const srv = createServer((req, res) => {
  if (req.url.startsWith("/api/")) return api.emit("request", req, res);
  if (req.url === "/common.js") { res.setHeader("Content-Type","application/javascript; charset=utf-8"); return res.end(readFileSync(join(ici, "../dist/common.js"))); }
  res.setHeader("Content-Type","text/html; charset=utf-8"); res.end(page);
});
await new Promise(r => srv.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
const errs = []; p.on("pageerror", e => errs.push(e.message)); p.on("dialog", d => d.accept());
await p.goto(base + "/"); await p.evaluate(() => ouvrir());
const ok = []; const check = (c, m) => { ok.push([c, m]); console.log(c ? "OK  " : "KO  ", m); };
await p.fill("#atPwd", "mauvais"); await p.press("#atPwd", "Enter"); await p.waitForTimeout(300);
check(await p.textContent("#atMsg") === "Mot de passe incorrect.", "mauvais mot de passe refusé");
await p.fill("#atPwd", MDP); await p.press("#atPwd", "Enter"); await p.waitForTimeout(400);
check(await p.isVisible("#atVueNouv"), "connexion puis éditeur");
check((await p.textContent("#atVueNouv")).includes("(4)"), "compteur À valider : 4 lignes");
// salles repliées par défaut : on ouvre « chambre »
await p.click('[data-salle="chambre"]'); await p.waitForTimeout(100);
await p.click('[data-cle="chambre.liste"]'); await p.waitForTimeout(100);
check((await p.locator('[data-ok]').count()) === 2, "liste : une validation par ligne nouvelle");
await p.locator('[data-ok="0"]').click(); await p.waitForTimeout(300);
check((await p.locator('[data-ok]').count()) === 1, "après ✅ sur la 1re ligne : 1 reste à valider");
await p.click('[data-act="valider"]'); await p.waitForTimeout(300);
check((await p.locator('[data-ok]').count()) === 0 && (await p.textContent("#atMsg")).includes("validé"), "Tout valider : plus rien à valider");
// filtre « cacher les validés » : le champ entièrement validé disparaît
check((await p.locator('[data-cle="chambre.liste"]').count()) === 0, "cacher les validés : champ validé masqué");
// modifier une ligne puis enregistrer -> redevient à valider
await p.click('[data-cle="chambre.reveil"]'); await p.waitForTimeout(100);
await p.locator('textarea[data-ligne="0"]').fill("Bonsoir."); await p.waitForTimeout(100);
await p.click('[data-act="enregistrer"]'); await p.waitForTimeout(300);
check((await p.textContent("#atMsg")).includes("Enregistré"), "enregistrer une modification");
check((await p.evaluate(() => window.dernier)).join("|") === "chambre.reveil|Bonsoir.", "modification appliquée au jeu");
// ajout / suppression de ligne sur une liste
await p.click('[data-salle="bar"]'); await p.waitForTimeout(100);
await p.click('[data-cle="bar.x"]'); await p.waitForTimeout(100);
// vue À valider
await p.click("#atVueNouv"); await p.waitForTimeout(150);
check((await p.locator("[data-salle]").count()) >= 1 && (await p.locator("[data-cle]").count()) >= 1, "vue À valider affiche les textes non relus");
await p.click("#atVueNouv"); await p.waitForTimeout(150);
// résumé
await p.click("#atVueRes"); await p.waitForTimeout(150);
check((await p.locator("[data-salle-res]").count()) === 2, "résumé : une ligne par salle");
check((await p.locator("[data-salle-res]").first().textContent()).length > 0, "résumé : contenu");
await p.click('[data-salle-res="chambre"]'); await p.waitForTimeout(150);
check(await p.isVisible('textarea[data-ligne="0"]'), "clic sur une salle du résumé ouvre le texte");
// responsive
await p.setViewportSize({ width: 420, height: 800 }); await p.waitForTimeout(150);
const cols = await p.evaluate(() => getComputedStyle(document.getElementById("commonEditeurCorps")).gridTemplateColumns.split(" ").length);
check(cols === 1, "téléphone : une colonne");
check(errs.length === 0, "aucune erreur JS " + errs.join(" / "));
await b.close(); srv.close(); api.close?.();
const ko = ok.filter(x => !x[0]).length; console.log(ko ? `${ko} échec(s)` : "tout OK"); process.exit(ko ? 1 : 0);
