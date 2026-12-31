// Pagina HTML in cui si sceglie lo studente di prova. Nessun logo ufficiale SPID o CIE (§1.3, punto 2).
const CARATTERI = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const proteggi = (testo) => String(testo).replace(/[&<>"']/g, (carattere) => CARATTERI[carattere]);

/** @param {{ utenti: object[], redirectUri: string, state: string }} dati */
export function paginaScelta({ utenti, redirectUri, state }) {
  const scelte = utenti
    .map(
      ({ nome, cognome, codiceFiscale }, i) => `
      <button type="submit" name="utente" value="${i}">
        <strong>${proteggi(nome)} ${proteggi(cognome)}</strong><span>${proteggi(codiceFiscale)}</span>
      </button>`
    )
    .join('');
  return documento(`
    <p class="avviso" role="note">SIMULAZIONE — non è SPID</p>
    <h1>Scegli lo studente di prova</h1>
    <p>Questa pagina sostituisce l'accesso con SPID o CIE. I nomi e i codici fiscali sono inventati: non inserire mai credenziali vere.</p>
    <form method="post" action="/authorize">
      <input type="hidden" name="redirect_uri" value="${proteggi(redirectUri)}">
      <input type="hidden" name="state" value="${proteggi(state)}">${scelte}
    </form>`);
}

export const paginaErrore = (testo) =>
  documento(`<p class="avviso">SIMULAZIONE — non è SPID</p><h1>Richiesta non valida</h1><p>${proteggi(testo)}</p>`);

const documento = (corpo) => `<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>SIMULAZIONE — non è SPID</title>
  <style>
    body { margin: 0; font: 1rem/1.5 system-ui, sans-serif; background: #0b1120; color: #f1f5f9; }
    main { max-width: 32rem; margin: 0 auto; padding: 2rem 1rem; }
    .avviso { background: #fde047; color: #1c1917; font-weight: 700; font-size: 1.25rem; text-align: center; padding: .75rem; border-radius: .5rem; }
    button { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem; width: 100%; margin: .75rem 0; padding: 1rem;
      font: inherit; color: inherit; background: #1e293b; border: 1px solid #64748b; border-radius: .5rem; cursor: pointer; }
    button:hover { background: #334155; }
    button:focus-visible { outline: 3px solid #22d3ee; outline-offset: 2px; }
    span { font-family: ui-monospace, monospace; color: #cbd5e1; }
  </style>
</head>
<body><main>${corpo}
</main></body>
</html>`;
