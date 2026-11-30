// Produit dist/common.js : un script classique (sans import/export) qui expose window.COMMON.
// Les jeux l'embarquent tel quel dans leur build (une page = un fichier, comme avant).
//   node tools/build.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const FICHIERS = ["client/logique.mjs", "client/chargement.mjs", "client/textes.mjs", "client/editeur.mjs"];
const EXPORTS = ["creerTextes", "valeurValide", "ouvrirEditeur", "valeurAffichee", "estModifie", "filtrer",
  "chargerTextes", "chargerPrix", "appliquerTextes", "appliquerDans", "salleDe", "hacher", "estNouvelle", "lignesNouvelles", "statutChamp", "champVisible", "resume"];

export function construire() {
  const corps = FICHIERS.map((f) => {
    const src = readFileSync(join(racine, f), "utf8");
    return src
      .split("\n")
      .filter((l) => !/^import\s.*from\s.*;\s*$/.test(l))
      .map((l) => l.replace(/^export\s+/, ""))
      .join("\n");
  }).join("\n\n");
  return `/* Common (généré par tools/build.mjs depuis common/client). Ne pas éditer. */
window.COMMON = (() => {
${corps}
return { ${EXPORTS.join(", ")} };
})();
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(join(racine, "dist"), { recursive: true });
  writeFileSync(join(racine, "dist/common.js"), construire());
  console.log("dist/common.js écrit");
}
