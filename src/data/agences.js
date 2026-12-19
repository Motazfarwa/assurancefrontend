// The agencies of the cabinet (as app/agences.py of the API). A client is « rattaché » to one in its file (Gestion des
// clients); without that choice it belongs to the agency of its ville: Hammamet for Hammamet / Mrezga however it is
// written (HAMMAMET NORD, HAMMAET, M'RAZGA, MREZGUA), Tunis for any other one (Hammam-Lif, Mhamdia… are not Hammamet).
export const AGENCES = [['tunis', 'Tunis'], ['hammamet', 'Hammamet']];
const HAMMAMET_VILLE = /(^|[^a-z])(h+a+m+a*m*e*t|m'*\s*r[ae]z+gu?a)/i;
export const agenceOfVille = (ville) => (HAMMAMET_VILLE.test(String(ville || '')) ? 'hammamet' : 'tunis');
export const agenceLabel = (key) => (AGENCES.find(([value]) => value === key) || [])[1] || '';
// A placeholder ville (« . », « 0 ») is no ville: the second address's is read then, as the mémoire does.
const realVille = (value) => (/[a-z]/i.test(String(value || '')) ? value : '');
// The agency of a client of the form (homeCity / officeCity) or of the état (agence given by the API, else ville).
export function agenceOfClient(client = {}) {
  const chosen = String(client.agence || '').trim().toLowerCase();
  if (AGENCES.some(([value]) => value === chosen)) return chosen;
  return agenceOfVille(client.ville ?? (realVille(client.homeCity) || client.officeCity));
}
