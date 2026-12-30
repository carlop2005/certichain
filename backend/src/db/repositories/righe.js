// Conversione dei nomi snake_case → camelCase, con le sigle di §6.5. Avviene solo nei repository.
const SIGLE = {
  token_id_sbt: 'tokenIdSBT',
  firma_eip712: 'firmaEIP712',
  key_id_kms: 'keyIdKMS',
  cid_ipfs: 'cidIPFS',
};

/** @returns {object | null} */
export function daRiga(riga) {
  if (!riga) return null;
  return Object.fromEntries(
    Object.entries(riga).map(([nome, valore]) => [
      SIGLE[nome] ?? nome.replace(/_([a-z])/g, (_, lettera) => lettera.toUpperCase()),
      valore,
    ])
  );
}
