#!/bin/sh
# Backup cifrato del database e delle chiavi KMS (ARCHITETTURA.md §1.3).
# Uso: backup.sh                  esegue un backup ed elimina quelli scaduti
#      backup.sh --solo-pulizia   elimina soltanto i backup scaduti
set -euo pipefail
umask 077   # i file creati sono leggibili solo dal proprietario

CARTELLA=/backup
ORE="${BACKUP_RETENTION_HOURS:-48}"

pulizia() {
  find "$CARTELLA" -type f \( -name 'certichain_*' -o -name 'kms_*' \) \
    -mmin "+$((ORE * 60))" -exec rm -f {} \;
}

# Legge dallo standard input e scrive un file cifrato: niente in chiaro sul disco
cifra() {
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$1"
}

if [ "${1:-}" = "--solo-pulizia" ]; then
  pulizia
  exit 0
fi

: "${BACKUP_PASSPHRASE:?variabile mancante}"

MOMENTO=$(date -u +%Y%m%d_%H%M%S)
DB="certichain_$MOMENTO.dump.enc"
KMS="kms_$MOMENTO.tar.enc"
cd "$CARTELLA"

# Se qualcosa va storto non resta un backup a metà che sembra valido
trap 'rm -f "$DB" "$DB.sha256" "$KMS" "$KMS.sha256"; echo "ERRORE: backup $MOMENTO non riuscito" >&2' EXIT

# Prima il database, poi le chiavi: così ogni chiave citata nel dump è nell'archivio
pg_dump -Fc | cifra "$DB"
tar -C /kms_data -cf - . | cifra "$KMS"
sha256sum "$DB" > "$DB.sha256"
sha256sum "$KMS" > "$KMS.sha256"

trap - EXIT
pulizia
echo "Backup completato: $DB, $KMS"
