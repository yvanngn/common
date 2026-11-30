// Stockage des textes : une table commune, une ligne par (jeu, clé) modifiée ou validée.
// Deux implémentations au même contrat :
//   all(jeu)                       -> { clé: valeur }                 (modifications publiées, v non nul)
//   etat(jeu)                      -> { clé: { v, statut, par, quand } }   (tout, pour l'éditeur)
//   set(jeu, clé, { v, statut }, auteur)   (v null = pas de modification, seulement une validation)
//   remove(jeu, clé)               -> retour au texte d'origine et à l'état « nouveau »
//   validesDe(jeu)                 -> [empreinte, ...]   (textes relus une fois, par empreinte : voir hash.mjs)
//   validesAjouter(jeu, [h], par)  /  validesRetirer(jeu, [h])
//   prixDe(jeu) -> { id: prix }  /  prixSet(jeu, id, v, par)  /  prixRemove(jeu, id)   (prix des objets, pour les jeux qui en ont)
//
// statut : 'nouveau' (à valider) ou 'valide'. Une clé sans ligne est « nouveau ».
//
// Table PostgreSQL (créée et mise à jour par init()) :
//   textes(jeu text, k text, v jsonb null, statut text, par text, quand timestamptz, primary key (jeu, k))

export class MemoryStore {
  constructor() {
    this.lignes = new Map(); // "jeu\u0000clé" -> { v, statut, par, quand }
    this.valides = new Map(); // jeu -> Map(empreinte -> { par, quand })
  }
  async init() {}
  async all(jeu) {
    const out = {};
    for (const [cle, l] of this.lignes) {
      const [j, k] = cle.split("\u0000");
      if (j === jeu && l.v !== null) out[k] = l.v;
    }
    return out;
  }
  async etat(jeu) {
    const out = {};
    for (const [cle, l] of this.lignes) {
      const [j, k] = cle.split("\u0000");
      if (j === jeu) out[k] = { v: l.v, statut: l.statut, par: l.par, quand: l.quand.toISOString() };
    }
    return out;
  }
  async set(jeu, k, { v, statut }, par, quand = new Date()) {
    this.lignes.set(`${jeu}\u0000${k}`, { v, statut, par, quand });
  }
  async remove(jeu, k) {
    this.lignes.delete(`${jeu}\u0000${k}`);
  }
  // Prix des objets (jeux qui ont des objets et des prix : onglet « Prix » de l'éditeur). Générique : le service ne connaît pas les objets.
  async prixDe(jeu) {
    return Object.fromEntries([...(this.prix?.get(jeu) || new Map())].map(([id, l]) => [id, l.v]));
  }
  async prixSet(jeu, id, v, par, quand = new Date()) {
    this.prix ||= new Map();
    if (!this.prix.has(jeu)) this.prix.set(jeu, new Map());
    this.prix.get(jeu).set(id, { v, par, quand });
  }
  async prixRemove(jeu, id) {
    this.prix?.get(jeu)?.delete(id);
  }
  async validesDe(jeu) {
    return [...(this.valides.get(jeu) || new Map()).keys()];
  }
  async validesAjouter(jeu, hs, par, quand = new Date()) {
    if (!this.valides.has(jeu)) this.valides.set(jeu, new Map());
    for (const h of hs) this.valides.get(jeu).set(h, { par, quand });
  }
  async validesRetirer(jeu, hs) {
    for (const h of hs) this.valides.get(jeu)?.delete(h);
  }
}

export class PgStore {
  constructor(pool) {
    this.pool = pool;
  }
  async init() {
    await this.pool.query(`
      create table if not exists textes_valides (
        jeu text not null,
        h text not null,
        par text not null default '',
        quand timestamptz not null default now(),
        primary key (jeu, h)
      )`);
    await this.pool.query(`
      create table if not exists textes (
        jeu text not null,
        k text not null,
        v jsonb,
        statut text not null default 'nouveau',
        par text not null default '',
        quand timestamptz not null default now(),
        primary key (jeu, k)
      )`);
    await this.pool.query(`
      create table if not exists prix (
        jeu text not null,
        id text not null,
        v double precision not null,
        par text not null default '',
        quand timestamptz not null default now(),
        primary key (jeu, id)
      )`);
    // Mises à jour pour les bases créées avant les statuts
    await this.pool.query("alter table textes alter column v drop not null");
    await this.pool.query("alter table textes add column if not exists statut text not null default 'nouveau'");
  }
  async all(jeu) {
    const { rows } = await this.pool.query("select k, v from textes where jeu = $1 and v is not null", [jeu]);
    return Object.fromEntries(rows.map((r) => [r.k, r.v]));
  }
  async etat(jeu) {
    const { rows } = await this.pool.query(
      "select k, v, statut, par, quand from textes where jeu = $1",
      [jeu],
    );
    return Object.fromEntries(rows.map((r) => [r.k, { v: r.v, statut: r.statut, par: r.par, quand: r.quand.toISOString() }]));
  }
  async set(jeu, k, { v, statut }, par) {
    await this.pool.query(
      `insert into textes (jeu, k, v, statut, par, quand) values ($1, $2, $3, $4, $5, now())
       on conflict (jeu, k) do update set v = excluded.v, statut = excluded.statut, par = excluded.par, quand = now()`,
      [jeu, k, v === null ? null : JSON.stringify(v), statut, par],
    );
  }
  async remove(jeu, k) {
    await this.pool.query("delete from textes where jeu = $1 and k = $2", [jeu, k]);
  }
  async prixDe(jeu) {
    const { rows } = await this.pool.query("select id, v from prix where jeu = $1", [jeu]);
    return Object.fromEntries(rows.map((r) => [r.id, Number(r.v)]));
  }
  async prixSet(jeu, id, v, par) {
    await this.pool.query(
      `insert into prix (jeu, id, v, par, quand) values ($1, $2, $3, $4, now())
       on conflict (jeu, id) do update set v = excluded.v, par = excluded.par, quand = now()`,
      [jeu, id, v, par],
    );
  }
  async prixRemove(jeu, id) {
    await this.pool.query("delete from prix where jeu = $1 and id = $2", [jeu, id]);
  }
  async validesDe(jeu) {
    const { rows } = await this.pool.query("select h from textes_valides where jeu = $1", [jeu]);
    return rows.map((r) => r.h);
  }
  async validesAjouter(jeu, hs, par) {
    if (!hs.length) return;
    await this.pool.query(
      `insert into textes_valides (jeu, h, par, quand) select $1, h, $3, now() from unnest($2::text[]) as h
       on conflict (jeu, h) do nothing`,
      [jeu, hs, par],
    );
  }
  async validesRetirer(jeu, hs) {
    if (!hs.length) return;
    await this.pool.query("delete from textes_valides where jeu = $1 and h = any($2::text[])", [jeu, hs]);
  }
}
