// Tabelle certificato e pratica_revoca. Il Salt si scrive e non si rilegge mai; CID e keyId hanno una funzione a parte.
import { env } from '../../config/env.js';
import { cifra, decifra } from '../cifratura.js';
import { db } from '../pool.js';
import { daRiga } from './righe.js';

const K = env.PGCRYPTO_KEY; // sempre il parametro $1 delle letture

const SELEZIONE = `
  SELECT c.certificate_id, c.token_id_sbt, ${decifra('c.titolo_studio', '$1')} AS titolo_studio, c.data_conseguimento,
         c.data_emissione, c.salted_hash, c.stato, ${decifra('c.motivo_revoca', '$1')} AS motivo_revoca,
         c.ente_id, e.denominazione_ufficiale, e.codice_ateneo, e.stato_accreditamento, ue.wallet_address AS wallet_ente,
         c.titolare_id, ${decifra('t.nome', '$1')} AS nome, ${decifra('t.cognome', '$1')} AS cognome,
         c.wallet_titolare, c.previous_certificate_id, c.deadline_mint, c.tx_hash_emissione, c.tx_hash_revoca,
         p.pratica_id IS NOT NULL AS revoca_in_corso, p.tx_hash AS tx_hash_pratica
    FROM certificato c
    JOIN ente_emittente e ON e.id = c.ente_id
    JOIN utente ue ON ue.id = c.ente_id
    LEFT JOIN titolare t ON t.id = c.titolare_id
    LEFT JOIN pratica_revoca p ON p.certificate_id = c.certificate_id`;

