# CertiChain – Backend

API REST, job periodici, relayer e lettore degli eventi blockchain. Il riferimento è `ARCHITETTURA.md`.

## Avvio in locale

Servono Node 24.24.0 e PostgreSQL 17.12. Ogni blocco va eseguito dalla radice del repository, in un terminale aperto.

**1. Database** (con Docker; la password `dev` vale solo per lo sviluppo)

```bash
docker run --name certichain-db -e POSTGRES_USER=certichain -e POSTGRES_PASSWORD=dev -e POSTGRES_DB=certichain -p 5432:5432 -v "./database:/docker-entrypoint-initdb.d:ro" -d postgres:17.12-alpine
```

**2. Blockchain locale** (primo terminale, resta aperto)

```bash
cd contracts && npm ci && npx hardhat node
```

**3. Deploy dei contratti** (secondo terminale)

```bash
cd contracts && npx hardhat run scripts/deploy.js --network localhost
```

**4. Dipendenze, `.env`, chiavi SPID di prova e Garanti** (secondo terminale)

```bash
cd backend && npm ci && node scripts/genera-env.js dev && npm run seed:prova
```

**5. KMS e IPFS finti** (terzo terminale, resta aperto)

```bash
cd backend && npm run servizi:finti
```

**6. Backend** (quarto terminale, resta aperto)

```bash
cd backend && npm run dev
```

**7. Controllo**: deve rispondere `{"stato":"OK"}`.

```bash
curl http://localhost:3000/api/health
```

> Hardhat e i servizi finti tengono i dati in memoria. Quando si riavvia uno dei due bisogna ricreare anche il database:
> `docker rm -f certichain-db`, poi di nuovo dal punto 1 (il `.env` si può tenere).

## Test

| Comando (da `backend/`) | Cosa prova | Cosa deve essere acceso |
|---|---|---|
| `npm test` | Regole, permessi, errori, job (blockchain simulata in memoria) | Solo PostgreSQL, dopo il punto 4. Usa un database separato, `certichain_test` |
| `npm run prova:completa` | Tutti i casi d'uso del Backend con i contratti veri | Tutto, con database e blockchain appena creati |

## Strumenti per Postman e curl

Firma di un messaggio con un account Hardhat, al posto di MetaMask (0 deployer, 1 relayer, 2–4 Garanti, 5–6 atenei, 7–9 studenti):

```bash
node scripts/firma-prova.js 2 "testo ricevuto da /api/auth/nonce"
```

Asserzione SPID, al posto di `spid-mock` (vale 15 minuti e si consuma con la prima operazione):

```bash
node scripts/asserzione-prova.js RSSMRA00A01H703X Mario Rossi
```

Le "PEC" sono file di testo in `backend/.prova/pec-outbox`.

## Componenti provvisori

| Provvisorio | Definitivo | Cosa cambiare |
|---|---|---|
| `scripts/servizi-finti.js` (KMS) | container `kms` | `KMS_URL`, `KMS_API_TOKEN` |
| `scripts/servizi-finti.js` (IPFS) | cluster IPFS privato | `IPFS_CLUSTER_URL`, `IPFS_NODES` |
| `scripts/asserzione-prova.js` | container `spid-mock` | `SPID_PUBLIC_KEY_FILE` |
| `scripts/seed-prova.js` | `database/002_seed_garanti.sql` | niente |

Il codice in `src/` non cambia: parla già con i servizi attraverso le API del contratto.

## Verifiche da fare

- [ ] `npm ci` e `npm test` su un clone pulito del repository
- [ ] `npm run prova:completa` con blockchain e database appena creati
- [ ] `docker build -f backend/Dockerfile -t certichain-backend .`
- [ ] Login con MetaMask vero (Garante, ateneo, studente)
- [ ] Voto di un Garante con MetaMask: la finestra di firma mostra i campi della proposta
- [ ] Frontend allineato a path e campi di ARCHITETTURA.md §5, provato rotta per rotta
- [ ] PDF emesso dal Backend → pagina di verifica pubblica del Frontend: VALIDO; con un byte modificato: non valido
- [ ] Container `kms`: dopo UC-06 la chiave non è più leggibile
- [ ] Cluster IPFS a due nodi: download con un nodo spento; dopo UC-06 il file manca da entrambi
- [ ] Asserzioni emesse dal container `spid-mock` accettate dal Backend
- [ ] Backend spento durante un'emissione e riacceso dopo: il certificato diventa VALID da solo
- [ ] Nodo RPC spento durante un voto: la proposta resta APPROVED e parte alla riaccensione
- [ ] `git status` prima del commit: niente `.env`, `.prova/`, `node_modules/`
- [ ] Sepolia: chiavi nuove (mai gli account Hardhat), relayer con ETH di prova, `CONFERME_BLOCCHI` di §6.7
