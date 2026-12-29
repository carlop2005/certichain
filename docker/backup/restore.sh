#!/bin/sh
# Ripristina il database e le chiavi KMS dello stesso backup (ARCHITETTURA.md §1.3).
# Uso: restore.sh certichain_<AAAAMMGG_HHMMSS>.dump.enc
# ATTENZIONE: sostituisce tutti i dati attuali.
set -euo pipefail

errore() { echo "ERRORE: $1" >&2; exit 1; }

CARTELLA=/backup
ORE="${BACKUP_RETENTION_HOURS:-48}"
: "${BACKUP_PASSPHRASE:?variabile mancante}"

if [ $# -ne 1 ]; then
  echo "Uso: restore.sh <file>. Backup disponibili:" >&2
  ls "$CARTELLA" | grep '\.dump\.enc$' >&2 || echo "(nessuno)" >&2
  exit 1
fi

DB=$(basename "$1")
MOMENTO=$(echo "$DB" | sed -n 's/^certichain_\([0-9]\{8\}_[0-9]\{6\}\)\.dump\.enc$/\1/p')
[ -n "$MOMENTO" ] || errore "nome non valido: serve certichain_<AAAAMMGG_HHMMSS>.dump.enc"
KMS="kms_$MOMENTO.tar.enc"
cd "$CARTELLA"

decifra() {
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$1"
}

# ----- 1. Controlli: finché non passano tutti, nessun dato viene toccato -----
for f in "$DB" "$DB.sha256" "$KMS" "$KMS.sha256"; do
  [ -f "$f" ] || errore "manca il file $f"
done

# §6.7, regola 10: vietato ripristinare un backup più vecchio di 48 ore
CREATO=$(date -u -D '%Y%m%d_%H%M%S' -d "$MOMENTO" +%s)
[ $(( $(date -u +%s) - CREATO )) -le $((ORE * 3600)) ] || errore "backup più vecchio di $ORE ore: ripristino vietato (GDPR)"

sha256sum -c "$DB.sha256" "$KMS.sha256" >/dev/null || errore "file danneggiato: impronta SHA-256 diversa"
decifra "$DB"  | pg_restore -f /dev/null || errore "il dump non si apre: BACKUP_PASSPHRASE sbagliata?"
decifra "$KMS" | tar -tf - >/dev/null    || errore "l'archivio delle chiavi non si apre"

COLLEGATI=$(psql -Atc "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND backend_type = 'client backend'")
[ "$COLLEGATI" = "0" ] || errore "il database è in uso: prima esegui 'docker compose stop backend'"

# ----- 2. Database: una sola transazione, o tutto o niente -----
decifra "$DB" | pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error -d "$PGDATABASE"

# ----- 3. Chiavi KMS -----
find /kms_data -mindepth 1 -delete
decifra "$KMS" | tar -C /kms_data -xf -

echo "Ripristino completato da $DB e $KMS"
