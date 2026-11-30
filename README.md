# Common

Services communs aux jeux de zedtk.com. Un seul service sur le VPS, plusieurs fonctions :

1. **Textes éditables** : les jeux lisent les modifications des textes (répliques, descriptions) et l'éditeur les enregistre dans PostgreSQL. Les joueurs les voient au chargement suivant, sans republier le jeu.
2. **Accès aux jeux protégés** : formulaire de mot de passe et cookie signé pour les jeux qui en ont besoin (La cocotte à Gégé, Witch'rok, Un Noël au Vietnam).

Le code de sprite-editor n'a plus de rôle dans ces accès : la galerie de Trotteur reste dans son propre dépôt.

## Ce qu'il y a dans ce dépôt

- `server/index.mjs` : API des textes, sans framework (`node:http`). `server/store.mjs` : stockage (PostgreSQL ou mémoire). `server/main.mjs` : lancement.
- `server/acces.mjs` : formulaire de mot de passe et cookie signé pour les jeux protégés.
- `client/` : côté jeu. `chargement.mjs` charge les modifications, `textes.mjs` fournit `TX(clé, défaut)`, `editeur.mjs` est l'éditeur ouvert depuis le menu du jeu.
- `tools/build.mjs` : produit `dist/common.js`, un script classique qui expose `window.COMMON`. Les jeux l'embarquent dans leur build.
- `deploy/` : service systemd, bloc nginx et script d'installation unique sur le VPS.
- `.github/workflows/deploy-common.yml` : tests, puis déploiement à chaque push sur `main`.

## API des textes

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/api/textes/<jeu>` | non | toutes les modifications du jeu : `{ clé: valeur }` |
| PUT | `/api/textes/<jeu>/<clé>` | oui | corps `{ "v": "texte" }` ou `{ "v": ["réplique 1", "réplique 2"] }` |
| DELETE | `/api/textes/<jeu>/<clé>` | oui | retour à la valeur d'origine du build |
| GET | `/api/auth` | oui | vérifie le mot de passe de l'éditeur |

L'authentification passe par l'en-tête `X-Common-Password`, comparé à `COMMON_PASSWORD`. L'ancien en-tête `X-Atelier-Password` et la variable `ATELIER_PASSWORD` sont encore acceptés pour les jeux déjà publiés. Sans mot de passe, l'écriture est refusée (503). Après 20 échecs par adresse, les tentatives sont bloquées 15 minutes.

## Prix des objets (jeux qui ont des objets)

Onglet « 💰 Prix » de l'éditeur, activé seulement si le jeu passe l'option `prix` à `ouvrirEditeur` (voir l'en-tête de `client/editeur.mjs`) ; les autres jeux ne le voient pas. Le service ne connaît pas les objets : le jeu fournit la liste (id, nom, prix d'origine, icône telle qu'elle apparaît dans le jeu) et applique les prix reçus.

| Méthode | Chemin | Auth | Rôle |
|---|---|---|---|
| GET | `/api/prix/<jeu>` | non | prix modifiés : `{ id: prix }` (côté jeu : `COMMON.chargerPrix(jeu, base)`) |
| PUT | `/api/prix/<jeu>/<id>` | oui | corps `{ "v": 12 }` (nombre ≥ 0) |
| DELETE | `/api/prix/<jeu>/<id>` | oui | retour au prix d'origine du build |

## Accès aux jeux protégés

| Méthode | Chemin | Rôle |
|---|---|---|
| GET | `/api/acces/<jeu>/login` | formulaire de mot de passe |
| POST | `/api/acces/<jeu>/login` | vérifie le mot de passe, pose le cookie (7 jours) |
| GET | `/api/acces/<jeu>/check` | 204 si le cookie est valide, 401 sinon (utilisé par nginx) |
| GET | `/api/acces/<jeu>/logout` | efface le cookie |

Jeux protégés : `noel`, `witchrok`, `cocotte`. Variables : `ACCES_NOEL_PASSWORD`, `ACCES_WITCHROK_PASSWORD`, `ACCES_COCOTTE_PASSWORD`, et `ACCES_SECRET` pour signer les cookies. Un jeu sans mot de passe défini est fermé. Dix échecs par adresse en quinze minutes bloquent les tentatives.

## Données

Une seule table, `textes (jeu, k, v jsonb, par, quand)`, avec une ligne par jeu et par clé. Les clés suivent le chemin dans les données du jeu (par exemple `chambre.porte.examiner`), ce qui permet de les retrouver quand on modifie le code.

## Décisions

- Un seul service pour tous les jeux, parce que la plupart sont des pages statiques sans backend.
- Lecture publique, écriture protégée : les joueurs voient les modifications, seul l'éditeur écrit.
- Le contenu n'est pas interprété : le service ne connaît ni les personnages ni les scènes. Chaque jeu décide comment appliquer ses clés.
- Les jeux embarquent `dist/common.js` au moment du build ; ils ne dépendent pas de ce dépôt à l'exécution.

## Sur le VPS

Le service systemd, le dossier `/srv/common-server`, le fichier `/etc/common.env`, la base `common` et son rôle PostgreSQL portent le même nom que le dépôt.

## Développement

```sh
npm test                          # tests du serveur et du client, sans base ni réseau
node tools/build.mjs              # regénère dist/common.js
PORT=3200 node server/main.mjs    # sans DATABASE_URL : stockage en mémoire, pour essayer
```

## Validation par ligne (moteur générique)

- Un texte est validé par son empreinte (`hacher`, même formule que farmwest) : `client/logique.mjs` (navigateur) et `server/hash.mjs` (serveur) doivent rester identiques.
- `GET /api/valides/:jeu` (public) renvoie les empreintes validées ; `PUT /api/valides/:jeu` (mot de passe) accepte `{ajouter: [...], retirer: [...]}`.
- Un `PUT /api/textes/...` avec `valide: true` valide aussi les empreintes de la valeur envoyée.
- L'éditeur accepte `seuil` (alerte du résumé par salle), `registre[].salle` et `registre[].categorie` (regroupement du résumé).
- Tests navigateur de l'éditeur : `node tests/editeur.e2e.mjs` (Playwright installé).

## Page d'accueil zedtk.com

Le dossier `site/` contient la page d'accueil (`index.html`, favicons). Le workflow `deploy-accueil.yml` la copie dans `/var/www/zedtk/` à chaque push sur main, sans rien supprimer : les dossiers des jeux ne sont pas touchés. Pour ajouter un jeu, ajoute sa carte dans `site/index.html`.
