// Produit dist/atelier.js : un script classique (sans import/export) qui expose window.ATELIER.
// Les jeux l'embarquent tel quel dans leur build (une page = un fichier, comme avant).
//   node tools/build-plain.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..");
const FICHIERS = ["client/atelier.mjs", "client/textes.mjs", "client/editeur.mjs"];
const EXPORTS = ["creerTextes", "valeurValide", "ouvrirEditeur", "valeurAffichee", "estModifie", "filtrer",
  "chargerTextes", "appliquerTextes", "appliquerDans"];

export function construire() {
  const corps = FICHIERS.map((f) => {
    const src = readFileSync(join(racine, f), "utf8");
    return src
      .split("\n")
      .filter((l) => !/^import\s.*from\s.*;\s*$/.test(l))
      .map((l) => l.replace(/^export\s+/, ""))
      .join("\n");
  }).join("\n\n");
  return `/* Atelier de textes (généré par tools/build-plain.mjs depuis atelier-textes/client). Ne pas éditer. */
window.ATELIER = (() => {
${corps}
return { ${EXPORTS.join(", ")} };
})();
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(join(racine, "dist"), { recursive: true });
  writeFileSync(join(racine, "dist/atelier.js"), construire());
  console.log("dist/atelier.js écrit");
}
