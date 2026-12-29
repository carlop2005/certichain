# CertiChain — Gruppo 67

Certificati accademici verificabili su blockchain. Il contratto tecnico del progetto è `ARCHITETTURA.md`.

## Avvio rapido (database, IPFS, backup)

Servono Docker con Compose ≥ 2.20 e Node.js 24. Dalla radice del repository:

```bash
node scripts/genera-segreti.mjs
docker compose up -d --build --wait
docker compose ps
```

Devono comparire 6 servizi: `postgres`, `ipfs0`, `ipfs1`, `cluster0`, `cluster1` (`healthy`) e `backup` (`Up`).
I due nodi IPFS si collegano tra loro entro circa 30 secondi dall'avvio.

`.env` e `docker/secrets` contengono i segreti: non vanno mai su GitHub. Chi clona il progetto crea i propri con il primo comando.

## Blockchain locale

Richiede la cartella `/contracts` (modulo Smart Contract):

```bash
docker compose --profile locale up -d --build
```

Avvia il nodo Hardhat su `http://localhost:8545` ed esegue il deploy. Dal modulo Smart Contract servono:

- `package-lock.json` committato;
- in `hardhat.config.js`, la rete `localhost` con `url: process.env.RPC_URL || 'http://127.0.0.1:8545'`;
- `scripts/deploy.js`, che esegue anche `export-shared.js` e scrive in `../shared`.

## Verifiche

```bash
# 17 tabelle
docker compose exec postgres psql -U certichain -d certichain -c '\dt'

# 3 Garanti
docker compose exec postgres psql -U certichain -d certichain -c 'SELECT wallet_address, ente_appartenenza FROM utente JOIN membro_garante USING (id)'

# un file caricato risulta PINNED su cluster0 e cluster1
docker compose exec cluster0 sh -c 'echo prova > /tmp/p.txt; ipfs-cluster-ctl add --cid-version 1 --raw-leaves /tmp/p.txt; sleep 3; ipfs-cluster-ctl status'
```

## Backup e ripristino

Backup cifrato di database e chiavi KMS ogni giorno alle 02:15 **UTC**, conservato 48 ore. Il PC deve essere acceso.

```bash
# backup immediato
docker compose exec backup /scripts/backup.sh

# elenco dei backup
docker compose exec backup ls /backup

# ripristino: SOSTITUISCE tutti i dati attuali. Se esiste il servizio backend, prima fermarlo
docker compose exec backup /scripts/restore.sh certichain_AAAAMMGG_HHMMSS.dump.enc
```

Senza `BACKUP_PASSPHRASE` i backup non si aprono: conservarne una copia fuori dal server.

## Ripartire da zero

```bash
docker compose --profile locale down -v
```

**Cancella tutti i dati locali, backup compresi.** Serve quando:

- si modifica un file di `/database` (gli script SQL girano solo al primo avvio);
- si rigenera `.env` (la password vecchia resta nel volume di PostgreSQL);
- si riavvia il container `blockchain` (la catena riparte vuota, il database no).

## Account di prova (rete Hardhat)

Indirizzi standard e pubblici. **Mai usarli su Sepolia o Arbitrum One.** Le chiavi private si leggono con `docker compose --profile locale logs blockchain`.

| # | Uso | Indirizzo |
|---|---|---|
| 0 | Deployer | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` |
| 1 | Relayer del Backend | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` |
| 2 | Garante 1 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` |
| 3 | Garante 2 | `0x90F79bf6EB2c4f870365E785982E1f101E93b906` |
| 4 | Garante 3 | `0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65` |
| 5 | Ateneo A | `0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc` |
| 6 | Ateneo B | `0x976EA74026E726554dB657fA54763abd0C3a0aa9` |
| 7 | Studente 1 | `0x14dC79964da2C08b23698B3D3cc7Ca32193d9955` |
| 8 | Studente 2 | `0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f` |
| 9 | Nuovo wallet dello studente 1 (recovery) | `0xa0Ee7A142d267C1f36714E4a8F75612F20a79720` |
