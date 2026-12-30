// Tabelle richiesta_gdpr e richiesta_gdpr_certificato.
import { env } from '../../config/env.js';
import { cifra, decifra } from '../cifratura.js';
import { db } from '../pool.js';
import { daRiga } from './righe.js';

export async function esisteAttiva(titolareId, enteId, client) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM richiesta_gdpr WHERE titolare_id = $1 AND ente_id = $2 AND stato IN ('PENDING','IN_CORSO')",
    [titolareId, enteId]
  );
  return rowCount > 0;
}

export async function inserisci({ titolareId, enteId, ambitoCancellazione, certificateIds }, client) {
  const { rows } = await client.query(
    'INSERT INTO richiesta_gdpr (titolare_id, ente_id, ambito_cancellazione) VALUES ($1, $2, $3) RETURNING richiesta_id, ente_id, stato',
    [titolareId, enteId, ambitoCancellazione]
  );
  await client.query(
    'INSERT INTO richiesta_gdpr_certificato (richiesta_id, certificate_id) SELECT $1, unnest($2::varchar[])',
    [rows[0].richiesta_id, certificateIds]
  );
  return daRiga(rows[0]);
}

/**
 * Richieste visibili a chi chiede: lo studente le proprie, l'ateneo quelle rivolte a lui,
 * i Garanti (nessun id) quelle verso atenei REVOKED.
 */
export async function elenca({ titolareId = null, enteId = null, richiestaId = null }, client = db) {
  const { rows } = await client.query(
    `SELECT g.richiesta_id, g.stato, g.ambito_cancellazione, g.approvata_il, g.ente_id, e.denominazione_ufficiale,
            g.titolare_id, ${decifra('t.nome', '$1')} AS nome, ${decifra('t.cognome', '$1')} AS cognome,
            ${decifra('g.motivazione_rifiuto', '$1')} AS motivazione_rifiuto, g.data_richiesta, g.data_evasione,
            (SELECT COALESCE(json_agg(json_build_object(
                      'certificateId', c.certificate_id, 'titoloStudio', ${decifra('c.titolo_studio', '$1')},
                      'stato', c.stato) ORDER BY c.creato_il), '[]')
               FROM richiesta_gdpr_certificato gc JOIN certificato c USING (certificate_id)
              WHERE gc.richiesta_id = g.richiesta_id) AS certificati
       FROM richiesta_gdpr g
       JOIN ente_emittente e ON e.id = g.ente_id
       LEFT JOIN titolare t ON t.id = g.titolare_id
      WHERE ($2::uuid IS NULL OR g.titolare_id = $2)
        AND ($3::uuid IS NULL OR g.ente_id = $3)
        AND ($2::uuid IS NOT NULL OR $3::uuid IS NOT NULL OR e.stato_accreditamento = 'REVOKED')
        AND ($4::uuid IS NULL OR g.richiesta_id = $4)
      ORDER BY g.data_richiesta DESC`,
    [env.PGCRYPTO_KEY, titolareId, enteId, richiestaId]
  );
  return rows.map(daRiga);
}

export async function trovaEBlocca(richiestaId, client) {
  const { rows } = await client.query(
    'SELECT richiesta_id, titolare_id, ente_id, stato, approvata_il, tx_hash FROM richiesta_gdpr WHERE richiesta_id = $1 FOR UPDATE',
    [richiestaId]
  );
  return daRiga(rows[0]);
}

/** Certificati della richiesta non ancora cancellati, in ordine stabile. */
export async function daCancellare(richiestaId, client) {
  const { rows } = await client.query(
    `SELECT certificate_id FROM richiesta_gdpr_certificato JOIN certificato c USING (certificate_id)
      WHERE richiesta_id = $1 AND c.stato IN ('VALID','REVOKED') ORDER BY c.creato_il, certificate_id`,
    [richiestaId]
  );
  return rows.map((riga) => riga.certificate_id);
}

export async function approva(richiestaId, client) {
  await client.query('UPDATE richiesta_gdpr SET approvata_il = COALESCE(approvata_il, now()) WHERE richiesta_id = $1', [richiestaId]);
}

export async function rifiuta(richiestaId, motivazione, client) {
  await client.query(
    `UPDATE richiesta_gdpr SET stato = 'REJECTED', data_evasione = now(), motivazione_rifiuto = ${cifra('$3', '$1')}
      WHERE richiesta_id = $2 AND stato = 'PENDING'`,
    [env.PGCRYPTO_KEY, richiestaId, motivazione]
  );
}

export async function salvaTx(richiestaId, txHash, client) {
  await client.query('UPDATE richiesta_gdpr SET tx_hash = $2 WHERE richiesta_id = $1', [richiestaId, txHash]);
}

/** Richiesta PENDING che comprende il certificato, se c'è. */
export async function idPerCertificato(certificateId, client) {
  const { rows } = await client.query(
    `SELECT g.richiesta_id FROM richiesta_gdpr g JOIN richiesta_gdpr_certificato gc USING (richiesta_id)
      WHERE gc.certificate_id = $1 AND g.stato = 'PENDING' LIMIT 1`,
    [certificateId]
  );
  return rows[0]?.richiesta_id ?? null;
}

/** → COMPLETATA se tutti i certificati sono cancellati e non resta nulla da distruggere in KMS e IPFS. */
export async function completaSeFinita(richiestaId, client) {
  await client.query(
    `UPDATE richiesta_gdpr g SET stato = 'COMPLETATA', data_evasione = now()
      WHERE g.richiesta_id = $1 AND g.stato = 'PENDING'
        AND NOT EXISTS (SELECT 1 FROM richiesta_gdpr_certificato gc JOIN certificato c USING (certificate_id)
                         WHERE gc.richiesta_id = g.richiesta_id AND c.stato <> 'BURNED_GDPR')
        AND NOT EXISTS (SELECT 1 FROM rimozione_pendente rp WHERE rp.richiesta_gdpr_id = g.richiesta_id)`,
    [richiestaId]
  );
}

export async function pendentiPerEnte(enteId, client) {
  const { rows } = await client.query("SELECT richiesta_id FROM richiesta_gdpr WHERE ente_id = $1 AND stato = 'PENDING'", [enteId]);
  return rows.map((riga) => riga.richiesta_id);
}

export async function propostaAttiva(richiestaId, client) {
  const { rowCount } = await client.query(
    "SELECT 1 FROM proposta_governance WHERE richiesta_gdpr_id = $1 AND stato IN ('PENDING','APPROVED')",
    [richiestaId]
  );
  return rowCount > 0;
}

/** Richieste senza risposta da più di "ore" (J7). */
export async function inRitardo(ore, client = db) {
  const { rows } = await client.query(
    `SELECT g.richiesta_id, g.data_richiesta, e.stato_accreditamento, e.contatto_istituzionale
       FROM richiesta_gdpr g JOIN ente_emittente e ON e.id = g.ente_id
      WHERE g.stato = 'PENDING' AND g.data_richiesta < now() - make_interval(hours => $1)`,
    [ore]
  );
  return rows.map(daRiga);
}
