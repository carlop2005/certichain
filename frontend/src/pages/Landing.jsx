// Pagina iniziale: scelta del percorso.
import { Link } from 'react-router-dom';
import qrCodeImg from '../assets/esempioQRcode.svg';

function Navbar() {
  return (
    <div className="navbar bg-base-100 shadow-sm px-4">
      <div className="navbar-start">
        <Link to="/" className="btn btn-ghost text-xl">CertiChain</Link>
      </div>

      <div className="navbar-center hidden lg:flex">
        <ul className="menu menu-horizontal px-1 gap-2">
          <li><a href="#vantaggi">Vantaggi</a></li>
          <li><a href="#come-funziona">Come funziona</a></li>
          <li><a href="#per-chi-e">Per chi è</a></li>
          <li><Link to="/verifica">Verifica un titolo</Link></li>
          <li><Link to="/prova-possesso">Dimostra un titolo</Link></li>
        </ul>
      </div>

      <div className="navbar-end">
        <Link to="/login" className="btn btn-primary">Accedi</Link>
      </div>
    </div>
  );
}

function BloccoPrimario() {
  return (
    <div className="w-full bg-[#0B1120] text-white py-16 px-6">
      <div className="flex flex-col lg:flex-row w-full max-w-7xl mx-auto gap-12 items-center">
        
        <div className="flex-1 space-y-6">
          <div className="space-y-6">
            <p className="text-xs uppercase tracking-widest text-slate-400 font-semibold">
              Certificazione accademica su blockchain
            </p>

            <h1 className="text-4xl lg:text-6xl font-bold leading-tight">
              Il tuo titolo. <br />
              Una prova che resta.
            </h1>

            <p className="text-slate-400 text-lg max-w-xl font-normal">
              Emetti, condividi e verifica certificati accademici. Con una prova
              pubblica di autenticità e i dati personali custoditi dall'ateneo.
            </p>

            <div className="flex flex-wrap gap-4 pt-2">
              <Link
                to="/login"
                className="btn bg-linear-to-r from-[#6366F1] to-[#06B6D4] hover:opacity-90 text-white border-none"
              >
                Accedi o registrati
              </Link>
              <Link
                to="/verifica"
                className="btn btn-outline border-slate-700 text-white hover:bg-slate-800"
              >
                Verifica un titolo
              </Link>
            </div>
          </div>

          <div className="divider before:bg-slate-800 after:bg-slate-800"></div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div>
              <h3 className="font-semibold text-[#22D3EE] text-base">
                Verifica gratuita
              </h3>
              <p className="text-slate-400 text-sm mt-1">
                Senza account né wallet
              </p>
            </div>

            <div>
              <h3 className="font-semibold text-[#818CF8] text-base">
                Titoli non trasferibili
              </h3>
              <p className="text-slate-400 text-sm mt-1">
                Legati al wallet dello studente
              </p>
            </div>
          </div>
        </div>

        <div className="card bg-slate-900 border border-slate-800 shadow-xl w-full lg:w-[460px]">
          <div className="card-body space-y-5">
            <div className="flex justify-between items-center">
              <span className="text-xs uppercase text-slate-400 font-bold">
                Esempio di certificato
              </span>
              <span className="badge badge-success badge-outline text-xs">
                Valido
              </span>
            </div>

            <div>
              <h2 className="card-title text-2xl">
                Laurea Magistrale in Ingegneria Informatica
              </h2>
              <p className="text-slate-400 text-sm mt-1">
                Certificato verificabile su registro pubblico.
              </p>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="w-24 h-24 bg-white rounded-lg p-1.5 shrink-0 flex items-center justify-center">
                  <img 
                    src={qrCodeImg} 
                    alt="" 
                    className="w-full h-full object-contain" 
                  />
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-200">
                    Prova crittografica
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    0x8f9c...3e41
                  </p>
                </div>
              </div>

              <span className="badge hidden bg-slate-800 border-slate-700 text-slate-300 text-xs sm:inline-flex">
                Verificabile
              </span>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}

function BloccoInformativo() {
  return (
    <div id="vantaggi" className="w-full bg-[#090E1A] text-white py-20 px-6 border-t border-slate-800/80">
      <div className="flex flex-col lg:flex-row w-full max-w-7xl mx-auto gap-10 items-stretch">
        
        <div className="flex-1 flex flex-col justify-center space-y-6">
          <h2 className="text-4xl lg:text-5xl font-bold leading-tight">
            Meno attese. <br />
            <span className="text-slate-400">Più fiducia nei titoli.</span>
          </h2>

          <p className="text-slate-300 text-lg max-w-md leading-relaxed">
            Un PDF racconta un risultato. CertiChain permette di verificarne
            l'origine, l'integrità e la validità.
          </p>

          <p className="text-slate-400 text-base max-w-md pt-2 border-t border-slate-800/80">
            La tecnologia lavora dietro le quinte. Tu hai una risposta chiara da
            consultare.
          </p>
        </div>

        <div className="divider lg:divider-horizontal before:bg-slate-800 after:bg-slate-800"></div>

        <div className="flex-1 flex flex-col justify-center">
          <div className="py-2">
            <h3 className="text-xl font-semibold text-[#22D3EE]">
              Verifiche senza passaggi in segreteria
            </h3>
            <p className="text-slate-400 text-sm mt-2 leading-relaxed">
              Chi riceve un titolo può controllarlo dal browser, senza
              registrarsi, installare wallet o pagare commissioni.
            </p>
          </div>

          <div className="divider before:bg-slate-800 after:bg-slate-800 my-2"></div>

          <div className="py-2">
            <h3 className="text-xl font-semibold text-[#818CF8]">
              Un titolo che non si può cedere
            </h3>
            <p className="text-slate-400 text-sm mt-2 leading-relaxed">
              Il Soulbound Token resta legato al wallet dello studente. Una
              firma gratuita permette di dimostrarne il possesso.
            </p>
          </div>

          <div className="divider before:bg-slate-800 after:bg-slate-800 my-2"></div>

          <div className="py-2">
            <h3 className="text-xl font-semibold text-white">
              Lo stato aggiornato, non solo una copia
            </h3>
            <p className="text-slate-400 text-sm mt-2 leading-relaxed">
              Se l'ateneo revoca un certificato, il controllo pubblico mostra subito
              il nuovo stato.
            </p>
          </div>
        </div>

      </div>
    </div>
  );
}

function Timeline() {
  return (
    <div id="come-funziona" className="w-full bg-[#0B1120] text-white py-14 px-6 border-t border-slate-800/80">
      <div className="max-w-7xl mx-auto">
        <div className="text-center max-w-xl mx-auto mb-4 space-y-1">
          <span className="text-xs uppercase tracking-widest text-[#22D3EE] font-semibold">
            Il processo in 4 passaggi
          </span>
          <h2 className="text-3xl lg:text-4xl font-bold">
            Dall'ateneo a chi assume.
          </h2>
        </div>

        <ul className="timeline timeline-vertical lg:timeline-horizontal lg:grid lg:grid-cols-4 w-full">
          <li>
            <div className="timeline-middle">
              <div className="w-4 h-4 rounded-full bg-[#22D3EE] ring-4 ring-[#22D3EE]/20"></div>
            </div>
            <div className="timeline-end timeline-box bg-slate-900/90 border-slate-800 text-white p-5 shadow-lg lg:mt-4 lg:mx-3">
              <span className="text-xs font-mono text-[#22D3EE]">01</span>
              <h3 className="font-bold text-base mt-1">L'ateneo emette</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                La segreteria autorizza, crea il certificato e lo associa al wallet dello studente.
              </p>
            </div>
            <hr className="bg-slate-800" />
          </li>

          <li>
            <hr className="bg-slate-800" />
            <div className="timeline-middle">
              <div className="w-4 h-4 rounded-full bg-[#818CF8] ring-4 ring-[#818CF8]/20"></div>
            </div>
            <div className="timeline-end timeline-box bg-slate-900/90 border-slate-800 text-white p-5 shadow-lg lg:mt-4 lg:mx-3">
              <span className="text-xs font-mono text-[#818CF8]">02</span>
              <h3 className="font-bold text-base mt-1">Il documento è protetto</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Il PDF viene cifrato su IPFS consortile. La prova è registrata su blockchain.
              </p>
            </div>
            <hr className="bg-slate-800" />
          </li>

          <li>
            <hr className="bg-slate-800" />
            <div className="timeline-middle">
              <div className="w-4 h-4 rounded-full bg-[#22D3EE] ring-4 ring-[#22D3EE]/20"></div>
            </div>
            <div className="timeline-end timeline-box bg-slate-900/90 border-slate-800 text-white p-5 shadow-lg lg:mt-4 lg:mx-3">
              <span className="text-xs font-mono text-[#22D3EE]">03</span>
              <h3 className="font-bold text-base mt-1">Lo studente condivide</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Scarica il diploma con QR e lo invia a un'azienda. Il titolo non cambia proprietario.
              </p>
            </div>
            <hr className="bg-slate-800" />
          </li>

          <li>
            <hr className="bg-slate-800" />
            <div className="timeline-middle">
              <div className="w-4 h-4 rounded-full bg-emerald-400 ring-4 ring-emerald-400/20"></div>
            </div>
            <div className="timeline-end timeline-box bg-slate-900/90 border-slate-800 text-white p-5 shadow-lg lg:mt-4 lg:mx-3">
              <span className="text-xs font-mono text-emerald-400">04</span>
              <h3 className="font-bold text-base mt-1">Chi riceve verifica</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Dal QR o dal PDF controlla autenticità e revoche. Senza account né costi.
              </p>
            </div>
          </li>
        </ul>
      </div>
    </div>
  );
}

function BloccoRuoli() {
  return (
    <div id="per-chi-e" className="w-full bg-[#090E1A] text-white py-20 px-6 border-t border-slate-800/80">
      <div className="max-w-7xl mx-auto">
        <div className="max-w-2xl mb-14 space-y-3">
          <span className="text-xs uppercase tracking-widest text-[#818CF8] font-semibold">
            Ecosistema CertiChain
          </span>
          <h2 className="text-3xl lg:text-5xl font-bold leading-tight">
            Pensato per ogni attore del percorso accademico.
          </h2>
        </div>

        <div className="flex flex-col lg:flex-row w-full gap-8 items-stretch">
          <div className="flex-1 flex flex-col justify-between bg-slate-900/50 border border-slate-800/80 rounded-2xl p-8">
            <div>
              <span className="badge bg-[#22D3EE]/10 text-[#22D3EE] border-[#22D3EE]/20 text-xs mb-3">
                Enti Emittenti
              </span>
              <h3 className="text-2xl font-bold text-white">Università</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Emette e revoca i propri certificati. Gestisce i documenti e le richieste di recupero.
              </p>
            </div>

            <div className="divider before:bg-slate-800 after:bg-slate-800 my-6"></div>

            <div>
              <span className="badge bg-emerald-400/10 text-emerald-400 border-emerald-400/20 text-xs mb-3">
                Verificatori
              </span>
              <h3 className="text-2xl font-bold text-white">Aziende e recruiter</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Verificano il titolo senza registrarsi e possono richiedere allo studente una prova di possesso.
              </p>
            </div>
          </div>

          <div className="hidden lg:flex divider divider-horizontal before:bg-slate-800 after:bg-slate-800"></div>

          <div className="flex-1 flex flex-col justify-between bg-slate-900/50 border border-slate-800/80 rounded-2xl p-8">
            <div>
              <span className="badge bg-[#818CF8]/10 text-[#818CF8] border-[#818CF8]/20 text-xs mb-3">
                Titolari
              </span>
              <h3 className="text-2xl font-bold text-white">Studenti</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Scaricano e condividono il titolo. Se perdono il wallet, chiedono la riemissione previa verifica dell'identità.
              </p>
            </div>

            <div className="divider before:bg-slate-800 after:bg-slate-800 my-6"></div>

            <div>
              <span className="badge bg-amber-400/10 text-amber-400 border-amber-400/20 text-xs mb-3">
                Governance
              </span>
              <h3 className="text-2xl font-bold text-white">Consorzio</h3>
              <p className="text-slate-400 text-sm mt-2 leading-relaxed">
                Abilita gli atenei tramite approvazione multi-firma. Nessun amministratore decide da solo.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Footer() {
  return (
    <footer className="footer sm:footer-horizontal bg-neutral text-neutral-content items-center p-4">
      <aside className="grid-flow-col items-center">
        <svg
          width="36"
          height="36"
          viewBox="0 0 24 24"
          xmlns="http://www.w3.org/2000/svg"
          fillRule="evenodd"
          clipRule="evenodd"
          className="fill-current"
        >
          <path d="M22.672 15.226l-2.432.811.841 2.515c.33 1.019-.209 2.127-1.23 2.456-1.15.325-2.148-.321-2.463-1.226l-.84-2.518-5.013 1.677.84 2.517c.391 1.203-.434 2.542-1.831 2.542-.88 0-1.601-.564-1.86-1.314l-.842-2.516-2.431.809c-1.135.328-2.145-.317-2.463-1.229-.329-1.018.211-2.127 1.231-2.456l2.432-.809-1.621-4.823-2.432.808c-1.355.384-2.558-.59-2.558-1.839 0-.817.509-1.582 1.327-1.846l2.433-.809-.842-2.515c-.33-1.02.211-2.129 1.232-2.458 1.02-.329 2.13.209 2.461 1.229l.842 2.515 5.011-1.677-.839-2.517c-.403-1.238.484-2.553 1.843-2.553.819 0 1.585.509 1.85 1.326l.841 2.517 2.431-.81c1.02-.33 2.131.211 2.461 1.229.332 1.018-.21 2.126-1.23 2.456l-2.433.809 1.622 4.823 2.433-.809c1.242-.401 2.557.484 2.557 1.838 0 .819-.51 1.583-1.328 1.847m-8.992-6.428l-5.01 1.675 1.619 4.828 5.011-1.674-1.62-4.829z"></path>
        </svg>
        <p>Copyright © {new Date().getFullYear()} - CertiChain Consorzio Accademico</p>
      </aside>
    </footer>
  );
}

export function Landing() {
  return (
    <>
      <Navbar />
      <main>
        <BloccoPrimario />
        <BloccoInformativo />
        <Timeline />
        <BloccoRuoli />
      </main>
      <Footer />
    </>
  );
}
