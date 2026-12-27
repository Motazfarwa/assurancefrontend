import { API_BASE_URL } from './apiBase';

async function request(path, accessToken, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que le serveur est démarré.`);
  }
  const body = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.detail;
    throw new Error(typeof detail === 'string' ? detail : 'La requête a échoué. Réessayez.');
  }
  return body;
}

// Frais généraux of the agency (TDepense of nature D or F, administrateur only): options of the form, list and entry.
export const getFraisOptions = (token) => request('/api/frais-generaux/options', token);
export const listFrais = (token, params) => request(`/api/frais-generaux?${new URLSearchParams(params)}`, token);
export const getNextExpenseNumber = (token, nature) => request(`/api/frais-generaux/prochain?nature=${encodeURIComponent(nature)}`, token);
// Saisie règlement sinistre / ristourne (dépense technique): options, the police searched, and the entry.
export const getTechniqueOptions = (token) => request('/api/frais-generaux/technique/options', token);
export const findTechniquePolice = (token, numero) => request(`/api/frais-generaux/technique/police?numero=${encodeURIComponent(numero)}`, token);
export const createTechnique = (token, values) => request('/api/frais-generaux/technique', token, { method: 'POST', body: JSON.stringify(values) });
export const createFrais = (token, values) => request('/api/frais-generaux', token, { method: 'POST', body: JSON.stringify(values) });

// Suppression dépense / recette: the latest ones of a type (or those found), and the deletion of one.
export const listDeletableExpenses = (token, params) => request(`/api/frais-generaux/suppression?${new URLSearchParams(params)}`, token);
export const deleteExpense = (token, nature, number) => request(`/api/frais-generaux/${nature}/${number}`, token, { method: 'DELETE' });

// Etat détaillé des comptes dépenses: the comptes (types of frais), and the movements of one between two dates.
export const listExpenseAccounts = (token) => request('/api/frais-generaux/comptes', token);
export const getExpenseAccount = (token, params) => request(`/api/frais-generaux/compte?${new URLSearchParams(params)}`, token);

// Messages types of the agency (the mémoire de règlement message, WhatsApp and email).
export const getMessageType = (token, cle) => request(`/api/messages/${encodeURIComponent(cle)}`, token);
export const saveMessageType = (token, cle, values) => request(`/api/messages/${encodeURIComponent(cle)}`, token, { method: 'PUT', body: JSON.stringify(values) });
// The Italian version made again from the French message saved (translated by the server).
export const translateMessageType = (token, cle) => request(`/api/messages/${encodeURIComponent(cle)}/traduire`, token, { method: 'POST' });
