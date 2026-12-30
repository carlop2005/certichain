// J3: revoche mai concluse (UC-04).
import { env } from '../config/env.js';
import { praticheVecchie } from '../db/repositories/certificatoRepository.js';
import { controllaRevocaScaduta } from '../services/certificatoService.js';
import { perOgnuno } from './perOgnuno.js';

export async function revocheScadute() {
  await perOgnuno(await praticheVecchie(env.TIMEOUT_PRELIMINARE_MINUTI), controllaRevocaScaduta);
}
