import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { getFleet, listFleets } from '../../services/flotteApi';
import FlottePrint from './FlottePrint';
import '../../pages/ClientManagement/ClientManagementPage.css';
import './FlotteDialog.css';

const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—');

// « Consulter police flotte » with no police flotte shown: the polices flotte (those of the client typed, else all of
// them), one chosen opens its vehicles (polices fictives, each with its own client).
// onClientChange(code): the code client typed, so that the list comes back with it (after a police flotte was consulted).
export default function FleetPicker({ codeClient = '', onPick, onClose, onClientChange }) {
  const { accessToken } = useAuth();
  const [client, setClient] = useState(String(codeClient || '').trim());
  const [state, setState] = useState({ loading: true, error: '', items: [] });
  const [search, setSearch] = useState('');
  // « Envoyer »: the police(s) flotte with the vehicles of each fleet, as a PDF, its sending window open
  const [sending, setSending] = useState(null); // { client, fleets }
  const [preparing, setPreparing] = useState(''); // the num_int being read (or 'tous')
  const [sendError, setSendError] = useState('');

  // the PDF open: Escape closes it (and only it), not the windows behind; its sending window is closed by its buttons
  useEffect(() => {
    if (!sending) return undefined;
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopImmediatePropagation();
      if (!document.querySelector('.qprint-send-backdrop')) setSending(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sending]);

  async function send(items, key) {
    setPreparing(key); setSendError('');
    try {
      const fleets = await Promise.all(items.map((item) => getFleet(accessToken, item.num_int)));
      const first = items[0];
      setSending({ client: { code: String(first.code_client || '').trim(), nom: String(first.nom_client || '').trim() }, fleets });
    } catch (error) { setSendError(error.message); }
    finally { setPreparing(''); }
  }

  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    const timer = setTimeout(() => listFleets(accessToken, client)
      .then((body) => { if (active) setState({ loading: false, error: '', items: body.items || [] }); })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, items: [] }); }), 300);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, client]);

  const inForce = (etat) => ['AN', 'RV'].includes(String(etat || '').trim().toUpperCase());
  // only the polices flotte en vigueur: état AN / RV and not expired (as in Gestion des polices)
  const todayText = new Date().toLocaleDateString('sv-SE');
  const enVigueur = (item) => inForce(item.etat) && (!item.expiration || String(item.expiration).slice(0, 10) >= todayText);
  const text = search.trim().toLocaleLowerCase();
  const inForceItems = state.items.filter(enVigueur);
  const shown = text ? inForceItems.filter((item) => `${item.num_police} ${item.code_client} ${item.nom_client} ${item.nom_compagnie}`.toLocaleLowerCase().includes(text)) : inForceItems;
  // every police shown to one client at once: the polices flotte of a single souscripteur, the oldest first
  const oneClient = shown.length > 1 && new Set(shown.map((item) => String(item.code_client || '').trim())).size === 1;
  const oldestFirst = [...shown].sort((a, b) => String(a.effet || '').localeCompare(String(b.effet || '')));

  return createPortal(<div className="client-records-backdrop is-nested flt-nested" role="presentation">
    <section className="client-records-dialog flt-form fp-dialog" role="dialog" aria-modal="true" aria-label="Polices flotte">
      <header><div><span>GESTION DES POLICES</span><h2>Polices flotte</h2></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      <div className="fp-filters">
        <label className="fp-client"><span>Code client</span><input value={client} maxLength={8} placeholder="Tous" onChange={(event) => { setClient(event.target.value); onClientChange?.(event.target.value); }} /></label>
        <label className="fp-search"><span>Rechercher</span><input type="search" value={search} placeholder="N° police, souscripteur, compagnie…" onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      <div className="fp-body">
        {state.error && <p className="client-records-message is-error" role="alert">{state.error}</p>}
        {sendError && <p className="client-records-message is-error" role="alert">{sendError}</p>}
        {!state.loading && !state.error && <div className="fp-count-row"><p className="fp-count">{shown.length} police{shown.length > 1 ? 's' : ''} flotte en vigueur{client ? ` · client ${client}` : ''}</p>
          {oneClient && <button type="button" className="fp-open fp-send" onClick={() => send(oldestFirst, 'tous')} disabled={Boolean(preparing)}
            title="Envoyer au client toutes ces polices flotte, chacune avec les véhicules de sa flotte">{preparing === 'tous' ? 'Préparation…' : `Envoyer les ${shown.length} polices`}</button>}</div>}
        {state.loading ? <p className="fp-empty">Chargement…</p> : shown.length === 0 ? <p className="fp-empty">Aucune police flotte en vigueur{client ? ` pour le client ${client}` : ''}.</p>
          : <div className="fp-table-wrap"><table className="fp-table">
            <thead><tr><th>N° Police</th><th>Souscripteur</th><th>Compagnie</th><th>Etat</th><th>Effet</th><th>Expiration</th><th className="is-number">Véhicules</th><th aria-label="Action" /></tr></thead>
            <tbody>{shown.map((item) => <tr key={item.num_int}>
              <td className="fp-num">{item.num_police}</td>
              <td><span className="fp-client-name">{item.code_client} {item.nom_client}</span></td>
              <td>{item.nom_compagnie}</td>
              <td><span className={`fp-etat ${inForce(item.etat) ? 'is-active' : 'is-other'}`}>{item.etat || '—'}</span></td>
              <td className="fp-date">{formatDate(item.effet)}</td><td className="fp-date">{formatDate(item.expiration)}</td>
              <td className="is-number"><span className="fp-vehicles" title="Véhicules dans la flotte / en tout">{item.vehicules_actifs} / {item.vehicules}</span></td>
              <td className="fp-action">
                <button type="button" className="fp-open fp-send" onClick={() => send([item], item.num_int)} disabled={Boolean(preparing)} aria-label={`Envoyer la police flotte ${item.num_police}`}
                  title="Envoyer au client la police flotte avec les véhicules de la flotte (WhatsApp / mail)">{preparing === item.num_int ? 'Préparation…' : 'Envoyer'}</button>
                <button type="button" className="fp-open" onClick={() => onPick(item)} aria-label={`Consulter la police flotte ${item.num_police}`}>Consulter</button>
              </td>
            </tr>)}</tbody>
          </table></div>}
      </div>
    </section>
    {sending && <FlottePrint client={sending.client} fleets={sending.fleets} sendFirst onClose={() => setSending(null)} />}
  </div>, document.body);
}
