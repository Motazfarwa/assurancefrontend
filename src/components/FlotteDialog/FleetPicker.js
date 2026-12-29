import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { listFleets } from '../../services/flotteApi';
import '../../pages/ClientManagement/ClientManagementPage.css';
import './FlotteDialog.css';

const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '—');

// « Consulter police flotte » with no police flotte shown: the polices flotte (those of the client typed, else all of
// them), one chosen opens its vehicles (polices fictives, each with its own client).
export default function FleetPicker({ codeClient = '', onPick, onClose }) {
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

  const text = search.trim().toLocaleLowerCase();
  const shown = text ? state.items.filter((item) => `${item.num_police} ${item.code_client} ${item.nom_client} ${item.nom_compagnie}`.toLocaleLowerCase().includes(text)) : state.items;

  return createPortal(<div className="client-records-backdrop is-nested flt-nested" role="presentation">
    <section className="client-records-dialog flt-form" role="dialog" aria-modal="true" aria-label="Polices flotte">
      <header><div><span>GESTION DES POLICES</span><h2>Polices flotte</h2></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      <div className="flt-form-body">
        <div className="flt-grid">
          <label><span>Code client</span><input value={client} maxLength={8} placeholder="Tous" onChange={(event) => setClient(event.target.value)} /></label>
          <label className="is-wide"><span>Rechercher</span><input value={search} placeholder="N° police, souscripteur, compagnie…" onChange={(event) => setSearch(event.target.value)} /></label>
        </div>
        {state.error && <p className="client-records-message is-error" role="alert">{state.error}</p>}
        {state.loading ? <p className="flt-hint">Chargement…</p> : shown.length === 0 ? <p className="flt-hint">Aucune police flotte{client ? ` pour le client ${client}` : ''}.</p>
          : <div className="pf-receipts-wrap"><table className="pf-receipts">
            <thead><tr><th>N° Police</th><th>Souscripteur</th><th>Compagnie</th><th>Etat</th><th>Effet</th><th>Expiration</th><th className="is-number">Véhicules</th><th /></tr></thead>
            <tbody>{shown.map((item) => <tr key={item.num_int}>
              <td><b>{item.num_police}</b></td><td>{item.code_client} {item.nom_client}</td><td>{item.nom_compagnie}</td><td>{item.etat}</td>
              <td>{formatDate(item.effet)}</td><td>{formatDate(item.expiration)}</td>
              <td className="is-number" title="Dans la flotte / en tout">{item.vehicules_actifs} / {item.vehicules}</td>
              <td><button type="button" className="pf-link-button" onClick={() => onPick(item)} aria-label={`Consulter la police flotte ${item.num_police}`}>Consulter</button></td>
            </tr>)}</tbody>
          </table></div>}
      </div>
    </section>
  </div>, document.body);
}
