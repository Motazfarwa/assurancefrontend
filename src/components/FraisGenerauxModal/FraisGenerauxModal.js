import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { createFrais, getFraisOptions, getNextExpenseNumber, listFrais } from '../../services/fraisApi';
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
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 8)}01`;

const codeOf = (item) => String(item.code_type || '').trim();
// Frais généraux: the dépenses frais généraux (D) and the commissions received (RCOMM: the recettes E other than E01);
// not the recettes diverses (E01), the sorties diverses, the sinistres and the ristournes.
export const inRecap = (item) => item.nature === 'D' || (item.nature === 'E' && codeOf(item) !== 'E01');

// The natures of the états: `api` is the nature asked to the backend, `keep` the rows kept of it, `both` the Dépense and
// Recette columns, `recette` a Recette column only, `technique` the police, client and N° sinistre / ristourne columns.
// Module 401: Frais généraux, Dépense frais généraux, Commission. Module 407: Recettes diverses (E01 only), Sorties
// diverses, Sinistres et ristournes (R: the règlements sinistre / ristourne, the dépenses techniques, nature T in the rows).
export const ETAT_NATURES = {
  F: { label: 'Frais généraux', api: 'T', keep: inRecap, both: true },
  D: { label: 'Dépense frais généraux', api: 'D' },
  C: { label: 'Commission', api: 'E', keep: (item) => item.nature === 'E' && codeOf(item) !== 'E01', recette: true },
  E: { label: 'Recettes diverses', api: 'E', keep: (item) => item.nature === 'E' && codeOf(item) === 'E01', recette: true },
  S: { label: 'Sorties diverses', api: 'S' },
  R: { label: 'Sinistres et ristournes', api: 'R', technique: true },
};
export const ETAT_MODULES = {
  401: { title: 'État frais généraux / Dépense frais généraux / Commission', natures: ['F', 'D', 'C'] },
  407: { title: 'État recettes diverses / Sorties diverses / Sinistres et ristournes', natures: ['E', 'S', 'R'] },
};
// The sub-totals of « Frais généraux » (detailed): the dépenses, then the commissions.
const ROW_NATURES = [['D', 'Dépense frais généraux', (item) => item.nature === 'D'], ['C', 'Commission', (item) => item.nature === 'E']];

const entry = (nature = 'D', banque = '') => ({ nature, code_type: '', mode: 'C', date_dep: today(), num_piece: '', code_banque: banque, montant: '', observation: '' });

// The printable list of the frais of a nature over a period, shown in a browser tab of its own.
function FraisSheet({ nature, natureLabel, debut, fin, options, presentation = 'detail', onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const modeLabel = (code) => options?.modes.find((mode) => mode.code === code)?.libelle || code;

  const spec = ETAT_NATURES[nature];
  useEffect(() => {
    let active = true;
    const { api, keep } = ETAT_NATURES[nature];
    listFrais(accessToken, { nature: api, debut, fin })
      .then((body) => {
        // the rows kept, and the totals of those rows
        const items = keep ? (body.items || []).filter(keep) : (body.items || []);
        const sum = (rows) => rows.reduce((total, item) => total + Number(item.montant || 0), 0);
        const data = { ...body, items, total: sum(items), total_recettes: sum(items.filter((item) => item.nature === 'E')), total_depenses: sum(items.filter((item) => item.nature !== 'E')) };
        if (active) setState({ loading: false, error: '', data });
      })
      .catch((loadError) => { if (active) setState({ loading: false, error: loadError.message, data: null }); });
    return () => { active = false; };
  }, [accessToken, nature, debut, fin]);

  const { data } = state;
  // The printed état: in the order of the dates (the oldest first), then of the N°.
  const byDate = (items) => [...items].sort((a, b) => String(a.date_dep || '').slice(0, 10).localeCompare(String(b.date_dep || '').slice(0, 10)) || Number(a.num_dep) - Number(b.num_dep));
  // Frais généraux: after Observation, the amount in « Dépense » or in « Recette » (the other one left empty), each column
  // with its total, and before it the total of the dépenses and of the commissions. Commission, Recettes diverses: a
  // « Recette » column; another nature: a « Dépense » column. Sinistres et ristournes: the police, the client and the N°
  // of the sinistre or of the ristourne too.
  const both = Boolean(spec.both);
  const technique = Boolean(spec.technique);
  const columns = both ? 9 : technique ? 11 : 8;
  const isRecette = (item) => item.nature === 'E';
  if (presentation === 'global') return <FraisRecap nature={nature} debut={debut} fin={fin} state={state} onClose={onClose} />;
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()} disabled={!data}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet">
        <header className="jrn-sheet-head">
          <div className="jrn-agency">{AGENCY_PYRAMID.map((line) => <span key={line}>{line}</span>)}</div>
          <div className="jrn-sheet-title"><h1>{natureLabel}</h1><p>Période du {formatDate(debut)} au {formatDate(fin)}</p></div>
          <div className="jrn-agency jrn-printed"><span>Date : {formatDate(today())}</span></div>
        </header>
        {state.loading ? <p className="jrn-sheet-state">Chargement…</p> : state.error ? <p className="jrn-sheet-state" role="alert">{state.error}</p> : <table className="jrn-sheet-table frg-sheet-table">
          <thead><tr><th>N°</th><th>Date</th><th>Type frais</th><th>Mode</th><th>N° pièce</th><th>Compte</th>{technique && <><th>N° police</th><th>Client</th><th>N° sinistre / ristourne</th></>}<th>Observation</th>
            {both ? <><th>Dépense</th><th>Recette</th></> : <th>{spec.recette ? 'Recette' : 'Dépense'}</th>}</tr></thead>
          <tbody>
            {byDate(data.items).map((item) => <tr key={`${item.nature}-${item.num_dep}`}>
              <td>{item.num_dep}</td><td>{formatDate(item.date_dep)}</td>
              <td>{item.libelle || item.code_type}</td><td>{modeLabel(item.mode)}</td><td>{item.num_piece}</td><td>{item.code_banque}</td>{technique && <><td>{item.num_police}</td><td>{[item.code_client, item.nom_client].filter(Boolean).join(' ')}</td><td>{item.reference}</td></>}<td>{item.observation}</td>
              {both ? <>
                <td className="num">{isRecette(item) ? '' : fmt(item.montant)}</td>
                <td className="num">{isRecette(item) ? fmt(item.montant) : ''}</td>
              </> : <td className="num">{fmt(item.montant)}</td>}
            </tr>)}
            {!data.items.length && <tr><td colSpan={columns} className="jrn-sheet-state">Aucun frais sur la période.</td></tr>}
          </tbody>
          <tfoot>
            {both && ROW_NATURES.map(([code, label, matches]) => {
              const rows = data.items.filter(matches);
              const total = rows.reduce((sum, item) => sum + Number(item.montant || 0), 0);
              return rows.length > 0 && <tr key={code}><td colSpan={7}>{label} ({rows.length})</td><td className="num">{code === 'E' ? '' : fmt(total)}</td><td className="num">{code === 'E' ? fmt(total) : ''}</td></tr>;
            })}
            {both ? <tr>
              <td colSpan={7}>Total ({data.items.filter((item) => !isRecette(item)).length} dépense(s), {data.items.filter(isRecette).length} recette(s))</td>
              <td className="num">{fmt(data.total_depenses)}</td><td className="num">{fmt(data.total_recettes)}</td>
            </tr> : <tr><td colSpan={columns - 1}>Total ({data.items.length} {spec.recette ? 'recette(s)' : 'dépense(s)'})</td><td className="num">{fmt(data.total)}</td></tr>}
          </tfoot>
        </table>}
      </article>
    </div>
  </div>;
}

// Global: as the legacy « Etat recap des frais généraux », the total recette, total dépense and solde, then one line
// per type of frais (code, nature, cumul of the period), in the order of the codes. The rows are already those of the
// nature (Frais généraux: the dépenses and the commissions), the totals those of the lines shown.
function FraisRecap({ nature, debut, fin, state, onClose }) {
  const { data } = state;
  const spec = ETAT_NATURES[nature];
  const items = data?.items || [];
  const groups = Object.values(items.reduce((acc, item) => {
    const code = String(item.code_type || '').trim();
    const group = acc[code] || (acc[code] = { code, libelle: item.libelle || code, cumul: 0 });
    group.cumul += Number(item.montant || 0);
    return acc;
  }, {})).sort((a, b) => a.code.localeCompare(b.code, 'fr', { numeric: true }));
  const recettes = Number(data?.total_recettes || 0);
  const depenses = Number(data?.total_depenses || 0);
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()} disabled={!data}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet">
        <header className="jrn-sheet-head">
          <div className="jrn-agency">{AGENCY_PYRAMID.map((line) => <span key={line}>{line}</span>)}</div>
          <div className="jrn-sheet-title"><h1>{nature === 'F' ? 'ETAT RECAP DES FRAIS GENERAUX' : `ETAT RECAP : ${spec.label.toUpperCase()}`}</h1><p>Période du {formatDate(debut)} au {formatDate(fin)}</p></div>
          <div className="jrn-agency jrn-printed"><span>Date : {formatDate(today())}</span></div>
        </header>
        {state.loading ? <p className="jrn-sheet-state">Chargement…</p> : state.error ? <p className="jrn-sheet-state" role="alert">{state.error}</p> : <>
          <div className="frg-recap-totals">
            {(spec.both || spec.recette) && <span><b>Total recette :</b> {fmt(recettes)}</span>}
            {!spec.recette && <span><b>Total dépense :</b> {fmt(depenses)}</span>}
            {spec.both && <span><b>Solde :</b> {fmt(recettes - depenses)}</span>}
          </div>
          <table className="jrn-sheet-table frg-recap-table">
            <thead><tr><th>Cd</th><th>Nature</th><th>Cumul</th></tr></thead>
            <tbody>
              {groups.map((group) => <tr key={group.code}><td>{group.code}</td><td>{group.libelle}</td><td className="num">{fmt(group.cumul)}</td></tr>)}
              {!groups.length && <tr><td colSpan={3} className="jrn-sheet-state">Aucun frais sur la période.</td></tr>}
            </tbody>
          </table>
        </>}
      </article>
    </div>
  </div>;
}

// Module 401, the état of the frais généraux (dépenses and commissions), and module 407, the état of the recettes
// diverses, sorties diverses, sinistres et ristournes: one nature over a period, as an aperçu in a tab of its own (they
// are entered in the modules 400, 404, 406 and 408).
export function AfficherFraisModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const etat = ETAT_MODULES[moduleId] || ETAT_MODULES[401];
  const [options, setOptions] = useState(null);
  const [nature, setNature] = useState(etat.natures[0]); // the first nature of the module by default
  const [presentation, setPresentation] = useState('detail'); // détaillé: every frais; global: the cumul per type
  const [period, setPeriod] = useState({ debut: monthStart(), fin: today() });
  const [report, setReport] = useState(null); // { popup, nature, debut, fin } of the open aperçu
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let active = true;
    getFraisOptions(accessToken).then((body) => { if (active) setOptions(body); }).catch((loadError) => { if (active) setError(loadError.message); });
    return () => { active = false; };
  }, [accessToken]);

  const natureLabel = (code) => ETAT_NATURES[code]?.label || 'Frais généraux';
  const reversed = Boolean(period.debut && period.fin && period.fin < period.debut);

  // The aperçu opens in a browser tab of its own; a new aperçu replaces the previous tab (NewWindow closes it).
  function preview() {
    setError('');
    try { setReport({ popup: openReportWindow(natureLabel(nature)), nature, presentation, ...period }); }
    catch (openError) { setError(openError.message); }
  }

  return <div className="expert-modal-backdrop">
    <section className="catalog-modal frg-modal" role="dialog" aria-modal="true" aria-labelledby="frg-list-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="frg-list-title" className="frg-long-title">{etat.title}</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="catalog-body">
        <div className="catalog-section frg-preview">
          <label className="catalog-field"><span>Nature</span>
            <select value={nature} onChange={(event) => setNature(event.target.value)} disabled={!options} autoFocus>{etat.natures.map((code) => <option key={code} value={code}>{ETAT_NATURES[code].label}</option>)}</select>
          </label>
          <label className="catalog-field"><span>Présentation</span>
            <select value={presentation} onChange={(event) => setPresentation(event.target.value)}><option value="detail">Détaillé</option><option value="global">Global</option></select>
          </label>
          <label className="catalog-field"><span>Du</span><input type="date" value={period.debut} onChange={(event) => setPeriod((value) => ({ ...value, debut: event.target.value }))} /></label>
          <label className="catalog-field"><span>Au</span><input type="date" value={period.fin} min={period.debut} onChange={(event) => setPeriod((value) => ({ ...value, fin: event.target.value }))} /></label>
          <button type="button" className="expert-submit" onClick={preview} disabled={!options || !period.debut || !period.fin || reversed}>Aperçu</button>
        </div>
        {reversed && <div className="expert-error catalog-message rst-message" role="alert">La date de fin précède la date de début.</div>}
        {error && <div className="expert-error catalog-message rst-message" role="alert">{error}</div>}
        <p className="jrn-hint">{moduleId === '407' || moduleId === 407
          ? 'Recettes diverses (type E01), sorties diverses ou sinistres et ristournes sur la période (date de la dépense), avec le type, le mode, la pièce et le compte.'
          : '« Frais généraux » : les dépenses frais généraux et les commissions (recettes sauf E01) ensemble, avec le total de chacune ; « Dépense frais généraux » ou « Commission » seules.'} « Global » : le récapitulatif, le cumul de chaque type.</p>
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`${natureLabel(report.nature)} du ${formatDate(report.debut)} au ${formatDate(report.fin)}`} onClose={() => setReport(null)}>
      <FraisSheet nature={report.nature} natureLabel={natureLabel(report.nature)} debut={report.debut} fin={report.fin} options={options} presentation={report.presentation} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}

// The three entry modules of TDepense natures: frais généraux (400), sorties diverses (404), recettes diverses (406).
export const ENTRY_TITLES = { D: 'Saisie frais généraux', S: 'Saisie sorties diverses', E: 'Saisie recettes diverses' };

// Module "Saisie frais généraux" (or sorties / recettes diverses): the agency's expenses (salaires, loyers, téléphone…),
// entered by type, one nature per module (they are listed in the module 401).
export default function FraisGenerauxModal({ moduleId, nature: natureCode = 'D', onClose }) {
  const { accessToken } = useAuth();
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(() => entry(natureCode));
  const [nextNumber, setNextNumber] = useState(null); // the N° dépense the entry gets (given at the save)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const typeRef = useRef(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  useEffect(() => {
    let active = true;
    getFraisOptions(accessToken)
      .then((body) => { if (!active) return; setOptions(body); setForm((values) => ({ ...values, code_banque: body.banque_par_nature?.[values.nature] || '' })); })
      .catch((loadError) => { if (active) setError(loadError.message); });
    getNextExpenseNumber(accessToken, natureCode).then((body) => { if (active) setNextNumber(body.num_dep); }).catch(() => {});
    return () => { active = false; };
  }, [accessToken, natureCode]);

  const nature = options?.natures.find((item) => item.code === form.nature);
  // Frais Généraux: only the accounts of the frais généraux; a sortie or a recette diverse: all the accounts
  const banks = (options?.banques || []).filter((bank) => form.nature !== 'D' || bank.frais_generaux !== false);
  const typeLabel = (code) => nature?.types.find((type) => type.code_type === code)?.libelle || code;

  function change(event) {
    const { name, value } = event.target;
    setForm((values) => ({ ...values, [name]: value }));
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await createFrais(accessToken, { ...form, montant: Math.round(Number(form.montant) * 1000) / 1000, date_piece: null });
      setNotice(`${natureCode === 'E' ? 'Recette' : natureCode === 'S' ? 'Sortie' : 'Frais'} n° ${saved.num_dep} enregistré${natureCode === 'D' ? '' : 'e'} : ${typeLabel(form.code_type)}, ${fmt(form.montant)} DT.`);
      setNextNumber(saved.num_dep + 1);
      setForm((values) => ({ ...entry(values.nature, values.code_banque), mode: values.mode, date_dep: values.date_dep }));
      typeRef.current?.focus();
    } catch (saveError) { setError(saveError.message); }
    finally { setBusy(false); }
  }

  return <div className="expert-modal-backdrop">
    <section className="catalog-modal frg-modal" role="dialog" aria-modal="true" aria-labelledby="frg-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="frg-title">{ENTRY_TITLES[natureCode] || ENTRY_TITLES.D}</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="catalog-body">
        <form className="catalog-section" onSubmit={save}>
          <div className="frg-grid">
            <label className="catalog-field"><span>Nature frais</span><input value={nature?.libelle || ''} readOnly tabIndex={-1} /></label>
            <label className="catalog-field frg-type"><span>Type frais</span>
              <select ref={typeRef} name="code_type" value={form.code_type} onChange={change} required disabled={!options} autoFocus>
                <option value="">Choisir le type de frais…</option>
                {nature?.types.map((type) => <option key={type.code_type} value={type.code_type}>{type.libelle}</option>)}
              </select>
            </label>
            <label className="catalog-field"><span>Mode paiement</span>
              <select name="mode" value={form.mode} onChange={change} disabled={!options}>{options?.modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.libelle}</option>)}</select>
            </label>
            {/* given at the save (under a lock): another user saving first takes it, this entry gets the following one */}
            <label className="catalog-field"><span>N° dépense</span><input value={nextNumber ?? ''} readOnly tabIndex={-1} title="Numéro attribué à l'enregistrement" /></label>
            <label className="catalog-field"><span>N° pièce</span><input name="num_piece" value={form.num_piece} onChange={change} maxLength={20} autoComplete="off" /></label>
            <label className="catalog-field"><span>Date</span><input type="date" name="date_dep" value={form.date_dep} onChange={change} required /></label>
            <label className="catalog-field"><span>Compte (banque)</span>
              <select name="code_banque" value={form.code_banque} onChange={change} disabled={!options}>
                <option value="">—</option>
                {banks.map((bank) => <option key={bank.code_banque} value={bank.code_banque}>{bank.code_banque}{bank.nom_banque && bank.nom_banque !== bank.code_banque ? ` · ${bank.nom_banque}` : ''}</option>)}
              </select>
            </label>
            <label className="catalog-field"><span>Montant (DT)</span><input type="number" name="montant" value={form.montant} onChange={change} step="0.001" min="0.001" required /></label>
            <label className="catalog-field frg-obs"><span>Observation</span><input name="observation" value={form.observation} onChange={change} maxLength={50} placeholder="Ex. SALAIRE 10/2026, FACTURE STEG…" /></label>
          </div>
          <div className="frg-actions"><button type="submit" className="expert-submit" disabled={busy || !options}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></div>
        </form>

        {error && <div className="expert-error catalog-message rst-message" role="alert">{error}</div>}
        {notice && <div className="catalog-notice" role="status">{notice}</div>}
        <div className="rst-spacer" />
      </div>
    </section>
  </div>;
}
