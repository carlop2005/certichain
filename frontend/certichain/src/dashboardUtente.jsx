import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import {
  downloadStudentCertificate,
  fetchIssuerCertificates,
} from './certificateService';
import {
  generateOwnershipProofChallenge,
  generateRandomNonce,
} from './web3Service';
import qrCodeImg from './assets/esempioQRcode.svg';

function DashboardCard({ cert, onOpenQr, onDownloadPdf, isDownloading, onOpenProofModal }) {
  const isRevoked = cert.stato === 'REVOKED';

  return (
    <div
      className={`card bg-base-100 border shadow-md hover:shadow-xl hover:-translate-y-1 transition-all duration-300 ${
        isRevoked ? 'border-error/40' : 'border-base-200'
      }`}
    >
      <figure className="bg-base-200/60 pt-8 pb-6 px-6">
        <div className="bg-white p-4 rounded-2xl shadow-sm border border-base-200">
          <img
            src={qrCodeImg}
            alt={`QR Code per ${cert.titolo}`}
            className={`w-36 h-36 object-contain ${isRevoked ? 'opacity-60' : ''}`}
          />
        </div>
      </figure>

      <div className="card-body p-6">
        <div className="flex items-start justify-between gap-2">
          <h2 className="card-title text-lg font-bold">{cert.titolo}</h2>
          <span
            className={`badge badge-sm font-medium text-white shrink-0 ${
              isRevoked ? 'badge-error' : 'badge-success'
            }`}
          >
            {isRevoked ? 'Revocato' : 'Valido (SBT)'}
          </span>
        </div>

        <p className="text-sm text-base-content/70 mt-1">
          Rilasciato da:{' '}
          <span className="font-semibold text-base-content">
            {cert.issuerName || 'Politecnico di Bari'}
          </span>
        </p>

        <p className="text-[11px] font-mono text-base-content/60">{cert.certificateId}</p>

        {isRevoked && cert.dettaglioMotivazione && (
          <p className="text-[11px] text-error bg-error/10 p-2 rounded-lg mt-1">
            Revoca: {cert.dettaglioMotivazione}
          </p>
        )}

        <div className="card-actions flex-col gap-2 mt-4 pt-4 border-t border-base-200">
          <button
            type="button"
            disabled={isRevoked || isDownloading}
            onClick={() => onDownloadPdf(cert)}
            className="btn btn-primary btn-sm w-full normal-case"
          >
            {isRevoked
              ? 'Download disabilitato (REVOKED)'
              : isDownloading
                ? 'Decifratura locale AES-256...'
                : 'Scarica PDF in chiaro (UC-07)'}
          </button>

          {!isRevoked && (
            <button
              type="button"
              onClick={() => onOpenProofModal(cert)}
              className="btn btn-outline btn-accent btn-sm w-full normal-case"
            >
              Genera Prova Possesso (UC-08)
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenQr(cert)}
            className="btn btn-ghost btn-xs w-full normal-case"
          >
            Mostra QR e dettagli on-chain
          </button>
        </div>
      </div>
    </div>
  );
}

function Dashboard() {
  const { token, walletAddress, isWrongNetwork, expectedChainId } = useAuth();
  const [certs, setCerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [selectedCert, setSelectedCert] = useState(null);
  const [downloadingCertId, setDownloadingCertId] = useState(null);

  // UC-08: Stati modale Prova di Possesso Wallet (Challenge-Response EIP-712)
  const [proofCert, setProofCert] = useState(null);
  const [proofNonce, setProofNonce] = useState('');
  const [isSigningProof, setIsSigningProof] = useState(false);
  const [generatedProof, setGeneratedProof] = useState(null);
  const [proofError, setProofError] = useState('');
  const [proofCopied, setProofCopied] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setErrorMsg('');
        const allCerts = await fetchIssuerCertificates(token);
        if (!active) return;
        const normalized = (walletAddress || '').toLowerCase();
        const owned = normalized
          ? allCerts.filter((c) => c.studentWallet?.toLowerCase() === normalized)
          : [];
        setCerts(owned);
      } catch (err) {
        if (active) setErrorMsg(err?.message || 'Errore nel caricamento dei certificati.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [token, walletAddress]);

  const handleDownloadPdf = async (cert) => {
    setErrorMsg('');
    setSuccessMsg('');
    try {
      setDownloadingCertId(cert.certificateId);
      const { blob, filename, simulated } = await downloadStudentCertificate(
        cert,
        walletAddress,
        token
      );

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);

      setSuccessMsg(
        simulated
          ? `PDF ${filename} decifrato localmente con Web Crypto AES-256-GCM (modalità demo locale).`
          : `PDF ${filename} decifrato localmente e scaricato con successo.`
      );
    } catch (err) {
      setErrorMsg(err?.message || 'Errore durante il download o la decifratura del PDF.');
    } finally {
      setDownloadingCertId(null);
    }
  };

  const openProofModal = (cert) => {
    setProofCert(cert);
    setProofNonce('');
    setGeneratedProof(null);
    setProofError('');
    setProofCopied(false);
  };

  const handleGenerateProof = async (e) => {
    e.preventDefault();
    if (!proofCert) return;
    setProofError('');
    setGeneratedProof(null);
    setProofCopied(false);

    try {
      setIsSigningProof(true);
      const proof = await generateOwnershipProofChallenge({
        certificateId: proofCert.certificateId,
        nonce: proofNonce,
      });
      setGeneratedProof(proof);
    } catch (err) {
      setProofError(err?.message || 'Errore durante la generazione della prova EIP-712.');
    } finally {
      setIsSigningProof(false);
    }
  };

  const buildProofExportJson = () => {
    if (!generatedProof) return '';
    return JSON.stringify(
      {
        domain: generatedProof.domain,
        payload: generatedProof.payload,
        signature: generatedProof.signature,
      },
      null,
      2
    );
  };

  const handleCopyProof = async () => {
    const json = buildProofExportJson();
    if (!json) return;
    try {
      await navigator.clipboard.writeText(json);
      setProofCopied(true);
      setTimeout(() => setProofCopied(false), 2500);
    } catch {
      setProofError('Impossibile copiare negli appunti: seleziona e copia manualmente il JSON.');
    }
  };

  const handleDownloadProofFile = () => {
    const json = buildProofExportJson();
    if (!json || !proofCert) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prova-possesso-${proofCert.certificateId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">I miei Certificati e Tessere</h1>
          <p className="text-sm text-base-content/70">
            Scarica il PDF decifrato in locale (UC-07) o genera una prova EIP-712 di possesso del wallet (UC-08).
          </p>
        </div>
        <Link to="/studente/profilo" className="btn btn-sm btn-outline normal-case">
          Profilo & Privacy GDPR
        </Link>
      </div>

      {isWrongNetwork && (
        <div className="alert alert-warning text-xs mb-6">
          <span>
            Rete blockchain diversa da quella della piattaforma (chainId atteso: <strong className="font-mono">{expectedChainId}</strong>). Ti verrà richiesto il cambio rete su MetaMask per firmare.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="alert alert-error text-white text-xs mb-6">
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="alert alert-success text-white text-xs mb-6">
          <span>{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <span className="loading loading-spinner loading-md text-primary" />
        </div>
      ) : certs.length === 0 ? (
        <div className="card bg-base-100 border border-base-200 p-8 text-center text-sm text-base-content/70 space-y-2">
          <p className="font-semibold">Nessun certificato associato a questo wallet.</p>
          <p className="text-xs">
            Se hai cambiato wallet puoi richiedere il ripristino dalla sezione{' '}
            <Link to="/accesso" className="link link-primary">
              Recovery Wallet (UC-05)
            </Link>
            .
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {certs.map((cert) => (
            <DashboardCard
              key={cert.certificateId}
              cert={cert}
              onOpenQr={setSelectedCert}
              onDownloadPdf={handleDownloadPdf}
              isDownloading={downloadingCertId === cert.certificateId}
              onOpenProofModal={openProofModal}
            />
          ))}
        </div>
      )}

      {/* Modale QR / Dettagli Certificato */}
      {selectedCert && (
        <div className="modal modal-open">
          <div className="modal-box max-w-md space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-mono text-base-content/60">
                  {selectedCert.certificateId}
                </span>
                <h3 className="font-bold text-lg">{selectedCert.titolo}</h3>
              </div>
              <button
                type="button"
                aria-label="Chiudi modale QR"
                onClick={() => setSelectedCert(null)}
                className="btn btn-sm btn-circle btn-ghost"
              >
                ✕
              </button>
            </div>

            <div className="bg-base-200/70 p-6 rounded-2xl flex flex-col items-center gap-3">
              <div className="bg-white p-4 rounded-xl shadow-sm">
                <img
                  src={qrCodeImg}
                  alt={`QR Code per ${selectedCert.titolo}`}
                  className="w-56 h-56 object-contain"
                />
              </div>
              <span
                className={`badge badge-sm text-white ${
                  selectedCert.stato === 'REVOKED' ? 'badge-error' : 'badge-success'
                }`}
              >
                {selectedCert.stato === 'REVOKED' ? 'REVOKED' : 'VALID'}
              </span>
            </div>

            <div className="bg-base-200/50 p-3.5 rounded-xl font-mono text-[11px] space-y-1 break-all">
              <div>
                <strong>Emittente:</strong> {selectedCert.issuerName || 'Politecnico di Bari'}
              </div>
              <div>
                <strong>Salted Hash:</strong> {selectedCert.saltedHash}
              </div>
              {selectedCert.salt && (
                <div>
                  <strong>Salt:</strong> {selectedCert.salt}
                </div>
              )}
              {selectedCert.txHash && (
                <div>
                  <strong>Tx Hash:</strong> {selectedCert.txHash}
                </div>
              )}
              {selectedCert.stato === 'REVOKED' && selectedCert.dettaglioMotivazione && (
                <div className="text-error pt-1 border-t border-error/25">
                  <strong>Revoca:</strong> {selectedCert.dettaglioMotivazione}
                </div>
              )}
            </div>

            <div className="modal-action flex-col gap-2">
              <Link
                to={`/verifica?id=${encodeURIComponent(selectedCert.certificateId)}${
                  selectedCert.salt ? `&salt=${encodeURIComponent(selectedCert.salt)}` : ''
                }`}
                className="btn btn-outline btn-sm w-full normal-case"
              >
                Apri verifica pubblica
              </Link>
              <button
                type="button"
                onClick={() => setSelectedCert(null)}
                className="btn btn-primary btn-sm w-full normal-case"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale UC-08: Genera Prova di Possesso Wallet (Challenge-Response EIP-712) */}
      {proofCert && (
        <div className="modal modal-open">
          <div className="modal-box max-w-lg space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs font-mono text-base-content/60">
                  UC-08 • {proofCert.certificateId}
                </span>
                <h3 className="font-bold text-lg">Genera Prova di Possesso Wallet</h3>
              </div>
              <button
                type="button"
                aria-label="Chiudi modale prova possesso"
                onClick={() => setProofCert(null)}
                className="btn btn-sm btn-circle btn-ghost"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-base-content/75 leading-relaxed">
              Firma off-chain (gratuita, senza chiamate al backend né transazioni blockchain) una sfida EIP-712 valida <strong>5 minuti</strong>. Consegna la prova al verificatore <strong>separatamente dal PDF</strong>.
            </p>

            <form onSubmit={handleGenerateProof} className="space-y-3">
              <div>
                <label htmlFor="proof-nonce" className="block text-xs font-semibold mb-1">
                  Codice sfida (nonce) — opzionale
                </label>
                <div className="flex gap-2">
                  <input
                    id="proof-nonce"
                    type="text"
                    value={proofNonce}
                    onChange={(e) => setProofNonce(e.target.value)}
                    placeholder="Incolla il nonce del verificatore o generalo"
                    className="input input-bordered input-sm flex-1 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setProofNonce(generateRandomNonce())}
                    className="btn btn-outline btn-sm normal-case"
                  >
                    Genera
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSigningProof}
                className="btn btn-accent btn-sm w-full text-white normal-case"
              >
                {isSigningProof ? 'Firma EIP-712 su MetaMask...' : 'Firma EIP-712 (Challenge-Response)'}
              </button>
            </form>

            {proofError && (
              <div className="alert alert-error text-white text-xs">
                <span>{proofError}</span>
              </div>
            )}

            {generatedProof && (
              <div className="space-y-3 bg-base-200/70 border border-base-300 rounded-xl p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-success">✓ Prova EIP-712 generata</span>
                  <span className="font-mono text-[11px] text-base-content/70">
                    Scade: {new Date(generatedProof.expiresAtIso).toLocaleTimeString('it-IT')}
                  </span>
                </div>

                <textarea
                  readOnly
                  rows={7}
                  value={buildProofExportJson()}
                  className="textarea textarea-bordered w-full font-mono text-[11px]"
                />

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleCopyProof}
                    className="btn btn-outline btn-sm normal-case"
                  >
                    {proofCopied ? '✓ Copiata!' : 'Copia JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadProofFile}
                    className="btn btn-primary btn-sm normal-case"
                  >
                    Scarica prova (.json)
                  </button>
                </div>

                <p className="text-[11px] text-warning-content bg-warning/20 rounded-lg p-2">
                  Non incorporare la firma nel PDF: modificarne i byte altererebbe l&apos;hash SHA-256 verificato in UC-09.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Navbar() {
  const { logout, walletAddress } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/accesso', { replace: true });
  };

  return (
    <div className="navbar bg-base-100 shadow-sm px-4">
      <div className="navbar-start">
        <Link to="/" className="btn btn-ghost text-xl font-bold">CertiChain</Link>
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
                alt="Avatar utente"
                src="https://img.daisyui.com/images/profile/demo/yellingcat@192.webp"
              />
            </div>
          </div>

          <ul
            tabIndex={0}
            className="menu menu-sm dropdown-content bg-base-100 rounded-box z-[1] mt-3 w-52 p-2 shadow"
          >
            <li>
              <Link to="/studente/profilo">Account</Link>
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

function UtenteProfilePage() {
  return (
    <div className="min-h-screen bg-base-200/40">
      <Navbar />
      <Dashboard />
    </div>
  );
}

export default UtenteProfilePage;