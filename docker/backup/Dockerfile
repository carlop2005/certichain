# Backup giornaliero cifrato (ARCHITETTURA.md §1.3)
FROM postgres:17.12-alpine

# Nell'immagine base openssl non c'è
RUN apk add --no-cache openssl

COPY docker/backup/backup.sh docker/backup/restore.sh /scripts/
RUN chmod +x /scripts/backup.sh /scripts/restore.sh \
 && mkdir -p /backup /kms_data

# Il volume kms_data prende i permessi dal primo container che lo monta: può essere questo.
# 1000 è l'utente "node" del servizio kms, che altrimenti non riuscirebbe a scrivere le chiavi
RUN chown 1000:1000 /kms_data && chmod 700 /kms_data

# Orari in UTC. I messaggi finiscono in "docker compose logs backup".
# - ogni giorno alle 02:15: backup
# - ogni ora: elimina i backup scaduti, così nessuno supera le 48 ore (D-19)
RUN printf '%s\n' \
  '15 2 * * * /scripts/backup.sh > /proc/1/fd/1 2>&1' \
  '5 * * * * /scripts/backup.sh --solo-pulizia > /proc/1/fd/1 2>&1' \
  > /etc/crontabs/root

# L'immagine base avvierebbe PostgreSQL: qui serve solo il pianificatore
ENTRYPOINT []
CMD ["crond", "-f", "-d", "8"]
