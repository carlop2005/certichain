// Unico punto di accesso a PostgreSQL.
import pg from 'pg';
import { env } from '../config/env.js';
import { erroreSicuro, logger } from '../config/logger.js';
import { servizioNonDisponibile } from '../utils/errori.js';

// Per difetto pg converte DATE nel fuso orario locale (può slittare di un giorno) e BIGINT in stringa.
pg.types.setTypeParser(pg.types.builtins.DATE, (valore) => valore);
pg.types.setTypeParser(pg.types.builtins.INT8, Number); // solo conteggi, blocchi e secondi Unix

const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 5000,
});

// Senza questi ascoltatori, un riavvio di PostgreSQL farebbe terminare tutto il processo Node.
pool.on('error', (errore) => logger.error({ errore: erroreSicuro(errore) }, 'Connessione al database persa'));
pool.on('connect', (client) => client.on('error', () => {}));

/** Prende una connessione. Se il database non risponde: 503, come da §5.1. */
async function connetti() {
  try {
    return await pool.connect();
  } catch (errore) {
    throw databaseNonDisponibile(errore);
  }
}

function databaseNonDisponibile(errore) {
  logger.error({ errore: erroreSicuro(errore) }, 'Database non raggiungibile');
  return servizioNonDisponibile();
}

/** Vero se la connessione è caduta durante una query (classe 08, spegnimento 57P, socket chiuso). */
function connessioneCaduta(errore) {
  return (
    /^(08|57P)/.test(errore.code ?? '') ||
    ['ECONNRESET', 'EPIPE'].includes(errore.code) ||
    /^Connection terminated/.test(errore.message)
  );
}

/**
 * Esegue una query fuori da una transazione. I valori si passano SEMPRE in "parametri", mai nel testo.
 * @param {string} testo
 * @param {unknown[]} [parametri]
 * @returns {Promise<pg.QueryResult>}
 */
export async function query(testo, parametri) {
  const client = await connetti();
  try {
    return await client.query(testo, parametri);
  } catch (errore) {
    throw connessioneCaduta(errore) ? databaseNonDisponibile(errore) : errore;
  } finally {
    client.release();
  }
}

/**
 * Esegue "callback" in una transazione: COMMIT se termina, ROLLBACK se lancia un errore.
 * @template T
 * @param {(client: pg.PoolClient) => Promise<T>} callback
 * @returns {Promise<T>}
 */
export async function inTransazione(callback) {
  const client = await connetti();
  let daScartare = false;
  try {
    await client.query('BEGIN');
    const risultato = await callback(client);
    await client.query('COMMIT');
    return risultato;
  } catch (errore) {
    await client.query('ROLLBACK').catch(() => {
      daScartare = true; // stato della connessione ignoto: non va riusata
    });
    throw connessioneCaduta(errore) ? databaseNonDisponibile(errore) : errore;
  } finally {
    client.release(daScartare);
  }
}

/** Vero se l'errore è la violazione del vincolo UNIQUE indicato. */
export const vincoloViolato = (errore, vincolo) => errore.code === '23505' && errore.constraint === vincolo;

/** Oggetto con la stessa forma di un client: i repository lo usano quando non serve una transazione. */
export const db = { query };

/** Controllo iniziale: il database risponde e lo schema di §3.2 è stato caricato. */
export async function verificaDatabase() {
  const { rows } = await query("SELECT to_regclass('public.utente') IS NOT NULL AS schema_presente");
  if (!rows[0].schema_presente) {
    throw new Error('Il database è vuoto: eseguire database/001_schema.sql.');
  }
}

export async function chiudiPool() {
  await pool.end();
}
