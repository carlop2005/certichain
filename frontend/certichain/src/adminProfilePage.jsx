import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getAddress } from 'ethers';
import { useAuth } from './AuthContext';
import {
  MULTISIG_CONTRACT_ADDRESS,
  isMetaMaskAvailable,
  signEIP712Payload,
} from './web3Service';
import {
  CONSORTIUM_CONFIG,
  fetchAccreditationProposals,
  retryAccreditationExecution,
  submitGuarantorVote,
} from './accreditationService';
import {
  buildDefaultRevocationDeadlineUnix,
  fetchActiveIssuers,
  fetchRevocationProposals,
  retryRevocationExecution,
  submitRevocationProposal,
  submitRevocationVote,
} from './revocationService';
import {
  fetchGdprErasureRequests,
  fetchRecoveryRequests,
  rejectGdprErasureRequest,
  submitGdprMultiSigVote,
  submitRecoveryMultiSigVote,
} from './recoveryGdprService';

function getLocalDatetimeInputNow() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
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
        <span className="badge badge-neutral badge-sm ml-2 hidden sm:inline-flex">
          Consorzio Governance
        </span>
      </div>

      <div className="navbar-end gap-3">
        {walletAddress && (
          <span className="badge badge-outline font-mono text-xs hidden sm:inline-flex">
            Garante: {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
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

/* -------------------------------------------------------------------------- */
/* CARD PROPOSTA ACCREDITAMENTO (UC-01)                                       */
/* -------------------------------------------------------------------------- */
function PropostaAccreditationCard({
  proposta,
  currentWallet,
  onSignVote,
  onRetryExecution,
  isSigning,
}) {
  const approvals = proposta.firme.filter((f) => f.votoFavorevole).length;
  const rejections = proposta.firme.filter((f) => !f.votoFavorevole).length;
  const maxRejections = proposta.totaleGaranti - proposta.sogliaQuorum + 1;

  const myVote = currentWallet
    ? proposta.firme.find(
        (f) => f.walletGarante.toLowerCase() === currentWallet.toLowerCase()
      )
    : null;

  const badgeClass =
    proposta.stato === 'APPROVED' || proposta.stato === 'EXECUTED'
      ? 'badge-success text-white'
      : proposta.stato === 'REJECTED'
        ? 'badge-error text-white'
        : 'badge-warning';

  const badgeText =
    proposta.stato === 'APPROVED'
      ? 'Quorum Raggiunto (APPROVED)'
      : proposta.stato === 'EXECUTED'
        ? 'Accreditato On-Chain (ISSUER)'
        : proposta.stato === 'REJECTED'
          ? 'Respinta (REJECTED)'
          : 'In Valutazione (PENDING)';

  return (
    <div className="card bg-base-100 border border-base-200 shadow-md hover:shadow-xl transition-all duration-300">
      <div className="bg-base-200/60 pt-5 pb-4 px-6 flex items-center justify-between border-b border-base-200/80">
        <div>
          <span className="text-[11px] font-mono text-base-content/60 block">
            {proposta.propostaId} • ACCREDITAMENTO
          </span>
          <span className={`badge badge-sm font-medium mt-1 ${badgeClass}`}>
            {badgeText}
          </span>
        </div>

        <div className="bg-white px-3.5 py-2 rounded-2xl shadow-sm border border-base-200 text-center min-w-[92px]">
          <span className="block text-xl font-extrabold text-primary leading-none">
            {approvals} / {proposta.sogliaQuorum}
          </span>
          <span className="text-[10px] font-semibold text-base-content/60 uppercase">
            Quorum (su {proposta.totaleGaranti})
          </span>
        </div>
      </div>

      <div className="card-body p-6 justify-between space-y-4">
        <div>
          <h2 className="card-title text-lg font-bold mb-1">
            {proposta.denominazioneUfficiale}
          </h2>
          <p className="text-xs font-mono text-base-content/60 mb-4">
            Codice Ateneo: {proposta.codiceAteneo}
          </p>

          <div className="space-y-2 text-sm bg-base-200/40 p-3.5 rounded-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">Wallet Istituzionale</span>
              <span className="font-mono text-xs font-semibold">
                {proposta.walletAteneo.slice(0, 8)}...{proposta.walletAteneo.slice(-6)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">PEC Verificata</span>
              <span className="font-medium text-xs truncate max-w-[190px]">
                {proposta.contattoIstituzionale}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">Apertura / Scadenza</span>
              <span className="text-xs font-medium">
                {new Date(proposta.dataCreazione).toLocaleDateString('it-IT')} →{' '}
                {new Date(proposta.dataScadenza).toLocaleDateString('it-IT')}
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-success font-medium">Favorevoli: {approvals}</span>
              <span className="text-error font-medium">
                Contrari: {rejections} (rigetto a {maxRejections})
              </span>
            </div>
            <progress
              className="progress progress-primary w-full"
              value={approvals}
              max={proposta.sogliaQuorum}
            />
          </div>
        </div>

        <div className="pt-3 border-t border-base-200 space-y-2">
          {myVote && (
            <div
              className={`text-xs font-medium p-2.5 rounded-xl text-center ${
                myVote.votoFavorevole
                  ? 'bg-success/15 text-success'
                  : 'bg-error/15 text-error'
              }`}
            >
              ✓ Hai già firmato ({myVote.votoFavorevole ? 'APPROVE' : 'REJECT'} EIP-712)
            </div>
          )}

          {!myVote && proposta.stato === 'PENDING' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onSignVote(proposta, true)}
                className="btn btn-primary btn-sm normal-case"
              >
                {isSigning ? 'Firma...' : 'Approva (EIP-712)'}
              </button>
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onSignVote(proposta, false)}
                className="btn btn-outline btn-error btn-sm normal-case"
              >
                {isSigning ? 'Firma...' : 'Respingi (EIP-712)'}
              </button>
            </div>
          )}

          {proposta.stato === 'APPROVED' && (
            <div className="space-y-2 text-center">
              <p className="text-[11px] text-warning-content bg-warning/20 rounded-lg p-2">
                {proposta.relayerError
                  ? `Transazione relayer fallita: ${proposta.relayerError}`
                  : 'Quorum raggiunto: in attesa di esecuzione Multi-Sig on-chain (grantRole ISSUER_ROLE).'}
              </p>
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onRetryExecution(proposta)}
                className="btn btn-warning btn-xs w-full normal-case"
              >
                {isSigning ? 'Esecuzione...' : 'Riprova esecuzione on-chain (Relayer)'}
              </button>
            </div>
          )}

          {proposta.stato === 'EXECUTED' && (
            <div className="text-xs text-center text-success font-medium py-1">
              ✓ Ateneo accreditato on-chain (ISSUER_ROLE attivo).
            </div>
          )}

          {proposta.stato === 'REJECTED' && (
            <div className="text-xs text-center text-base-content/60 py-1">
              {proposta.motivoChiusura || 'Istruttoria chiusa: l’ateneo non è stato accreditato.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* CARD PROPOSTA REVOCA ENTE (UC-02)                                          */
/* -------------------------------------------------------------------------- */
function PropostaRevocationCard({
  proposta,
  currentWallet,
  onSignVote,
  onRetryExecution,
  isSigning,
}) {
  const approvals = proposta.firme.filter((f) => f.votoFavorevole).length;
  const rejections = proposta.firme.filter((f) => !f.votoFavorevole).length;
  const maxRejections = proposta.totaleGaranti - proposta.sogliaQuorum + 1;

  const myVote = currentWallet
    ? proposta.firme.find(
        (f) => f.walletGarante.toLowerCase() === currentWallet.toLowerCase()
      )
    : null;

  const isKeyCompromise = proposta.causaRevoca === 'COMPROMISSIONE_CHIAVI';

  const badgeClass =
    proposta.stato === 'EXECUTED'
      ? 'badge-error text-white'
      : proposta.stato === 'APPROVED'
        ? 'badge-warning'
        : proposta.stato === 'REJECTED'
          ? 'badge-ghost'
          : 'badge-warning';

  const badgeText =
    proposta.stato === 'EXECUTED'
      ? 'Revoca Eseguita (REVOKED)'
      : proposta.stato === 'APPROVED'
        ? 'Quorum Raggiunto (APPROVED)'
        : proposta.stato === 'REJECTED'
          ? 'Revoca Respinta (REJECTED)'
          : 'Revoca in Valutazione (PENDING)';

  return (
    <div className="card bg-base-100 border border-error/25 shadow-md hover:shadow-xl transition-all duration-300">
      <div className="bg-error/10 pt-5 pb-4 px-6 flex items-center justify-between border-b border-error/20">
        <div>
          <span className="text-[11px] font-mono text-base-content/70 block">
            {proposta.propostaId} • REVOCA ENTE
          </span>
          <span className={`badge badge-sm font-medium mt-1 ${badgeClass}`}>
            {badgeText}
          </span>
        </div>

        <div className="bg-white px-3.5 py-2 rounded-2xl shadow-sm border border-base-200 text-center min-w-[92px]">
          <span className="block text-xl font-extrabold text-error leading-none">
            {approvals} / {proposta.sogliaQuorum}
          </span>
          <span className="text-[10px] font-semibold text-base-content/60 uppercase">
            Quorum (su {proposta.totaleGaranti})
          </span>
        </div>
      </div>

      <div className="card-body p-6 justify-between space-y-4">
        <div>
          <div className="flex items-start justify-between gap-2 mb-1">
            <h2 className="card-title text-lg font-bold">
              {proposta.denominazioneUfficiale}
            </h2>
          </div>
          <p className="text-xs font-mono text-base-content/60 mb-3">
            Codice Ateneo: {proposta.codiceAteneo}
          </p>

          <div className="mb-3">
            {isKeyCompromise ? (
              <span className="badge badge-error badge-outline text-xs font-semibold">
                Compromissione Chiavi Crittografiche
              </span>
            ) : (
              <span className="badge badge-warning badge-outline text-xs font-semibold">
                Perdita Requisiti Istituzionali
              </span>
            )}
          </div>

          <div className="space-y-2 text-sm bg-base-200/40 p-3.5 rounded-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">Wallet Target</span>
              <span className="font-mono text-xs font-semibold">
                {proposta.walletAteneo.slice(0, 8)}...{proposta.walletAteneo.slice(-6)}
              </span>
            </div>

            {isKeyCompromise && proposta.dataCompromissione && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-error text-xs font-semibold">Data Compromissione</span>
                <span className="font-mono text-xs text-error font-bold">
                  {new Date(proposta.dataCompromissione).toLocaleString('it-IT')}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">Promotore</span>
              <span className="font-mono text-xs">
                {proposta.promotoreWallet.slice(0, 6)}...{proposta.promotoreWallet.slice(-4)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-base-content/60 text-xs">Scadenza Proposta</span>
              <span className="text-xs font-medium">
                {new Date(proposta.dataScadenza).toLocaleDateString('it-IT')}
              </span>
            </div>
          </div>

          <div className="mt-3 p-3 rounded-xl bg-base-200/50 border border-base-300/60">
            <span className="text-[10px] uppercase tracking-wider font-semibold text-base-content/60 block mb-1">
              Motivazione istruttoria
            </span>
            <p className="text-xs text-base-content/85 leading-relaxed">
              {proposta.motivazione}
            </p>
          </div>

          <div className="mt-4 space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-error font-medium">Favorevoli revoca: {approvals}</span>
              <span className="text-base-content/70 font-medium">
                Contrari: {rejections} (rigetto a {maxRejections})
              </span>
            </div>
            <progress
              className="progress progress-error w-full"
              value={approvals}
              max={proposta.sogliaQuorum}
            />
          </div>
        </div>

        <div className="pt-3 border-t border-base-200 space-y-2">
          {myVote && (
            <div
              className={`text-xs font-medium p-2.5 rounded-xl text-center ${
                myVote.votoFavorevole
                  ? 'bg-error/15 text-error'
                  : 'bg-base-200 text-base-content/80'
              }`}
            >
              ✓ {myVote.isPromotore ? 'Promotore (1ª firma EIP-712)' : 'Hai già firmato'} —{' '}
              {myVote.votoFavorevole ? 'APPROVE REVOCA' : 'REJECT'}
            </div>
          )}

          {!myVote && proposta.stato === 'PENDING' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onSignVote(proposta, true)}
                className="btn btn-error btn-sm text-white normal-case"
              >
                {isSigning ? 'Firma...' : 'Approva Revoca (EIP-712)'}
              </button>
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onSignVote(proposta, false)}
                className="btn btn-outline btn-sm normal-case"
              >
                {isSigning ? 'Firma...' : 'Respingi (EIP-712)'}
              </button>
            </div>
          )}

          {proposta.stato === 'APPROVED' && (
            <div className="space-y-2 text-center">
              <p className="text-[11px] text-warning-content bg-warning/20 rounded-lg p-2">
                {proposta.relayerError
                  ? `Transazione relayer fallita: ${proposta.relayerError}`
                  : 'Quorum raggiunto: in attesa di esecuzione Multi-Sig on-chain (revokeRole ISSUER_ROLE).'}
              </p>
              <button
                type="button"
                disabled={isSigning}
                onClick={() => onRetryExecution(proposta)}
                className="btn btn-warning btn-xs w-full normal-case"
              >
                {isSigning ? 'Esecuzione...' : 'Riprova esecuzione on-chain (Relayer)'}
              </button>
            </div>
          )}

          {proposta.stato === 'EXECUTED' && (
            <div className="text-xs text-center text-error font-medium py-1">
              Ente revocato on-chain (revokeRole ISSUER_ROLE). Emessi pregressi restano verificabili.
            </div>
          )}

          {proposta.stato === 'REJECTED' && (
            <div className="text-xs text-center text-base-content/60 py-1">
              {proposta.motivoChiusura || 'Proposta respinta: l’ateneo conserva il ruolo attivo ISSUER.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* DASHBOARD PRINCIPALE GARANTE (UC-01 + UC-02 + UC-05 + UC-06)               */
/* -------------------------------------------------------------------------- */
function Dashboard() {
  const { walletAddress, token, isWrongNetwork, expectedChainId } = useAuth();

  // Tab principale: 'ACCREDITAMENTI' (UC-01) | 'REVOCHE' (UC-02) | 'UTENTI_REVOKED' (UC-05/UC-06)
  const [activeSection, setActiveSection] = useState('ACCREDITAMENTI');

  // Stati UC-01
  const [proposteAccreditamento, setProposteAccreditamento] = useState([]);
  const [filterStatoUC01, setFilterStatoUC01] = useState('ALL');

  // Stati UC-02
  const [entiEmittenti, setEntiEmittenti] = useState([]);
  const [proposteRevoca, setProposteRevoca] = useState([]);
  const [filterStatoUC02, setFilterStatoUC02] = useState('ALL');

  // Form apertura nuova proposta di revoca (UC-02)
  const [showRevokeForm, setShowRevokeForm] = useState(false);
  const [selectedIssuerWallet, setSelectedIssuerWallet] = useState('');
  const [causaRevoca, setCausaRevoca] = useState('PERDITA_REQUISITI');
  const [dataCompromissione, setDataCompromissione] = useState('');
  const [motivazioneRevoca, setMotivazioneRevoca] = useState('');
  const [isOpeningRevocation, setIsOpeningRevocation] = useState(false);

  // Stati UC-05 & UC-06 (Guardia Ateneo REVOKED)
  const [recoveryRequests, setRecoveryRequests] = useState([]);
  const [gdprRequests, setGdprRequests] = useState([]);
  const [rejectingGdprId, setRejectingGdprId] = useState(null);
  const [gdprRejectReason, setGdprRejectReason] = useState('');

  // Stati trasversali
  const [signingId, setSigningId] = useState(null);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const loadAllData = async () => {
    const [accList, revList, issuersList, recList, gdprList] = await Promise.all([
      fetchAccreditationProposals(token),
      fetchRevocationProposals(token),
      fetchActiveIssuers(token),
      fetchRecoveryRequests(token),
      fetchGdprErasureRequests(token),
    ]);
    setProposteAccreditamento(accList);
    setProposteRevoca(revList);
    setEntiEmittenti(issuersList);
    setRecoveryRequests(recList);
    setGdprRequests(gdprList);
  };

  useEffect(() => {
    loadAllData();
  }, [token]);

  // Firma EIP-712 generica con controllo rete obbligatorio (enforceNetwork: true)
  const signGovernanceTypedData = async ({ types, value, fallbackTag }) => {
    if (isMetaMaskAvailable()) {
      const { address, signature } = await signEIP712Payload({
        domainName: 'CertiChainGovernance',
        verifyingContract: MULTISIG_CONTRACT_ADDRESS,
        types,
        value,
        enforceNetwork: true,
      });
      return { signerAddress: address, signature };
    }

    return {
      signerAddress: walletAddress || '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
      signature: `0xsimulated_eip712_${fallbackTag}_${Date.now()}`,
    };
  };

  const handleRetryAccreditation = async (proposta) => {
    setFeedback({ type: '', text: '' });
    try {
      setSigningId(proposta.propostaId);
      const updated = await retryAccreditationExecution(proposta.propostaId, token);
      await loadAllData();
      setFeedback({
        type: 'success',
        text: `Proposta ${updated.propostaId} eseguita on-chain: ${updated.denominazioneUfficiale} ora possiede ISSUER_ROLE.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Errore riesecuzione on-chain.' });
    } finally {
      setSigningId(null);
    }
  };

  const handleRetryRevocation = async (proposta) => {
    setFeedback({ type: '', text: '' });
    try {
      setSigningId(proposta.propostaId);
      const updated = await retryRevocationExecution(proposta.propostaId, token);
      await loadAllData();
      setFeedback({
        type: 'success',
        text: `Revoca ${updated.propostaId} eseguita on-chain: ${updated.denominazioneUfficiale} è ora in stato REVOKED.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Errore riesecuzione revoca on-chain.' });
    } finally {
      setSigningId(null);
    }
  };

  /* -------------------- HANDLER VOTO UC-01 (ACCREDITAMENTO) -------------------- */
  const handleSignAccreditationVote = async (proposta, votoFavorevole) => {
    setFeedback({ type: '', text: '' });

    try {
      setSigningId(proposta.propostaId);
      const scadenzaUnix = Math.floor(new Date(proposta.dataScadenza).getTime() / 1000);
      const checksummedWalletAteneo = getAddress(proposta.walletAteneo.toLowerCase());

      const { signerAddress, signature } = await signGovernanceTypedData({
        types: {
          PropostaAccreditation: [
            { name: 'propostaId', type: 'string' },
            { name: 'tipoAzione', type: 'string' },
            { name: 'walletAteneo', type: 'address' },
            { name: 'denominazioneUfficiale', type: 'string' },
            { name: 'votoFavorevole', type: 'bool' },
            { name: 'scadenza', type: 'uint256' },
          ],
        },
        value: {
          propostaId: proposta.propostaId,
          tipoAzione: 'ACCREDITAMENTO',
          walletAteneo: checksummedWalletAteneo,
          denominazioneUfficiale: proposta.denominazioneUfficiale,
          votoFavorevole,
          scadenza: scadenzaUnix,
        },
        fallbackTag: `${proposta.propostaId}_${votoFavorevole ? 'APPROVE' : 'REJECT'}`,
      });

      const updatedProposal = await submitGuarantorVote(
        proposta.propostaId,
        {
          walletGarante: signerAddress,
          votoFavorevole,
          firmaEIP712: signature,
          scadenza: scadenzaUnix,
        },
        token
      );

      await loadAllData();

      setFeedback({
        type: 'success',
        text:
          updatedProposal.stato === 'APPROVED'
            ? `Quorum (${updatedProposal.sogliaQuorum}/${updatedProposal.totaleGaranti}) raggiunto per ${updatedProposal.denominazioneUfficiale}! Proposta APPROVED in attesa di esecuzione on-chain (Relayer).`
            : updatedProposal.stato === 'REJECTED'
              ? `Proposta ${updatedProposal.propostaId} respinta (quorum non più raggiungibile).`
              : `Voto ${votoFavorevole ? 'APPROVE' : 'REJECT'} firmato con EIP-712 per ${updatedProposal.denominazioneUfficiale}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Errore durante la registrazione del voto.' });
    } finally {
      setSigningId(null);
    }
  };

  /* -------------------- HANDLER APERTURA PROPOSTA UC-02 (REVOCA) ---------------- */
  const openRevokeModalForIssuer = (issuerWallet = '') => {
    setFeedback({ type: '', text: '' });
    setSelectedIssuerWallet(issuerWallet);
    setCausaRevoca('PERDITA_REQUISITI');
    setDataCompromissione('');
    setMotivazioneRevoca('');
    setShowRevokeForm(true);
  };

  const handleCreateRevocationProposal = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });

    if (!selectedIssuerWallet) {
      setFeedback({ type: 'error', text: 'Seleziona l’ente emittente attivo da revocare.' });
      return;
    }

    if (!motivazioneRevoca.trim() || motivazioneRevoca.trim().length < 10) {
      setFeedback({
        type: 'error',
        text: 'Inserisci una motivazione istruttoria dettagliata (almeno 10 caratteri).',
      });
      return;
    }

    let compromiseUnix = 0;
    let compromiseIso = null;

    if (causaRevoca === 'COMPROMISSIONE_CHIAVI') {
      if (!dataCompromissione) {
        setFeedback({
          type: 'error',
          text: 'Per compromissione delle chiavi è obbligatorio indicare data e ora della compromissione.',
        });
        return;
      }
      const parsedMs = new Date(dataCompromissione).getTime();
      if (Number.isNaN(parsedMs) || parsedMs > Date.now()) {
        setFeedback({
          type: 'error',
          text: 'La data di compromissione non può essere futura.',
        });
        return;
      }
      compromiseUnix = Math.floor(parsedMs / 1000);
      compromiseIso = new Date(parsedMs).toISOString();
    }

    try {
      setIsOpeningRevocation(true);

      const uniqueSuffix = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
      const propostaId = `REV-${new Date().getFullYear()}-${uniqueSuffix}`;
      const scadenzaUnix = buildDefaultRevocationDeadlineUnix();
      const checksummedTarget = getAddress(selectedIssuerWallet.toLowerCase());

      const { signerAddress, signature } = await signGovernanceTypedData({
        types: {
          PropostaRevocation: [
            { name: 'propostaId', type: 'string' },
            { name: 'tipoAzione', type: 'string' },
            { name: 'walletAteneo', type: 'address' },
            { name: 'causaRevoca', type: 'string' },
            { name: 'dataCompromissione', type: 'uint256' },
            { name: 'votoFavorevole', type: 'bool' },
            { name: 'scadenza', type: 'uint256' },
          ],
        },
        value: {
          propostaId,
          tipoAzione: 'REVOCA',
          walletAteneo: checksummedTarget,
          causaRevoca,
          dataCompromissione: compromiseUnix,
          votoFavorevole: true,
          scadenza: scadenzaUnix,
        },
        fallbackTag: `${propostaId}_PROMOTER_APPROVE`,
      });

      const created = await submitRevocationProposal(
        {
          propostaId,
          walletAteneo: checksummedTarget,
          causaRevoca,
          dataCompromissione: compromiseIso,
          motivazione: motivazioneRevoca,
          walletGarante: signerAddress,
          firmaEIP712: signature,
          scadenza: scadenzaUnix,
        },
        token
      );

      await loadAllData();
      setShowRevokeForm(false);
      setFeedback({
        type: 'success',
        text: `Proposta di revoca ${created.propostaId} aperta per ${created.denominazioneUfficiale} (1/${created.sogliaQuorum} firme EIP-712 registrate).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Errore durante l’apertura della proposta di revoca.',
      });
    } finally {
      setIsOpeningRevocation(false);
    }
  };

  /* -------------------- HANDLER VOTO ALTRI GARANTI UC-02 ------------------------ */
  const handleSignRevocationVote = async (proposta, votoFavorevole) => {
    setFeedback({ type: '', text: '' });

    try {
      setSigningId(proposta.propostaId);
      const scadenzaUnix = Math.floor(new Date(proposta.dataScadenza).getTime() / 1000);
      const checksummedTarget = getAddress(proposta.walletAteneo.toLowerCase());
      const compromiseUnix = proposta.dataCompromissione
        ? Math.floor(new Date(proposta.dataCompromissione).getTime() / 1000)
        : 0;

      const { signerAddress, signature } = await signGovernanceTypedData({
        types: {
          PropostaRevocation: [
            { name: 'propostaId', type: 'string' },
            { name: 'tipoAzione', type: 'string' },
            { name: 'walletAteneo', type: 'address' },
            { name: 'causaRevoca', type: 'string' },
            { name: 'dataCompromissione', type: 'uint256' },
            { name: 'votoFavorevole', type: 'bool' },
            { name: 'scadenza', type: 'uint256' },
          ],
        },
        value: {
          propostaId: proposta.propostaId,
          tipoAzione: 'REVOCA',
          walletAteneo: checksummedTarget,
          causaRevoca: proposta.causaRevoca,
          dataCompromissione: compromiseUnix,
          votoFavorevole,
          scadenza: scadenzaUnix,
        },
        fallbackTag: `${proposta.propostaId}_${votoFavorevole ? 'APPROVE' : 'REJECT'}`,
      });

      const updated = await submitRevocationVote(
        proposta.propostaId,
        {
          walletGarante: signerAddress,
          votoFavorevole,
          firmaEIP712: signature,
          scadenza: scadenzaUnix,
        },
        token
      );

      await loadAllData();

      setFeedback({
        type: 'success',
        text:
          updated.stato === 'APPROVED'
            ? `Quorum (${updated.sogliaQuorum}/${updated.totaleGaranti}) raggiunto per ${updated.denominazioneUfficiale}! Proposta APPROVED in attesa di esecuzione on-chain (Relayer).`
            : updated.stato === 'REJECTED'
              ? `Proposta ${updated.propostaId} respinta: l’ateneo mantiene l’accreditamento attivo.`
              : `Voto ${votoFavorevole ? 'APPROVE REVOCA' : 'REJECT'} firmato con EIP-712 per ${updated.denominazioneUfficiale}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.message || 'Errore durante la registrazione del voto di revoca.',
      });
    } finally {
      setSigningId(null);
    }
  };

  /* -------------------- HANDLER MULTI-SIG UC-05 & UC-06 (ATENEO REVOKED) ------- */
  const handleGuarantorRecoveryVote = async (rec, item) => {
    setFeedback({ type: '', text: '' });
    try {
      setSigningId(`${rec.recoveryId}_${item.certificateId}`);
      const scadenzaUnix = buildDefaultRevocationDeadlineUnix();
      const { signerAddress, signature } = await signGovernanceTypedData({
        types: {
          RecoveryMultiSig: [
            { name: 'recoveryId', type: 'string' },
            { name: 'tipoAzione', type: 'string' },
            { name: 'certificateId', type: 'string' },
            { name: 'newStudentWallet', type: 'address' },
            { name: 'scadenza', type: 'uint256' },
          ],
        },
        value: {
          recoveryId: rec.recoveryId,
          tipoAzione: 'RECOVERY_SBT',
          certificateId: item.certificateId,
          newStudentWallet: getAddress(rec.newWalletAddress),
          scadenza: scadenzaUnix,
        },
        fallbackTag: `REC_${rec.recoveryId}_${item.certificateId}`,
      });

      await submitRecoveryMultiSigVote(
        rec.recoveryId,
        item.certificateId,
        { walletGarante: signerAddress, firmaEIP712: signature, scadenza: scadenzaUnix },
        token
      );
      await loadAllData();
      setFeedback({
        type: 'success',
        text: `Firma Multi-Sig EIP-712 registrata per la riemissione del titolo ${item.certificateId} (ateneo revocato).`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSigningId(null);
    }
  };

  const handleGuarantorGdprVote = async (gdprReq) => {
    setFeedback({ type: '', text: '' });
    try {
      setSigningId(gdprReq.gdprRequestId);
      const scadenzaUnix = buildDefaultRevocationDeadlineUnix();
      const certIdsList = gdprReq.certificates.map((c) => c.certificateId).sort().join(',');
      const { signerAddress, signature } = await signGovernanceTypedData({
        types: {
          GdprBurnMultiSig: [
            { name: 'gdprRequestId', type: 'string' },
            { name: 'tipoAzione', type: 'string' },
            { name: 'codiceFiscale', type: 'string' },
            { name: 'scopeType', type: 'string' },
            { name: 'certificateIds', type: 'string' },
            { name: 'scadenza', type: 'uint256' },
          ],
        },
        value: {
          gdprRequestId: gdprReq.gdprRequestId,
          tipoAzione: 'BURN_GDPR',
          codiceFiscale: gdprReq.codiceFiscale,
          scopeType: gdprReq.scopeType,
          certificateIds: certIdsList,
          scadenza: scadenzaUnix,
        },
        fallbackTag: `GDPR_${gdprReq.gdprRequestId}`,
      });

      await submitGdprMultiSigVote(
        gdprReq.gdprRequestId,
        { walletGarante: signerAddress, firmaEIP712: signature, scadenza: scadenzaUnix },
        token
      );
      await loadAllData();
      setFeedback({
        type: 'success',
        text: `Firma Multi-Sig EIP-712 registrata per l'istanza GDPR ${gdprReq.gdprRequestId}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSigningId(null);
    }
  };

  const handleGuarantorRejectGdpr = async (gdprRequestId) => {
    setFeedback({ type: '', text: '' });
    try {
      setSigningId(gdprRequestId);
      await rejectGdprErasureRequest(gdprRequestId, gdprRejectReason, token);
      await loadAllData();
      setRejectingGdprId(null);
      setGdprRejectReason('');
      setFeedback({
        type: 'success',
        text: `Istanza GDPR ${gdprRequestId} respinta ai sensi dell'Art. 17(3) GDPR con motivazione notificata allo studente.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSigningId(null);
    }
  };

  const activeIssuersOnly = entiEmittenti.filter((i) => i.stato === 'ACTIVE');

  const pendingRevocationWallets = new Set(
    proposteRevoca
      .filter((p) => p.stato === 'PENDING' && p.walletAteneo)
      .map((p) => p.walletAteneo.toLowerCase())
  );

  const proposteUC01Filtrate = proposteAccreditamento.filter((p) =>
    filterStatoUC01 === 'ALL' ? true : p.stato === filterStatoUC01
  );

  const proposteUC02Filtrate = proposteRevoca.filter((p) =>
    filterStatoUC02 === 'ALL' ? true : p.stato === filterStatoUC02
  );

  const revokedIssuerRecoveryEntries = recoveryRequests.flatMap((rec) =>
    rec.items
      .filter((i) => i.issuerStatus === 'REVOKED')
      .map((item) => ({ rec, item }))
  );
  const revokedIssuerGdprEntries = gdprRequests.filter((g) => g.issuerStatus === 'REVOKED');
  const totalRevokedGovernanceItems =
    revokedIssuerRecoveryEntries.filter(({ item }) => item.statoItem === 'PENDING').length +
    revokedIssuerGdprEntries.filter((g) => g.stato === 'PENDING').length;

  return (
    <main className="max-w-7xl mx-auto p-6 sm:p-8 space-y-6">
      {/* Header e navigazione tra UC-01, UC-02 e UC-05/UC-06 */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-base-300 pb-5">
        <div>
          <h1 className="text-2xl font-bold">Governance Consorzio — Multi-Sig Garanti</h1>
          <p className="text-sm text-base-content/70">
            Accreditamenti (UC-01), revoche enti (UC-02) e istanze utenti su atenei revocati (UC-05 / UC-06) con firme EIP-712 (quorum{' '}
            {CONSORTIUM_CONFIG.quorumM} su {CONSORTIUM_CONFIG.totalGarantiN}).
          </p>
        </div>

        <div className="tabs tabs-boxed bg-base-200 p-1 flex-wrap">
          <button
            type="button"
            className={`tab font-semibold ${
              activeSection === 'ACCREDITAMENTI' ? 'tab-active bg-primary text-white' : ''
            }`}
            onClick={() => {
              setActiveSection('ACCREDITAMENTI');
              setFeedback({ type: '', text: '' });
            }}
          >
            Accreditamenti (UC-01)
            <span className="badge badge-sm ml-2">{proposteAccreditamento.length}</span>
          </button>

          <button
            type="button"
            className={`tab font-semibold ${
              activeSection === 'REVOCHE' ? 'tab-active bg-error text-white' : ''
            }`}
            onClick={() => {
              setActiveSection('REVOCHE');
              setFeedback({ type: '', text: '' });
            }}
          >
            Revoche Enti (UC-02)
            <span className="badge badge-sm ml-2">{proposteRevoca.length}</span>
          </button>

          <button
            type="button"
            className={`tab font-semibold ${
              activeSection === 'UTENTI_REVOKED' ? 'tab-active bg-accent text-white' : ''
            }`}
            onClick={() => {
              setActiveSection('UTENTI_REVOKED');
              setFeedback({ type: '', text: '' });
            }}
          >
            Recovery & GDPR Multi-Sig (UC-05 / UC-06)
            <span className="badge badge-sm ml-2">{totalRevokedGovernanceItems}</span>
          </button>
        </div>
      </div>

      {isWrongNetwork && (
        <div className="alert alert-warning text-sm">
          <span>
            Rete blockchain diversa da quella della piattaforma (chainId atteso: <strong className="font-mono">{expectedChainId}</strong>). Ti verrà richiesto il cambio rete su MetaMask per firmare le proposte EIP-712.
          </span>
        </div>
      )}

      {feedback.text && (
        <div
          className={`alert text-sm ${
            feedback.type === 'error' ? 'alert-error text-white' : 'alert-success text-white'
          }`}
        >
          <span>{feedback.text}</span>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SEZIONE 1: ACCREDITAMENTI (UC-01)                                    */}
      {/* ==================================================================== */}
      {activeSection === 'ACCREDITAMENTI' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold">Richieste di Accreditamento Enti</h2>

            <div className="join">
              <button
                type="button"
                className={`btn btn-sm join-item ${filterStatoUC01 === 'ALL' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatoUC01('ALL')}
              >
                Tutte ({proposteAccreditamento.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm join-item ${filterStatoUC01 === 'PENDING' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatoUC01('PENDING')}
              >
                In valutazione
              </button>
              <button
                type="button"
                className={`btn btn-sm join-item ${filterStatoUC01 === 'APPROVED' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatoUC01('APPROVED')}
              >
                Approvate
              </button>
              <button
                type="button"
                className={`btn btn-sm join-item ${filterStatoUC01 === 'REJECTED' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => setFilterStatoUC01('REJECTED')}
              >
                Respinte
              </button>
            </div>
          </div>

          {proposteUC01Filtrate.length === 0 ? (
            <div className="card bg-base-100 border border-base-200 p-8 text-center text-sm text-base-content/60">
              Nessuna proposta di accreditamento presente per il filtro selezionato.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {proposteUC01Filtrate.map((proposta) => (
                <PropostaAccreditationCard
                  key={proposta.propostaId}
                  proposta={proposta}
                  currentWallet={walletAddress}
                  onSignVote={handleSignAccreditationVote}
                  isSigning={signingId === proposta.propostaId}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SEZIONE 2: REVOCHE ENTI EMITTENTI (UC-02)                            */}
      {/* ==================================================================== */}
      {activeSection === 'REVOCHE' && (
        <div className="space-y-8">
          <div className="card bg-base-100 border border-base-200 shadow-sm p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Enti Emittenti nel Registro Consortile</h2>
                <p className="text-xs text-base-content/70">
                  Seleziona un ateneo attivo (`ISSUER`) per avviare una procedura di revoca Multi-Sig.
                </p>
              </div>
              <button
                type="button"
                disabled={activeIssuersOnly.length === 0}
                onClick={() => openRevokeModalForIssuer(activeIssuersOnly[0]?.walletAteneo || '')}
                className="btn btn-error btn-sm text-white normal-case"
              >
                + Nuova Proposta di Revoca (UC-02)
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="table table-sm">
                <thead>
                  <tr>
                    <th>Ateneo</th>
                    <th>Codice MUR</th>
                    <th>Wallet Istituzionale</th>
                    <th>Stato</th>
                    <th className="text-right">Azione</th>
                  </tr>
                </thead>
                <tbody>
                  {entiEmittenti.map((ente) => (
                    <tr key={ente.walletAteneo}>
                      <td>
                        <div className="font-semibold">{ente.denominazioneUfficiale}</div>
                        <div className="text-xs text-base-content/60">{ente.contattoIstituzionale}</div>
                      </td>
                      <td className="font-mono text-xs">{ente.codiceAteneo}</td>
                      <td className="font-mono text-xs">
                        {ente.walletAteneo.slice(0, 8)}...{ente.walletAteneo.slice(-6)}
                      </td>
                      <td>
                        {ente.stato === 'ACTIVE' ? (
                          <span className="badge badge-success badge-sm text-white">ACTIVE</span>
                        ) : (
                          <div className="space-y-0.5">
                            <span className="badge badge-error badge-sm text-white">REVOKED</span>
                            {ente.dataCompromissione && (
                              <div className="text-[10px] text-error font-mono">
                                Compromesso dal{' '}
                                {new Date(ente.dataCompromissione).toLocaleDateString('it-IT')}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="text-right">
                        {ente.stato === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={() => openRevokeModalForIssuer(ente.walletAteneo)}
                            className="btn btn-xs btn-outline btn-error normal-case"
                          >
                            Avvia Revoca
                          </button>
                        ) : (
                          <span className="text-xs text-base-content/40">Revocato</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {showRevokeForm && (
            <form
              onSubmit={handleCreateRevocationProposal}
              className="card bg-base-100 border-2 border-error/40 shadow-lg p-6 space-y-4 max-w-2xl mx-auto"
            >
              <div className="flex items-center justify-between border-b border-base-200 pb-3">
                <div>
                  <h3 className="font-bold text-lg text-error">
                    Apertura Procedura di Revoca Ente (UC-02)
                  </h3>
                  <p className="text-xs text-base-content/70">
                    La creazione richiede la tua prima firma crittografica EIP-712 (1° voto favorevole).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRevokeForm(false)}
                  className="btn btn-ghost btn-sm btn-circle"
                >
                  ✕
                </button>
              </div>

              <div className="form-control w-full">
                <label className="label">
                  <span className="label-text font-semibold text-xs">
                    1. Ente Emittente Target (solo atenei ACTIVE)
                  </span>
                </label>
                <select
                  value={selectedIssuerWallet}
                  onChange={(e) => setSelectedIssuerWallet(e.target.value)}
                  className="select select-bordered select-sm w-full"
                  required
                >
                  <option value="" disabled>
                    -- Seleziona un ateneo attivo --
                  </option>
                  {activeIssuersOnly.map((ente) => (
                    <option key={ente.walletAteneo} value={ente.walletAteneo}>
                      {ente.denominazioneUfficiale} ({ente.codiceAteneo}) —{' '}
                      {ente.walletAteneo.slice(0, 8)}...
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-control w-full">
                <label className="label">
                  <span className="label-text font-semibold text-xs">2. Causa della Revoca</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`cursor-pointer border rounded-xl p-3 flex items-start gap-2.5 ${
                      causaRevoca === 'PERDITA_REQUISITI'
                        ? 'border-warning bg-warning/10'
                        : 'border-base-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="causaRevoca"
                      value="PERDITA_REQUISITI"
                      checked={causaRevoca === 'PERDITA_REQUISITI'}
                      onChange={(e) => setCausaRevoca(e.target.value)}
                      className="radio radio-warning radio-sm mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-xs block">
                        Perdita requisiti istituzionali
                      </span>
                      <span className="text-[11px] text-base-content/70">
                        Blocca nuove emissioni; i titoli già emessi restano validi.
                      </span>
                    </div>
                  </label>

                  <label
                    className={`cursor-pointer border rounded-xl p-3 flex items-start gap-2.5 ${
                      causaRevoca === 'COMPROMISSIONE_CHIAVI'
                        ? 'border-error bg-error/10'
                        : 'border-base-300'
                    }`}
                  >
                    <input
                      type="radio"
                      name="causaRevoca"
                      value="COMPROMISSIONE_CHIAVI"
                      checked={causaRevoca === 'COMPROMISSIONE_CHIAVI'}
                      onChange={(e) => setCausaRevoca(e.target.value)}
                      className="radio radio-error radio-sm mt-0.5"
                    />
                    <div>
                      <span className="font-semibold text-xs block text-error">
                        Compromissione chiavi crittografiche
                      </span>
                      <span className="text-[11px] text-base-content/70">
                        Segnala come compromessi tutti i titoli emessi dalla data indicata.
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {causaRevoca === 'COMPROMISSIONE_CHIAVI' && (
                <div className="form-control w-full bg-error/5 border border-error/30 rounded-xl p-3.5">
                  <label className="label pt-0">
                    <span className="label-text font-semibold text-xs text-error">
                      Data e ora stimata della compromissione (obbligatoria)
                    </span>
                  </label>
                  <input
                    type="datetime-local"
                    value={dataCompromissione}
                    onChange={(e) => setDataCompromissione(e.target.value)}
                    max={new Date().toISOString().slice(0, 16)}
                    className="input input-bordered input-sm w-full"
                    required
                  />
                  <span className="text-[11px] text-base-content/70 mt-1.5">
                    Verrà registrata on-chain per invalidare/segnalare i certificati emessi dopo tale istante.
                  </span>
                </div>
              )}

              <div className="form-control w-full">
                <label className="label">
                  <span className="label-text font-semibold text-xs">
                    3. Motivazione amministrativa e riferimenti istruttori
                  </span>
                </label>
                <textarea
                  rows={3}
                  value={motivazioneRevoca}
                  onChange={(e) => setMotivazioneRevoca(e.target.value)}
                  placeholder="Es. Segnalazione formale del Rettore prot. n. 1482 del 15/12/2026 per compromissione della chiave operativa..."
                  className="textarea textarea-bordered text-sm w-full"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRevokeForm(false)}
                  className="btn btn-ghost btn-sm normal-case"
                >
                  Annulla
                </button>
                <button
                  type="submit"
                  disabled={isOpeningRevocation}
                  className="btn btn-error btn-sm text-white normal-case"
                >
                  {isOpeningRevocation
                    ? 'Firma EIP-712 in corso...'
                    : 'Firma EIP-712 e Apri Procedura di Revoca'}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">Proposte di Revoca Multi-Sig</h2>

              <div className="join">
                <button
                  type="button"
                  className={`btn btn-sm join-item ${filterStatoUC02 === 'ALL' ? 'btn-error text-white' : 'btn-outline'}`}
                  onClick={() => setFilterStatoUC02('ALL')}
                >
                  Tutte ({proposteRevoca.length})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm join-item ${filterStatoUC02 === 'PENDING' ? 'btn-error text-white' : 'btn-outline'}`}
                  onClick={() => setFilterStatoUC02('PENDING')}
                >
                  In valutazione
                </button>
                <button
                  type="button"
                  className={`btn btn-sm join-item ${filterStatoUC02 === 'APPROVED' ? 'btn-error text-white' : 'btn-outline'}`}
                  onClick={() => setFilterStatoUC02('APPROVED')}
                >
                  Eseguite (REVOKED)
                </button>
                <button
                  type="button"
                  className={`btn btn-sm join-item ${filterStatoUC02 === 'REJECTED' ? 'btn-error text-white' : 'btn-outline'}`}
                  onClick={() => setFilterStatoUC02('REJECTED')}
                >
                  Respinte
                </button>
              </div>
            </div>

            {proposteUC02Filtrate.length === 0 ? (
              <div className="card bg-base-100 border border-base-200 p-8 text-center text-sm text-base-content/60">
                Nessuna proposta di revoca presente. Usa il pulsante in alto per avviare una revoca su un ente attivo.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {proposteUC02Filtrate.map((proposta) => (
                  <PropostaRevocationCard
                    key={proposta.propostaId}
                    proposta={proposta}
                    currentWallet={walletAddress}
                    onSignVote={handleSignRevocationVote}
                    isSigning={signingId === proposta.propostaId}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SEZIONE 3: RECOVERY & GDPR MULTI-SIG PER ATENEI REVOCATI (UC-05/06)  */}
      {/* ==================================================================== */}
      {activeSection === 'UTENTI_REVOKED' && (
        <div className="space-y-8">
          {/* Recovery Wallet con Ateneo REVOKED */}
          <div className="card bg-base-100 border border-base-200 shadow-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                Recovery Wallet da Atenei Revocati — Multi-Sig (UC-05)
              </h2>
              <p className="text-xs text-base-content/70">
                Quando l&apos;ente emittente originario è in stato{' '}
                <span className="font-mono">REVOKED</span>, il Consorzio autorizza tramite quorum EIP-712{' '}
                <code className="font-mono">executeRecovery → burnAndReissueSBT</code>.
              </p>
            </div>

            {revokedIssuerRecoveryEntries.length === 0 ? (
              <p className="text-xs text-base-content/60 bg-base-200/40 p-4 rounded-xl">
                Nessuna richiesta di recovery wallet relativa ad atenei revocati.
              </p>
            ) : (
              <div className="space-y-3">
                {revokedIssuerRecoveryEntries.map(({ rec, item }) => {
                  const busyKey = `${rec.recoveryId}_${item.certificateId}`;
                  const alreadySignedByMe = walletAddress
                    ? item.firmeMultiSig.some(
                        (f) => f.walletGarante.toLowerCase() === walletAddress.toLowerCase()
                      )
                    : false;

                  return (
                    <div
                      key={busyKey}
                      className="border border-base-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-base-200/20"
                    >
                      <div className="space-y-1">
                        <div className="font-bold">
                          {rec.recoveryId} • {item.certificateId} ({item.titolo})
                        </div>
                        <div className="text-base-content/70">
                          Titolare: {rec.studenteNome} ({rec.codiceFiscale}) • Nuovo Wallet:{' '}
                          <span className="font-mono">{rec.newWalletAddress}</span>
                        </div>
                        <div className="font-semibold text-primary">
                          Firme Multi-Sig: {item.firmeMultiSig.length} / {item.sogliaQuorum}
                        </div>
                      </div>

                      {item.statoItem === 'REISSUED' ? (
                        <span className="badge badge-success text-white">✓ Riemesso On-Chain</span>
                      ) : alreadySignedByMe ? (
                        <span className="badge badge-outline text-primary">
                          ✓ Firma EIP-712 registrata
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={signingId === busyKey}
                          onClick={() => handleGuarantorRecoveryVote(rec, item)}
                          className="btn btn-primary btn-sm normal-case"
                        >
                          {signingId === busyKey ? 'Firma...' : 'Firma EIP-712 Recovery'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Istanze GDPR con Ateneo REVOKED */}
          <div className="card bg-base-100 border border-error/25 shadow-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold">
                Diritto all&apos;Oblio da Atenei Revocati — Multi-Sig (UC-06)
              </h2>
              <p className="text-xs text-base-content/70">
                Al raggiungimento del quorum EIP-712, il MultiSigContract invoca{' '}
                <code className="font-mono">executeBurn → burnSBT</code> e attiva il Crypto-Shredding su DB, KMS e IPFS.
              </p>
            </div>

            {revokedIssuerGdprEntries.length === 0 ? (
              <p className="text-xs text-base-content/60 bg-base-200/40 p-4 rounded-xl">
                Nessuna istanza GDPR pendente relativa ad atenei revocati.
              </p>
            ) : (
              <div className="space-y-3">
                {revokedIssuerGdprEntries.map((req) => {
                  const alreadySignedByMe = walletAddress
                    ? req.firmeMultiSig.some(
                        (f) => f.walletGarante.toLowerCase() === walletAddress.toLowerCase()
                      )
                    : false;

                  return (
                    <div
                      key={req.gdprRequestId}
                      className="border border-error/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-base-200/20"
                    >
                      <div className="space-y-1">
                        <div className="font-bold">
                          {req.gdprRequestId} — {req.studenteNome} ({req.codiceFiscale})
                        </div>
                        <div>
                          Certificati: {req.certificates.map((c) => c.certificateId).join(', ')}
                        </div>
                        <div className="font-semibold text-error">
                          Firme Multi-Sig: {req.firmeMultiSig.length} / {req.sogliaQuorum}
                        </div>
                      </div>

                      {req.stato === 'EXECUTED' ? (
                        <span className="badge badge-success text-white">
                          ✓ Crypto-Shredding Eseguito
                        </span>
                      ) : alreadySignedByMe ? (
                        <span className="badge badge-outline text-error">
                          ✓ Firma EIP-712 registrata
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={signingId === req.gdprRequestId}
                          onClick={() => handleGuarantorGdprVote(req)}
                          className="btn btn-error btn-sm text-white normal-case"
                        >
                          {signingId === req.gdprRequestId ? 'Firma...' : 'Firma EIP-712 executeBurn'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </main>
  );
}

function AdminProfilePage() {
  return (
    <div className="min-h-screen bg-base-200/30">
      <Navbar />
      <Dashboard />
    </div>
  );
}

export default AdminProfilePage;