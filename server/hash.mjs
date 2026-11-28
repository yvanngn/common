// Même empreinte que client/logique.mjs (et que farmwest) : le serveur calcule les empreintes des textes validés.
// Une modification de cette formule invalide toutes les validations enregistrées.
export function hacher(texte) {
  let h = 5381;
  const s = String(texte ?? "").normalize("NFC").trim();
  for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  return h.toString(36) + s.length.toString(36);
}
