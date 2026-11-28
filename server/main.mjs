// Lancement du service : node server/main.mjs
// Variables : PORT (3200), DATABASE_URL (PostgreSQL), ATELIER_PASSWORD (écriture)
// Sans DATABASE_URL, le service démarre avec une mémoire volatile (utile pour essayer, pas pour la production).
import { createApp } from "./index.mjs";
import { MemoryStore, PgStore } from "./store.mjs";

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
const password = process.env.ATELIER_PASSWORD || "";
if (!password) console.warn("ATELIER_PASSWORD absent : lecture seule.");
createApp({ store, password }).listen(port, "127.0.0.1", () => {
  console.log(`Atelier de textes sur 127.0.0.1:${port}`);
});
