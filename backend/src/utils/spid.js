import { provider } from '../config/provider.js';
import * as asserzioni from '../db/repositories/asserzioneRepository.js';
import { ErroreApi } from './errori.js';

const giaUsata = () => new ErroreApi(401, 'ASSERZIONE_NON_VALIDA', "Questa identità SPID/CIE è già stata usata: ripeti l'accesso.");

/** Verifica un'asserzione SPID senza consumarla (§1.3, punto 6). */
export async function verificaAsserzione(asserzioneSpid) {
  const identita = await provider.spid.validaAsserzione(asserzioneSpid);
  if (await asserzioni.giaUsata(identita.jti)) throw giaUsata();
  return identita;
}

/** Consuma l'asserzione, nella stessa transazione dell'operazione che autorizza. */
export async function consumaAsserzione(jti, client) {
  if (!(await asserzioni.consuma(jti, client))) throw giaUsata();
}
