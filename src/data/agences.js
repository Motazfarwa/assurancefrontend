// The agencies of the cabinet (as app/agences.py of the API). A client is « rattaché » to one in its file (Gestion des
// clients); without that choice it belongs to the agency of its ville: Hammamet for Hammamet / Mrezga however it is
// written (HAMMAMET NORD, HAMMAET, M'RAZGA, MREZGUA), Tunis for any other one (Hammam-Lif, Mhamdia… are not Hammamet).
export const AGENCES = [['tunis', 'Tunis'], ['hammamet', 'Hammamet']];
const HAMMAMET_VILLE = /(^|[^a-z])(h+a+m+a*m*e*t|m'*\s*r[ae]z+gu?a)/i;
export const agenceOfVille = (ville) => (HAMMAMET_VILLE.test(String(ville || '')) ? 'hammamet' : 'tunis');
export const agenceLabel = (key) => (AGENCES.find(([value]) => value === key) || [])[1] || '';
// The address of the mémoire, as the API (FIRST_ADDRESS of impayes.py): the Bureau one when it is the « Adresse de
// correspondance » and filled, or when the Domicile one is only a placeholder (« . », « 0 », « S »: less than 2 letters).
const real = (value) => /\p{L}.*\p{L}/u.test(String(value || '').trim());
export const mailingCity = (client = {}) => (real(client.officeAddress) && (client.correspondence === 'Bureau' || !real(client.homeAddress))
  ? client.officeCity : client.homeCity);
// The agency of a client of the form (its address of correspondance) or of the état (agence given by the API, else ville).
export function agenceOfClient(client = {}) {
  const chosen = String(client.agence || '').trim().toLowerCase();
  if (AGENCES.some(([value]) => value === chosen)) return chosen;
  return agenceOfVille(client.ville ?? mailingCity(client));
}
