import { API_BASE_URL } from './apiBase';

async function request(path, accessToken, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}`, ...(options.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch {
    throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que le serveur est démarré.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.detail;
    if (Array.isArray(detail)) throw new Error('Complétez tous les champs des coordonnées bancaires.');
    throw new Error(typeof detail === 'string' ? detail : 'La requête a échoué. Réessayez.');
  }
  return body;
}

// Ordre de virement: the bank details printed on the letters, { comptes: { code compagnie (0: the agency): … }, modifiable }.
export const listTransferAccounts = (token) => request('/api/ordres-virement/comptes', token);
export const saveTransferAccount = (token, code, values) => request(`/api/ordres-virement/comptes/${encodeURIComponent(code)}`, token, { method: 'PUT', body: JSON.stringify(values) });
