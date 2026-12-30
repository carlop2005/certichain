// Tabelle richiesta_recovery e richiesta_recovery_certificato.
import { env } from '../../config/env.js';
import { decifra, hmacCodiceFiscale } from '../cifratura.js';
import { db } from '../pool.js';
import { daRiga } from './righe.js';

const ATTIVA = "stato IN ('PENDING','IN_CORSO')";

export async function trovaAttiva(titolareId, client = db) {
  const { rows } = await client.query(`SELECT * FROM richiesta_recovery WHERE titolare_id = $1 AND ${ATTIVA}`, [titolareId]);
  return daRiga(rows[0]);
}

export async function trovaEBlocca(richiestaId, client) {
  const { rows } = await client.query('SELECT * FROM richiesta_recovery WHERE richiesta_id = $1 FOR UPDATE', [richiestaId]);
  return daRiga(rows[0]);
}

export async function inserisci({ titolareId, vecchioWallet, nuovoWallet, firma }, client) {
  const { rows } = await client.query(
    `INSERT INTO richiesta_recovery (titolare_id, vecchio_wallet, nuovo_wallet, firma_nuovo_wallet)
     VALUES ($1, $2, $3, $4) RETURNING richiesta_id, stato`,
    [titolareId, vecchioWallet, nuovoWallet, firma]
  );
  return daRiga(rows[0]);
}

/** Tentativo rifiutato. Il codice fiscale (solo come HMAC) si salva unicamente se il profilo non esiste. */
export async function inserisciRifiutata({ titolareId, vecchioWallet, nuovoWallet, firma, codiceFiscale }, client) {
  await client.query(
    `INSERT INTO richiesta_recovery (titolare_id, vecchio_wallet, nuovo_wallet, firma_nuovo_wallet, codice_fiscale_hmac, stato, data_chiusura)
     VALUES ($1, $2, $3, $4, CASE WHEN $1::uuid IS NULL THEN ${hmacCodiceFiscale('$5::text', '$6')} END, 'REJECTED', now())`,
    [titolareId ?? null, vecchioWallet ?? null, nuovoWallet, firma, codiceFiscale, env.CF_HMAC_KEY]
  );
}

export async function aggiungiCertificato(richiestaId, certificateId, client) {
  await client.query(
    'INSERT INTO richiesta_recovery_certificato (richiesta_id, certificate_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [richiestaId, certificateId]
  );
}

/** Pratica da mostrare allo studente: quella attiva, altrimenti la più recente. */
export async function ultimaPerCodiceFiscale(codiceFiscale, client = db) {
  const { rows } = await client.query(
    `SELECT r.richiesta_id, r.stato, r.data_richiesta,
            count(c.certificate_id) FILTER (WHERE rc.riemesso OR c.stato = 'VALID') AS totali,
            count(c.certificate_id) FILTER (WHERE rc.riemesso)                      AS riemessi
       FROM richiesta_recovery r
       LEFT JOIN titolare t ON t.id = r.titolare_id
       LEFT JOIN richiesta_recovery_certificato rc ON rc.richiesta_id = r.richiesta_id
       LEFT JOIN certificato c ON c.certificate_id = rc.certificate_id
      WHERE COALESCE(t.codice_fiscale_hmac, r.codice_fiscale_hmac) = ${hmacCodiceFiscale('$1', '$2')}
      GROUP BY r.richiesta_id
      ORDER BY (r.${ATTIVA}) DESC, r.data_richiesta DESC
      LIMIT 1`,
    [codiceFiscale, env.CF_HMAC_KEY]
  );
  return daRiga(rows[0]);
}

/**
 * Pratiche con i soli certificati visibili a chi chiede: l'ateneo vede i propri,
 * i Garanti (enteId = null) quelli degli atenei REVOKED, sui quali tocca a loro agire.
 */
export async function elenca({ enteId = null, richiestaId = null }, client = db) {
  const visibile = `(c.ente_id = $2 OR ($2::uuid IS NULL AND e.stato_accreditamento = 'REVOKED'))`;
  const { rows } = await client.query(
    `SELECT r.richiesta_id, r.stato, r.data_richiesta, r.vecchio_wallet, r.nuovo_wallet, r.titolare_id,
            ${decifra('t.nome', '$1')} AS nome, ${decifra('t.cognome', '$1')} AS cognome,
            ${decifra('t.codice_fiscale', '$1')} AS codice_fiscale, v.certificati
       FROM richiesta_recovery r
       JOIN titolare t ON t.id = r.titolare_id
       JOIN LATERAL (
         SELECT json_agg(json_build_object(
                  'certificateId', c.certificate_id, 'titoloStudio', ${decifra('c.titolo_studio', '$1')},
                  'approvato', rc.approvato_il IS NOT NULL, 'riemesso', rc.riemesso) ORDER BY c.creato_il) AS certificati
           FROM richiesta_recovery_certificato rc
           JOIN certificato c ON c.certificate_id = rc.certificate_id
           JOIN ente_emittente e ON e.id = c.ente_id
          WHERE rc.richiesta_id = r.richiesta_id AND ${visibile}
       ) v ON v.certificati IS NOT NULL
      WHERE $3::uuid IS NULL OR r.richiesta_id = $3
      ORDER BY r.data_richiesta DESC`,
    [env.PGCRYPTO_KEY, enteId, richiestaId]
  );
  return rows.map(daRiga);
}

