// Provider SPID/CIE SIMULATO (§1.3). Usa solo Node.js, nessuna libreria esterna.
import { createServer } from 'node:http';
import { creaAsserzione } from './asserzione.js';
import { paginaErrore, paginaScelta } from './pagina.js';

/** @param {{ utenti: object[], chiavePrivata: string | Buffer, urlFrontend: string }} opzioni */
export function creaApp({ utenti, chiavePrivata, urlFrontend }) {
  const origineAmmessa = new URL(urlFrontend).origin;

  /** Si torna SOLO al nostro Frontend: altrimenti un altro sito potrebbe farsi consegnare l'asserzione. */
  function controlla(parametri) {
    const redirectUri = parametri.get('redirect_uri') ?? '';
    const state = parametri.get('state') ?? '';
    if (!URL.canParse(redirectUri) || new URL(redirectUri).origin !== origineAmmessa) return { problema: 'redirect_uri non ammesso.' };
    if (!state || state.length > 200) return { problema: 'state mancante.' };
    return { redirectUri, state };
  }

  async function gestisci(req, res) {
    const url = new URL(req.url, 'http://spid-mock');
    if (req.method === 'GET' && url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"stato":"OK"}');
      return;
    }
    if (url.pathname !== '/authorize' || !['GET', 'POST'].includes(req.method)) return html(res, 404, paginaErrore('Pagina inesistente.'));

    const parametri = req.method === 'GET' ? url.searchParams : new URLSearchParams(await leggiCorpo(req));
    const { problema, redirectUri, state } = controlla(parametri);
    if (problema) return html(res, 400, paginaErrore(problema));
    if (req.method === 'GET') return html(res, 200, paginaScelta({ utenti, redirectUri, state }));

    const scelta = parametri.get('utente') ?? '';
    const utente = /^\d+$/.test(scelta) && utenti[Number(scelta)];
    if (!utente) return html(res, 400, paginaErrore('Studente di prova non valido.'));
    const destinazione = new URL(redirectUri);
    // Dopo "#": il browser non manda mai questa parte a un server.
    destinazione.hash = new URLSearchParams({ asserzione: creaAsserzione(utente, chiavePrivata), state }).toString();
    res.writeHead(303, { Location: destinazione.href, 'Cache-Control': 'no-store' }).end();
  }

  function html(res, stato, corpo) {
    res.writeHead(stato, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      // form-action comprende il Frontend perché Chrome controlla anche il ritorno dopo l'invio del modulo.
      'Content-Security-Policy': `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${origineAmmessa}; frame-ancestors 'none'; base-uri 'none'`,
    });
    res.end(corpo);
  }

  return createServer((req, res) => {
    gestisci(req, res).catch((errore) => {
      console.error(JSON.stringify({ livello: 'errore', tipo: errore.name, codice: errore.code }));
      if (!res.headersSent) html(res, 500, paginaErrore('Errore interno.'));
    });
  });
}

async function leggiCorpo(req) {
  let testo = '';
  for await (const pezzo of req) {
    testo += pezzo;
    if (testo.length > 10_000) return '';
  }
  return testo;
}
