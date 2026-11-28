// Stockage des textes : une table commune, une ligne par (jeu, clé).
// Deux implémentations au même contrat :
//   all(jeu) -> { clé: valeur }
//   set(jeu, clé, valeur, auteur)   (valeur null = suppression)
//
// Table PostgreSQL (créée par init()) :
//   textes(jeu text, k text, v jsonb, par text, quand timestamptz, primary key (jeu, k))

export class MemoryStore {
  constructor() {
    this.lignes = new Map(); // "jeu\u0000clé" -> { v, par, quand }
  }
  async init() {}
  async all(jeu) {
    const out = {};
    for (const [cle, l] of this.lignes) {
      const [j, k] = cle.split("\u0000");
      if (j === jeu) out[k] = l.v;
    }
    return out;
  }
  async set(jeu, k, v, par, quand = new Date()) {
    const cle = `${jeu}\u0000${k}`;
    if (v === null) this.lignes.delete(cle);
    else this.lignes.set(cle, { v, par, quand });
  }
}

export class PgStore {
  constructor(pool) {
    this.pool = pool;
  }
  async init() {
    await this.pool.query(`
      create table if not exists textes (
        jeu text not null,
        k text not null,
        v jsonb not null,
        par text not null default '',
        quand timestamptz not null default now(),
        primary key (jeu, k)
      )`);
  }
  async all(jeu) {
    const { rows } = await this.pool.query("select k, v from textes where jeu = $1", [jeu]);
    return Object.fromEntries(rows.map((r) => [r.k, r.v]));
  }
  async set(jeu, k, v, par) {
    if (v === null) {
      await this.pool.query("delete from textes where jeu = $1 and k = $2", [jeu, k]);
      return;
    }
    await this.pool.query(
      `insert into textes (jeu, k, v, par, quand) values ($1, $2, $3, $4, now())
       on conflict (jeu, k) do update set v = excluded.v, par = excluded.par, quand = now()`,
      [jeu, k, JSON.stringify(v), par],
    );
  }
}