/** Certificati ancora VALID e non riemessi della pratica, per un ateneo. */
export async function daRiemettere(richiestaId, enteId, client) {
  const { rows } = await client.query(
    `SELECT rc.certificate_id, rc.approvato_il
       FROM richiesta_recovery_certificato rc JOIN certificato c USING (certificate_id)
      WHERE rc.richiesta_id = $1 AND c.ente_id = $2 AND c.stato = 'VALID' AND NOT rc.riemesso
      ORDER BY c.creato_il`,
    [richiestaId, enteId]
  );
  return rows.map(daRiga);
}

export async function trovaCertificato(richiestaId, certificateId, enteId, client = db) {
  const { rows } = await client.query(
    `SELECT rc.certificate_id, rc.approvato_il, rc.riemesso, rc.tx_hash, r.nuovo_wallet, c.stato
       FROM richiesta_recovery_certificato rc
       JOIN richiesta_recovery r USING (richiesta_id)
       JOIN certificato c USING (certificate_id)
      WHERE rc.richiesta_id = $1 AND rc.certificate_id = $2 AND c.ente_id = $3`,
    [richiestaId, certificateId, enteId]
  );
  return daRiga(rows[0]);
}

export async function approvaCertificato(richiestaId, certificateId, client) {
  await client.query(
    'UPDATE richiesta_recovery_certificato SET approvato_il = now() WHERE richiesta_id = $1 AND certificate_id = $2',
    [richiestaId, certificateId]
  );
}

export async function salvaTxCertificato(richiestaId, certificateId, txHash, client = db) {
  await client.query(
    'UPDATE richiesta_recovery_certificato SET tx_hash = $3 WHERE richiesta_id = $1 AND certificate_id = $2 AND NOT riemesso',
    [richiestaId, certificateId, txHash]
  );
}

/** Segna il certificato come riemesso nel recovery attivo che lo riguarda. */
export async function segnaRiemesso({ certificateId, nuovoWallet, txHash }, client) {
  await client.query(
    `UPDATE richiesta_recovery_certificato rc SET riemesso = true, tx_hash = $3
       FROM richiesta_recovery r
      WHERE r.richiesta_id = rc.richiesta_id AND r.${ATTIVA} AND r.nuovo_wallet = $2 AND rc.certificate_id = $1`,
    [certificateId, nuovoWallet, txHash]
  );
}

export async function mettiInCorso(richiestaId, client) {
  await client.query("UPDATE richiesta_recovery SET stato = 'IN_CORSO' WHERE richiesta_id = $1 AND stato = 'PENDING'", [richiestaId]);
}

export async function completa(richiestaId, client) {
  await client.query("UPDATE richiesta_recovery SET stato = 'COMPLETATA', data_chiusura = now() WHERE richiesta_id = $1", [richiestaId]);
}

/**
 * Vero se resta almeno un certificato sul vecchio wallet. Conta anche i PRELIMINARE: se un conio fosse
 * confermato dopo il cambio di wallet, quel certificato resterebbe per sempre sul wallet perso.
 */
export async function restanoCertificati(titolareId, nuovoWallet, client) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM certificato
      WHERE titolare_id = $1 AND stato IN ('PRELIMINARE','VALID') AND wallet_titolare <> $2 LIMIT 1`,
    [titolareId, nuovoWallet]
  );
  return rowCount > 0;
}

/** Certificati VALID di un ateneo appena revocato, dentro recovery ancora aperti. */
export async function apertePerEnte(enteId, client) {
  const { rows } = await client.query(
    `SELECT rc.richiesta_id, rc.certificate_id
       FROM richiesta_recovery_certificato rc
       JOIN richiesta_recovery r USING (richiesta_id)
       JOIN certificato c USING (certificate_id)
      WHERE r.${ATTIVA} AND c.ente_id = $1 AND c.stato = 'VALID' AND NOT rc.riemesso`,
    [enteId]
  );
  return rows.map(daRiga);
}

/** Vero se esiste già una proposta in corso per riemettere il certificato. */
export async function propostaAttiva(richiestaId, certificateId, client) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM proposta_governance p JOIN proposta_certificato pc USING (proposta_id)
      WHERE p.richiesta_recovery_id = $1 AND pc.certificate_id = $2 AND p.stato IN ('PENDING','APPROVED')`,
    [richiestaId, certificateId]
  );
  return rowCount > 0;
}
