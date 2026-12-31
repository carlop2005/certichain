import { Link } from 'react-router-dom';

/** Contenitore delle pagine pubbliche (accesso, registrazione, verifica…), con lo sfondo scuro della pagina iniziale. */
export function PaginaScura({ titolo, sottotitolo, larga = false, children }) {
  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100">
      <header className="navbar border-b border-slate-800 bg-slate-900 px-6">
        <div className="navbar-start">
          <Link to="/" className="btn btn-ghost text-xl text-white hover:text-slate-900">CertiChain</Link>
        </div>
        <nav aria-label="Principale" className="navbar-end gap-2">
          <Link to="/verifica" className="btn btn-ghost btn-sm text-slate-100 hover:text-slate-900">Verifica un titolo</Link>
          <Link to="/login" className="btn btn-primary btn-sm">Accedi</Link>
        </nav>
      </header>
      <main className={`mx-auto space-y-6 px-4 py-10 ${larga ? 'max-w-3xl' : 'max-w-lg'}`}>
        <div className="space-y-2 text-center">
          <h1 className="text-3xl font-bold">{titolo}</h1>
          <p className="text-sm text-slate-300">{sottotitolo}</p>
        </div>
        {children}
      </main>
    </div>
  );
}

/** Riquadro scuro usato dentro PaginaScura. */
export function Riquadro({ children, come: Elemento = 'section', ...resto }) {
  return (
    <Elemento className="space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6" {...resto}>
      {children}
    </Elemento>
  );
}
