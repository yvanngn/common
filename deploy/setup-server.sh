#!/usr/bin/env bash
# Installation UNIQUE du service commun (repo common) sur le VPS (sudo bash deploy/setup-server.sh).
# Prérequis : Node 20+, PostgreSQL, utilisateur « deploy ». Crée la base si vous le demandez.
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then echo "Lance ce script avec sudo."; exit 1; fi
HERE="$(cd "$(dirname "$0")" && pwd)"
command -v node > /dev/null || { echo "Node introuvable."; exit 1; }
id deploy > /dev/null 2>&1 || { echo "L'utilisateur deploy n'existe pas."; exit 1; }
if ss -ltn 2>/dev/null | grep -q ':3200 '; then echo "Le port 3200 est déjà utilisé."; exit 1; fi

install -d -o deploy -g deploy -m 755 /srv/common-server
if [ ! -f /etc/common.env ]; then
  read -r -p "Nom de la base PostgreSQL à utiliser [common] : " BASE; BASE="${BASE:-common}"
  read -r -p "Utilisateur PostgreSQL [common] : " PGU; PGU="${PGU:-common}"
  read -r -s -p "Mot de passe de cet utilisateur PostgreSQL : " PGP; echo
  read -r -s -p "Mot de passe de l'éditeur (écriture des textes) : " EDP; echo
  [ -n "$PGP" ] && [ -n "$EDP" ] || { echo "Mots de passe vides."; exit 1; }
  install -m 600 /dev/null /etc/common.env
  printf 'DATABASE_URL=postgres://%s:%s@127.0.0.1:5432/%s\nCOMMON_PASSWORD=%s\n' "$PGU" "$PGP" "$BASE" "$EDP" > /etc/common.env
  echo "Configuration écrite dans /etc/common.env (droits 600)."
  echo "Créez la base si besoin :  sudo -u postgres psql -c \"create user $PGU with password '…'\"  puis  sudo -u postgres createdb -O $PGU $BASE"
fi
# Le déploiement redémarre le service sans mot de passe : seule cette commande est autorisée.
install -m 440 /dev/null /etc/sudoers.d/common-deploy
echo "deploy ALL=(root) NOPASSWD: /usr/bin/systemctl restart common" > /etc/sudoers.d/common-deploy
visudo -cf /etc/sudoers.d/common-deploy > /dev/null
install -m 644 "$HERE/common.service" /etc/systemd/system/common.service
systemctl daemon-reload
systemctl enable common > /dev/null
echo "Installation terminée. Le service démarrera au premier déploiement GitHub. Pour les jeux protégés, ajoutez ACCES_NOEL_PASSWORD, ACCES_WITCHROK_PASSWORD, ACCES_COCOTTE_PASSWORD et ACCES_SECRET dans /etc/common.env."
echo "Ensuite : ajouter deploy/nginx-common.conf au bloc zedtk.com, puis sudo nginx -t && sudo systemctl reload nginx."
