// Schemi zod dei formati di §6.2, riusati da tutte le rotte.
import { randomBytes } from 'node:crypto';
import { isAddress } from 'ethers';
import { z } from 'zod';

/**
 * Indirizzo Ethereum. Accetta minuscolo o EIP-55 (se ci sono maiuscole il checksum deve essere giusto)
 * e restituisce sempre il minuscolo, come nel database e nel JSON.
 */
export const schemaIndirizzo = z
  .string()
  .refine((valore) => /^0x[0-9a-fA-F]{40}$/.test(valore) && isAddress(valore), 'indirizzo Ethereum non valido')
  .transform((valore) => valore.toLowerCase());

/** Firma ECDSA di 65 byte in esadecimale. */
export const schemaFirma = z.string().regex(/^0x[0-9a-fA-F]{130}$/, 'firma non valida');

const esadecimale32Byte = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, 'servono 0x e 64 caratteri esadecimali')
  .transform((valore) => valore.toLowerCase());

/** certificateId, propostaId e hash di transazione. */
export const schemaId32Byte = esadecimale32Byte;
export const schemaTxHash = esadecimale32Byte;

export const schemaCodiceFiscale = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{16}$/, 'codice fiscale non valido');

/** Matricola dichiarata dall'operatore (D-10). */
export const schemaOperatoreId = z.string().trim().min(1).max(50);

/** Data ISO 8601 UTC. Resta una stringa, perché fa parte del testo firmato. */
export const schemaDataIso = z.iso.datetime();

/** Perché il Frontend annulla un'operazione già preparata (§5.6). */
export const schemaCausaAnnullamento = z.enum(['FIRMA_RIFIUTATA', 'TX_FALLITA']);

/** 32 byte casuali come "0x" + 64 esadecimali minuscoli: certificateId, propostaId e Salt. */
export const idCasuale = () => `0x${randomBytes(32).toString('hex')}`;
