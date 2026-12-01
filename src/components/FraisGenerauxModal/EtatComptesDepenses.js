import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getExpenseAccount, listExpenseAccounts } from '../../services/fraisApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../CompanyManagementModal/CompanyManagementModal.css';
import '../RistourneModal/RistourneModal.css';
import '../JournalModal/JournalModal.css';
import './FraisGenerauxModal.css';
import { AGENCY_PYRAMID } from '../../data/agencyInfo';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt = (value) => money.format(Number(value || 0));
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const iso = (day) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const today = () => iso(new Date());
const monthStart = () => `${today().slice(0, 8)}01`;

// The printable « Mouvement Comptes Dépense » of one compte (legacy ImpMvtCompte): solde de départ, the movements
// (date, libellé, débit, crédit, nature, N° chèque & banque), the totals and the solde.
function CompteSheet({ codeType, debut, fin, onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  useEffect(() => {
    let active = true;
    getExpenseAccount(accessToken, { code_type: codeType, debut, fin })
      .then((data) => { if (active) setState({ loading: false, error: '', data }); })
      .catch((loadError) => { if (active) setState({ loading: false, error: loadError.message, data: null }); });
    return () => { active = false; };
  }, [accessToken, codeType, debut, fin]);
  const { data } = state;
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()} disabled={!data}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet">
        <header className="jrn-sheet-head">
          <div className="jrn-agency">{AGENCY_PYRAMID.map((line) => <span key={line}>{line}</span>)}</div>
          <div className="jrn-sheet-title"><h1>Mouvement Comptes Dépense</h1><p>Période du {formatDate(debut)} au {formatDate(fin)}</p></div>
          <div className="jrn-agency jrn-printed"><span>Date : {formatDate(today())}</span></div>
        </header>
        {state.loading ? <p className="jrn-sheet-state">Chargement…</p> : state.error ? <p className="jrn-sheet-state" role="alert">{state.error}</p> : <>
          <div className="frg-compte-head">
            <p><b>Compte :</b> <span>{data.compte.libelle}</span></p>
            <p><b>Solde de départ :</b> <span>{fmt(data.solde_depart)}</span></p>
          </div>
          <table className="jrn-sheet-table frg-compte-table">
            <thead><tr><th>Date</th><th>Libellé</th><th>Mont. Débit</th><th>Mont. Créd</th><th>Nature</th><th>N° Chèque</th><th>Banque</th></tr></thead>
            <tbody>
              {data.items.map((item) => <tr key={`${item.nature}-${item.num_dep}`}>
                <td>{formatDate(item.date_dep)}</td><td>{item.libelle}</td>
                <td className="num">{fmt(item.debit)}</td><td className="num">{fmt(item.credit)}</td>
                <td>{item.mode_libelle}</td><td>{item.num_piece}</td><td>{item.code_banque}</td>
              </tr>)}
              {!data.items.length && <tr><td colSpan={7} className="jrn-sheet-state">Aucun mouvement sur la période.</td></tr>}
            </tbody>
            <tfoot><tr>
              <td colSpan={2}>Total ({data.items.length} mouvement{data.items.length > 1 ? 's' : ''})</td>
              <td className="num">{fmt(data.total_debit)}</td><td className="num">{fmt(data.total_credit)}</td>
              <td colSpan={2}>Solde :</td><td className="num">{fmt(data.solde)}</td>
            </tr></tfoot>
          </table>
        </>}
      </article>
    </div>
  </div>;
}

// Module « Etat détaillé des comptes dépenses »: a compte dépense (type of frais) and a period, its movements as an
// aperçu in a tab of its own.
export default function EtatComptesDepensesModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [comptes, setComptes] = useState(null);
  const [codeType, setCodeType] = useState('');
  const [period, setPeriod] = useState({ debut: monthStart(), fin: today() });
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    let active = true;
    listExpenseAccounts(accessToken)
      .then((rows) => { if (active) { setComptes(rows); setCodeType((current) => current || rows[0]?.code_type || ''); } })
      .catch((loadError) => { if (active) { setComptes([]); setError(loadError.message); } });
    return () => { active = false; };
  }, [accessToken]);

  const reversed = Boolean(period.debut && period.fin && period.fin < period.debut);
  const label = comptes?.find((item) => item.code_type === codeType)?.libelle || codeType;
  function preview() {
    setError('');
    try { setReport({ popup: openReportWindow(`Mouvement ${label}`), codeType, ...period }); }
    catch (openError) { setError(openError.message); }
  }

  return <div className="expert-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="catalog-modal frg-modal" role="dialog" aria-modal="true" aria-labelledby="frg-compte-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="frg-compte-title">Etat détaillé des comptes dépenses</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="catalog-body">
        <div className="catalog-section frg-preview">
          <label className="catalog-field"><span>Date début</span><input type="date" value={period.debut} onChange={(event) => setPeriod((value) => ({ ...value, debut: event.target.value }))} /></label>
          <label className="catalog-field"><span>Date fin</span><input type="date" value={period.fin} min={period.debut} onChange={(event) => setPeriod((value) => ({ ...value, fin: event.target.value }))} /></label>
          <label className="catalog-field frg-compte-field"><span>Compte dépense</span>
            <select value={codeType} onChange={(event) => setCodeType(event.target.value)} disabled={!comptes?.length}>
              {comptes === null && <option value="">Chargement…</option>}
              {(comptes || []).map((item) => <option key={item.code_type} value={item.code_type}>{item.code_type} · {item.libelle}</option>)}
            </select>
          </label>
          <button type="button" className="expert-submit" onClick={preview} disabled={!codeType || !period.debut || !period.fin || reversed}>Aperçu</button>
        </div>
        {reversed && <div className="expert-error catalog-message rst-message" role="alert">La date de fin précède la date de début.</div>}
        {error && <div className="expert-error catalog-message rst-message" role="alert">{error}</div>}
        <p className="jrn-hint">Les mouvements d’un compte (type de frais) sur la période : les dépenses au débit, les recettes au crédit, avec le solde de départ (tous les mouvements avant la date de début) et le solde.</p>
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`Mouvement ${label} du ${formatDate(report.debut)} au ${formatDate(report.fin)}`} onClose={() => setReport(null)}>
      <CompteSheet codeType={report.codeType} debut={report.debut} fin={report.fin} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
