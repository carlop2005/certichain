// API HTTP del KMS (§1.3). Usa solo Node.js, nessuna libreria esterna.
import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

const impronta = (testo) => createHash('sha256').update(testo).digest();

/** @param {{ archivio: ReturnType<import('./archivio.js').creaArchivio>, token: string }} opzioni */
export function creaApp({ archivio, token }) {
  const attesa = impronta(`Bearer ${token}`);
  // Confronto a tempo costante: dai tempi di risposta non si può indovinare il token.
  const autorizzato = (req) => timingSafeEqual(impronta(req.headers.authorization ?? ''), attesa);

  async function gestisci(req, res) {
    const { pathname } = new URL(req.url, 'http://kms');
    if (req.method === 'GET' && pathname === '/health') return rispondi(res, 200, { stato: 'OK' });
    if (!autorizzato(req)) return rispondi(res, 401);

    if (req.method === 'POST' && pathname === '/keys') {
      const corpo = await leggiJson(req);
      if (!/^0x[0-9a-f]{64}$/.test(corpo?.certificateId ?? '')) return rispondi(res, 400);
      return rispondi(res, 201, { keyId: await archivio.genera() });
    }
    const [, keyId] = /^\/keys\/([^/]+)$/.exec(pathname) ?? [];
    if (keyId && req.method === 'GET') {
      const chiave = await archivio.recupera(keyId);
      return chiave ? rispondi(res, 200, { chiave: chiave.toString('base64') }) : rispondi(res, 404);
    }
    if (keyId && req.method === 'DELETE') {
      await archivio.distruggi(keyId);
      return rispondi(res, 204);
    }
    return rispondi(res, 404);
  }

  return createServer((req, res) => {
    gestisci(req, res).catch((errore) => {
      console.error(JSON.stringify({ livello: 'errore', metodo: req.method, codice: errore.code, tipo: errore.name }));
      if (!res.headersSent) rispondi(res, 500);
    });
  });
}

function rispondi(res, stato, corpo) {
  res.writeHead(stato, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(corpo && JSON.stringify(corpo));
}

async function leggiJson(req) {
  let testo = '';
  for await (const pezzo of req) {
    testo += pezzo;
    if (testo.length > 10_000) return null;
  }
  try {
    return JSON.parse(testo);
  } catch {
    return null;
  }
}
