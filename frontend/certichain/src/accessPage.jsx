import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth, ROLE_HOME } from './AuthContext';
import {
  authenticateWithSiwe,
  isMetaMaskAvailable,
  signOwnershipProof,
} from './web3Service';
import {
  handleSpidCieCallback,
  registerStudentAccount,
  submitStudentWalletRecovery,
} from './spidCieService';
import { submitAccreditationRequest } from './accreditationService';
import { SpidCieSelector } from './SpidCieSelector';

const ROLE_MAP = {
  Studente: 'TITOLARE',
  Università: 'ISSUER',
  Admin: 'GARANTE',
};

const DEMO_WALLETS = {
  TITOLARE: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
  ISSUER: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
  GARANTE: '0x3333333333333333333333333333333333333333',
};

function MainCard() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { login } = useAuth();

  // Modalità: 'Accedi' (UC-12) | 'Registrati' (UC-11 / UC-01) | 'Recovery' (UC-05)
  const [formMode, setAuthMode] = useState('Accedi');
  const [currentRole, setSelectedRole] = useState('Studente');

  // Stati connessione & feedback
  const [walletAddress, setWalletAddress] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Identità SPID/CIE verificata al rientro dal callback OIDC (UC-11 / UC-05)
  const [verifiedIdentity, setVerifiedIdentity] = useState(null);

  // Stati Accreditamento Università (UC-01)
  const [denominazioneAteneo, setDenominazioneAteneo] = useState('');
  const [codiceAteneo, setCodiceAteneo] = useState('');
  const [pecIstituzionale, setPecIstituzionale] = useState('');
  const [createdProposal, setCreatedProposal] = useState(null);

  const isAdmin = currentRole === 'Admin';
  const isStudente = currentRole === 'Studente';

  const resetFeedback = () => {
    setErrorMsg('');
    setSuccessMsg('');
    setCreatedProposal(null);
  };

  // Gestione rientro dal redirect OIDC SPID/CIE (/auth/callback?code=...&state=...)
  useEffect(() => {
    if (!searchParams.get('code') && !searchParams.get('error')) return;

    // Se il flusso OIDC è stato avviato dal profilo studente per UC-06 (GDPR), inoltra a /studente/profilo
    try {
      const rawTx = sessionStorage.getItem('certichain_oidc_tx');
      if (rawTx && JSON.parse(rawTx).flow === 'GDPR') {
        navigate(`/studente/profilo?${searchParams.toString()}`, { replace: true });
        return;
      }
    } catch {
      // Prosegue con gestione standard
    }

    let active = true;
    (async () => {
      try {
        const identity = await handleSpidCieCallback(searchParams);
        if (!active || !identity) return;

        setVerifiedIdentity(identity);
        setSelectedRole('Studente');
        setAuthMode(identity.flow === 'RECOVERY' ? 'Recovery' : 'Registrati');
        setSuccessMsg(
          `Identità ${identity.providerType} acquisita per ${identity.nome} ${identity.cognome}. Ora collega e firma con MetaMask.`
        );
      } catch (err) {
        if (active) setErrorMsg(err.message);
      } finally {
        if (active) setSearchParams({}, { replace: true });
      }
    })();

    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams, navigate]);

  const handleRoleChange = (newRole) => {
  setSelectedRole(newRole);
  resetFeedback();
  if (newRole !== 'Studente') {
    setVerifiedIdentity(null);
  }
  if (newRole === 'Admin' && formMode !== 'Accedi') {
    setAuthMode('Accedi');
  }
  if (newRole !== 'Studente' && formMode === 'Recovery') {
    setAuthMode('Accedi');
  }
};

