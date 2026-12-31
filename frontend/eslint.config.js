import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

// Le pagine pubbliche devono funzionare con il Backend spento (§6.6, D-18): non possono usare api.js.
const senzaBackend = {
  'no-restricted-imports': ['error', { patterns: [{ group: ['**/services/api.js'], message: 'Questa pagina deve funzionare senza Backend.' }] }],
};

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [js.configs.recommended, reactHooks.configs.flat.recommended],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
  },
  { files: ['src/pages/verifica/**', 'src/pages/studente/ProvaPossesso.jsx'], rules: senzaBackend },
]);
