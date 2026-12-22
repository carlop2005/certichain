import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from './AuthContext';
import qrCodeImg from './assets/esempioQRcode.svg';
import {
  cancelCertificateRevocation,
  computeFileSha256,
  confirmCertificateMinting,
  confirmCertificateRevocation,
  fetchIssuerCertificates,
  initiateCertificateRevocation,
  lookupStudentByFiscalCode,
  mintCertificateSBTOnChain,
  notifyMintTxSubmitted,
  notifyRevokeTxSubmitted,
  prepareCertificateOffChain,
  revokeCertificateOnChain,
  rollbackPreparedCertificate,
} from './certificateService';
import {
  approveAndBurnGdprByIssuer,
  approveAndReissueByIssuer,
  fetchGdprErasureRequests,
  fetchRecoveryRequests,
  rejectGdprErasureRequest,
} from './recoveryGdprService';

const REVOCATION_REASONS = [
  {
    code: 'ERRORE_MATERIALE',
    label: 'Errore materiale nei dati o nel documento',
    description: 'Dati anagrafici, votazione o allegato PDF errati in fase di emissione.',
  },
  {
    code: 'ANNULLAMENTO_CARRIERA',
    label: 'Annullamento esame o titolo di studio',
    description: 'Provvedimento accademico o disciplinare di annullamento del titolo.',
  },
  {
    code: 'FRODE_ACCADEMICA',
    label: 'Irregolarità o falsità documentale',
    description: 'Accertamento di carenza dei requisiti o documentazione non veritiera.',
  },
  {
    code: 'SOSTITUZIONE_RETTIFICA',
    label: 'Sostituzione per rettifica ufficiale',
    description: 'Revoca del certificato precedente a seguito di decreto di rettifica.',
  },
];

