// J8: elimina asserzioni SPID e nonce scaduti.
import { eliminaScadute } from '../db/repositories/asserzioneRepository.js';
import { eliminaNonceScaduti } from '../db/repositories/utenteRepository.js';

export async function pulizia() {
  await eliminaScadute();
  await eliminaNonceScaduti();
}
