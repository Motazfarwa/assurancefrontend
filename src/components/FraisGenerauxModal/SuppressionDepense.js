import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { deleteExpense, listDeletableExpenses } from '../../services/fraisApi';
import { showToast } from '../../services/toast';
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

// The « Type de Dépense/Recette » of the legacy screen (TDepense.Typ_dep)
export const EXPENSE_KINDS = [['D', 'Frais Généraux (W. JEMMALI)'], ['T', 'Dépenses techniques'], ['S', 'Sorties diverses'], ['E', 'Recettes diverses'], ['F', 'Frais Généraux (M. JEMMALI)']];
const MODES = { C: 'Chèque', V: 'Virement', E: 'Espèces', T: 'Traite', B: 'Carte bancaire', P: 'Prélèvement' };
const kindLabel = (code) => EXPENSE_KINDS.find(([key]) => key === code)?.[1] || code;
const bankLabel = (item) => [item.code_banque, item.num_compte].filter(Boolean).join(' · ');

// The fields of the legacy screen, in its order
const details = (item) => [
  ['N° Dépense', item.num_dep], ['Date', formatDate(item.date_dep)], ['Mode', MODES[item.mode] || item.mode], ['Montant', fmt(item.montant)],
  ['Nature', item.libelle || item.code_type, true], ['Objet', item.objet, true],
  ['Information Banque', bankLabel(item), true], ['N° Pièce', item.num_piece], ['Date Pièce', formatDate(item.date_piece)],
  ['N° Quit. Ristourne', item.num_quittance], ['N° Police', item.num_police], ['Sinistre', item.sinistre, true],
  ['Code Client', item.code_client], ['Nom Client', item.nom_client],
];

function ExpenseSheet({ item, nature, onClose }) {
  return <div className="jrn-page"><div className="jrn-sheet-frame">
    <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
    <article className="jrn-sheet">
      <header className="jrn-sheet-head">
        <div className="jrn-agency">{AGENCY_PYRAMID.map((line) => <span key={line}>{line}</span>)}</div>
        <div className="jrn-sheet-title"><h1>{nature === 'E' ? 'Recette' : 'Dépense'} N° {item.num_dep}</h1><p>{kindLabel(nature)}</p></div>
        <div className="jrn-agency jrn-printed"><span>Date : {new Date().toLocaleDateString('fr-FR')}</span></div>
      </header>
      <table className="jrn-sheet-table"><tbody>{details(item).map(([label, value]) => <tr key={label}><th>{label}</th><td>{value}</td></tr>)}</tbody></table>
    </article>
  </div></div>;
}

