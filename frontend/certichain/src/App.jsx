import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useSearchParams } from 'react-router-dom';
import { AuthProvider } from './AuthContext';
import { ProtectedRoute } from './ProtectedRoute';
import {
  computeSaltedPdfHash,
  extractQrPayloadFromPdfBytes,
  getCertificateOwnerOnChain,
  verifyCertificateOnChain,
} from './certificateService';
import { verifyOwnershipProofLocally } from './web3Service';

import LandingPage from './landingPage.jsx';
import AccessPage from './accessPage.jsx';
import UtenteProfilePage from './dashboardUtente.jsx';
import ProfiloUtente from './profiloUtente.jsx';
import UniversitaProfilePage from './universitaProfilePage.jsx';
import AdminProfilePage from './adminProfilePage.jsx';

function VerificaPage() {
  const [searchParams] = useSearchParams();
  const initialId = searchParams.get('id') || '';
  const initialSalt = searchParams.get('salt') || '';

  // UC-09 stato verifica integrità & stato on-chain
  const [certificateId, setCertificateId] = useState(initialId);
  const [salt, setSalt] = useState(initialSalt);
  const [pdfFile, setPdfFile] = useState(null);
  const [qrFallbackHint, setQrFallbackHint] = useState('');
  const [localSaltedHash, setLocalSaltedHash] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // UC-10 stato verifica autenticità possessore (Challenge-Response EIP-712)
  const [expectedNonce, setExpectedNonce] = useState('');
  const [proofJsonInput, setProofJsonInput] = useState('');
  const [proofSignatureInput, setProofSignatureInput] = useState('');
  const [isCheckingOwner, setIsCheckingOwner] = useState(false);
  const [ownershipResult, setOwnershipResult] = useState(null);
  const [ownershipError, setOwnershipError] = useState('');

  const runVerification = useCallback(async ({ certId = '', certSalt = '', file = null }) => {
    const cleanId = certId.trim();
    const cleanSalt = certSalt.trim();

    if (!cleanId) {
      setErrorMsg(
        file
          ? 'QR code non leggibile automaticamente dal PDF: inserisci manualmente il Certificate ID e il Salt.'
          : 'Inserisci un Certificate ID oppure carica il file PDF originale.'
      );
      return;
    }

    setErrorMsg('');
    setResult(null);
    setOwnershipResult(null);
    setOwnershipError('');
    setLocalSaltedHash('');
    setIsChecking(true);

    try {
      // Lettura read-only gasless (Smart Contract CertiChain, senza Backend Node.js né wallet)
      const onChain = await verifyCertificateOnChain(cleanId);

      if (!onChain.found) {
        setResult({ found: false, source: onChain.source });
        return;
      }

      if (file) {
        if (!cleanSalt) {
          setErrorMsg(
            'Per verificare l’integrità del PDF tramite SHA-256(PDF + Salt), inserisci anche il Salt del certificato.'
          );
          setResult({
            found: true,
            mode: 'QR_ONLY',
            ...onChain,
            integrityMatch: null,
          });
          return;
        }

        const computedHash = await computeSaltedPdfHash(file, cleanSalt);
        setLocalSaltedHash(computedHash);
        const integrityMatch =
          computedHash.toLowerCase() === String(onChain.saltedHash || '').toLowerCase();

        setResult({
          found: true,
          mode: 'PDF',
          ...onChain,
          localSaltedHash: computedHash,
          integrityMatch,
        });
      } else {
        setResult({
          found: true,
          mode: 'QR_ONLY',
          ...onChain,
          integrityMatch: null,
        });
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Errore durante la verifica del certificato.');
    } finally {
      setIsChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!initialId) return;
    let active = true;
    (async () => {
      if (!active) return;
      await runVerification({ certId: initialId, certSalt: initialSalt });
    })();
    return () => {
      active = false;
    };
  }, [initialId, initialSalt, runVerification]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0] || null;
    setErrorMsg('');
    setQrFallbackHint('');
    setLocalSaltedHash('');
    setResult(null);
    setOwnershipResult(null);
    setOwnershipError('');

    if (!file) {
      setPdfFile(null);
      return;
    }

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfFile(null);
      setErrorMsg('Carica esclusivamente un file PDF.');
      e.target.value = '';
      return;
    }

    setPdfFile(file);

    try {
      const extracted = await extractQrPayloadFromPdfBytes(file);
      const nextId = extracted.certificateId || certificateId;
      const nextSalt = extracted.salt || salt;

      if (extracted.certificateId) setCertificateId(extracted.certificateId);
      if (extracted.salt) setSalt(extracted.salt);

      if (extracted.found && nextId && nextSalt) {
        setQrFallbackHint('Dati QR estratti localmente dal PDF.');
        await runVerification({ certId: nextId, certSalt: nextSalt, file });
      } else {
        setQrFallbackHint(
          'QR code non decodificabile automaticamente: inserisci manualmente Certificate ID e Salt e premi Verifica.'
        );
      }
    } catch {
      setQrFallbackHint(
        'Impossibile leggere il QR dal PDF: inserisci manualmente Certificate ID e Salt.'
      );
    }
  };

  // UC-10: Valida autenticità possessore (Proof of Ownership EIP-712)
  const handleVerifyOwnership = async (e) => {
    e.preventDefault();
    setOwnershipError('');
    setOwnershipResult(null);

    if (!result?.found || !result.certificateId) {
      setOwnershipError('Esegui prima la verifica UC-09 del certificato.');
      return;
    }

    let parsed;
    try {
      parsed = JSON.parse(proofJsonInput.trim());
    } catch {
      setOwnershipError('Il payload della prova non è un JSON valido.');
      return;
    }

    const domain = parsed.domain || null;
    const payload = parsed.payload || parsed;
    const signature = (proofSignatureInput.trim() || parsed.signature || '').trim();

    if (!signature) {
      setOwnershipError('Inserisci la firma EIP-712 fornita dal candidato.');
      return;
    }

    setIsCheckingOwner(true);
    try {
      const localCheck = verifyOwnershipProofLocally({
        domain,
        payload,
        signature,
        expectedCertificateId: result.certificateId,
        expectedNonce,
      });

      if (!localCheck.valid) {
        setOwnershipResult({ valid: false, reason: localCheck.error });
        return;
      }

      const sbtOwnerAddress = await getCertificateOwnerOnChain(result.certificateId);
      const isOwner =
        localCheck.signerAddress.toLowerCase() === sbtOwnerAddress.toLowerCase();

      setOwnershipResult({
        valid: isOwner,
        signerAddress: localCheck.signerAddress,
        sbtOwnerAddress,
        nonce: localCheck.payload.nonce,
        expiration: localCheck.payload.expiration,
        reason: isOwner
          ? null
          : 'Allarme: il wallet firmatario NON è il proprietario on-chain dell’SBT associato al certificato.',
      });
    } catch (err) {
      setOwnershipError(err?.message || 'Errore durante la verifica della titolarità on-chain.');
    } finally {
      setIsCheckingOwner(false);
    }
  };

  const canRunUc10 =
    result?.found &&
    result.stato === 'VALID' &&
    !result.isIssuerCompromised &&
    (result.mode === 'QR_ONLY' || result.integrityMatch === true);

  let statusCardStyle = 'bg-emerald-950/40 border-emerald-700';
  let statusBadgeClass = 'badge-success';
  let statusBadgeText = 'VALID';

  if (result?.found) {
    if (result.mode === 'PDF' && result.integrityMatch === false) {
      statusCardStyle = 'bg-red-950/50 border-red-600';
      statusBadgeClass = 'badge-error';
      statusBadgeText = 'PDF ALTERATO';
    } else if (result.stato === 'REVOKED') {
      statusCardStyle = 'bg-red-950/40 border-red-700';
      statusBadgeClass = 'badge-error';
      statusBadgeText = 'REVOKED';
    } else if (result.isIssuerCompromised) {
      statusCardStyle = 'bg-amber-950/40 border-amber-600';
      statusBadgeClass = 'badge-warning';
      statusBadgeText = 'EMITTENTE COMPROMESSO';
    }
  }

  return (
    <div className="min-h-screen bg-[#0B1120] text-white">
      <div className="navbar bg-slate-900 border-b border-slate-800 px-6">
        <div className="navbar-start">
          <Link to="/" className="btn btn-ghost text-xl">CertiChain</Link>
        </div>
        <div className="navbar-end">
          <Link to="/accesso" className="btn btn-primary btn-sm">Accedi al portale</Link>
        </div>
      </div>

      <div className="max-w-3xl mx-auto p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Verifica Pubblica Certificato (UC-09 / UC-10)</h1>
          <p className="text-slate-400 text-sm">
            Verifica gratuita (gasless) e senza registrazione. Carica il PDF originale per controllarne l&apos;integrità con <span className="font-mono">SHA-256(PDF + Salt)</span> oppure verifica lo stato tramite solo ID/QR code.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runVerification({ certId: certificateId, certSalt: salt, file: pdfFile });
          }}
          className="card bg-slate-900 border border-slate-800 p-6 space-y-4"
        >
          <div>
            <label htmlFor="verify-pdf" className="block text-xs text-slate-300 mb-1">
              Modalità A — Carica il file PDF originale (consigliata per verifica integrità)
            </label>
            <input
              id="verify-pdf"
              type="file"
              accept="application/pdf"
              onChange={handleFileChange}
              className="file-input file-input-sm w-full bg-slate-950 border-slate-700 text-slate-200"
            />
            {qrFallbackHint && (
              <p className="text-[11px] text-cyan-300 mt-1.5">{qrFallbackHint}</p>
            )}
            {localSaltedHash && (
              <p className="text-[11px] font-mono text-slate-400 mt-1.5 break-all">
                Salted SHA-256 locale: {localSaltedHash}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="verify-query" className="block text-xs text-slate-300 mb-1">
                Certificate ID (da QR o manuale) *
              </label>
              <input
                id="verify-query"
                type="text"
                value={certificateId}
                onChange={(e) => setCertificateId(e.target.value)}
                placeholder="es. CERT-2026-8841"
                className="input input-sm w-full bg-slate-950 border-slate-700 text-slate-100 font-mono"
              />
            </div>

            <div>
              <label htmlFor="verify-salt" className="block text-xs text-slate-300 mb-1">
                Salt (richiesto per verifica PDF)
              </label>
              <input
                id="verify-salt"
                type="text"
                value={salt}
                onChange={(e) => setSalt(e.target.value)}
                placeholder="es. a1b2c3d4e5f6..."
                className="input input-sm w-full bg-slate-950 border-slate-700 text-slate-100 font-mono"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isChecking}
            className="btn btn-primary btn-sm w-full normal-case"
          >
            {isChecking ? 'Verifica on-chain in corso...' : 'Verifica integrità e stato on-chain'}
          </button>
        </form>

        {errorMsg && (
          <div className="alert alert-error text-white text-xs">
            <span>{errorMsg}</span>
          </div>
        )}

        {result && !result.found && (
          <div className="card bg-red-950/40 border border-red-800 p-5 text-sm text-red-200">
            Certificato inesistente on-chain (possibile documento non autentico oppure rimosso per Diritto all&apos;Oblio GDPR).
          </div>
        )}

        {result?.found && (
          <div className={`card border p-6 space-y-3 text-sm ${statusCardStyle}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-lg font-mono">{result.certificateId}</h2>
              <span className={`badge text-white ${statusBadgeClass}`}>
                {statusBadgeText}
              </span>
            </div>

            <div className="text-xs space-y-1.5 text-slate-200">
              <div>
                <strong>Ente Emittente:</strong> {result.issuerName}
                {result.issuerAddress && (
                  <span className="font-mono text-slate-400 ml-1">
                    ({result.issuerAddress.slice(0, 8)}...{result.issuerAddress.slice(-6)})
                  </span>
                )}
              </div>
              {result.timestamp && (
                <div>
                  <strong>Data emissione on-chain:</strong>{' '}
                  {new Date(result.timestamp).toLocaleString('it-IT')}
                </div>
              )}
              <div className="font-mono text-[11px] break-all">
                <strong>Salted Hash on-chain:</strong> {result.saltedHash}
              </div>
              {result.mode === 'PDF' && result.localSaltedHash && (
                <div className="font-mono text-[11px] break-all">
                  <strong>Salted Hash calcolato:</strong> {result.localSaltedHash}
                </div>
              )}

              {result.mode === 'PDF' && result.integrityMatch === false && (
                <div className="bg-red-950/70 border border-red-700 rounded-lg p-3 text-red-200 mt-2">
                  <strong>Allarme integrità:</strong> il file PDF caricato è stato alterato rispetto all&apos;impronta registrata on-chain (oppure il Salt non è corretto).
                </div>
              )}

              {result.mode === 'PDF' && result.integrityMatch === true && (
                <div className="bg-emerald-950/60 border border-emerald-700 rounded-lg p-2.5 text-emerald-200 mt-2">
                  ✓ Integrità del file PDF confermata crittograficamente (<span className="font-mono">SHA-256(PDF + Salt)</span> coincidente).
                </div>
              )}

              {result.mode === 'QR_ONLY' && (
                <div className="bg-amber-950/50 border border-amber-700/70 rounded-lg p-3 text-amber-200 mt-2">
                  <strong>Modalità solo QR / ID:</strong> verificati esistenza, ente emittente e stato on-chain. Per verificare l&apos;integrità del documento contro eventuali alterazioni è necessario caricare il file PDF originale.
                </div>
              )}

              {result.stato === 'REVOKED' && (
                <div className="text-red-300 pt-1">
                  <strong>Attenzione:</strong> questo certificato è stato revocato dall&apos;università emittente.
                </div>
              )}

              {result.isIssuerCompromised && (
                <div className="text-amber-300 pt-1">
                  <strong>Attenzione:</strong> certificato emesso con chiavi compromesse (successivamente alla data di compromissione dell&apos;ente emittente).
                </div>
              )}

              {result.source === 'LOCAL_MOCK' && (
                <div className="text-[10px] text-slate-400 pt-1 font-mono">
                  Sorgente verifica: registro locale di sviluppo (Smart Contract non configurato).
                </div>
              )}
            </div>
          </div>
        )}

        {/* UC-10: Valida Autenticità Possessore (Extension Point di UC-09) */}
        {canRunUc10 && (
          <form
            onSubmit={handleVerifyOwnership}
            className="card bg-slate-900 border border-indigo-800/70 p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  Verifica Titolarità Possessore — Challenge-Response (UC-10)
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Inserisci la prova EIP-712 fornita dal candidato separatamente dal PDF per accertare che possieda il wallet titolare dell&apos;SBT.
                </p>
              </div>
              <span className="badge badge-info badge-sm text-white">EIP-712</span>
            </div>

            <div>
              <label htmlFor="uc10-nonce" className="block text-xs text-slate-300 mb-1">
                Nonce concordato con il candidato (opzionale)
              </label>
              <input
                id="uc10-nonce"
                type="text"
                value={expectedNonce}
                onChange={(e) => setExpectedNonce(e.target.value)}
                placeholder="Lascia vuoto se non hai concordato un nonce specifico"
                className="input input-sm w-full bg-slate-950 border-slate-700 text-slate-100 font-mono"
              />
            </div>

            <div>
              <label htmlFor="uc10-payload" className="block text-xs text-slate-300 mb-1">
                Payload challenge (JSON completo esportato da UC-08 oppure solo oggetto payload) *
              </label>
              <textarea
                id="uc10-payload"
                rows={4}
                value={proofJsonInput}
                onChange={(e) => setProofJsonInput(e.target.value)}
                placeholder='{"payload":{"certificateId":"CERT-2026-8841","nonce":"0x...","expiration":179...},"signature":"0x..."}'
                className="textarea textarea-sm w-full bg-slate-950 border-slate-700 text-slate-100 font-mono text-xs"
                required
              />
            </div>

            <div>
              <label htmlFor="uc10-signature" className="block text-xs text-slate-300 mb-1">
                Firma EIP-712 (opzionale se già inclusa nel JSON sopra)
              </label>
              <input
                id="uc10-signature"
                type="text"
                value={proofSignatureInput}
                onChange={(e) => setProofSignatureInput(e.target.value)}
                placeholder="0x..."
                className="input input-sm w-full bg-slate-950 border-slate-700 text-slate-100 font-mono text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={isCheckingOwner}
              className="btn btn-sm bg-indigo-600 hover:bg-indigo-500 border-none text-white w-full normal-case"
            >
              {isCheckingOwner ? 'Verifica crittografica...' : 'Convalida Firma e Proprietario SBT'}
            </button>

            {ownershipError && (
              <div className="alert alert-error text-white text-xs">
                <span>{ownershipError}</span>
              </div>
            )}

            {ownershipResult && (
              <div
                className={`rounded-xl border p-4 text-xs space-y-1.5 ${
                  ownershipResult.valid
                    ? 'bg-emerald-950/50 border-emerald-700 text-emerald-200'
                    : 'bg-red-950/50 border-red-700 text-red-200'
                }`}
              >
                <div className="font-bold text-sm">
                  {ownershipResult.valid
                    ? '✓ Titolarità confermata: il candidato è l’effettivo proprietario dell’SBT'
                    : '✕ Verifica titolarità fallita'}
                </div>
                {ownershipResult.reason && <p>{ownershipResult.reason}</p>}
                {ownershipResult.signerAddress && (
                  <div className="font-mono text-[11px] break-all">
                    Firmatario estratto: {ownershipResult.signerAddress}
                  </div>
                )}
                {ownershipResult.sbtOwnerAddress && (
                  <div className="font-mono text-[11px] break-all">
                    Titolare on-chain SBT: {ownershipResult.sbtOwnerAddress}
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/verifica" element={<VerificaPage />} />
          <Route path="/accesso" element={<AccessPage />} />
          <Route path="/auth/callback" element={<AccessPage />} />

          <Route
            path="/studente"
            element={
              <ProtectedRoute allowedRole="TITOLARE">
                <UtenteProfilePage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/studente/profilo"
            element={
              <ProtectedRoute allowedRole="TITOLARE">
                <ProfiloUtente />
              </ProtectedRoute>
            }
          />

          <Route
            path="/universita"
            element={
              <ProtectedRoute allowedRole="ISSUER">
                <UniversitaProfilePage />
              </ProtectedRoute>
            }
          />

          <Route
            path="/garante"
            element={
              <ProtectedRoute allowedRole="GARANTE">
                <AdminProfilePage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}