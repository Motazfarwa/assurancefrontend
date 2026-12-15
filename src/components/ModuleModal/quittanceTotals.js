// The amounts of a new quittance, computed from their parts (not typed):
//   Prime Total = Prime Net + Coût de contrat (frais_quit) + Taxe
//   Mont. Quittance = Prime Total + FSSR (cout_attestation, as the legacy names it) + Timbre + frais de transport
//   Solde = the montant (nothing paid yet)
export const TOTAL_PARTS = new Set(['prime_net', 'frais_quit', 'taxe', 'timbre', 'cout_attestation', 'transport']);
export const COMPUTED_HINTS = {
  prime_total: 'Prime Net + Coût de contrat + Taxe',
  montant_quittance: 'Prime Total + FSSR + Timbre + Frais de transport',
  solde_quittance: 'Égal au montant de la quittance',
};
// Type Quittance of the legacy entry form
export const QUITTANCE_TYPES = [{ value: 'P', label: 'Prime' }, { value: 'R', label: 'Ristourne' }];
// « Retournée », « Réglée », « Comptabilisée »: set by the other modules (retour, règlement, comptabilisation), shown greyed
export const LATER_STATES = ['Retournée', 'Réglée', 'Comptabilisée'];
// A day with the present hour, as the legacy form opens its « Effet » (YYYY-MM-DDTHH:MM)
export const withNow = (day) => {
  const now = new Date();
  return day ? `${day}T${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` : '';
};
const round3 = (value) => String(Math.round(value * 1000) / 1000);

export function quittanceTotals(values) {
  if (values.prime_net === '' || values.prime_net == null) return { prime_total: '', montant_quittance: '', solde_quittance: '' };
  const n = (key) => Number(values[key] || 0);
  const primeTotale = n('prime_net') + n('frais_quit') + n('taxe');
  const montant = primeTotale + n('timbre') + n('cout_attestation') + n('transport');
  return { prime_total: round3(primeTotale), montant_quittance: round3(montant), solde_quittance: round3(montant) };
}
