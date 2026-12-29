#!/bin/sh
# Configura un nodo Kubo per la rete privata (ARCHITETTURA.md §1.3).
# L'immagine lo esegue a ogni avvio, prima del demone: ripeterlo non fa danni.
set -e

# Nessun contatto con la rete IPFS pubblica
ipfs bootstrap rm --all
ipfs config --json AutoConf.Enabled false
ipfs config --json DNS.Resolvers '{}'
ipfs config --json Routing.DelegatedRouters '[]'
ipfs config --json Ipns.DelegatedPublishers '[]'
ipfs config --json AutoTLS.Enabled false

# DHT solo tra i nostri nodi; QUIC non supporta le reti private
ipfs config Routing.Type dht
ipfs config --json Swarm.Transports.Network.QUIC false

# API raggiungibile dagli altri container della rete "interna"
ipfs config Addresses.API /ip4/0.0.0.0/tcp/5001
