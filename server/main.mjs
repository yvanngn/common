// Lancement du service : node server/main.mjs
// Variables : PORT (3200), DATABASE_URL (PostgreSQL), COMMON_PASSWORD (écriture des textes ;
//   ATELIER_PASSWORD accepté pendant la transition), ACCES_NOEL_PASSWORD, ACCES_WITCHROK_PASSWORD,
//   ACCES_COCOTTE_PASSWORD (mots de passe des jeux protégés), ACCES_SECRET (signature des cookies).
// Sans DATABASE_URL, le service démarre avec une mémoire volatile (utile pour essayer, pas pour la production).
import { createApp } from "./index.mjs";
import { MemoryStore, PgStore } from "./store.mjs";
import { createAcces } from "./acces.mjs";

const port = Number(process.env.PORT || 3200);
let store;
if (process.env.DATABASE_URL) {
  const { default: pg } = await import("pg");
  store = new PgStore(new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4 }));
} else {
  console.warn("DATABASE_URL absent : stockage en mémoire, les modifications seront perdues au redémarrage.");
  store = new MemoryStore();
}
await store.init();
const password = process.env.COMMON_PIN || "1984";   // 03/12 (l'utilisateur) : code PIN à chiffres, le même pour tous les jeux (avant : COMMON_PASSWORD)
if (!password) console.warn("COMMON_PASSWORD absent : lecture seule.");
const acces = createAcces({
  mots: {
    noel: process.env.ACCES_NOEL_PASSWORD,
    witchrok: process.env.ACCES_WITCHROK_PASSWORD,
    cocotte: process.env.ACCES_COCOTTE_PASSWORD,
  },
  secret: process.env.ACCES_SECRET,
});
createApp({ store, password, acces }).listen(port, "127.0.0.1", () => {
  console.log(`Common sur 127.0.0.1:${port}`);
});
