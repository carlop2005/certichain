// SOLO SVILUPPO: KMS e cluster IPFS finti, finché i container veri non sono pronti.
// Rispondono alle stesse chiamate HTTP di §1.3, quindi il Backend usa già i suoi adapter definitivi:
// per passare ai servizi veri basta cambiare KMS_URL, IPFS_CLUSTER_URL e IPFS_NODES.
// I dati stanno SOLO in memoria: chiudendo il programma si perdono chiavi e file.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import multer from 'multer';

/** @returns {Promise<{ chiavi: Map<string, Buffer>, file: Map<string, Buffer>, guasti: { kms: boolean, ipfs: boolean }, chiudi: () => Promise<void> }>} */
export async function avviaServiziFinti({ portaKms = 4200, portaCluster = 9094, portaIpfs = 5001, tokenKms }) {
  const chiavi = new Map();
  const file = new Map();
  const guasti = { kms: false, ipfs: false }; // i test li accendono per simulare un servizio rotto
  const seGuasto = (nome) => (req, res, next) => (guasti[nome] ? res.sendStatus(500) : next());

  const kms = express();
  kms.use(seGuasto('kms'), express.json(), (req, res, next) =>
    req.get('authorization') === `Bearer ${tokenKms}` ? next() : res.sendStatus(401)
  );
  kms.post('/keys', (req, res) => {
    const keyId = randomUUID();
    chiavi.set(keyId, randomBytes(32));
    res.status(201).json({ keyId });
  });
  kms.get('/keys/:keyId', (req, res) => {
    const chiave = chiavi.get(req.params.keyId);
    return chiave ? res.json({ chiave: chiave.toString('base64') }) : res.sendStatus(404);
  });
  kms.delete('/keys/:keyId', (req, res) => {
    chiavi.delete(req.params.keyId);
    res.sendStatus(204);
  });

  const cluster = express();
  cluster.use(seGuasto('ipfs'));
  cluster.get('/id', (req, res) => res.json({ id: 'cluster-finto' }));
  cluster.post('/add', multer().single('file'), (req, res) => {
    const cid = `bafyfinto${createHash('sha256').update(req.file.buffer).digest('hex')}`;
    file.set(cid, req.file.buffer);
    res.type('application/x-ndjson').send(`${JSON.stringify({ name: 'file.enc', cid, size: req.file.size })}\n`);
  });
  cluster.delete('/pins/:cid', (req, res) => (file.delete(req.params.cid) ? res.json({}) : res.sendStatus(404)));
  cluster.get('/pins/:cid', (req, res) =>
    res.json({ cid: req.params.cid, peer_map: { nodo: { status: file.has(req.params.cid) ? 'pinned' : 'unpinned' } } })
  );
  cluster.post('/ipfs/gc', (req, res) => res.json({}));

  const ipfs = express();
  ipfs.use(seGuasto('ipfs'));
  ipfs.post('/api/v0/id', (req, res) => res.json({ ID: 'nodo-finto' }));
  ipfs.post('/api/v0/cat', (req, res) => {
    const dati = file.get(req.query.arg);
    return dati ? res.send(dati) : res.sendStatus(500);
  });

  const server = await Promise.all(
    [[kms, portaKms], [cluster, portaCluster], [ipfs, portaIpfs]].map(
      ([app, porta]) =>
        new Promise((ok, ko) => {
          const s = app.listen(porta, '127.0.0.1', (errore) => (errore ? ko(errore) : ok(s)));
        })
    )
  );
  return { chiavi, file, guasti, chiudi: () => Promise.all(server.map((s) => new Promise((fine) => s.close(fine)))) };
}

if (import.meta.main) {
  const { env } = await import('../src/config/env.js');
  await avviaServiziFinti({ tokenKms: env.KMS_API_TOKEN });
  console.log('Servizi FINTI attivi: KMS :4200, cluster IPFS :9094, nodo IPFS :5001. Ctrl+C per chiudere (i dati si perdono).');
}
