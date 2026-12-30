// Tabelle proposta_governance, proposta_certificato e firma_governance.
import { db } from '../pool.js';
import { daRiga } from './righe.js';

// $1 = Garante che sta guardando, per sapere se ha già votato (NULL se non serve).
const SELEZIONE = `
  SELECT p.*, e.denominazione_ufficiale, e.codice_ateneo, e.contatto_istituzionale, e.stato_accreditamento,
         u.wallet_address AS wallet_ente, r.nuovo_wallet,
         (SELECT count(*) FROM firma_governance f WHERE f.proposta_id = p.proposta_id AND f.voto_favorevole)     AS voti_favorevoli,
         (SELECT count(*) FROM firma_governance f WHERE f.proposta_id = p.proposta_id AND NOT f.voto_favorevole) AS voti_contrari,
         (SELECT f.voto_favorevole FROM firma_governance f WHERE f.proposta_id = p.proposta_id AND f.garante_id = $1) AS voto_garante,
         ARRAY(SELECT pc.certificate_id FROM proposta_certificato pc WHERE pc.proposta_id = p.proposta_id ORDER BY pc.posizione) AS certificate_ids
    FROM proposta_governance p
    JOIN ente_emittente e ON e.id = p.ente_id
    JOIN utente u ON u.id = p.ente_id
    LEFT JOIN richiesta_recovery r ON r.richiesta_id = p.richiesta_recovery_id`;

/** @param {string[]} tipi valori ammessi di tipo_azione: una rotta non mostra le proposte di un'altra */
export async function trova(propostaId, { tipi = null, garanteId = null, client = db } = {}) {
  const { rows } = await client.query(
    `${SELEZIONE} WHERE p.proposta_id = $2 AND ($3::text[] IS NULL OR p.tipo_azione::text = ANY($3))`,
    [garanteId, propostaId, tipi]
  );
  return daRiga(rows[0]);
}

/** Come trova(), ma blocca la riga: due voti simultanei non attivano due volte il relayer (§3.3, regola 4). */
export async function trovaEBlocca(propostaId, opzioni) {
  await opzioni.client.query('SELECT 1 FROM proposta_governance WHERE proposta_id = $1 FOR UPDATE', [propostaId]);
  return trova(propostaId, opzioni);
}

export async function elenca({ tipi, stato, garanteId }, client = db) {
  const { rows } = await client.query(
    `${SELEZIONE}
      WHERE p.tipo_azione::text = ANY($2) AND ($3::stato_proposta IS NULL OR p.stato = $3::stato_proposta)
      ORDER BY p.data_creazione DESC`,
    [garanteId, tipi, stato ?? null]
  );
  return rows.map(daRiga);
}

export async function esisteAttiva(enteId, tipoAzione, client) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM proposta_governance WHERE ente_id = $1 AND tipo_azione = $2 AND stato IN ('PENDING','APPROVED')",
    [enteId, tipoAzione]
  );
  return rowCount > 0;
}

export async function esisteId(propostaId, client) {
  const { rowCount } = await client.query('SELECT 1 FROM proposta_governance WHERE proposta_id = $1', [propostaId]);
  return rowCount > 0;
}

export async function inserisci(dati, client) {
  const { rows } = await client.query(
    `INSERT INTO proposta_governance
       (proposta_id, tipo_azione, ente_id, garante_promotore_id, richiesta_recovery_id, richiesta_gdpr_id,
        motivazione, data_compromissione, soglia_quorum, data_scadenza, scadenza_firma)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING data_creazione, data_scadenza`,
    [
      dati.propostaId,
      dati.tipoAzione,
      dati.enteId,
      dati.garantePromotoreId ?? null,
      dati.richiestaRecoveryId ?? null,
      dati.richiestaGdprId ?? null,
      dati.motivazione ?? null,
      dati.dataCompromissione ?? null,
      dati.sogliaQuorum,
      dati.dataScadenza,
      dati.scadenzaFirma,
    ]
  );
  for (const [posizione, certificateId] of (dati.certificateIds ?? []).entries()) {
    await client.query('INSERT INTO proposta_certificato (proposta_id, certificate_id, posizione) VALUES ($1, $2, $3)', [
      dati.propostaId,
      certificateId,
      posizione,
    ]);
  }
  return daRiga(rows[0]);
}

