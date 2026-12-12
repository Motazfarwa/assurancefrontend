import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useClient } from '../../contexts/ClientContext';
import { navigate } from '../../navigation';
import { getClientByCode } from '../../services/clientApi';
import { listIncompleteClients, listNotifications, markNotificationsRead } from '../../services/notificationApi';
import { listSignatureReminders, setPoliceSignature } from '../../services/policeSignatureApi';
import HistoryDetailDialog from '../HistoriqueModal/HistoryDetailDialog';
import './NotificationBell.css';

const REFRESH_MS = 30000;

function when(item) {
  if (!item.date) return item.heure || '';
  const [year, month, day] = item.date.split('-');
  const sameDay = item.date === new Date().toLocaleDateString('sv-SE', { timeZone: 'Africa/Tunis' });
  return `${sameDay ? "Aujourd'hui" : `${day}/${month}/${year}`}${item.heure ? ` · ${item.heure}` : ''}`;
}

// The bell of the workspace: the administrator follows every user's actions, a user follows their own.
export default function NotificationBell({ onOpenHistory }) {
  const { user, accessToken } = useAuth();
  const [data, setData] = useState({ unread: 0, items: [] });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null); // the administrator opens what exactly an action did
  const { setClient } = useClient();
  const [incomplete, setIncomplete] = useState(null); // administrator: the clients with missing information
  const [showIncomplete, setShowIncomplete] = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [matches, setMatches] = useState(null); // the answer to the search, with the text it answers
  const rootRef = useRef(null);

  // Polices non signées whose date de rappel has come (the user's own; every user's for the administrator).
  const [reminders, setReminders] = useState([]);
  const [signError, setSignError] = useState('');
  const load = useCallback(() => {
    if (!accessToken) return Promise.resolve();
    listSignatureReminders(accessToken).then((body) => setReminders(body.items || [])).catch(() => {});
    return listNotifications(accessToken, user.isAdmin ? 100 : 30).then((body) => { setData(body); setError(''); }).catch((loadError) => setError(loadError.message));
  }, [accessToken, user.isAdmin]);
  async function markSigned(numInt) {
    setSignError('');
    try {
      await setPoliceSignature(accessToken, numInt, { signee: true });
      setReminders((current) => current.filter((item) => item.num_int !== numInt));
    } catch (markError) { setSignError(markError.message); }
  }

  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [load]);

  // Read once per opening of the workspace and at each opening of the panel: it does not change every 30 seconds.
  const loadIncomplete = useCallback(() => {
    if (!user.isAdmin || !accessToken) return;
    listIncompleteClients(accessToken).then(setIncomplete).catch(() => setIncomplete(null));
  }, [accessToken, user.isAdmin]);
  useEffect(() => { loadIncomplete(); }, [loadIncomplete]);

  // The search runs on the server: the panel only holds the latest clients, the one searched may be further down the list.
  const searchText = clientSearch.trim();
  useEffect(() => {
    if (!searchText || !accessToken) { setMatches(null); return undefined; }
    let outdated = false;
    const timer = setTimeout(() => {
      listIncompleteClients(accessToken, searchText)
        .then((body) => { if (!outdated) setMatches({ ...body, search: searchText }); })
        .catch((searchError) => { if (!outdated) setMatches({ items: [], search: searchText, error: searchError.message }); });
    }, 350);
    return () => { outdated = true; clearTimeout(timer); };
  }, [searchText, accessToken]);
  const answered = searchText && matches?.search === searchText ? matches : null;
  const shownClients = searchText ? answered?.items || [] : incomplete?.items || [];
  const foundCount = answered?.found ?? answered?.items.length ?? 0;

  async function openClient(code) {
    try {
      const record = await getClientByCode(accessToken, code);
      setOpen(false);
      setClient({ ...record, _persisted: true });
      navigate('/clients');
    } catch (openError) {
      setError(openError.message);
    }
  }

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  function toggle() {
    if (open) { setOpen(false); return; }
    setOpen(true);
    loadIncomplete();
    // The list keeps the "new" marks while it is open; the counter is cleared on the server and in the badge.
    load().then(() => {
      setData((current) => ({ ...current, unread: 0 }));
      markNotificationsRead(accessToken).catch(() => {});
    });
  }

  const { unread, items } = data;
  return (
    <div className="notif" ref={rootRef}>
      <button type="button" className={`notif-bell ${unread ? 'has-unread' : ''}`} onClick={toggle} aria-haspopup="true" aria-expanded={open}
        aria-label={unread ? `Notifications : ${unread} nouvelle${unread > 1 ? 's' : ''}` : 'Notifications'} title="Notifications">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
        {unread > 0 && <span className="notif-count">{unread > 99 ? '99+' : unread}</span>}
        {!unread && reminders.length > 0 && <span className="notif-count notif-count-reminder" title="Polices non signées à rappeler">{reminders.length}</span>}
        {!unread && !reminders.length && incomplete?.total > 0 && <span className="notif-alert-dot" title="Clients à compléter" />}
      </button>
      {open && (
        <div className="notif-panel" role="dialog" aria-label="Notifications">
          <div className="notif-head">
            <strong>Notifications</strong>
            <small>{user.isAdmin ? 'Actions de tous les utilisateurs' : 'Vos actions'}</small>
          </div>
          {reminders.length > 0 && <div className="notif-reminders" aria-label="Polices non signées à rappeler">
            <strong>{reminders.length} police{reminders.length > 1 ? 's' : ''} non signée{reminders.length > 1 ? 's' : ''} à rappeler</strong>
            <ul>{reminders.map((item) => <li key={item.num_int}>
              <span><b>{item.num_police || item.num_int}</b>{item.nom_compagnie ? ` · ${item.nom_compagnie}` : ''}
                <small>{item.code_client} {item.nom_client} · rappel du {String(item.date_rappel).split('-').reverse().join('/')}{user.isAdmin && item.utilisateur ? ` · ${item.utilisateur}` : ''}</small></span>
              <button type="button" onClick={() => markSigned(item.num_int)}>Signée</button>
            </li>)}</ul>
            {signError && <small role="alert">{signError}</small>}
          </div>}
          {incomplete?.total > 0 && <div className="notif-incomplete">
            <button type="button" className="notif-incomplete-head" aria-expanded={showIncomplete} onClick={() => setShowIncomplete((value) => !value)}>
              <span><strong>{incomplete.total} client{incomplete.total > 1 ? 's' : ''} à compléter</strong>
                <small>Coordonnées manquantes : {incomplete.coordonnees} · Sans police : {incomplete.sans_police}</small></span>
              <b aria-hidden="true">{showIncomplete ? '▴' : '▾'}</b>
            </button>
            {showIncomplete && <div className="notif-client-search">
              <input type="search" value={clientSearch} onChange={(event) => setClientSearch(event.target.value)} placeholder="Rechercher un client (code ou nom)" aria-label="Rechercher un client à compléter" autoComplete="off" />
              {searchText && <small role="status">{!answered ? 'Recherche…' : answered.error || `${foundCount} client${foundCount > 1 ? 's' : ''} trouvé${foundCount > 1 ? 's' : ''}`}</small>}
            </div>}
            {showIncomplete && <ul>
              {shownClients.map((item) => <li key={item.code_client}><button type="button" title="Ouvrir la fiche du client" onClick={() => openClient(item.code_client)}>
                <strong>{item.code_client} · {item.nom_client || 'Client sans nom'}</strong><small>Manque : {item.manques.join(' · ')}</small>
              </button></li>)}
              {answered && !answered.error && !answered.items.length && <li className="notif-incomplete-more">Aucun client à compléter ne correspond à cette recherche.</li>}
              {answered && foundCount > answered.items.length && <li className="notif-incomplete-more">Les {answered.items.length} premiers résultats sont affichés : précisez la recherche.</li>}
              {!searchText && incomplete.total > incomplete.items.length && <li className="notif-incomplete-more">Les {incomplete.items.length} clients les plus récents sont affichés. Utilisez la recherche pour trouver les autres.</li>}
            </ul>}
          </div>}
          <div className="notif-list">
            {error && <p className="notif-empty">{error}</p>}
            {!error && !items.length && <p className="notif-empty">Aucune action enregistrée pour le moment.</p>}
            {items.map((item) => (
              <div className={`notif-item ${item.unread ? 'is-new' : ''}${user.isAdmin ? ' is-clickable' : ''}`} key={item.n}
                {...(user.isAdmin ? { role: 'button', tabIndex: 0, title: 'Voir le détail de l’action', onClick: () => { setOpen(false); setDetail(item.n); }, onKeyDown: (event) => { if (event.key === 'Enter') { setOpen(false); setDetail(item.n); } } } : {})}>
                <span className={`notif-move notif-move-${item.code ?? 0}`}>{item.mvt === 'Suppresion' ? 'Suppression' : item.mvt}</span>
                <div className="notif-copy">
                  <p>{item.design || item.mvt}</p>
                  <small>{user.isAdmin && <b>{item.utilisateur}</b>}{user.isAdmin && ' · '}{when(item)}</small>
                </div>
              </div>
            ))}
          </div>
          {user.isAdmin && onOpenHistory && (
            <button type="button" className="notif-all" onClick={() => { setOpen(false); onOpenHistory(); }}>Voir tout l'historique</button>
          )}
        </div>
      )}
      {detail && <HistoryDetailDialog n={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}
