import { Link, NavLink, Navigate, Outlet } from 'react-router-dom';
import { AREA, useAuth } from '../context/AuthContext.jsx';
import { breve, indirizzo } from '../services/formati.js';

/**
 * Cornice delle aree con accesso: controlla il ruolo e mostra menu e schede.
 * Il controllo qui serve solo alla comodità dell'utente: quello vero lo ripete sempre il Backend (§6.7, regola 6).
 */
export function AreaRiservata({ ruolo, etichetta, voci }) {
  const { utente, esci } = useAuth();
  if (!utente) return <Navigate to="/login" replace />;
  if (utente.ruolo !== ruolo) return <Navigate to={AREA[utente.ruolo]} replace />;

  return (
    <div className="min-h-screen bg-base-200/40">
      <header className="navbar border-b border-base-300 bg-base-100 px-6 shadow-sm">
        <div className="navbar-start gap-2">
          <Link to="/" className="btn btn-ghost text-xl">CertiChain</Link>
          <span className="badge badge-primary badge-outline hidden sm:inline-flex">{etichetta}</span>
        </div>
        <div className="navbar-end gap-3">
          <span className="hidden text-right text-sm md:block">
            {utente.denominazioneUfficiale && <span className="block font-medium">{utente.denominazioneUfficiale}</span>}
            <span className="font-mono text-xs" title={indirizzo(utente.walletAddress)}>{breve(indirizzo(utente.walletAddress))}</span>
          </span>
          <button type="button" onClick={() => esci()} className="btn btn-outline btn-sm">Esci</button>
        </div>
      </header>
      <nav aria-label={`Sezioni ${etichetta}`} className="mx-auto flex max-w-6xl flex-wrap gap-2 px-4 pt-6 sm:px-6">
        {voci.map(({ verso, testo }) => (
          <NavLink key={verso} to={verso} className={({ isActive }) => `btn btn-sm normal-case ${isActive ? 'btn-primary' : 'btn-outline'}`}>
            {testo}
          </NavLink>
        ))}
      </nav>
      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
