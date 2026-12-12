// The amounts of a new quittance, computed from their parts (not typed):
//   Prime totale = prime nette + coût de quittance + taxes
//   Montant quittance = prime totale + timbre + coût d'attestation + frais de transport
//   Solde = the montant (nothing paid yet)
export const TOTAL_PARTS = new Set(['prime_net', 'frais_quit', 'taxe', 'timbre', 'cout_attestation', 'transport']);
export const COMPUTED_HINTS = {
  prime_total: 'Prime nette + coût de quittance + taxes',
  montant_quittance: 'Prime totale + timbre + coût d’attestation + frais de transport',
  solde_quittance: 'Égal au montant de la quittance',
};
const round3 = (value) => String(Math.round(value * 1000) / 1000);

export function quittanceTotals(values) {
  if (values.prime_net === '' || values.prime_net == null) return { prime_total: '', montant_quittance: '', solde_quittance: '' };
  const n = (key) => Number(values[key] || 0);
  const primeTotale = n('prime_net') + n('frais_quit') + n('taxe');
  const montant = primeTotale + n('timbre') + n('cout_attestation') + n('transport');
  return { prime_total: round3(primeTotale), montant_quittance: round3(montant), solde_quittance: round3(montant) };
}
