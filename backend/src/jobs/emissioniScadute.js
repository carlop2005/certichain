// J2: emissioni mai concluse (UC-03).
import { env } from '../config/env.js';
import { provider } from '../config/provider.js';
import { preliminariVecchi } from '../db/repositories/certificatoRepository.js';
import { controllaEmissioneScaduta } from '../services/certificatoService.js';
import { avviaRimozioni } from '../services/rimozioneService.js';
import { perOgnuno } from './perOgnuno.js';

export async function emissioniScadute() {
  const vecchi = await preliminariVecchi(env.TIMEOUT_PRELIMINARE_MINUTI);
  if (vecchi.length === 0) return;
  // Il blocco si legge PRIMA dello stato: se la deadline è passata qui, un conio successivo è impossibile.
  const { timestamp } = await provider.blockchain.ultimoBlocco();
  await perOgnuno(vecchi, (certificateId) => controllaEmissioneScaduta(certificateId, timestamp));
  avviaRimozioni();
}