export async function inserisciFirma({ propostaId, garanteId, firma, favorevole, motivazione }, client) {
  await client.query(
    `INSERT INTO firma_governance (proposta_id, garante_id, firma_eip712, voto_favorevole, motivazione)
     VALUES ($1, $2, $3, $4, $5)`,
    [propostaId, garanteId, firma, favorevole, motivazione ?? null]
  );
}

/** Firme favorevoli ordinate per indirizzo del Garante: è l'ordine preteso dal contratto (§4.4). */
export async function firmeFavorevoli(propostaId, client = db) {
  const { rows } = await client.query(
    `SELECT f.firma_eip712 FROM firma_governance f JOIN utente u ON u.id = f.garante_id
      WHERE f.proposta_id = $1 AND f.voto_favorevole ORDER BY u.wallet_address COLLATE "C"`,
    [propostaId]
  );
  return rows.map((riga) => riga.firma_eip712);
}

export async function motivazionePrimoContrario(propostaId, client) {
  const { rows } = await client.query(
    'SELECT motivazione FROM firma_governance WHERE proposta_id = $1 AND NOT voto_favorevole ORDER BY timestamp_firma LIMIT 1',
    [propostaId]
  );
  return rows[0]?.motivazione;
}

/** PENDING → APPROVED, oppure nuovo giro di tentativi chiesto con /execute. */
export async function preparaInvio(propostaId, client) {
  await client.query(
    `UPDATE proposta_governance
        SET stato = 'APPROVED', tentativi_invio = 0, prossimo_tentativo_il = now(), ultimo_errore = NULL
      WHERE proposta_id = $1`,
    [propostaId]
  );
}

export async function respingi(propostaId, client) {
  await client.query("UPDATE proposta_governance SET stato = 'REJECTED', data_chiusura = now() WHERE proposta_id = $1 AND stato = 'PENDING'", [
    propostaId,
  ]);
}

/** Un certificato cancellato non si può più riemettere: le proposte in votazione non servono più. */
export async function respingiRiemissioni(certificateId, client) {
  await client.query(
    `UPDATE proposta_governance p SET stato = 'REJECTED', data_chiusura = now()
       FROM proposta_certificato pc
      WHERE pc.proposta_id = p.proposta_id AND pc.certificate_id = $1
        AND p.tipo_azione = 'RIEMISSIONE_SBT' AND p.stato = 'PENDING'`,
    [certificateId]
  );
}

/** → EXECUTED, letto dalla blockchain. */
export async function segnaEseguita(propostaId, txHash, client) {
  const { rowCount } = await client.query(
    `UPDATE proposta_governance
        SET stato = 'EXECUTED', tx_hash = $2, data_chiusura = now(), prossimo_tentativo_il = NULL, ultimo_errore = NULL
      WHERE proposta_id = $1 AND stato <> 'EXECUTED'`,
    [propostaId, txHash]
  );
  return rowCount === 1;
}

// ---- Relayer (J5) ----

export async function daInviare(client = db) {
  const { rows } = await client.query(
    "SELECT proposta_id FROM proposta_governance WHERE stato = 'APPROVED' AND prossimo_tentativo_il <= now() ORDER BY prossimo_tentativo_il"
  );
  return rows.map((riga) => riga.proposta_id);
}

export async function salvaTx(propostaId, txHash, client = db) {
  await client.query('UPDATE proposta_governance SET tx_hash = $2 WHERE proposta_id = $1', [propostaId, txHash]);
}

/** @param {number | null} attesaSecondi quando riprovare; null = tentativi finiti */
export async function segnaTentativoFallito(propostaId, errore, attesaSecondi, client = db) {
  await client.query(
    `UPDATE proposta_governance
        SET tentativi_invio = tentativi_invio + 1, ultimo_errore = $2, tx_hash = NULL,
            prossimo_tentativo_il = now() + make_interval(secs => $3)
      WHERE proposta_id = $1`,
    [propostaId, errore, attesaSecondi]
  );
}

// ---- Scadenze (J4) ----

export async function scadute(client = db) {
  const { rows } = await client.query("SELECT proposta_id FROM proposta_governance WHERE stato = 'PENDING' AND data_scadenza < now()");
  return rows.map((riga) => riga.proposta_id);
}

export async function eliminaRespinteVecchie(client) {
  await client.query("DELETE FROM proposta_governance WHERE stato = 'REJECTED' AND data_chiusura < now() - interval '30 days'");
}
