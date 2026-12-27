import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getLastSending } from '../../services/unpaidApi';
import './LastSend.css';

const CANAUX = { email: 'Email', whatsapp: 'WhatsApp' };
// 2026-12-24T14:30:00+01:00 -> « 24/12/2026 14:30 » (the local time of the agency)
export function sentAt(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const two = (number) => String(number).padStart(2, '0');
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

// « Dernier envoi »: the box beside the client searched, with the date the last document of this kind (objet: memoire,
// sinistre) was sent to that client and by which canal. refresh: changed after a send, to read it again.
function useLastSend(code, objet, refresh) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, dernier: null, error: false });
  const client = String(code || '').trim();
  useEffect(() => {
    if (!client) return undefined;
    let active = true;
    setState((current) => ({ ...current, loading: true }));
    getLastSending(accessToken, client, objet)
      .then((body) => { if (active) setState({ loading: false, dernier: body?.dernier || null, error: false }); })
      .catch(() => { if (active) setState({ loading: false, dernier: null, error: true }); });
    return () => { active = false; };
  }, [accessToken, client, objet, refresh]);
  return { client, ...state };
}

// The same date on one line, inside a client's box (the mémoire's client and each of its liens).
export function LastSendLine({ code, objet, refresh = 0 }) {
  const { client, loading, dernier, error } = useLastSend(code, objet, refresh);
  if (!client) return null;
  return <span className={`last-send-line ${dernier ? 'is-sent' : ''}`.trim()}>
    {loading ? 'Dernier envoi : …' : error ? 'Dernier envoi : indisponible' : dernier ? `Envoyé le ${sentAt(dernier.date)} · ${CANAUX[dernier.canal] || dernier.canal}` : 'Jamais envoyé'}
  </span>;
}

export default function LastSend({ code, objet, label = 'Dernier envoi', refresh = 0, className = '' }) {
  const { client, loading, dernier, error } = useLastSend(code, objet, refresh);
  if (!client) return null;
  return <div className={`last-send ${dernier ? 'is-sent' : ''} ${className}`.trim()} role="status" aria-label={`${label} du client ${client}`}>
    <small>{label}</small>
    {loading ? <b>…</b> : error ? <b>Indisponible</b> : dernier ? <>
      <b>{sentAt(dernier.date)}</b><span>{CANAUX[dernier.canal] || dernier.canal}{dernier.destinataire ? ` · ${dernier.destinataire}` : ''}</span>
    </> : <b>Jamais envoyé</b>}
  </div>;
}
