import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Legge un file JSON della cartella /shared, unico contatto con gli altri moduli (§2). */
export function leggiShared(file) {
  return JSON.parse(readFileSync(path.resolve(import.meta.dirname, '../../../shared', file), 'utf8'));
}
