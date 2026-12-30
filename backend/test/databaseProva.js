// Prepara i test: database "<nome>_test" ricreato da database/001_schema.sql e chiavi SPID di prova.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { creaChiaviSpid } from '../scripts/asserzione-prova.js';
import { env } from '../src/config/env.js';

const url = new URL(env.DATABASE_URL);
const nomeProva = `${url.pathname.slice(1)}_test`;
url.pathname = `/${nomeProva}`;
export const URL_DATABASE_PROVA = url.href;
export const CARTELLA_PROVA = path.resolve(import.meta.dirname, '../.prova/test');

async function esegui(connectionString, comandi) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    for (const comando of comandi) await client.query(comando);
  } finally {
    await client.end();
  }
}

export default async function prepara() {
  creaChiaviSpid(CARTELLA_PROVA);
  const schema = await readFile(path.resolve(import.meta.dirname, '../../database/001_schema.sql'), 'utf8');
  const nome = pg.escapeIdentifier(nomeProva);
  await esegui(env.DATABASE_URL, [`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`, `CREATE DATABASE ${nome}`]);
  await esegui(URL_DATABASE_PROVA, [schema]);
}
