import { useId, useState } from 'react';
import { SPID_IDENTITY_PROVIDERS, initiateSpidCieLogin } from './spidCieService';

export function SpidCieSelector({ flow, verifiedIdentity, onResetIdentity, onError }) {
  const selectId = useId();
  const [selectedIdp, setSelectedIdp] = useState(SPID_IDENTITY_PROVIDERS[0].id);
  const [isRedirecting, setIsRedirecting] = useState(false);
  const [authError, setAuthError] = useState('');

  const handleStartAuth = async (providerType) => {
    setAuthError('');
    setIsRedirecting(true);
    try {
      await initiateSpidCieLogin({
        providerType,
        idpId: providerType === 'SPID' ? selectedIdp : 'cie_3.0',
        flow,
      });
    } catch (err) {
      const msg = err?.message || `Impossibile avviare l’autenticazione ${providerType}.`;
      setAuthError(msg);
      onError?.(msg);
      setIsRedirecting(false);
    }
  };

  if (verifiedIdentity) {
    return (
      <div className="bg-emerald-950/40 border border-emerald-800/70 rounded-xl p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="badge badge-success badge-sm text-white font-semibold">
            ✓ Identità {verifiedIdentity.providerType} verificata
          </span>
          <button
            type="button"
            onClick={onResetIdentity}
            className="text-[11px] text-slate-300 hover:text-white underline"
          >
            Scollega identità
          </button>
        </div>

        <div className="text-xs text-emerald-100 space-y-0.5 pt-1">
          <div>
            Titolare:{' '}
            <strong>
              {verifiedIdentity.nome} {verifiedIdentity.cognome}
            </strong>
          </div>
          <div className="font-mono">
            Codice Fiscale: <strong>{verifiedIdentity.codiceFiscale}</strong>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="bg-[#131826] border border-slate-800 rounded-xl p-3 space-y-2.5">
        <label htmlFor={selectId} className="block text-[11px] font-medium text-slate-400">
          Seleziona il tuo Identity Provider SPID
        </label>
        <select
          id={selectId}
          value={selectedIdp}
          onChange={(e) => setSelectedIdp(e.target.value)}
          disabled={isRedirecting}
          className="select select-sm w-full bg-[#1a2033] border-slate-700 text-slate-200 text-xs"
        >
          {SPID_IDENTITY_PROVIDERS.map((idp) => (
            <option key={idp.id} value={idp.id}>
              {idp.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          disabled={isRedirecting}
          onClick={() => handleStartAuth('SPID')}
          className="btn btn-sm w-full bg-[#0066CC] hover:bg-[#0052A3] border-none text-white font-semibold normal-case"
        >
          {isRedirecting ? 'Reindirizzamento al provider...' : 'Entra con SPID'}
        </button>
      </div>

      <button
        type="button"
        disabled={isRedirecting}
        onClick={() => handleStartAuth('CIE')}
        className="btn btn-sm w-full bg-[#004D99] hover:bg-[#003B75] border border-sky-700/50 text-white font-semibold normal-case"
      >
        {isRedirecting ? 'Reindirizzamento...' : 'Entra con CIE (Carta d’Identità Elettronica)'}
      </button>

      {authError && (
        <p className="text-[11px] text-red-400 bg-red-950/30 border border-red-900/50 rounded-lg p-2">
          {authError}
        </p>
      )}
    </div>
  );
}