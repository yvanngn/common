# Atelier de textes

Service commun aux jeux de zedtk.com pour modifier les textes (répliques, dialogues, descriptions) sans republier le jeu.
Les modifications sont enregistrées dans PostgreSQL et appliquées aux joueurs au chargement suivant.

## Ce qu'il y a dans ce dépôt

- `server/` : API HTTP sans framework (`node:http`) et stockage (`store.mjs`). Tests : `npm test`.
- `client/atelier.mjs` : côté jeu, charge les modifications et les applique aux données. Sans réseau, le jeu garde ses textes d'origine.
- `deploy/` : service systemd, bloc nginx et script d'installation unique sur le VPS.
- `.github/workflows/deploy-atelier.yml` : tests puis déploiement à chaque push sur `main`.

## API

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/api/textes/<jeu>` | non | toutes les modifications du jeu : `{ clé: valeur }` |
| PUT | `/api/textes/<jeu>/<clé>` | oui | corps `{ "v": "texte" }` ou `{ "v": ["réplique 1", "réplique 2"] }` |
| DELETE | `/api/textes/<jeu>/<clé>` | oui | retour à la valeur d'origine du build |
| GET | `/api/auth` | oui | vérifie le mot de passe |

L'authentification passe par l'en-tête `X-Atelier-Password`, comparé à la variable `ATELIER_PASSWORD`. Sans elle, l'écriture est refusée (503). Après 20 échecs par adresse, les tentatives sont bloquées 15 minutes.

## Données

Une seule table, `textes (jeu, k, v jsonb, par, quand)`, avec une ligne par jeu et par clé. Un jeu ne voit que ses propres lignes. Les clés suivent le chemin dans les données du jeu (par exemple `chambre.reveil`), ce qui permet de les retrouver quand on modifie le code.

## Décisions

- Un seul service pour tous les jeux, parce que la plupart sont des pages statiques sans backend.
- Lecture publique, écriture protégée : les joueurs voient les modifications, seul l'éditeur écrit.
- Le contenu n'est pas interprété : le service ne connaît ni les personnages ni les scènes. Chaque jeu décide comment appliquer ses clés.
- Les jeux embarquent `client/atelier.mjs` au moment du build ; ils ne dépendent pas de ce dépôt à l'exécution.

## À venir

L'interface d'édition (liste par catégorie, validation des textes nouveaux, visualisation) reprendra l'éditeur de Farmwest, avec un adaptateur par jeu.

## Développement

```sh
npm test            # tests du serveur et du client, sans base ni réseau
PORT=3200 node server/main.mjs   # sans DATABASE_URL : stockage en mémoire, pour essayer
```
