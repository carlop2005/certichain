import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { SpidCieSelector } from './SpidCieSelector';
import { handleSpidCieCallback } from './spidCieService';
import { fetchIssuerCertificates } from './certificateService';
import {
  fetchGdprErasureRequests,
  fetchRecoveryRequests,
  submitGdprErasureRequest,
} from './recoveryGdprService';

function Navbar() {
  const { logout, walletAddress } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/accesso', { replace: true });
  };

  return (
    <div className="navbar bg-base-100 shadow-sm px-4 sm:px-8">
      <div className="navbar-start">
        <Link to="/studente" className="btn btn-ghost text-xl font-bold">
          CertiChain
        </Link>
        <span className="badge badge-primary badge-outline badge-sm ml-2 hidden sm:inline-flex">
          Area Titolare
        </span>
      </div>

      <div className="navbar-end gap-3">
        {walletAddress && (
          <span className="badge badge-outline font-mono text-xs hidden sm:inline-flex">
            {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
          </span>
        )}
        <div className="dropdown dropdown-end">
          <div
            tabIndex={0}
            role="button"
            className="btn btn-ghost btn-circle avatar w-12 h-12"
          >
            <div className="w-12 rounded-full ring ring-primary ring-offset-base-100 ring-offset-2">
              <img
                alt="Avatar studente"
                src="https://img.daisyui.com/images/profile/demo/yellingcat@192.webp"
              />
            </div>
          </div>

          <ul
            tabIndex={0}
            className="menu menu-sm dropdown-content bg-base-100 rounded-box z-[1] mt-3 w-52 p-2 shadow"
          >
            <li>
              <Link to="/studente">I miei Certificati</Link>
            </li>
            <li>
              <Link to="/verifica">Verifica pubblica</Link>
            </li>
            <li>
              <button type="button" onClick={handleLogout} className="text-error">
                Logout
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}

function ProfiloUtente() {
  const { walletAddress, token, logout, isWrongNetwork, expectedChainId } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [myCertificates, setMyCertificates] = useState([]);
  const [myRecoveries, setMyRecoveries] = useState([]);
  const [myGdprRequests, setMyGdprRequests] = useState([]);

  // Stati procedura UC-06 (Diritto all'Oblio GDPR)
  const [scopeType, setScopeType] = useState('ALL_AND_ACCOUNT'); // 'ALL_AND_ACCOUNT' | 'SELECTED_CERTIFICATES'
  const [selectedCertIds, setSelectedCertIds] = useState([]);
  const [verifiedGdprIdentity, setVerifiedGdprIdentity] = useState(null);
  const [confirmGdprWarning, setConfirmGdprWarning] = useState(false);
  const [isSubmittingGdpr, setIsSubmittingGdpr] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const loadUserData = async () => {
    const [allCerts, allRecoveries, allGdpr] = await Promise.all([
      fetchIssuerCertificates(token),
      fetchRecoveryRequests(token),
      fetchGdprErasureRequests(token),
    ]);

    const normalizedWallet = (walletAddress || '').toLowerCase();
    const ownedCerts = normalizedWallet
      ? allCerts.filter((c) => c.studentWallet?.toLowerCase() === normalizedWallet)
      : [];

    setMyCertificates(ownedCerts);
    setSelectedCertIds(ownedCerts.map((c) => c.certificateId));

    const cf = ownedCerts[0]?.codiceFiscale || null;
    setMyRecoveries(
      cf
        ? allRecoveries.filter((r) => r.codiceFiscale === cf)
        : normalizedWallet
          ? allRecoveries.filter(
              (r) =>
                r.oldWalletAddress?.toLowerCase() === normalizedWallet ||
                r.newWalletAddress?.toLowerCase() === normalizedWallet
            )
          : []
    );
    setMyGdprRequests(
      cf
        ? allGdpr.filter((g) => g.codiceFiscale === cf)
        : normalizedWallet
          ? allGdpr.filter((g) => g.walletAddress?.toLowerCase() === normalizedWallet)
          : []
    );
  };

  useEffect(() => {
    loadUserData();
  }, [walletAddress, token]);

  // Gestione rientro dal callback SPID/CIE per flow === 'GDPR'
  useEffect(() => {
    if (!searchParams.get('code') && !searchParams.get('error')) return;

    let active = true;
    (async () => {
      try {
        const identity = await handleSpidCieCallback(searchParams);
        if (!active || !identity) return;

        setVerifiedGdprIdentity(identity);
        setFeedback({
          type: 'success',
          text: `Identità ${identity.providerType} verificata per ${identity.nome} ${identity.cognome} (${identity.codiceFiscale}). Puoi ora inviare l'istanza formale Art. 17 GDPR.`,
        });
      } catch (err) {
        if (active) setFeedback({ type: 'error', text: err.message });
      } finally {
        if (active) setSearchParams({}, { replace: true });
      }
    })();

    return () => {
      active = false;
    };
  }, [searchParams, setSearchParams]);

  const toggleCertificateSelection = (certId) => {
    setSelectedCertIds((prev) =>
      prev.includes(certId) ? prev.filter((id) => id !== certId) : [...prev, certId]
    );
  };

  const handleSubmitGdpr = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });

    if (!verifiedGdprIdentity) {
      setFeedback({
        type: 'error',
        text: 'Completa prima l’identificazione forte tramite SPID o CIE.',
      });
      return;
    }

    if (scopeType === 'SELECTED_CERTIFICATES' && selectedCertIds.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Seleziona almeno un certificato da sottoporre a Crypto-Shredding.',
      });
      return;
    }

    if (!confirmGdprWarning) {
      setFeedback({
        type: 'error',
        text: 'Conferma di aver compreso che il Crypto-Shredding rende il documento cifrato fisicamente irrecuperabile.',
      });
      return;
    }

    try {
      setIsSubmittingGdpr(true);
      const created = await submitGdprErasureRequest(
        {
          spidAssertion: verifiedGdprIdentity.spidAssertion,
          codiceFiscale: verifiedGdprIdentity.codiceFiscale,
          studenteNome: `${verifiedGdprIdentity.nome} ${verifiedGdprIdentity.cognome}`,
          walletAddress,
          scopeType,
          selectedCertificateIds:
            scopeType === 'ALL_AND_ACCOUNT'
              ? myCertificates.map((c) => c.certificateId)
              : selectedCertIds,
        },
        token
      );

      await loadUserData();
      setVerifiedGdprIdentity(null);
      setConfirmGdprWarning(false);
      const count = Array.isArray(created?.requests) ? created.requests.length : 1;
      const idsLabel = Array.isArray(created?.requests)
        ? created.requests.map((r) => r.gdprRequestId).join(', ')
        : created.gdprRequestId;
      setFeedback({
        type: 'success',
        text:
          count > 1
            ? `Istanze GDPR separate per ateneo (${idsLabel}) prese in carico in stato PENDING.`
            : `Istanza GDPR ${idsLabel} presa in carico in stato PENDING. Verrà valutata dall'Ente Emittente (o dal Consorzio se ateneo revocato).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setIsSubmittingGdpr(false);
    }
  };

  const activeStudente = myCertificates[0];
  const hasDeletedAccount = myGdprRequests.some(
    (g) => g.stato === 'EXECUTED' && g.shreddingLog?.postgresAccountDeleted
  );

  return (
    <div className="min-h-screen bg-base-200/40">
      <Navbar />

      <main className="max-w-4xl mx-auto p-6 sm:p-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-base-300 pb-4">
          <div>
            <h1 className="text-2xl font-bold">Profilo Titolare & Privacy GDPR</h1>
            <p className="text-xs text-base-content/70">
              Gestione wallet associato, monitoraggio Recovery SBT (UC-05) ed esercizio Diritto all&apos;Oblio (UC-06).
            </p>
          </div>
          <Link to="/studente" className="btn btn-sm btn-outline normal-case">
            ← Torna ai Certificati
          </Link>
        </div>

        {isWrongNetwork && (
          <div className="alert alert-warning text-xs">
            <span>
              Rete blockchain diversa da quella della piattaforma (chainId atteso: <strong className="font-mono">{expectedChainId}</strong>).
            </span>
          </div>
        )}

        {feedback.text && (
          <div
            className={`alert text-xs ${
              feedback.type === 'error' ? 'alert-error text-white' : 'alert-success text-white'
            }`}
          >
            <span>{feedback.text}</span>
          </div>
        )}

        {/* Riepilogo Account Titolare */}
        <div className="card bg-base-100 border border-base-200 shadow-sm p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base">Identità e Wallet Dedicato</h2>
            <span className="badge badge-success badge-sm text-white">Profilo Attivo</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-base-200/40 p-4 rounded-xl">
            <div>
              <span className="text-base-content/60 block">Intestatario</span>
              <span className="font-semibold text-sm">
                {activeStudente?.studenteNome || 'Non ancora associato a titoli'}
              </span>
            </div>
            <div>
              <span className="text-base-content/60 block">Codice Fiscale certificato</span>
              <span className="font-mono font-semibold text-sm">
                {activeStudente?.codiceFiscale || '—'}
              </span>
            </div>
            <div className="sm:col-span-2">
              <span className="text-base-content/60 block">Wallet Soulbound Token (SBT)</span>
              <span className="font-mono text-xs break-all">
                {walletAddress || activeStudente?.studentWallet || '—'}
              </span>
            </div>
          </div>

          <div className="flex justify-end">
            <Link to="/accesso" className="btn btn-xs btn-ghost text-primary normal-case">
              Hai bisogno di sostituire il wallet? Avvia Recovery Wallet (UC-05) →
            </Link>
          </div>
        </div>

        {/* Stato eventuali richieste UC-05 (Recovery Wallet) */}
        {myRecoveries.length > 0 && (
          <div className="card bg-base-100 border border-info/30 shadow-sm p-6 space-y-4">
            <h2 className="font-bold text-base">Stato Richieste Recovery Wallet (UC-05)</h2>
            {myRecoveries.map((rec) => (
              <div
                key={rec.recoveryId}
                className="bg-base-200/50 rounded-xl p-4 space-y-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold">{rec.recoveryId}</span>
                  <span
                    className={`badge badge-sm text-white ${
                      rec.stato === 'COMPLETED'
                        ? 'badge-success'
                        : rec.stato === 'REJECTED'
                          ? 'badge-error'
                          : 'badge-warning'
                    }`}
                  >
                    {rec.stato === 'IN_PROGRESS' ? 'IN CORSO' : rec.stato}
                  </span>
                </div>
                <div className="font-mono text-[11px] break-all">
                  Nuovo Wallet Destinazione: <strong>{rec.newWalletAddress}</strong>
                </div>
                <div className="space-y-1 pt-1 border-t border-base-300">
                  {rec.items.map((item) => (
                    <div
                      key={item.certificateId}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        {item.certificateId} — {item.titolo}
                      </span>
                      <span
                        className={`badge badge-xs ${
                          item.statoItem === 'REISSUED'
                            ? 'badge-success text-white'
                            : item.statoItem === 'BURNED_GDPR'
                              ? 'badge-error text-white'
                              : 'badge-ghost'
                        }`}
                      >
                        {item.statoItem === 'REISSUED'
                          ? 'SBT Riemesso'
                          : item.statoItem === 'BURNED_GDPR'
                            ? 'SBT Bruciato (GDPR)'
                            : `In attesa (${item.issuerStatus === 'REVOKED' ? 'Consorzio' : 'Ateneo'})`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* SEZIONE UC-06: ESERCIZIO DIRITTO ALL'OBLIO (CRYPTO-SHREDDING GDPR) */}
        <div className="card bg-[#131826] border border-red-900/50 text-slate-100 shadow-xl p-6 sm:p-8 space-y-6">
          <div className="border-b border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-white">
                Diritto all&apos;Oblio — Crypto-Shredding GDPR (UC-06)
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Ai sensi dell&apos;Art. 17 GDPR, l&apos;approvazione comporta il burn on-chain dell&apos;SBT e la distruzione irreversibile di record DB, Salt, chiavi KMS AES-256 e file IPFS.
              </p>
            </div>
            <span className="badge badge-error badge-sm text-white shrink-0">Art. 17 GDPR</span>
          </div>

          <form onSubmit={handleSubmitGdpr} className="space-y-5">
            {/* 1. Scelta ambito cancellazione */}
            <div className="space-y-2.5">
              <span className="text-[11px] uppercase tracking-wider text-red-400 font-semibold block">
                1. Ambito della richiesta di cancellazione
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`cursor-pointer border rounded-xl p-3.5 flex items-start gap-2.5 ${
                    scopeType === 'ALL_AND_ACCOUNT'
                      ? 'border-red-500 bg-red-950/30'
                      : 'border-slate-800 bg-[#1a2033]'
                  }`}
                >
                  <input
                    type="radio"
                    name="scopeType"
                    value="ALL_AND_ACCOUNT"
                    checked={scopeType === 'ALL_AND_ACCOUNT'}
                    onChange={() => setScopeType('ALL_AND_ACCOUNT')}
                    className="radio radio-error radio-xs mt-1"
                  />
                  <div>
                    <span className="text-xs font-semibold text-white block">
                      Cancellazione totale profilo e tutti i titoli
                    </span>
                    <span className="text-[11px] text-slate-400 block mt-0.5">
                      Brucia tutti gli SBT e rimuove anche l&apos;anagrafica e l&apos;account studente.
                    </span>
                  </div>
                </label>

                <label
                  className={`cursor-pointer border rounded-xl p-3.5 flex items-start gap-2.5 ${
                    scopeType === 'SELECTED_CERTIFICATES'
                      ? 'border-red-500 bg-red-950/30'
                      : 'border-slate-800 bg-[#1a2033]'
                  }`}
                >
                  <input
                    type="radio"
                    name="scopeType"
                    value="SELECTED_CERTIFICATES"
                    checked={scopeType === 'SELECTED_CERTIFICATES'}
                    onChange={() => setScopeType('SELECTED_CERTIFICATES')}
                    className="radio radio-error radio-xs mt-1"
                  />
                  <div>
                    <span className="text-xs font-semibold text-white block">
                      Cancellazione selettiva singoli certificati
                    </span>
                    <span className="text-[11px] text-slate-400 block mt-0.5">
                      Applica Crypto-Shredding solo ai certificati selezionati qui sotto.
                    </span>
                  </div>
                </label>
              </div>

              {scopeType === 'SELECTED_CERTIFICATES' && (
                <div className="bg-[#1a2033] border border-slate-800 rounded-xl p-3.5 space-y-2">
                  {myCertificates.length === 0 ? (
                    <p className="text-xs text-slate-400">Nessun certificato disponibile.</p>
                  ) : (
                    myCertificates.map((cert) => (
                      <label
                        key={cert.certificateId}
                        className="cursor-pointer flex items-center justify-between gap-2 p-2 rounded-lg hover:bg-slate-800/60"
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={selectedCertIds.includes(cert.certificateId)}
                            onChange={() => toggleCertificateSelection(cert.certificateId)}
                            className="checkbox checkbox-error checkbox-xs"
                          />
                          <div>
                            <span className="text-xs text-slate-200 block">{cert.titolo}</span>
                            <span className="text-[10px] text-slate-400">
                              {cert.issuerName || 'Ateneo'}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono text-[11px] text-slate-400">
                          {cert.certificateId}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* 2. Autenticazione forte SPID / CIE obbligatoria */}
            <div className="space-y-2">
              <span className="text-[11px] uppercase tracking-wider text-red-400 font-semibold block">
                2. Identificazione forte SPID / CIE (obbligatoria per istanze GDPR)
              </span>
              <SpidCieSelector
                flow="GDPR"
                verifiedIdentity={verifiedGdprIdentity}
                onResetIdentity={() => setVerifiedGdprIdentity(null)}
              />
            </div>

            {/* 3. Conferma irreversibilità */}
            <label className="cursor-pointer flex items-start gap-3 bg-red-950/25 border border-red-900/50 rounded-xl p-3.5">
              <input
                type="checkbox"
                checked={confirmGdprWarning}
                onChange={(e) => setConfirmGdprWarning(e.target.checked)}
                className="checkbox checkbox-error checkbox-sm mt-0.5"
              />
              <span className="text-xs text-red-200 leading-relaxed">
                Sono consapevole che, una volta approvata l&apos;istanza, il Crypto-Shredding distruggerà irreversibilmente le chiavi AES-256 e i file cifrati su IPFS: i certificati coinvolti non saranno mai più scaricabili né verificabili.
              </span>
            </label>

            <button
              type="submit"
              disabled={!verifiedGdprIdentity || !confirmGdprWarning || isSubmittingGdpr}
              className="btn w-full bg-red-600 hover:bg-red-500 disabled:opacity-40 border-none text-white font-semibold normal-case"
            >
              {isSubmittingGdpr
                ? 'Invio istanza GDPR in corso...'
                : 'Invia Istanza Formale di Cancellazione (Art. 17 GDPR)'}
            </button>
          </form>

          {/* Storico istanze GDPR inviate */}
          {myGdprRequests.length > 0 && (
            <div className="pt-4 border-t border-slate-800 space-y-3">
              <h3 className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
                Le tue Istanze Diritto all&apos;Oblio
              </h3>

              {myGdprRequests.map((req) => (
                <div
                  key={req.gdprRequestId}
                  className="bg-[#1a2033] border border-slate-800 rounded-xl p-4 text-xs space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-white">{req.gdprRequestId}</span>
                    <span
                      className={`badge badge-sm text-white ${
                        req.stato === 'EXECUTED'
                          ? 'badge-success'
                          : req.stato === 'REJECTED'
                            ? 'badge-error'
                            : 'badge-warning'
                      }`}
                    >
                      {req.stato}
                    </span>
                  </div>

                  <div className="text-slate-400">
                    Certificati coinvolti:{' '}
                    <span className="font-mono text-slate-200">
                      {req.certificates.map((c) => c.certificateId).join(', ')}
                    </span>
                  </div>

                  {req.stato === 'REJECTED' && req.motivazioneRifiuto && (
                    <div className="bg-red-950/40 border border-red-900/60 rounded-lg p-2.5 text-red-200">
                      <strong>Rifiuto motivato (Art. 17(3) GDPR):</strong> {req.motivazioneRifiuto}
                    </div>
                  )}

                  {req.stato === 'EXECUTED' && req.shreddingLog && (
                    <div className="bg-emerald-950/40 border border-emerald-800/60 rounded-lg p-2.5 text-emerald-200 space-y-1 font-mono text-[11px]">
                      <div>✓ Burn SBT On-Chain: {req.burnTxHash?.slice(0, 18)}...</div>
                      <div>✓ Chiavi KMS AES-256 distrutte: {req.shreddingLog.kmsAesKeysDestroyed}</div>
                      <div>✓ File IPFS rimossi (unpin): {req.shreddingLog.ipfsCidsUnpinned.length}</div>
                      {hasDeletedAccount && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              logout();
                              navigate('/accesso', { replace: true });
                            }}
                            className="btn btn-xs btn-error text-white normal-case"
                          >
                            Account eliminato — Chiudi sessione
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

export default ProfiloUtente;