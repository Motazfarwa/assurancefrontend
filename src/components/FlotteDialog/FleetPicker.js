import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { listFleets } from '../../services/flotteApi';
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

  return createPortal(<div className="client-records-backdrop is-nested flt-nested" role="presentation">
    <section className="client-records-dialog flt-form fp-dialog" role="dialog" aria-modal="true" aria-label="Polices flotte">
      <header><div><span>GESTION DES POLICES</span><h2>Polices flotte</h2></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      <div className="fp-filters">
        <label className="fp-client"><span>Code client</span><input value={client} maxLength={8} placeholder="Tous" onChange={(event) => { setClient(event.target.value); onClientChange?.(event.target.value); }} /></label>
        <label className="fp-search"><span>Rechercher</span><input type="search" value={search} placeholder="N° police, souscripteur, compagnie…" onChange={(event) => setSearch(event.target.value)} /></label>
      </div>
      <div className="fp-body">
        {state.error && <p className="client-records-message is-error" role="alert">{state.error}</p>}
        {!state.loading && !state.error && <div className="fp-count-row"><p className="fp-count">{shown.length} police{shown.length > 1 ? 's' : ''} flotte en vigueur{client ? ` · client ${client}` : ''}</p></div>}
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
                <button type="button" className="fp-open" onClick={() => onPick(item)} aria-label={`Consulter la police flotte ${item.num_police}`}
                  title="Ouvrir les véhicules de la flotte : consulter ou « Envoyer aux assurés »">Consulter / Envoyer</button>
              </td>
            </tr>)}</tbody>
          </table></div>}
      </div>
    </section>
  </div>, document.body);
}
