// Rotte di §6.6. Ogni pagina si scarica solo quando serve ("lazy").
import { Navigate, createBrowserRouter } from 'react-router-dom';
import { AreaRiservata } from './components/AreaRiservata.jsx';
import { Caricamento } from './components/Caricamento.jsx';
import { Landing } from './pages/Landing.jsx';
import { ErrorePagina, NonTrovata } from './pages/NonTrovata.jsx';

/** @param {() => Promise<object>} importa  @param {string} nome componente esportato dal file */
const pagina = (importa, nome) => ({ lazy: async () => ({ Component: (await importa())[nome] }) });

const VOCI_CONSORZIO = [
  { verso: 'accreditamenti', testo: 'Accreditamenti' },
  { verso: 'revoche', testo: 'Revoche atenei' },
  { verso: 'azioni', testo: 'Azioni del Consorzio' },
];
const VOCI_UNIVERSITA = [
  { verso: 'certificati', testo: 'Certificati emessi' },
  { verso: 'emissione', testo: 'Emetti certificato' },
  { verso: 'recovery', testo: 'Recupero wallet' },
  { verso: 'gdpr', testo: 'Cancellazioni GDPR' },
];
const VOCI_STUDENTE = [
  { verso: 'certificati', testo: 'I miei certificati' },
  { verso: 'privacy', testo: 'Profilo e privacy' },
];

export const router = createBrowserRouter([
  {
    errorElement: <ErrorePagina />,
    hydrateFallbackElement: <Caricamento />,
    children: [
      { path: '/', element: <Landing /> },
      { path: '/verifica', ...pagina(() => import('./pages/verifica/Verifica.jsx'), 'Verifica') },
      { path: '/login', ...pagina(() => import('./pages/Login.jsx'), 'Login') },
      { path: '/registrazione', ...pagina(() => import('./pages/studente/Registrazione.jsx'), 'Registrazione') },
      { path: '/recovery', ...pagina(() => import('./pages/studente/Recovery.jsx'), 'Recovery') },
      { path: '/prova-possesso', ...pagina(() => import('./pages/studente/ProvaPossesso.jsx'), 'ProvaPossesso') },
      { path: '/accreditamento', ...pagina(() => import('./pages/universita/Accreditamento.jsx'), 'Accreditamento') },
      {
        path: '/consorzio',
        element: <AreaRiservata ruolo="GARANTE" etichetta="Consorzio" voci={VOCI_CONSORZIO} />,
        children: [
          { index: true, element: <Navigate to="accreditamenti" replace /> },
          { path: 'accreditamenti', ...pagina(() => import('./pages/consorzio/Accreditamenti.jsx'), 'Accreditamenti') },
          { path: 'revoche', ...pagina(() => import('./pages/consorzio/Revoche.jsx'), 'Revoche') },
          { path: 'azioni', ...pagina(() => import('./pages/consorzio/Azioni.jsx'), 'Azioni') },
        ],
      },
      {
        path: '/universita',
        element: <AreaRiservata ruolo="ISSUER" etichetta="Ateneo" voci={VOCI_UNIVERSITA} />,
        children: [
          { index: true, element: <Navigate to="certificati" replace /> },
          { path: 'certificati', ...pagina(() => import('./pages/universita/Certificati.jsx'), 'Certificati') },
          { path: 'emissione', ...pagina(() => import('./pages/universita/Emissione.jsx'), 'Emissione') },
          { path: 'recovery', ...pagina(() => import('./pages/universita/RecoveryAteneo.jsx'), 'RecoveryAteneo') },
          { path: 'gdpr', ...pagina(() => import('./pages/universita/GdprAteneo.jsx'), 'GdprAteneo') },
        ],
      },
      {
        path: '/studente',
        element: <AreaRiservata ruolo="TITOLARE" etichetta="Studente" voci={VOCI_STUDENTE} />,
        children: [
          { index: true, element: <Navigate to="certificati" replace /> },
          { path: 'certificati', ...pagina(() => import('./pages/studente/MieiCertificati.jsx'), 'MieiCertificati') },
          { path: 'privacy', ...pagina(() => import('./pages/studente/Privacy.jsx'), 'Privacy') },
        ],
      },
      { path: '*', element: <NonTrovata /> },
    ],
  },
]);
