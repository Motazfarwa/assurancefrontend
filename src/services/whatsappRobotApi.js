import { API_BASE_URL } from './apiBase';

// Administration → WhatsApp: the robots that send the mémoires de règlement, one per agency, from its WhatsApp number.
async function request(accessToken, path = '', options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/admin/whatsapp${path}`, {
      ...options,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new Error(`Impossible de joindre l’API (${API_BASE_URL}).`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Une erreur est survenue. Veuillez réessayer.');
  return body;
}

// agence: 'tunis' or 'hammamet' (each agency has its own number)
const of = (agence) => `?agence=${encodeURIComponent(agence || 'tunis')}`;
export const getRobotStatus = (accessToken, agence) => request(accessToken, of(agence));
export const connectRobot = (accessToken, agence) => request(accessToken, `/connecter${of(agence)}`, { method: 'POST' });
export const newRobotQr = (accessToken, agence) => request(accessToken, `/nouveau-qr${of(agence)}`, { method: 'POST' });
export const robotPairCode = (accessToken, agence, telephone) => request(accessToken, `/code${of(agence)}`, { method: 'POST', body: JSON.stringify({ telephone }) });
export const disconnectRobot = (accessToken, agence) => request(accessToken, `/deconnecter${of(agence)}`, { method: 'POST' });