export async function trova(certificateId, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE c.certificate_id = $2`, [K, certificateId]);
  return daRiga(rows[0]);
}

/** Come trova(), ma blocca la riga fino alla fine della transazione. */
export async function trovaEBlocca(certificateId, client) {
  await client.query('SELECT 1 FROM certificato WHERE certificate_id = $1 FOR UPDATE', [certificateId]);
  return trova(certificateId, client);
}

export async function elencaPerEnte(enteId, client = db) {
  const { rows } = await client.query(`${SELEZIONE} WHERE c.ente_id = $2 ORDER BY c.creato_il DESC`, [K, enteId]);
  return rows.map(daRiga);
}

/** Lo studente vede anche i REVOKED, mai i PRELIMINARE. */
export async function elencaPerTitolare(titolareId, client = db) {
  const { rows } = await client.query(
    `${SELEZIONE} WHERE c.titolare_id = $2 AND c.stato IN ('VALID','REVOKED') ORDER BY c.data_emissione DESC`,
    [K, titolareId]
  );
  return rows.map(daRiga);
}

/** Id, ente e stato di tutti i certificati di uno studente: per i controlli di recovery e GDPR. */
export async function riepilogoTitolare(titolareId, client) {
  const { rows } = await client.query(
    `SELECT c.certificate_id, c.stato, c.ente_id, e.codice_ateneo, e.stato_accreditamento
       FROM certificato c JOIN ente_emittente e ON e.id = c.ente_id
      WHERE c.titolare_id = $1 ORDER BY c.creato_il`,
    [titolareId]
  );
  return rows.map(daRiga);
}

export async function inserisciPreliminare(dati, client) {
  await client.query(
    `INSERT INTO certificato (certificate_id, titolo_studio, data_conseguimento, salt, ente_id, titolare_id,
                              wallet_titolare, previous_certificate_id)
     VALUES ($2, ${cifra('$3', '$1')}, $4, ${cifra('$5', '$1')}, $6, $7, $8, $9)`,
    [K, dati.certificateId, dati.titoloStudio, dati.dataConseguimento, dati.salt, dati.enteId, dati.titolareId, dati.walletTitolare, dati.previousCertificateId ?? null]
  );
}

/** Vero se un altro certificato (anche preliminare) sostituisce già questo. */
export async function giaSostituito(certificateId, client) {
  const { rowCount } = await client.query('SELECT 1 FROM certificato WHERE previous_certificate_id = $1', [certificateId]);
  return rowCount > 0;
}

export async function salvaChiave(certificateId, keyIdKMS, client = db) {
  await client.query('UPDATE certificato SET key_id_kms = $2 WHERE certificate_id = $1', [certificateId, keyIdKMS]);
}

export async function salvaFile(certificateId, { cidIPFS, saltedHash, deadline }, client = db) {
  await client.query(
    `UPDATE certificato SET cid_ipfs = ${cifra('$3', '$1')}, salted_hash = $4, deadline_mint = $5 WHERE certificate_id = $2`,
    [K, certificateId, cidIPFS, saltedHash, deadline]
  );
}

/** Dove sta il PDF cifrato: solo per il download. @returns {Promise<{ cidIPFS: string, keyIdKMS: string }>} */
export async function riferimentiFile(certificateId, client = db) {
  const { rows } = await client.query(
    `SELECT ${decifra('cid_ipfs', '$1')} AS cid_ipfs, key_id_kms FROM certificato WHERE certificate_id = $2`,
    [K, certificateId]
  );
  return daRiga(rows[0]);
}

export async function salvaTxEmissione(certificateId, txHash, client = db) {
  await client.query('UPDATE certificato SET tx_hash_emissione = $2 WHERE certificate_id = $1', [certificateId, txHash]);
}

/** PRELIMINARE → VALID, con i dati letti dalla blockchain. */
export async function confermaEmissione({ certificateId, tokenId, timestamp, txHash }, client) {
  await client.query(
    `UPDATE certificato SET stato = 'VALID', token_id_sbt = $2, data_emissione = to_timestamp($3),
                            tx_hash_emissione = COALESCE($4, tx_hash_emissione)
      WHERE certificate_id = $1`,
    [certificateId, tokenId, timestamp, txHash ?? null]
  );
}

/** VALID → REVOKED: la motivazione passa dalla pratica al certificato, poi la pratica si elimina. */
export async function confermaRevoca({ certificateId, txHash }, client) {
  await client.query(
    `UPDATE certificato c
        SET stato = 'REVOKED',
            motivo_revoca = COALESCE((SELECT p.motivazione FROM pratica_revoca p WHERE p.certificate_id = c.certificate_id),
                                     ${cifra("'Non disponibile'", '$1')}),
            tx_hash_revoca = COALESCE($3, (SELECT p.tx_hash FROM pratica_revoca p WHERE p.certificate_id = c.certificate_id))
      WHERE c.certificate_id = $2`,
    [K, certificateId, txHash ?? null]
  );
  await eliminaPratica(certificateId, client);
}

export async function confermaRiemissione({ certificateId, newWallet, newTokenId }, client) {
  await client.query('UPDATE certificato SET wallet_titolare = $2, token_id_sbt = $3 WHERE certificate_id = $1', [
    certificateId,
    newWallet,
    newTokenId,
  ]);
}

/** Crypto-Shredding: la riga resta come segnaposto senza dati personali (D-11). */
export async function cancellaDati(certificateId, client) {
  await eliminaPratica(certificateId, client);
  await client.query(
    `UPDATE certificato
        SET stato = 'BURNED_GDPR', titolo_studio = NULL, data_conseguimento = NULL, salt = NULL, cid_ipfs = NULL,
            key_id_kms = NULL, motivo_revoca = NULL, titolare_id = NULL, wallet_titolare = NULL,
            tx_hash_emissione = NULL, tx_hash_revoca = NULL
      WHERE certificate_id = $1`,
    [certificateId]
  );
}

export async function eliminaPreliminare(certificateId, client) {
  await client.query("DELETE FROM certificato WHERE certificate_id = $1 AND stato = 'PRELIMINARE'", [certificateId]);
}

/** Emissioni non concluse da più di "minuti" (J2). */
export async function preliminariVecchi(minuti, client = db) {
  const { rows } = await client.query(
    "SELECT certificate_id FROM certificato WHERE stato = 'PRELIMINARE' AND creato_il < now() - make_interval(mins => $1)",
    [minuti]
  );
  return rows.map((riga) => riga.certificate_id);
}

export async function preliminariEnte(enteId, client) {
  const { rows } = await client.query("SELECT certificate_id FROM certificato WHERE stato = 'PRELIMINARE' AND ente_id = $1", [enteId]);
  return rows.map((riga) => riga.certificate_id);
}

// ---- Pratica di revoca (UC-04): la riga esiste = PENDING_REVOCATION (D-08) ----

export async function inserisciPratica({ certificateId, motivazione }, client) {
  const { rows } = await client.query(
    `INSERT INTO pratica_revoca (certificate_id, motivazione) VALUES ($2, ${cifra('$3', '$1')}) RETURNING pratica_id`,
    [K, certificateId, motivazione]
  );
  return rows[0].pratica_id;
}

export async function salvaTxPratica(certificateId, txHash, client = db) {
  await client.query('UPDATE pratica_revoca SET tx_hash = $2 WHERE certificate_id = $1', [certificateId, txHash]);
}

export async function eliminaPratica(certificateId, client) {
  await client.query('DELETE FROM pratica_revoca WHERE certificate_id = $1', [certificateId]);
}

/** Pratiche aperte da più di "minuti" (J3). */
export async function praticheVecchie(minuti, client = db) {
  const { rows } = await client.query(
    'SELECT certificate_id FROM pratica_revoca WHERE creato_il < now() - make_interval(mins => $1)',
    [minuti]
  );
  return rows.map((riga) => riga.certificate_id);
}

export async function praticheEnte(enteId, client) {
  const { rows } = await client.query(
    'SELECT p.certificate_id FROM pratica_revoca p JOIN certificato c USING (certificate_id) WHERE c.ente_id = $1',
    [enteId]
  );
  return rows.map((riga) => riga.certificate_id);
}
