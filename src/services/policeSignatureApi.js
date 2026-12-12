import { API_BASE_URL } from './apiBase';

async function request(accessToken, path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/polices-signature${path}`, {
      ...options,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new Error(`Impossible de joindre l’API (${API_BASE_URL}).`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Signature de la police indisponible.');
  return body;
}

// A police signée, or not signée with its date de rappel (yyyy-mm-dd): the employee who records it is reminded that day.
export const setPoliceSignature = (accessToken, numInt, { signee, date_rappel = null }) => request(accessToken, `/${encodeURIComponent(numInt)}`,
  { method: 'PUT', body: JSON.stringify({ signee, date_rappel: signee ? null : date_rappel }) });
// The polices not signed whose date de rappel has come: { items: [{ num_int, num_police, code_client, nom_client, nom_compagnie, date_rappel, utilisateur }] }.
export const listSignatureReminders = (accessToken) => request(accessToken, '/rappels');
