// Legge e valida le variabili d'ambiente (§6.7). Se manca qualcosa il server non parte.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

// Messaggi di validazione in italiano, qui e in tutte le rotte.
z.config(z.locales.it());

// In Docker le variabili arrivano già pronte. In locale si legge backend/.env e poi il .env della radice.
// loadEnvFile non sovrascrive mai una variabile già presente, quindi vince il primo valore trovato.
const cartellaBackend = path.resolve(import.meta.dirname, '..', '..');
for (const file of [path.join(cartellaBackend, '.env'), path.join(cartellaBackend, '..', '.env')]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const segreto = z.string().regex(/^[0-9a-f]{64}$/, 'servono 32 byte casuali in esadecimale (64 caratteri)');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  // Solo l'origine (schema + host + porta): è ciò che il browser manda nell'header Origin.
  FRONTEND_URL: z.url({ protocol: /^https?$/ }).transform((valore) => new URL(valore).origin),
  CHAIN_ID: z.coerce
    .number()
    .refine((id) => [31337, 11155111, 42161].includes(id), 'valori ammessi: 31337, 11155111, 42161'),
  RPC_URL: z.url({ protocol: /^https?$/ }),
  CONFERME_BLOCCHI: z.coerce.number().int().min(0).default(0),
  RELAYER_PRIVATE_KEY: z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/, 'chiave privata del wallet di servizio non valida'),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PGCRYPTO_KEY: segreto,
  CF_HMAC_KEY: segreto,
  JWT_SECRET: segreto,
  PUBLIC_VERIFY_URL: z.url({ protocol: /^https?$/ }),
  MAX_PDF_MB: z.coerce.number().positive().default(10),
  DEADLINE_MINT_MINUTI: z.coerce.number().int().positive().default(20),
  TIMEOUT_PRELIMINARE_MINUTI: z.coerce.number().int().positive().default(30),
  SPID_PROVIDER: z.enum(['mock']).default('mock'),
  SPID_PUBLIC_KEY_FILE: z.string().min(1),
  KMS_PROVIDER: z.enum(['locale']).default('locale'),
  KMS_URL: z.url(),
  KMS_API_TOKEN: z.string().min(1),
  NOTIFICATORE: z.enum(['file']).default('file'),
  PEC_OUTBOX_DIR: z.string().min(1),
  IPFS_CLUSTER_URL: z.url(),
  IPFS_NODES: z
    .string()
    .transform((valore) => valore.split(',').map((url) => url.trim()).filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
});

const esito = schema.safeParse(process.env);
if (!esito.success) {
  // Si stampano solo i nomi e il problema, mai i valori: alcuni sono segreti.
  const righe = esito.error.issues.map((errore) => `  - ${errore.path.join('.')}: ${errore.message}`);
  throw new Error(`Variabili d'ambiente non valide:\n${righe.join('\n')}`);
}

/** Configurazione già validata e convertita nei tipi giusti. */
export const env = Object.freeze(esito.data);