const handleModeChange = (newMode) => {
  setAuthMode(newMode);
  resetFeedback();
  if (
    verifiedIdentity &&
    ((newMode === 'Recovery' && verifiedIdentity.flow !== 'RECOVERY') ||
      (newMode === 'Registrati' && verifiedIdentity.flow !== 'REGISTER'))
  ) {
    setVerifiedIdentity(null);
  }
};

  const completeSessionAndRedirect = ({ token, walletAddress: address, role, chainId }) => {
    login({ token, walletAddress: address, role, chainId });
    navigate(ROLE_HOME[role], { replace: true });
  };

  // UC-12: Login SIWE (EIP-4361) con MetaMask + Backend nonce/verify
  const handleMetaMaskLogin = async () => {
    resetFeedback();
    try {
      setIsConnecting(true);
      const mappedRole = ROLE_MAP[currentRole];
      const session = await authenticateWithSiwe({ expectedRole: mappedRole });
      setWalletAddress(session.walletAddress);
      completeSessionAndRedirect(session);
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsConnecting(false);
    }
  };

  // UC-05: Firma possesso nuovo wallet e invio richiesta Recovery
  const handleWalletRecoverySubmit = async () => {
    resetFeedback();
    if (!verifiedIdentity) {
      setErrorMsg('Completa prima l’autenticazione tramite SPID o CIE.');
      return;
    }

    try {
      setIsConnecting(true);
      const { address, signature } = await signOwnershipProof(({ address: newWallet }) =>
        [
          'CertiChain - Richiesta Recovery Wallet (UC-05)',
          `Codice Fiscale (${verifiedIdentity.providerType}): ${verifiedIdentity.codiceFiscale}`,
          `Nuovo Wallet: ${newWallet}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].join('\n')
      );

      setWalletAddress(address);

      const res = await submitStudentWalletRecovery({
        spidAssertion: verifiedIdentity.spidAssertion,
        codiceFiscale: verifiedIdentity.codiceFiscale,
        nome: verifiedIdentity.nome,
        cognome: verifiedIdentity.cognome,
        newWalletAddress: address,
        signature,
      });

      setVerifiedIdentity(null);
      setSuccessMsg(
        `Richiesta di recovery ${res.recoveryId || ''} inviata (stato: PENDING) per il nuovo wallet ${address.slice(0, 6)}...${address.slice(-4)}.`
      );
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsConnecting(false);
    }
  };

  // UC-11 (Studente) / UC-01 (Università)
  const handleRegistrationSubmit = async () => {
    resetFeedback();

    if (isStudente) {
      if (!verifiedIdentity) {
        setErrorMsg('Autenticati prima tramite SPID o CIE per certificare il tuo Codice Fiscale.');
        return;
      }

      try {
        setIsConnecting(true);
        const { address, chainId, signature } = await signOwnershipProof(({ address: wallet }) =>
          [
            'CertiChain - Registrazione Titolare (UC-11)',
            `Provider Identità: ${verifiedIdentity.providerType}`,
            `Codice Fiscale: ${verifiedIdentity.codiceFiscale}`,
            `Wallet dedicato: ${wallet}`,
            `Timestamp: ${new Date().toISOString()}`,
          ].join('\n')
        );

        setWalletAddress(address);

        const session = await registerStudentAccount({
          spidAssertion: verifiedIdentity.spidAssertion,
          codiceFiscale: verifiedIdentity.codiceFiscale,
          nome: verifiedIdentity.nome,
          cognome: verifiedIdentity.cognome,
          walletAddress: address,
          signature,
        });

        completeSessionAndRedirect({ ...session, chainId });
      } catch (err) {
        setErrorMsg(err.message);
      } finally {
        setIsConnecting(false);
      }
      return;
    }

    // Validazione e firma UC-01 (Ente Emittente)
    if (!denominazioneAteneo.trim() || !codiceAteneo.trim() || !pecIstituzionale.trim()) {
      setErrorMsg('Compila denominazione ufficiale, codice ateneo e contatto PEC istituzionale.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(pecIstituzionale.trim())) {
      setErrorMsg('Inserisci un indirizzo PEC istituzionale valido.');
      return;
    }

    try {
      setIsConnecting(true);
      const { address, signature } = await signOwnershipProof(({ address: wallet, chainId }) =>
        [
          'CertiChain - Richiesta Accreditamento Ente Emittente (UC-01)',
          `Denominazione Ufficiale: ${denominazioneAteneo.trim()}`,
          `Codice Ateneo: ${codiceAteneo.trim().toUpperCase()}`,
          `Contatto Istituzionale (PEC): ${pecIstituzionale.trim().toLowerCase()}`,
          `Wallet Istituzionale: ${wallet}`,
          `Chain ID: ${chainId}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].join('\n')
      );

      setWalletAddress(address);

      const proposal = await submitAccreditationRequest({
        denominazioneUfficiale: denominazioneAteneo,
        codiceAteneo,
        contattoIstituzionale: pecIstituzionale,
        walletAteneo: address,
        firmaPossesso: signature,
      });

      setCreatedProposal(proposal);
      setSuccessMsg(
        `Richiesta ${proposal.propostaId} registrata in stato PENDING. I membri Garanti del Consorzio valuteranno l'istruttoria tramite firme EIP-712.`
      );
      setDenominazioneAteneo('');
      setCodiceAteneo('');
      setPecIstituzionale('');
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setIsConnecting(false);
    }
  };

  const hasMetaMask = isMetaMaskAvailable();

  return (
    <div className="card bg-[#131826] border border-slate-800 p-6 w-full max-w-md flex flex-col gap-5">
      {/* Stato rilevamento estensione MetaMask */}
      <div className="flex justify-between items-center">
        <p className="text-sm font-medium text-slate-300">Profilo di Accesso:</p>
        <span
          className={`badge badge-xs ${
            hasMetaMask ? 'badge-success text-white' : 'badge-warning'
          }`}
        >
          {hasMetaMask ? 'MetaMask rilevato' : 'MetaMask assente'}
        </span>
      </div>

      {/* Selezione Ruolo */}
      <div className="grid grid-cols-3 gap-3 w-full">
        <button
          type="button"
          className={`btn h-auto py-3 flex-col gap-1 normal-case ${
            currentRole === 'Studente'
              ? 'btn-primary text-white'
              : 'bg-[#1a2033] border-slate-800 text-slate-300'
          }`}
          onClick={() => handleRoleChange('Studente')}
        >
          <span>🎓</span>
          <span className="text-xs">Studente</span>
        </button>

        <button
          type="button"
          className={`btn h-auto py-3 flex-col gap-1 normal-case ${
            currentRole === 'Università'
              ? 'btn-primary text-white'
              : 'bg-[#1a2033] border-slate-800 text-slate-300'
          }`}
          onClick={() => handleRoleChange('Università')}
        >
          <span>🏛️</span>
          <span className="text-xs">Università</span>
        </button>

        <button
          type="button"
          className={`btn h-auto py-3 flex-col gap-1 normal-case ${
            isAdmin
              ? 'btn-primary text-white'
              : 'bg-[#1a2033] border-slate-800 text-slate-300'
          }`}
          onClick={() => handleRoleChange('Admin')}
        >
          <span>🛡️</span>
          <span className="text-xs">Garante</span>
        </button>
      </div>

      {/* Tab Accedi / Registrati */}
      {formMode !== 'Recovery' && (
        <div className="grid grid-cols-2 gap-1 w-full bg-[#1a2033] p-1 rounded-xl border border-slate-800 mt-1">
          <button
            type="button"
            className={`btn btn-sm border-none rounded-lg normal-case ${
              formMode === 'Accedi'
                ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                : 'bg-transparent hover:bg-slate-800/60 text-slate-400'
            }`}
            onClick={() => handleModeChange('Accedi')}
          >
            Accedi
          </button>

          <button
            type="button"
            disabled={isAdmin}
            className={`btn btn-sm border-none rounded-lg normal-case ${
              isAdmin
                ? 'opacity-40 cursor-not-allowed text-slate-500'
                : formMode === 'Registrati'
                  ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                  : 'bg-transparent hover:bg-slate-800/60 text-slate-400'
            }`}
            onClick={() => handleModeChange('Registrati')}
          >
            Registrati / Accreditati
          </button>
        </div>
      )}

      {/* VISTA 1: ACCEDI (UC-12 - SIWE EIP-4361) */}
      {formMode === 'Accedi' && (
        <div className="space-y-4 mt-1">
          <div className="bg-[#1a2033]/70 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-400 leading-relaxed">
            L’accesso avviene esclusivamente tramite firma crittografica{' '}
            <span className="text-slate-200 font-medium">Sign-In with Ethereum (EIP-4361)</span> su MetaMask.
          </div>

          <button
            type="button"
            disabled={isConnecting}
            onClick={handleMetaMaskLogin}
            className="btn w-full bg-[#f59e0b] hover:bg-[#d97706] border-none text-slate-950 font-semibold rounded-xl normal-case shadow-lg shadow-amber-500/10"
          >
            {isConnecting
              ? 'Firma EIP-4361 in corso su MetaMask...'
              : walletAddress
                ? `Connesso: ${walletAddress.slice(0, 6)}...${walletAddress.slice(-4)}`
                : 'Accedi con MetaMask'}
          </button>

          {!hasMetaMask && (
            <button
              type="button"
              onClick={() =>
                completeSessionAndRedirect({
                  token: `demo-jwt-${ROLE_MAP[currentRole].toLowerCase()}`,
                  walletAddress: DEMO_WALLETS[ROLE_MAP[currentRole]],
                  role: ROLE_MAP[currentRole],
                  chainId: 11155111,
                })
              }
              className="btn btn-sm btn-outline border-slate-700 text-slate-300 hover:bg-slate-800 w-full rounded-xl normal-case"
            >
              Simula accesso senza estensione ({currentRole === 'Admin' ? 'Garante' : currentRole})
            </button>
          )}

          {isStudente && (
            <div className="pt-3 border-t border-slate-800/80 flex flex-col items-center gap-2 text-center">
              <span className="text-xs text-slate-400">
                Hai smarrito il tuo wallet o cambiato dispositivo?
              </span>
              <button
                type="button"
                onClick={() => handleModeChange('Recovery')}
                className="btn btn-sm btn-ghost text-cyan-400 hover:bg-cyan-950/40 normal-case font-medium"
              >
                Ripristina e riemetti SBT (Recovery Wallet)
              </button>
            </div>
          )}
        </div>
      )}

      {/* VISTA 2: RECOVERY WALLET STUDENTE (UC-05) */}
      {formMode === 'Recovery' && (
        <div className="space-y-4 bg-[#1a2033] p-4 rounded-xl border border-slate-800">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Recovery Wallet Studente (UC-05)</h2>
            <button
              type="button"
              onClick={() => handleModeChange('Accedi')}
              className="text-xs text-slate-400 hover:text-white"
            >
              ← Torna al login
            </button>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Identificati tramite <strong className="text-slate-200">SPID o CIE</strong> e firma con il tuo{' '}
            <strong className="text-slate-200">nuovo wallet MetaMask</strong> per richiedere la riemissione dei Soulbound Token validi.
          </p>

          <div className="space-y-2">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              1. Identificazione forte (SPID / CIE)
            </span>
            <SpidCieSelector
              flow="RECOVERY"
              verifiedIdentity={verifiedIdentity}
              onResetIdentity={() => setVerifiedIdentity(null)}
            />
          </div>

          <div className="space-y-2 pt-1">
            <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              2. Associazione nuovo wallet MetaMask
            </span>
            <button
              type="button"
              disabled={!verifiedIdentity || isConnecting}
              onClick={handleWalletRecoverySubmit}
              className="btn btn-sm w-full bg-[#f59e0b] hover:bg-[#d97706] disabled:opacity-40 border-none text-slate-950 font-semibold normal-case"
            >
              {isConnecting ? 'Firma in corso...' : 'Collega nuovo wallet e invia richiesta'}
            </button>
          </div>
        </div>
      )}

      {/* VISTA 3: REGISTRATI / ACCREDITATI (UC-11 e UC-01) */}
      {formMode === 'Registrati' && (
        <div className="space-y-4 bg-[#1a2033] p-4 rounded-xl border border-slate-800">
          {isStudente ? (
            <>
              <p className="text-sm font-semibold text-white">Crea Account Titolare (UC-11)</p>
              <p className="text-xs text-slate-400 leading-relaxed">
                Certifica la tua identità tramite SPID/CIE e collega un wallet MetaMask dedicato esclusivamente ai tuoi titoli accademici.
              </p>

              <div className="space-y-2">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  1. Identificazione SPID / CIE
                </span>
                <SpidCieSelector
                  flow="REGISTER"
                  verifiedIdentity={verifiedIdentity}
                  onResetIdentity={() => setVerifiedIdentity(null)}
                />
              </div>

              <div className="space-y-2 pt-1">
                <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                  2. Collegamento Wallet MetaMask
                </span>
                <button
                  type="button"
                  disabled={!verifiedIdentity || isConnecting}
                  onClick={handleRegistrationSubmit}
                  className="btn btn-sm w-full bg-[#f59e0b] hover:bg-[#d97706] disabled:opacity-40 border-none text-slate-950 font-semibold normal-case"
                >
                  {isConnecting ? 'Firma in corso...' : 'Collega wallet dedicato e completa'}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-white">
                  Richiesta Accreditamento Ente (UC-01)
                </p>
                <span className="badge badge-xs badge-info">Multi-Sig</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Inserisci i dati istituzionali dell’ateneo e firma off-chain con il wallet pubblico dell’ente.
              </p>

              <fieldset className="fieldset w-full">
                <legend className="fieldset-legend text-xs text-slate-300 pb-1">
                  Denominazione Ufficiale Ateneo
                </legend>
                <input
                  type="text"
                  value={denominazioneAteneo}
                  onChange={(e) => setDenominazioneAteneo(e.target.value)}
                  className="input input-sm w-full bg-[#131826] border-slate-700 text-slate-200"
                  placeholder="Politecnico di Bari"
                />
              </fieldset>

              <fieldset className="fieldset w-full">
                <legend className="fieldset-legend text-xs text-slate-300 pb-1">
                  Codice Ateneo (MUR)
                </legend>
                <input
                  type="text"
                  value={codiceAteneo}
                  onChange={(e) => setCodiceAteneo(e.target.value.toUpperCase())}
                  className="input input-sm w-full bg-[#131826] border-slate-700 text-slate-200 font-mono"
                  placeholder="00801"
                />
              </fieldset>

              <fieldset className="fieldset w-full">
                <legend className="fieldset-legend text-xs text-slate-300 pb-1">
                  Contatto Istituzionale (PEC)
                </legend>
                <input
                  type="email"
                  value={pecIstituzionale}
                  onChange={(e) => setPecIstituzionale(e.target.value)}
                  className="input input-sm w-full bg-[#131826] border-slate-700 text-slate-200"
                  placeholder="rettorato@pec.poliba.it"
                />
              </fieldset>

              <button
                type="button"
                disabled={isConnecting}
                onClick={handleRegistrationSubmit}
                className="btn btn-sm w-full bg-[#f59e0b] hover:bg-[#d97706] border-none text-slate-950 font-semibold normal-case"
              >
                {isConnecting ? 'Firma prova possesso in corso...' : 'Firma con Wallet Istituzionale e Invia'}
              </button>
            </>
          )}
        </div>
      )}

      {/* Messaggi di errore / conferma */}
      {errorMsg && (
        <p className="text-xs text-red-400 text-center bg-red-950/30 border border-red-900/50 rounded-lg p-2.5">
          {errorMsg}
        </p>
      )}

      {successMsg && (
        <div className="text-xs text-emerald-300 bg-emerald-950/30 border border-emerald-900/50 rounded-lg p-3 space-y-1.5">
          <p>{successMsg}</p>
          {createdProposal && (
            <div className="pt-1.5 border-t border-emerald-800/50 font-mono text-[11px] text-emerald-200 space-y-0.5">
              <div>ID Pratica: {createdProposal.propostaId}</div>
              <div>
                Quorum richiesto: {createdProposal.sogliaQuorum} su {createdProposal.totaleGaranti} Garanti
              </div>
              <div>
                Scadenza: {new Date(createdProposal.dataScadenza).toLocaleDateString('it-IT')}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AccessPage() {
  return (
    <div className="min-h-screen bg-[#0b0f19] flex flex-col items-center justify-center p-4 text-slate-100">
      <div className="w-full max-w-md flex justify-between items-center mb-6 text-xs">
        <Link to="/" className="text-slate-400 hover:text-white transition-colors">
          ← Torna alla Home
        </Link>
        <Link to="/verifica" className="text-cyan-400 hover:underline">
          Verifica pubblica titolo →
        </Link>
      </div>

      <div className="text-center max-w-md mb-6">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white mb-2">
          Accesso al Portale Accademico
        </h1>
        <p className="text-xs sm:text-sm text-slate-400">
          Autenticazione crittografica Web3 per la gestione e consultazione sicura dei certificati su blockchain.
        </p>
      </div>

      <MainCard />
    </div>
  );
}

export default AccessPage;