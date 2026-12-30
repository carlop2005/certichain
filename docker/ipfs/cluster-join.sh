#!/bin/sh
# Avvia cluster1 collegandolo a cluster0 (ARCHITETTURA.md §1.3).
set -e

ID=""
while [ -z "$ID" ]; do
  # Il primo campo "id" della risposta è l'identificativo di cluster0
  ID=$(wget -q -O - http://cluster0:9094/id | sed -n 's/^{"id":"\([^"]*\)".*/\1/p' | head -n 1) || true
  if [ -z "$ID" ]; then
    echo "In attesa di cluster0..."
    sleep 2
  fi
done

echo "Collegamento a cluster0: $ID"
exec /usr/local/bin/entrypoint.sh daemon --bootstrap "/dns4/cluster0/tcp/9096/p2p/$ID"
