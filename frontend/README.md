# CertiChain – Frontend

Il sito, in React. Per usare tutto il progetto basta il comando del `README.md` principale; questa pagina serve a chi lo modifica.

Con il progetto già acceso, si ferma il sito di Docker e se ne avvia uno che si aggiorna a ogni salvataggio:

```bash
docker compose stop frontend
```

```bash
cd frontend && npm ci && npm run dev
```

| Cartella | Contenuto |
|---|---|
| `src/pages` | Una pagina per file, divise per tipo di utente |
| `src/components` | Pezzi riutilizzati: pulsanti, campi, avvisi, finestre |
| `src/services` | Collegamenti con backend (`api.js`), MetaMask, blockchain; crittografia e lettura del QR |
| `src/context` | Chi ha fatto l'accesso |
| `test` | Test automatici: `npm test` |

Regole da non rompere:

- solo `services/api.js` parla con il backend;
- le pagine in `pages/verifica` non lo usano mai: la verifica deve funzionare anche a server spento. `npm run lint` lo controlla;
- nomi dei campi e formati delle firme sono quelli di `ARCHITETTURA.md`: se cambiano da una parte sola, le firme non valgono più.