// Module « Suppression dépense technique / diverse et recette diverse » (legacy screen): the type, the dépense chosen by
// its number (or searched), its fields read-only, then Supprimer. One already comptabilisée cannot be deleted.
export default function SuppressionDepenseModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [nature, setNature] = useState('D');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState(null);
  const [selected, setSelected] = useState(null);
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) { if (confirming) setConfirming(false); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, confirming, onClose]);

  useEffect(() => {
    let active = true;
    setItems(null);
    const timer = window.setTimeout(() => {
      listDeletableExpenses(accessToken, { nature, q: search.trim() })
        .then((body) => { if (active) setItems(body.items); })
        .catch((loadError) => { if (active) { setItems([]); setError(loadError.message); } });
    }, search ? 300 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [accessToken, nature, search, reload]);

  // another type or search: what was chosen is no longer on screen, it must not stay deletable
  const narrow = (setter) => (event) => { setter(event.target.value); setSelected(null); setError(''); };
  const word = nature === 'E' ? 'recette' : 'dépense';

  async function remove() {
    setBusy(true); setError('');
    try {
      await deleteExpense(accessToken, nature, selected.num_dep);
      showToast(`La ${word} n° ${selected.num_dep} (${fmt(selected.montant)} DT) a été supprimée.`);
      setSelected(null);
    } catch (deleteError) { setError(deleteError.message); }
    finally { setBusy(false); setConfirming(false); setReload((count) => count + 1); }
  }
  function preview() {
    setError('');
    try { setReport({ popup: openReportWindow(`${word} ${selected.num_dep}`), item: selected, nature }); }
    catch (openError) { setError(openError.message); }
  }

  return <div className="expert-modal-backdrop">
    <section className="catalog-modal frg-modal" role="dialog" aria-modal="true" aria-labelledby="sup-dep-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="sup-dep-title">Suppression dépense technique / diverse et recette diverse</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="catalog-body">
        <div className="catalog-section">
          <div className="frg-grid">
            <label className="catalog-field frg-type"><span>Type de Dépense/Recette</span>
              <select value={nature} onChange={narrow(setNature)} disabled={busy} autoFocus>{EXPENSE_KINDS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
            </label>
            <label className="catalog-field frg-type"><span>Rechercher</span><input value={search} onChange={narrow(setSearch)} disabled={busy} placeholder="N° dépense, objet, pièce, client, sinistre, montant…" autoComplete="off" /></label>
          </div>
          <div className="sup-dep-list">
            <table className="jrn-sheet-table">
              <thead><tr><th>N° Dépense</th><th>Date</th><th>Nature</th><th>Objet</th><th>N° Pièce</th><th>Montant</th></tr></thead>
              <tbody>
                {(items || []).map((item) => <tr key={item.num_dep} className={selected?.num_dep === item.num_dep ? 'is-selected' : undefined} onClick={() => { if (!busy) { setSelected(item); setError(''); } }}>
                  <td><button type="button" className="sup-dep-pick" aria-pressed={selected?.num_dep === item.num_dep} disabled={busy}>{item.num_dep}</button></td><td>{formatDate(item.date_dep)}</td>
                  <td>{item.libelle || item.code_type}</td><td>{item.objet}{item.comptabilise && <small className="sup-dep-done"> · comptabilisée</small>}</td><td>{item.num_piece}</td><td className="num">{fmt(item.montant)}</td>
                </tr>)}
                {items === null && <tr><td colSpan={6} className="jrn-sheet-state">Chargement…</td></tr>}
                {items && !items.length && <tr><td colSpan={6} className="jrn-sheet-state">Aucune {word} trouvée.</td></tr>}
              </tbody>
            </table>
          </div>
          {items?.length === 100 && <p className="jrn-hint">Les 100 plus récentes : recherchez pour en trouver une plus ancienne.</p>}
        </div>

        {selected && <div className="catalog-section" role="group" aria-label={`Détail de la ${word} ${selected.num_dep}`}>
          <div className="frg-grid">{details(selected).map(([label, value, wide]) => <label key={label} className={`catalog-field${wide ? ' frg-type' : ''}`}><span>{label}</span><input value={value ?? ''} readOnly /></label>)}</div>
          {selected.comptabilise && <p className="jrn-hint">Cette dépense est comptabilisée{selected.date_comptabiliser ? ` (${formatDate(selected.date_comptabiliser)})` : ''} : elle ne peut pas être supprimée. Retirez-la d’abord du Journal de dépense.</p>}
        </div>}
        {error && <div className="expert-error catalog-message rst-message" role="alert">{error}</div>}
        {confirming && selected && <div className="sup-dep-confirm" role="alertdialog" aria-label="Confirmer la suppression">
          <p>Supprimer définitivement la {word} n° <b>{selected.num_dep}</b> du {formatDate(selected.date_dep)}, <b>{fmt(selected.montant)} DT</b>{selected.objet ? ` (${selected.objet})` : ''} ?{nature === 'T' && selected.num_quittance ? ` La ristourne ${selected.num_quittance} redeviendra à payer.` : ''}</p>
          <div><button type="button" className="expert-cancel" onClick={() => setConfirming(false)} disabled={busy} autoFocus>Annuler</button><button type="button" className="sup-dep-delete" onClick={remove} disabled={busy}>{busy ? 'Suppression…' : 'Oui, supprimer'}</button></div>
        </div>}
        <div className="frg-actions sup-dep-actions">
          <button type="button" className="sup-dep-delete" onClick={() => setConfirming(true)} disabled={!selected || selected.comptabilise || busy || confirming}>Supprimer</button>
          <button type="button" className="expert-submit" onClick={preview} disabled={!selected || busy}>Aperçu</button>
          <button type="button" className="expert-cancel" onClick={onClose} disabled={busy}>Fermer</button>
        </div>
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`${report.nature === 'E' ? 'Recette' : 'Dépense'} ${report.item.num_dep}`} onClose={() => setReport(null)}>
      <ExpenseSheet item={report.item} nature={report.nature} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