function getRevocationReasonLabel(code) {
  return REVOCATION_REASONS.find((r) => r.code === code)?.label || code;
}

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
        <Link to="/" className="btn btn-ghost text-xl font-bold">
          CertiChain
        </Link>
        <span className="badge badge-primary badge-outline badge-sm ml-2 hidden sm:inline-flex">
          Portale Ente Emittente
        </span>
      </div>

      <div className="navbar-end gap-3">
        {walletAddress && (
          <span className="badge badge-outline font-mono text-xs hidden sm:inline-flex">
            Ateneo: {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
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
                alt="Avatar ateneo"
                src="https://img.daisyui.com/images/profile/demo/yellingcat@192.webp"
              />
            </div>
          </div>

          <ul
            tabIndex={0}
            className="menu menu-sm dropdown-content bg-base-100 rounded-box z-[1] mt-3 w-52 p-2 shadow"
          >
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

function IssuedCertificateCard({ cert, onOpenQr, onQuickRevoke }) {
  const isRevoked = cert.stato === 'REVOKED';

  return (
    <div
      className={`card bg-base-100 border shadow-md hover:shadow-xl hover:-translate-y-1 transition-all duration-300 ${
        isRevoked ? 'border-error/40' : 'border-base-200'
      }`}
    >
      <figure className="bg-base-200/60 pt-7 pb-5 px-6 relative">
        <div className="bg-white p-3.5 rounded-2xl shadow-sm border border-base-200">
          <img
            src={qrCodeImg}
            alt={`QR Code per ${cert.titolo}`}
            className={`w-32 h-32 object-contain ${isRevoked ? 'opacity-60' : ''}`}
          />
        </div>
      </figure>

      <div className="card-body p-6 justify-between space-y-3">
        <div>
          <div className="flex items-start justify-between gap-2 mb-2">
            <span className="text-[11px] font-mono text-base-content/60">
              {cert.certificateId}
            </span>
            <span
              className={`badge badge-sm font-medium text-white shrink-0 ${
                isRevoked ? 'badge-error' : 'badge-success'
              }`}
            >
              {isRevoked ? 'Revocato' : 'Valido (SBT)'}
            </span>
          </div>

          <h2 className="card-title text-base font-bold leading-snug">{cert.titolo}</h2>

          <div className="mt-3 space-y-1.5 text-xs bg-base-200/40 p-3 rounded-xl">
            <div className="flex justify-between gap-2">
              <span className="text-base-content/60">Titolare</span>
              <span className="font-semibold text-right">
                {cert.studenteNome} ({cert.codiceFiscale})
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-base-content/60">Wallet SBT</span>
              <span className="font-mono">
                {cert.studentWallet.slice(0, 6)}...{cert.studentWallet.slice(-4)}
              </span>
            </div>
            {cert.voto && (
              <div className="flex justify-between gap-2">
                <span className="text-base-content/60">Esito / Voto</span>
                <span className="font-medium">{cert.voto}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-base-content/60">Conseguito il</span>
              <span>{new Date(cert.dataConseguimento).toLocaleDateString('it-IT')}</span>
            </div>
            {isRevoked && cert.dataRevoca && (
              <div className="flex justify-between gap-2 text-error font-medium pt-1 border-t border-error/20">
                <span>Revocato il</span>
                <span>{new Date(cert.dataRevoca).toLocaleDateString('it-IT')}</span>
              </div>
            )}
          </div>
        </div>

        <div className="card-actions pt-3 border-t border-base-200 flex-col gap-2">
          <button
            type="button"
            onClick={() => onOpenQr(cert)}
            className="btn btn-primary btn-sm w-full normal-case"
          >
            Mostra QR e Prova On-Chain
          </button>

          {!isRevoked && (
            <button
              type="button"
              onClick={() => onQuickRevoke(cert.certificateId)}
              className="btn btn-outline btn-error btn-xs w-full normal-case"
            >
              Revoca Certificato (UC-04)
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Dashboard() {
  const { token, walletAddress, isWrongNetwork, expectedChainId } = useAuth();

  // Navigazione sezioni: 'DASHBOARD' | 'INSERISCI' (UC-03) | 'RIMUOVI' (UC-04) | 'ISTANZE_UTENTI' (UC-05/UC-06)
  const [viewMode, setViewMode] = useState('DASHBOARD');
  const [certificates, setCertificates] = useState([]);
  const [selectedQrCert, setSelectedQrCert] = useState(null);

  // -------------------- STATI UC-03 (EMISSIONE SBT) --------------------
  const [codiceFiscale, setCodiceFiscale] = useState('');
  const [isSearchingStudent, setIsSearchingStudent] = useState(false);
  const [verifiedStudent, setVerifiedStudent] = useState(null);
  const [studentLookupError, setStudentLookupError] = useState('');

  const [titoloCorso, setTitoloCorso] = useState('');
  const [tipoTitolo, setTipoTitolo] = useState('Laurea Magistrale');
  const [voto, setVoto] = useState('');
  const [dataConseguimento, setDataConseguimento] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [previousCertificateId, setPreviousCertificateId] = useState('');
  const [pdfFile, setPdfFile] = useState(null);
  const [rawPdfHash, setRawPdfHash] = useState('');

  const [issuanceStage, setIssuanceStage] = useState('IDLE');
  const [issuanceFeedback, setIssuanceFeedback] = useState({ type: '', text: '' });
  const [lastMintedCert, setLastMintedCert] = useState(null);

  // -------------------- STATI UC-04 (REVOCA CERTIFICATO) ---------------
  const [revokeCertId, setRevokeCertId] = useState('');
  const [motivoRevoca, setMotivoRevoca] = useState('ERRORE_MATERIALE');
  const [dettaglioMotivazione, setDettaglioMotivazione] = useState('');
  const [confirmIrreversible, setConfirmIrreversible] = useState(false);
  const [revocationStage, setRevocationStage] = useState('IDLE');
  const [revocationFeedback, setRevocationFeedback] = useState({ type: '', text: '' });
  const [lastRevokedCert, setLastRevokedCert] = useState(null);

  // -------------------- STATI UC-05 & UC-06 (ATENEO ATTIVO) ------------
  const [recoveryRequests, setRecoveryRequests] = useState([]);
  const [gdprRequests, setGdprRequests] = useState([]);
  const [processingInstanceId, setProcessingInstanceId] = useState(null);
  const [rejectingGdprId, setRejectingGdprId] = useState(null);
  const [gdprRejectReason, setGdprRejectReason] = useState('');
  const [confirmedGdprIds, setConfirmedGdprIds] = useState({});
  const [instanceFeedback, setInstanceFeedback] = useState({ type: '', text: '' });

  const loadCertificates = async () => {
    const list = await fetchIssuerCertificates(token);
    setCertificates(list);
  };

  const loadGovernanceInstances = async () => {
    const [recList, gdprList] = await Promise.all([
      fetchRecoveryRequests(token),
      fetchGdprErasureRequests(token),
    ]);
    setRecoveryRequests(recList);
    setGdprRequests(gdprList);
  };

  useEffect(() => {
    loadCertificates();
    loadGovernanceInstances();
  }, [token]);

  // -------------------- HANDLER UC-03 ----------------------------------
  const handleLookupStudent = async () => {
    setStudentLookupError('');
    setVerifiedStudent(null);

    if (!codiceFiscale.trim()) {
      setStudentLookupError('Inserisci il Codice Fiscale dello studente.');
      return;
    }

    try {
      setIsSearchingStudent(true);
      const student = await lookupStudentByFiscalCode(codiceFiscale, token);
      setVerifiedStudent(student);
    } catch (err) {
      setStudentLookupError(err.message);
    } finally {
      setIsSearchingStudent(false);
    }
  };

  const handlePdfSelection = async (e) => {
    const file = e.target.files?.[0] || null;
    setRawPdfHash('');
    setIssuanceFeedback({ type: '', text: '' });

    if (!file) {
      setPdfFile(null);
      return;
    }

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setPdfFile(null);
      e.target.value = '';
      setIssuanceFeedback({
        type: 'error',
        text: 'Formato non valido: è consentito esclusivamente il caricamento di documenti PDF.',
      });
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setPdfFile(null);
      e.target.value = '';
      setIssuanceFeedback({
        type: 'error',
        text: 'Il file PDF supera la dimensione massima consentita (15 MB).',
      });
      return;
    }

    try {
      const sha256Hex = await computeFileSha256(file);
      setPdfFile(file);
      setRawPdfHash(sha256Hex);
    } catch (err) {
      setPdfFile(null);
      setIssuanceFeedback({
        type: 'error',
        text: err?.message || 'Impossibile calcolare l’hash SHA-256 del PDF.',
      });
    }
  };

  const handleIssueCertificate = async (e) => {
    e.preventDefault();
    setIssuanceFeedback({ type: '', text: '' });
    setLastMintedCert(null);

    if (!verifiedStudent) {
      setIssuanceFeedback({
        type: 'error',
        text: 'Verifica prima lo studente tramite Codice Fiscale per recuperarne il wallet dedicato.',
      });
      return;
    }

    if (!titoloCorso.trim() || !dataConseguimento || !pdfFile) {
      setIssuanceFeedback({
        type: 'error',
        text: 'Compila tutti i campi obbligatori (titolo, data conseguimento) e allega il PDF ufficiale.',
      });
      return;
    }

    let preparedCert = null;
    let txBroadcasted = false;
    let broadcastedTxHash = null;

    try {
      setIssuanceStage('PREPARING');
      preparedCert = await prepareCertificateOffChain(
        {
          titolo: titoloCorso,
          tipoTitolo,
          voto,
          dataConseguimento,
          codiceFiscale: verifiedStudent.codiceFiscale,
          studentWallet: verifiedStudent.walletAddress,
          studenteNome: `${verifiedStudent.nome} ${verifiedStudent.cognome}`,
          issuerWallet: walletAddress || null,
          previousCertificateId: previousCertificateId.trim() || null,
          pdfFile,
          rawPdfSha256: rawPdfHash,
        },
        token
      );

      setIssuanceStage('MINTING');
      const { txHash } = await mintCertificateSBTOnChain(preparedCert, {
        onTxSubmitted: async (submittedHash) => {
          txBroadcasted = true;
          broadcastedTxHash = submittedHash;
          await notifyMintTxSubmitted(preparedCert.certificateId, submittedHash, token);
        },
      });

      txBroadcasted = true;
      broadcastedTxHash = txHash;

      setIssuanceStage('CONFIRMING');
      const confirmedCert = await confirmCertificateMinting(preparedCert, txHash, token);

      await loadCertificates();
      setLastMintedCert(confirmedCert);
      setIssuanceFeedback({
        type: 'success',
        text: `Certificato ${confirmedCert.certificateId} emesso con successo! Soulbound Token associato al wallet ${confirmedCert.studentWallet.slice(0, 6)}...${confirmedCert.studentWallet.slice(-4)}.`,
      });

      setTitoloCorso('');
      setVoto('');
      setPreviousCertificateId('');
      setPdfFile(null);
      setRawPdfHash('');
      setVerifiedStudent(null);
      setCodiceFiscale('');
    } catch (err) {
      const alreadyOnChain = txBroadcasted || Boolean(err?.txBroadcasted);
      const effectiveHash = broadcastedTxHash || err?.txHash;

      if (preparedCert?.certificateId && !alreadyOnChain) {
        setIssuanceStage('ROLLING_BACK');
        const rb = await rollbackPreparedCertificate(
          preparedCert.certificateId,
          err.message || 'Transazione on-chain non completata',
          token
        );
        setIssuanceFeedback({
          type: 'error',
          text: rb.ok
            ? `Emissione annullata (${err.message}). Eseguito rollback atomico della pratica ${preparedCert.certificateId} (record DB, file IPFS e chiave KMS rimossi).`
            : `Emissione annullata (${err.message}). Attenzione: rollback automatico non confermato (${rb.error || 'backend non raggiungibile'}). Lo scheduler di timeout verificherà lo stato on-chain.`,
        });
      } else if (alreadyOnChain) {
        // Non esegue MAI rollback dopo l'invio on-chain: eliminare PDF/chiave renderebbe il titolo irrecuperabile
        setIssuanceFeedback({
          type: 'error',
          text: `La transazione è già stata inviata on-chain${effectiveHash ? ` (${effectiveHash})` : ''} ma la conferma finale sul backend non è riuscita (${err.message}). Nessun rollback distruttivo eseguito: attendi la riconciliazione automatica.`,
        });
      } else {
        setIssuanceFeedback({
          type: 'error',
          text: err.message || 'Errore durante l’emissione del certificato.',
        });
      }
    } finally {
      setIssuanceStage('IDLE');
    }
  };

  // -------------------- HANDLER UC-04 (REVOCA CERTIFICATO) -------------
  const openQuickRevoke = (certificateId) => {
    setRevokeCertId(certificateId);
    setMotivoRevoca('ERRORE_MATERIALE');
    setDettaglioMotivazione('');
    setConfirmIrreversible(false);
    setRevocationFeedback({ type: '', text: '' });
    setLastRevokedCert(null);
    setViewMode('RIMUOVI');
  };

  const handleOpenReplacementIssuance = (revokedCert) => {
    setPreviousCertificateId(revokedCert.certificateId);
    setCodiceFiscale(revokedCert.codiceFiscale || '');
    setTitoloCorso(revokedCert.titolo || '');
    setTipoTitolo(revokedCert.tipoTitolo || 'Laurea Magistrale');
    setVoto(revokedCert.voto || '');
    setVerifiedStudent(null);
    setIssuanceFeedback({
      type: 'success',
      text: `Stai preparando una riemissione sostitutiva collegata al certificato revocato ${revokedCert.certificateId}. Verifica il Codice Fiscale e carica il PDF corretto.`,
    });
    setViewMode('INSERISCI');
  };

  const handleRevokeCertificate = async (e) => {
    e.preventDefault();
    setRevocationFeedback({ type: '', text: '' });
    setLastRevokedCert(null);

    const targetCert = certificates.find((c) => c.certificateId === revokeCertId);
    if (!targetCert) {
      setRevocationFeedback({
        type: 'error',
        text: 'Seleziona un certificato valido da revocare.',
      });
      return;
    }

    if (targetCert.stato === 'REVOKED') {
      setRevocationFeedback({
        type: 'error',
        text: `Il certificato ${targetCert.certificateId} risulta già revocato.`,
      });
      return;
    }

    if (dettaglioMotivazione.trim().length < 10) {
      setRevocationFeedback({
        type: 'error',
        text: 'Inserisci un riferimento amministrativo o protocollo dettagliato (almeno 10 caratteri).',
      });
      return;
    }

    if (!confirmIrreversible) {
      setRevocationFeedback({
        type: 'error',
        text: 'Conferma esplicitamente che la revoca on-chain del certificato è irreversibile.',
      });
      return;
    }

    let initiated = false;
    let txBroadcasted = false;

    try {
      // Passo 1 (UC-04-a): crea pratica preliminare PENDING_REVOCATION + AuditLog prima di MetaMask
      setRevocationStage('INITIATING');
      await initiateCertificateRevocation(
        targetCert.certificateId,
        { motivoRevoca, dettaglioMotivazione },
        token
      );
      initiated = true;

      // Passo 2: firma e invio revoke(certificateId) su Smart Contract con notifica txHash immediata
      setRevocationStage('REVOKING_ONCHAIN');
      const { revocationTxHash } = await revokeCertificateOnChain(
        {
          certificateId: targetCert.certificateId,
          motivoRevoca,
          dettaglioMotivazione,
        },
        {
          onTxSubmitted: async (submittedHash) => {
            txBroadcasted = true;
            await notifyRevokeTxSubmitted(targetCert.certificateId, submittedHash, token);
          },
        }
      );
      txBroadcasted = true;

      // Passo 3: consolida pratica amministrativa e stato REVOKED su PostgreSQL
      setRevocationStage('CONFIRMING_OFFCHAIN');
      const updatedCert = await confirmCertificateRevocation(
        targetCert.certificateId,
        {
          revocationTxHash,
          motivoRevoca,
          dettaglioMotivazione,
        },
        token
      );

      await loadCertificates();
      setLastRevokedCert(updatedCert);
      setRevocationFeedback({
        type: 'success',
        text: `Certificato ${updatedCert.certificateId} (${updatedCert.studenteNome}) revocato definitivamente on-chain. La verifica pubblica (UC-09) segnalerà immediatamente lo stato REVOKED.`,
      });

      setRevokeCertId('');
      setDettaglioMotivazione('');
      setConfirmIrreversible(false);
    } catch (err) {
      const alreadyOnChain = txBroadcasted || Boolean(err?.txBroadcasted);
      if (initiated && !alreadyOnChain) {
        await cancelCertificateRevocation(
          targetCert.certificateId,
          err?.message || 'Firma rifiutata o errore pre-invio',
          token
        );
      }

      setRevocationFeedback({
        type: 'error',
        text: alreadyOnChain
          ? `Transazione di revoca già inviata on-chain ma conferma backend non riuscita (${err.message}). La pratica resta in riconciliazione automatica.`
          : err.message ||
            'Operazione di revoca annullata: pratica preliminare eliminata, il certificato mantiene lo stato VALID.',
      });
    } finally {
      setRevocationStage('IDLE');
    }
  };

  // -------------------- HANDLER UC-05 & UC-06 (ATENEO ATTIVO) ----------
  const handleIssuerReissueSbt = async (recoveryId, item, newStudentWallet) => {
    setInstanceFeedback({ type: '', text: '' });
    try {
      setProcessingInstanceId(`${recoveryId}_${item.certificateId}`);
      await approveAndReissueByIssuer(
        recoveryId,
        item.certificateId,
        newStudentWallet,
        token
      );
      await Promise.all([loadCertificates(), loadGovernanceInstances()]);
      setInstanceFeedback({
        type: 'success',
        text: `SBT ${item.certificateId} bruciato e riemesso con successo sul nuovo wallet ${newStudentWallet.slice(0, 6)}...${newStudentWallet.slice(-4)}.`,
      });
    } catch (err) {
      setInstanceFeedback({ type: 'error', text: err.message });
    } finally {
      setProcessingInstanceId(null);
    }
  };

  const handleIssuerApproveGdpr = async (gdprReq) => {
    setInstanceFeedback({ type: '', text: '' });
    try {
      setProcessingInstanceId(gdprReq.gdprRequestId);
      const certIds = gdprReq.certificates.map((c) => c.certificateId);
      const updated = await approveAndBurnGdprByIssuer(
        gdprReq.gdprRequestId,
        certIds,
        token
      );
      await Promise.all([loadCertificates(), loadGovernanceInstances()]);
      setInstanceFeedback({
        type: 'success',
        text: `Istanza ${updated.gdprRequestId} eseguita: burnForGDPR confermato on-chain, chiavi AES-256 distrutte su KMS e file rimossi da IPFS.`,
      });
    } catch (err) {
      setInstanceFeedback({ type: 'error', text: err.message });
    } finally {
      setProcessingInstanceId(null);
    }
  };

  const handleIssuerRejectGdpr = async (gdprRequestId) => {
    setInstanceFeedback({ type: '', text: '' });
    try {
      setProcessingInstanceId(gdprRequestId);
      await rejectGdprErasureRequest(gdprRequestId, gdprRejectReason, token);
      await loadGovernanceInstances();
      setRejectingGdprId(null);
      setGdprRejectReason('');
      setInstanceFeedback({
        type: 'success',
        text: `Istanza ${gdprRequestId} respinta ai sensi dell'Art. 17(3) GDPR con motivazione notificata allo studente.`,
      });
    } catch (err) {
      setInstanceFeedback({ type: 'error', text: err.message });
    } finally {
      setProcessingInstanceId(null);
    }
  };

  const validCertificates = certificates.filter((c) => c.stato === 'VALID');
  const revokedCertificates = certificates.filter((c) => c.stato === 'REVOKED');
  const selectedCertToRevoke = validCertificates.find((c) => c.certificateId === revokeCertId);

  const pendingRecoveryItemsCount = recoveryRequests.reduce(
    (acc, rec) =>
      acc +
      rec.items.filter((i) => i.issuerStatus === 'ACTIVE' && i.statoItem === 'PENDING').length,
    0
  );
  const pendingGdprCount = gdprRequests.filter(
    (g) => g.issuerStatus === 'ACTIVE' && g.stato === 'PENDING'
  ).length;
  const totalPendingInstances = pendingRecoveryItemsCount + pendingGdprCount;

  const isIssuingBusy = issuanceStage !== 'IDLE';
  const isRevokingBusy = revocationStage !== 'IDLE';

  return (
    <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
      {/* Barra di navigazione della dashboard universitaria */}
      {isWrongNetwork && (
        <div className="alert alert-warning text-xs">
          <span>
            Rete blockchain diversa da quella della piattaforma (chainId atteso: <strong className="font-mono">{expectedChainId}</strong>). Ti verrà richiesto il cambio rete su MetaMask per firmare.
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-base-300 pb-4">
        <div>
          <h1 className="text-2xl font-bold">Gestione Certificati Accademici</h1>
          <p className="text-xs text-base-content/70">
            Consultazione titoli emessi, emissione SBT (UC-03), revoca (UC-04) e istanze studenti (UC-05 / UC-06).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`btn btn-sm normal-case ${viewMode === 'DASHBOARD' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => setViewMode('DASHBOARD')}
          >
            Certificati Emessi ({certificates.length})
          </button>

          <button
            type="button"
            className={`btn btn-sm normal-case ${viewMode === 'INSERISCI' ? 'btn-primary' : 'btn-outline'}`}
            onClick={() => {
              setViewMode('INSERISCI');
              setIssuanceFeedback({ type: '', text: '' });
            }}
          >
            + Emetti Certificato (UC-03)
          </button>

          <button
            type="button"
            className={`btn btn-sm normal-case ${viewMode === 'RIMUOVI' ? 'btn-error text-white' : 'btn-outline'}`}
            onClick={() => {
              setViewMode('RIMUOVI');
              setRevocationFeedback({ type: '', text: '' });
              if (!revokeCertId && validCertificates.length > 0) {
                setRevokeCertId(validCertificates[0].certificateId);
              }
            }}
          >
            Revoca Certificato (UC-04)
            {revokedCertificates.length > 0 && (
              <span className="badge badge-xs ml-1">{revokedCertificates.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`btn btn-sm normal-case ${
              viewMode === 'ISTANZE_UTENTI' ? 'btn-accent text-white' : 'btn-outline'
            }`}
            onClick={() => {
              setViewMode('ISTANZE_UTENTI');
              setInstanceFeedback({ type: '', text: '' });
            }}
          >
            Istanze Recovery & GDPR (UC-05 / UC-06)
            {totalPendingInstances > 0 && (
              <span className="badge badge-warning badge-xs ml-1">{totalPendingInstances}</span>
            )}
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* VISTA 1: ELENCO CERTIFICATI EMESSI                                   */}
      {/* ==================================================================== */}
      {viewMode === 'DASHBOARD' && (
        <>
          {certificates.length === 0 ? (
            <div className="card bg-base-100 border border-base-200 p-8 text-center text-sm text-base-content/60">
              Nessun certificato attualmente presente nel registro dell&apos;ateneo.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {certificates.map((cert) => (
                <IssuedCertificateCard
                  key={cert.certificateId}
                  cert={cert}
                  onOpenQr={setSelectedQrCert}
                  onQuickRevoke={openQuickRevoke}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* ==================================================================== */}
      {/* VISTA 2: EMETTI CERTIFICATO SBT (UC-03)                              */}
      {/* ==================================================================== */}
      {viewMode === 'INSERISCI' && (
        <div className="max-w-2xl mx-auto space-y-6">
          <form
            onSubmit={handleIssueCertificate}
            className="card bg-[#131826] border border-slate-800 text-slate-100 p-6 sm:p-8 shadow-xl space-y-6"
          >
            <div className="border-b border-slate-800 pb-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-white">
                  Emissione Nuovo Certificato Accademico (UC-03)
                </h2>
                <span className="badge badge-info badge-sm">SBT Non Trasferibile</span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Il PDF verrà cifrato su IPFS consortile con chiave KMS e ancorato on-chain tramite firma MetaMask dell’ateneo.
              </p>
            </div>

            <div className="space-y-3 bg-[#1a2033] p-4 rounded-xl border border-slate-800">
              <span className="text-[11px] uppercase tracking-wider text-cyan-400 font-semibold block">
                1. Identificazione Studente (Titolare)
              </span>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  maxLength={16}
                  value={codiceFiscale}
                  onChange={(e) => {
                    setCodiceFiscale(e.target.value.toUpperCase());
                    setVerifiedStudent(null);
                    setStudentLookupError('');
                  }}
                  className="input input-sm flex-1 bg-[#131826] border-slate-700 focus:border-indigo-500 text-slate-100 font-mono"
                  placeholder="Codice Fiscale (es. RSSMRA99A01A662W)"
                />
                <button
                  type="button"
                  disabled={isSearchingStudent || isIssuingBusy}
                  onClick={handleLookupStudent}
                  className="btn btn-sm btn-primary normal-case"
                >
                  {isSearchingStudent ? 'Verifica...' : 'Verifica Titolare'}
                </button>
              </div>

              <p className="text-[11px] text-slate-500">
                CF di test disponibili:{' '}
                <span className="font-mono text-slate-400">RSSMRA99A01A662W</span>,{' '}
                <span className="font-mono text-slate-400">BNCGPP00B15A662K</span>
              </p>

              {studentLookupError && (
                <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg p-2.5">
                  {studentLookupError}
                </p>
              )}

              {verifiedStudent && (
                <div className="bg-emerald-950/40 border border-emerald-800/70 rounded-lg p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between text-emerald-300 font-semibold">
                    <span>
                      ✓ Titolare attivo: {verifiedStudent.nome} {verifiedStudent.cognome}
                    </span>
                    <span className="badge badge-success badge-xs text-white">Censito</span>
                  </div>
                  <div className="font-mono text-[11px] text-emerald-200 break-all">
                    Wallet Destinatario SBT: {verifiedStudent.walletAddress}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-4">
              <span className="text-[11px] uppercase tracking-wider text-indigo-400 font-semibold block">
                2. Dati del Titolo e Documento Ufficiale
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <fieldset className="fieldset sm:col-span-2">
                  <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                    Denominazione Titolo / Corso *
                  </legend>
                  <input
                    type="text"
                    value={titoloCorso}
                    onChange={(e) => setTitoloCorso(e.target.value)}
                    disabled={isIssuingBusy}
                    className="input input-sm w-full bg-[#1a2033] border-slate-700 focus:border-indigo-500 text-slate-200"
                    placeholder="Laurea Triennale in Ingegneria Informatica"
                    required
                  />
                </fieldset>

                <fieldset className="fieldset">
                  <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                    Tipologia *
                  </legend>
                  <select
                    value={tipoTitolo}
                    onChange={(e) => setTipoTitolo(e.target.value)}
                    disabled={isIssuingBusy}
                    className="select select-sm w-full bg-[#1a2033] border-slate-700 text-slate-200"
                  >
                    <option value="Laurea Triennale">Laurea Triennale</option>
                    <option value="Laurea Magistrale">Laurea Magistrale</option>
                    <option value="Master Universitario">Master Universitario</option>
                    <option value="Dottorato di Ricerca">Dottorato di Ricerca</option>
                    <option value="Certificazione Linguistica / Esame">
                      Certificazione / Esame
                    </option>
                  </select>
                </fieldset>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <fieldset className="fieldset">
                  <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                    Data Conseguimento *
                  </legend>
                  <input
                    type="date"
                    value={dataConseguimento}
                    onChange={(e) => setDataConseguimento(e.target.value)}
                    max={new Date().toISOString().slice(0, 10)}
                    disabled={isIssuingBusy}
                    className="input input-sm w-full bg-[#1a2033] border-slate-700 text-slate-200"
                    required
                  />
                </fieldset>

                <fieldset className="fieldset">
                  <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                    Votazione / Esito (opzionale)
                  </legend>
                  <input
                    type="text"
                    value={voto}
                    onChange={(e) => setVoto(e.target.value)}
                    disabled={isIssuingBusy}
                    className="input input-sm w-full bg-[#1a2033] border-slate-700 text-slate-200"
                    placeholder="es. 110/110 e Lode"
                  />
                </fieldset>
              </div>

              <fieldset className="fieldset w-full">
                <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                  Sostituisce Certificato Revocato (opzionale — collegato off-chain)
                </legend>
                <input
                  type="text"
                  value={previousCertificateId}
                  onChange={(e) => setPreviousCertificateId(e.target.value)}
                  disabled={isIssuingBusy}
                  className="input input-sm w-full bg-[#1a2033] border-slate-700 text-slate-200 font-mono"
                  placeholder="es. CERT-2026-8841 (se riemissione per errore materiale)"
                />
              </fieldset>

              <fieldset className="fieldset w-full">
                <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                  Documento PDF Ufficiale (max 15 MB) *
                </legend>
                <input
                  type="file"
                  accept="application/pdf"
                  disabled={isIssuingBusy}
                  onChange={handlePdfSelection}
                  className="file-input file-input-sm w-full bg-[#1a2033] border-slate-700 text-slate-200"
                  required
                />
                {rawPdfHash && (
                  <div className="mt-2 bg-[#1a2033]/80 border border-slate-800 rounded-lg p-2.5 text-[11px] font-mono text-slate-400 break-all">
                    <span className="text-slate-300 font-semibold">SHA-256 PDF locale: </span>
                    {rawPdfHash}
                  </div>
                )}
              </fieldset>
            </div>

            {isIssuingBusy && (
              <div className="bg-indigo-950/50 border border-indigo-700/60 rounded-xl p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-indigo-300">
                  <span className="loading loading-spinner loading-xs"></span>
                  <span>
                    {issuanceStage === 'PREPARING' &&
                      'Fase 1/3: Generazione Salt, QR embedding, cifratura AES-256 e pin su IPFS...'}
                    {issuanceStage === 'MINTING' &&
                      'Fase 2/3: Conferma la transazione mintSBT su MetaMask...'}
                    {issuanceStage === 'CONFIRMING' &&
                      'Fase 3/3: Registrazione txHash e attivazione certificato VALID...'}
                    {issuanceStage === 'ROLLING_BACK' &&
                      'Annullamento in corso: rimozione pin IPFS e chiave KMS...'}
                  </span>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={!verifiedStudent || !pdfFile || isIssuingBusy}
              className="btn w-full bg-linear-to-r from-[#6366F1] to-[#06B6D4] hover:opacity-90 disabled:opacity-40 border-none text-white font-semibold normal-case"
            >
              {isIssuingBusy ? 'Emissione in corso...' : 'Prepara Off-Chain ed Emetti SBT su Blockchain'}
            </button>
          </form>

          {issuanceFeedback.text && (
            <div
              className={`alert text-xs ${
                issuanceFeedback.type === 'error'
                  ? 'alert-error text-white'
                  : 'alert-success text-white'
              }`}
            >
              <div className="space-y-1.5 w-full">
                <p className="font-medium">{issuanceFeedback.text}</p>
                {lastMintedCert && (
                  <div className="pt-2 border-t border-white/25 font-mono text-[11px] space-y-0.5 break-all">
                    <div>Certificate ID: {lastMintedCert.certificateId}</div>
                    <div>Salted Hash: {lastMintedCert.saltedHash}</div>
                    <div>IPFS CID: {lastMintedCert.ipfsCid}</div>
                    <div>Tx Hash: {lastMintedCert.txHash}</div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* VISTA 3: REVOCA CERTIFICATO EMESSO (UC-04)                           */}
      {/* ==================================================================== */}
      {viewMode === 'RIMUOVI' && (
        <div className="max-w-3xl mx-auto space-y-8">
          <form
            onSubmit={handleRevokeCertificate}
            className="card bg-[#131826] border border-red-900/50 text-slate-100 p-6 sm:p-8 shadow-xl space-y-6"
          >
            <div className="border-b border-slate-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Revoca Certificato Emesso (UC-04)
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Aggiorna lo stato del certificato sullo Smart Contract da{' '}
                  <strong className="text-emerald-400">VALID</strong> a{' '}
                  <strong className="text-red-400">REVOKED</strong> mediante firma MetaMask dell’ente emittente.
                </p>
              </div>
              <span className="badge badge-error badge-sm text-white shrink-0">
                Operazione Irreversibile
              </span>
            </div>

            {validCertificates.length === 0 ? (
              <div className="bg-[#1a2033] border border-slate-800 rounded-xl p-5 text-center text-xs text-slate-400">
                Nessun certificato attualmente attivo (<span className="font-mono">VALID</span>) da revocare.
              </div>
            ) : (
              <>
                <div className="space-y-3">
                  <label className="block text-[11px] uppercase tracking-wider text-red-400 font-semibold">
                    1. Seleziona il Certificato Attivo da Revocare
                  </label>
                  <select
                    value={revokeCertId}
                    onChange={(e) => {
                      setRevokeCertId(e.target.value);
                      setRevocationFeedback({ type: '', text: '' });
                    }}
                    disabled={isRevokingBusy}
                    className="select select-sm w-full bg-[#1a2033] border-slate-700 text-slate-100"
                    required
                  >
                    <option value="" disabled>
                      -- Seleziona un certificato VALID --
                    </option>
                    {validCertificates.map((c) => (
                      <option key={c.certificateId} value={c.certificateId}>
                        {c.certificateId} — {c.studenteNome} ({c.codiceFiscale}) — {c.titolo}
                      </option>
                    ))}
                  </select>

                  {selectedCertToRevoke && (
                    <div className="bg-[#1a2033] border border-slate-800 rounded-xl p-4 text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Titolare:</span>
                        <span className="font-semibold text-white">
                          {selectedCertToRevoke.studenteNome} ({selectedCertToRevoke.codiceFiscale})
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Wallet Destinatario:</span>
                        <span className="font-mono text-slate-200">
                          {selectedCertToRevoke.studentWallet}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Data Emissione:</span>
                        <span className="text-slate-200">
                          {new Date(selectedCertToRevoke.dataEmissione).toLocaleString('it-IT')}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-800 font-mono text-[11px] text-slate-400 break-all">
                        Salted Hash: {selectedCertToRevoke.saltedHash}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <label className="block text-[11px] uppercase tracking-wider text-red-400 font-semibold">
                    2. Causale Ufficiale di Revoca
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {REVOCATION_REASONS.map((reason) => (
                      <label
                        key={reason.code}
                        className={`cursor-pointer border rounded-xl p-3 flex items-start gap-2.5 transition-colors ${
                          motivoRevoca === reason.code
                            ? 'border-red-500 bg-red-950/30'
                            : 'border-slate-800 bg-[#1a2033]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="motivoRevoca"
                          value={reason.code}
                          checked={motivoRevoca === reason.code}
                          onChange={(e) => setMotivoRevoca(e.target.value)}
                          disabled={isRevokingBusy}
                          className="radio radio-error radio-xs mt-1"
                        />
                        <div>
                          <span className="text-xs font-semibold text-slate-100 block">
                            {reason.label}
                          </span>
                          <span className="text-[11px] text-slate-400 leading-snug block mt-0.5">
                            {reason.description}
                          </span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                <fieldset className="fieldset w-full">
                  <legend className="fieldset-legend text-xs font-medium text-slate-300 pb-1">
                    3. Riferimento Amministrativo / Numero Protocollo *
                  </legend>
                  <textarea
                    rows={3}
                    value={dettaglioMotivazione}
                    onChange={(e) => setDettaglioMotivazione(e.target.value)}
                    disabled={isRevokingBusy}
                    placeholder="Es. Decreto Rettorale n. 412/2026 del 16/12/2026 — Annullamento seduta di laurea per errore materiale di verbalizzazione."
                    className="textarea textarea-sm w-full bg-[#1a2033] border-slate-700 text-slate-100 text-xs"
                    required
                  />
                </fieldset>

                <label className="cursor-pointer flex items-start gap-3 bg-red-950/25 border border-red-900/50 rounded-xl p-3.5">
                  <input
                    type="checkbox"
                    checked={confirmIrreversible}
                    onChange={(e) => setConfirmIrreversible(e.target.checked)}
                    disabled={isRevokingBusy}
                    className="checkbox checkbox-error checkbox-sm mt-0.5"
                  />
                  <span className="text-xs text-red-200 leading-relaxed">
                    Confermo che la revoca su blockchain è <strong>permanente e irreversibile</strong>: il documento cifrato su IPFS resta archiviato per tracciabilità, ma ogni futura verifica pubblica segnalerà il titolo come <strong>REVOCATO</strong>.
                  </span>
                </label>

                {isRevokingBusy && (
                  <div className="bg-red-950/50 border border-red-700/60 rounded-xl p-4 text-xs text-red-200 flex items-center gap-2 font-semibold">
                    <span className="loading loading-spinner loading-xs"></span>
                    <span>
                      {revocationStage === 'INITIATING' &&
                        'Fase 1/3: Creazione pratica preliminare PENDING_REVOCATION e Audit Log...'}
                      {revocationStage === 'REVOKING_ONCHAIN' &&
                        'Fase 2/3: Conferma la transazione revoke(certificateId) su MetaMask...'}
                      {revocationStage === 'CONFIRMING_OFFCHAIN' &&
                        'Fase 3/3: Registrazione stato REVOKED e txHash sul backend...'}
                    </span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!revokeCertId || !confirmIrreversible || isRevokingBusy}
                  className="btn w-full bg-red-600 hover:bg-red-500 disabled:opacity-40 border-none text-white font-semibold normal-case"
                >
                  {isRevokingBusy
                    ? 'Revoca on-chain in corso...'
                    : 'Firma con MetaMask e Revoca Definitivamente il Certificato'}
                </button>
              </>
            )}
          </form>

          {revocationFeedback.text && (
            <div
              className={`alert text-xs ${
                revocationFeedback.type === 'error'
                  ? 'alert-error text-white'
                  : 'alert-success text-white'
              }`}
            >
              <div className="space-y-1.5 w-full">
                <p className="font-medium">{revocationFeedback.text}</p>
                {lastRevokedCert && (
                  <div className="pt-2 border-t border-white/25 font-mono text-[11px] space-y-1.5 break-all">
                    <div>Certificate ID: {lastRevokedCert.certificateId}</div>
                    <div>Causale: {getRevocationReasonLabel(lastRevokedCert.motivoRevoca)}</div>
                    <div>Revocation Tx Hash: {lastRevokedCert.revocationTxHash}</div>
                    {lastRevokedCert.motivoRevoca === 'ERRORE_MATERIALE' && (
                      <div className="pt-1 font-sans">
                        <button
                          type="button"
                          onClick={() => handleOpenReplacementIssuance(lastRevokedCert)}
                          className="btn btn-xs btn-neutral text-white normal-case"
                        >
                          Emetti certificato sostitutivo (UC-03) →
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {revokedCertificates.length > 0 && (
            <div className="card bg-base-100 border border-base-200 shadow-sm p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-base">Storico Certificati Revocati</h3>
                <span className="badge badge-error badge-outline badge-sm">
                  {revokedCertificates.length} revocati
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="table table-xs">
                  <thead>
                    <tr>
                      <th>ID Certificato</th>
                      <th>Titolare</th>
                      <th>Causale Revoca</th>
                      <th>Data Revoca</th>
                      <th>Tx Hash Revoca</th>
                    </tr>
                  </thead>
                  <tbody>
                    {revokedCertificates.map((c) => (
                      <tr key={c.certificateId}>
                        <td className="font-mono font-semibold">{c.certificateId}</td>
                        <td>
                          <div>{c.studenteNome}</div>
                          <div className="font-mono text-[10px] text-base-content/60">
                            {c.codiceFiscale}
                          </div>
                        </td>
                        <td>
                          <div className="font-medium">
                            {getRevocationReasonLabel(c.motivoRevoca)}
                          </div>
                          {c.dettaglioMotivazione && (
                            <div className="text-[11px] text-base-content/60 max-w-xs truncate">
                              {c.dettaglioMotivazione}
                            </div>
                          )}
                        </td>
                        <td>
                          {c.dataRevoca
                            ? new Date(c.dataRevoca).toLocaleString('it-IT')
                            : '—'}
                        </td>
                        <td className="font-mono">
                          {c.revocationTxHash
                            ? `${c.revocationTxHash.slice(0, 10)}...`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* VISTA 4: ISTANZE RECOVERY WALLET (UC-05) & DIRITTO OBLIO (UC-06)     */}
      {/* ==================================================================== */}
      {viewMode === 'ISTANZE_UTENTI' && (
        <div className="space-y-8">
          {instanceFeedback.text && (
            <div
              className={`alert text-xs ${
                instanceFeedback.type === 'error'
                  ? 'alert-error text-white'
                  : 'alert-success text-white'
              }`}
            >
              <span>{instanceFeedback.text}</span>
            </div>
          )}

          {/* SEZIONE A: RICHIESTE RECOVERY WALLET (UC-05 - Ateneo ATTIVO) */}
          <div className="card bg-base-100 border border-base-200 shadow-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                Richieste Recovery Wallet Studente (UC-05)
              </h2>
              <p className="text-xs text-base-content/70">
                Verifica SPID/CIE già validata dal backend. Firma con MetaMask dell&apos;ateneo{' '}
                <code className="font-mono">burnAndReissueSBT(certId, newStudentWallet)</code>.
              </p>
            </div>

            {recoveryRequests.filter((rec) =>
              rec.items.some((i) => i.issuerStatus === 'ACTIVE')
            ).length === 0 ? (
              <p className="text-xs text-base-content/60 bg-base-200/40 p-4 rounded-xl">
                Nessuna richiesta di recovery wallet in carico all&apos;ateneo.
              </p>
            ) : (
              <div className="space-y-4">
                {recoveryRequests
                  .filter((rec) => rec.items.some((i) => i.issuerStatus === 'ACTIVE'))
                  .map((rec) => (
                    <div
                      key={rec.recoveryId}
                      className="border border-base-300 rounded-xl p-4 space-y-3 bg-base-200/20"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-sm">{rec.recoveryId}</span>
                          <span className="text-xs text-base-content/70 ml-2">
                            {rec.studenteNome} ({rec.codiceFiscale})
                          </span>
                        </div>
                        <span
                          className={`badge badge-sm text-white ${
                            rec.stato === 'COMPLETED' ? 'badge-success' : 'badge-warning'
                          }`}
                        >
                          {rec.stato}
                        </span>
                      </div>

                      <div className="text-xs font-mono bg-base-200/60 p-2.5 rounded-lg break-all">
                        Nuovo Wallet Destinatario: <strong>{rec.newWalletAddress}</strong>
                      </div>

                      <div className="space-y-2">
                        {rec.items
                          .filter((item) => item.issuerStatus === 'ACTIVE')
                          .map((item) => {
                            const busyKey = `${rec.recoveryId}_${item.certificateId}`;
                            return (
                              <div
                                key={item.certificateId}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-base-100 border border-base-200 p-3 rounded-lg text-xs"
                              >
                                <div>
                                  <div className="font-semibold">
                                    {item.certificateId} — {item.titolo}
                                  </div>
                                  <div className="text-base-content/60">
                                    Emittente: {item.issuerName}
                                  </div>
                                </div>

                                {item.statoItem === 'REISSUED' ? (
                                  <span className="badge badge-success badge-sm text-white">
                                    ✓ Riemesso On-Chain
                                  </span>
                                ) : item.statoItem === 'BURNED_GDPR' ? (
                                  <span className="badge badge-error badge-sm text-white">
                                    Bruciato (Oblio GDPR)
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={processingInstanceId === busyKey}
                                    onClick={() =>
                                      handleIssuerReissueSbt(
                                        rec.recoveryId,
                                        item,
                                        rec.newWalletAddress
                                      )
                                    }
                                    className="btn btn-primary btn-xs normal-case"
                                  >
                                    {processingInstanceId === busyKey
                                      ? 'Firma MetaMask...'
                                      : 'Approva e Firma burnAndReissueSBT'}
                                  </button>
                                )}
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* SEZIONE B: ISTANZE DIRITTO ALL'OBLIO GDPR (UC-06 - Ateneo ATTIVO) */}
          <div className="card bg-base-100 border border-error/25 shadow-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                Istanze Diritto all&apos;Oblio — Crypto-Shredding GDPR (UC-06)
              </h2>
              <p className="text-xs text-base-content/70">
                Valuta la sussistenza di eventuali obblighi di conservazione (Art. 17(3) GDPR) oppure approva con{' '}
                <code className="font-mono">burnForGDPR</code> e distruzione irreversibile off-chain.
              </p>
            </div>

            {gdprRequests.filter((g) => g.issuerStatus === 'ACTIVE').length === 0 ? (
              <p className="text-xs text-base-content/60 bg-base-200/40 p-4 rounded-xl">
                Nessuna istanza GDPR in carico all&apos;ateneo.
              </p>
            ) : (
              <div className="space-y-4">
                {gdprRequests
                  .filter((g) => g.issuerStatus === 'ACTIVE')
                  .map((req) => (
                    <div
                      key={req.gdprRequestId}
                      className="border border-base-300 rounded-xl p-4 space-y-3 bg-base-200/20 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold text-sm">{req.gdprRequestId}</span>
                          <span className="ml-2 text-base-content/70">
                            {req.studenteNome} ({req.codiceFiscale})
                          </span>
                        </div>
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

                      <div>
                        <strong>Ambito:</strong>{' '}
                        {req.scopeType === 'ALL_AND_ACCOUNT'
                          ? 'Cancellazione totale account + tutti i certificati'
                          : 'Cancellazione selettiva certificati'}{' '}
                        ({req.certificates.map((c) => c.certificateId).join(', ')})
                      </div>

                      {req.stato === 'PENDING' && (
                        <div className="space-y-3 pt-2 border-t border-base-300">
                          <label className="cursor-pointer flex items-start gap-2 bg-error/10 border border-error/25 rounded-lg p-2.5 text-[11px]">
                            <input
                              type="checkbox"
                              checked={Boolean(confirmedGdprIds[req.gdprRequestId])}
                              onChange={(e) =>
                                setConfirmedGdprIds((prev) => ({
                                  ...prev,
                                  [req.gdprRequestId]: e.target.checked,
                                }))
                              }
                              className="checkbox checkbox-error checkbox-xs mt-0.5"
                            />
                            <span>
                              Ho verificato l&apos;assenza di obblighi di conservazione e confermo che <code className="font-mono">burnForGDPR</code> e il Crypto-Shredding sono irreversibili.
                            </span>
                          </label>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={
                                !confirmedGdprIds[req.gdprRequestId] ||
                                processingInstanceId === req.gdprRequestId
                              }
                              onClick={() => handleIssuerApproveGdpr(req)}
                              className="btn btn-error btn-xs text-white normal-case"
                            >
                              {processingInstanceId === req.gdprRequestId
                                ? 'Esecuzione Crypto-Shredding...'
                                : 'Approva, Firma burnForGDPR ed Esegui Crypto-Shredding'}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setRejectingGdprId(
                                  rejectingGdprId === req.gdprRequestId
                                    ? null
                                    : req.gdprRequestId
                                );
                                setGdprRejectReason('');
                              }}
                              className="btn btn-outline btn-xs normal-case"
                            >
                              Rifiuta (Eccezione Art. 17(3) GDPR)
                            </button>
                          </div>

                          {rejectingGdprId === req.gdprRequestId && (
                            <div className="bg-base-100 border border-base-300 rounded-lg p-3 space-y-2">
                              <textarea
                                rows={2}
                                value={gdprRejectReason}
                                onChange={(e) => setGdprRejectReason(e.target.value)}
                                placeholder="Motivazione giuridica ex Art. 17(3)(b) GDPR (es. obbligo legale di conservazione del registro laureati)..."
                                className="textarea textarea-bordered textarea-xs w-full"
                              />
                              <button
                                type="button"
                                disabled={processingInstanceId === req.gdprRequestId}
                                onClick={() => handleIssuerRejectGdpr(req.gdprRequestId)}
                                className="btn btn-neutral btn-xs normal-case"
                              >
                                Conferma Rifiuto Motivato
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {req.stato === 'REJECTED' && req.motivazioneRifiuto && (
                        <div className="text-error bg-error/10 p-2.5 rounded-lg">
                          <strong>Respinta:</strong> {req.motivazioneRifiuto}
                        </div>
                      )}

                      {req.stato === 'EXECUTED' && req.shreddingLog && (
                        <div className="text-success bg-success/10 p-2.5 rounded-lg font-mono text-[11px]">
                          ✓ Crypto-Shredding completato — Burn Tx: {req.burnTxHash?.slice(0, 16)}... | KMS Keys distrutte: {req.shreddingLog.kmsAesKeysDestroyed} | IPFS unpinned: {req.shreddingLog.ipfsCidsUnpinned.length}
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODALE DETTAGLIO QR CODE E PROVA CRITTOGRAFICA                       */}
      {/* ==================================================================== */}
      {selectedQrCert && (
        <div className="modal modal-open">
          <div className="modal-box max-w-md space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-base-content/60">
                    {selectedQrCert.certificateId}
                  </span>
                  <span
                    className={`badge badge-xs text-white ${
                      selectedQrCert.stato === 'REVOKED' ? 'badge-error' : 'badge-success'
                    }`}
                  >
                    {selectedQrCert.stato}
                  </span>
                </div>
                <h3 className="font-bold text-lg mt-0.5">{selectedQrCert.titolo}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQrCert(null)}
                className="btn btn-sm btn-circle btn-ghost"
              >
                ✕
              </button>
            </div>

            <div className="bg-base-200/70 p-6 rounded-2xl flex flex-col items-center gap-3">
              <div className="bg-white p-4 rounded-xl shadow-sm">
                <img src={qrCodeImg} alt="QR Code Verifica" className="w-48 h-48 object-contain" />
              </div>
              <span className="text-xs text-base-content/70 text-center">
                Inquadra il QR Code nella pagina <strong>/verifica</strong> per controllare hash e stato on-chain.
              </span>
            </div>

            <div className="bg-base-200/50 p-3.5 rounded-xl font-mono text-[11px] space-y-1.5 break-all">
              <div>
                <strong>Titolare:</strong> {selectedQrCert.studenteNome} ({selectedQrCert.studentWallet})
              </div>
              <div>
                <strong>Salted Hash:</strong> {selectedQrCert.saltedHash}
              </div>
              <div>
                <strong>IPFS CID:</strong> {selectedQrCert.ipfsCid}
              </div>
              {selectedQrCert.txHash && (
                <div>
                  <strong>Tx Hash Emissione:</strong> {selectedQrCert.txHash}
                </div>
              )}
              {selectedQrCert.stato === 'REVOKED' && (
                <div className="pt-2 border-t border-error/30 text-error space-y-1">
                  <div>
                    <strong>Stato:</strong> REVOCATO ({getRevocationReasonLabel(selectedQrCert.motivoRevoca)})
                  </div>
                  {selectedQrCert.dettaglioMotivazione && (
                    <div>
                      <strong>Riferimento:</strong> {selectedQrCert.dettaglioMotivazione}
                    </div>
                  )}
                  {selectedQrCert.revocationTxHash && (
                    <div>
                      <strong>Tx Hash Revoca:</strong> {selectedQrCert.revocationTxHash}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="modal-action">
              <button
                type="button"
                onClick={() => setSelectedQrCert(null)}
                className="btn btn-primary btn-sm w-full"
              >
                Chiudi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function UniversitaProfilePage() {
  return (
    <div className="min-h-screen bg-base-200/40">
      <Navbar />
      <Dashboard />
    </div>
  );
}

export default UniversitaProfilePage;