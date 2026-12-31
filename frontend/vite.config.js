import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const radice = path.resolve(import.meta.dirname, '..');
const OBBLIGATORIE = ['VITE_CHAIN_ID', 'VITE_RPC_URLS', 'VITE_API_URL', 'VITE_SPID_URL'];

export default defineConfig(({ mode }) => {
  if (mode !== 'test') {
    const env = loadEnv(mode, radice, 'VITE_');
    const mancanti = OBBLIGATORIE.filter((nome) => !env[nome]);
    if (mancanti.length > 0) {
      throw new Error(`Mancano nel file .env: ${mancanti.join(', ')}. Eseguire prima "node scripts/genera-segreti.mjs" dalla radice.`);
    }
  }
  return {
    plugins: [react(), tailwindcss()],
    envDir: radice, // il file .env è uno solo, nella radice del repository
    server: { port: 5173, strictPort: true, fs: { allow: [radice] } }, // fs.allow: per leggere /shared
    preview: { port: 5173, strictPort: true },
    build: { chunkSizeWarningLimit: 1500 },
    test: {
      include: ['test/**/*.test.js'],
      env: {
        VITE_CHAIN_ID: '31337',
        VITE_RPC_URLS: 'http://127.0.0.1:18545,http://127.0.0.1:18546',
        VITE_API_URL: 'http://localhost:3000/api',
        VITE_SPID_URL: 'http://localhost:4100',
      },
    },
  };
});
