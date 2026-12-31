const STATI = {
  // certificati
  PRELIMINARE: ['badge-warning', 'In emissione'],
  VALID: ['badge-success', 'Valido'],
  REVOKED: ['badge-error', 'Revocato'],
  BURNED_GDPR: ['badge-neutral', 'Cancellato'],
  // proposte e richieste
  PENDING: ['badge-warning', 'In valutazione'],
  APPROVED: ['badge-info', 'Approvata, in esecuzione'],
  EXECUTED: ['badge-success', 'Eseguita'],
  REJECTED: ['badge-error', 'Respinta'],
  IN_CORSO: ['badge-info', 'In corso'],
  COMPLETATA: ['badge-success', 'Completata'],
};

export function BadgeStato({ stato }) {
  const [classe, testo] = STATI[stato] ?? ['badge-ghost', stato];
  return <span className={`badge ${classe} shrink-0 font-medium`}>{testo}</span>;
}
