import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getTaxDeclaration, saveTaxDeclaration } from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../JournalModal/JournalModal.css';
import './DeclarationImpotModal.css';

const MONTHS = ['JANVIER', 'FÉVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOÛT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DÉCEMBRE'];
export const TFP_RATE = 0.02;
export const FOPROLOS_RATE = 0.01;
export const TCL_RATE = 0.002;

// 4954.464 -> "4.954,464", as the paper return
export function formatAmount(value) {
  const [whole, decimals] = Math.abs(Number(value || 0)).toFixed(3).split('.');
  return `${Number(value) < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`;
}
// "4.954,464", "4954,464" or "4954.464" -> 4954.464 (NaN when not a number)
export function parseAmount(text) {
  let value = String(text ?? '').replace(/\s/g, '');
  if (!value) return 0;
  if (value.includes(',')) value = value.replace(/\./g, '').replace(',', '.');
  return /^-?\d*\.?\d+$/.test(value) ? Number(value) : NaN;
}
// A tax cut to the millime (4 954,464 × 1 % = 49,544), as the paper return.
export const cut = (value) => Math.floor(Math.round(value * 1e6) / 1e3) / 1000;
const round3 = (value) => Math.round(value * 1000) / 1000;

const previousMonth = (now = new Date()) => {
  const date = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const monthTitle = (mois) => { const [year, month] = mois.split('-'); return `${MONTHS[Number(month) - 1]} ${year}`; };
export const feuilleLabel = (line) => `Feuille de caisse ${line.jour.split('-').reverse().join('-')} "${line.compagnie}"`;

export function computeDeclaration({ salaireBrut, irpp, css, lignes }) {
  const ca = round3(lignes.reduce((total, line) => total + Number(line.montant || 0), 0));
  const tfp = cut(salaireBrut * TFP_RATE);
  const foprolos = cut(salaireBrut * FOPROLOS_RATE);
  const tcl = cut(ca * TCL_RATE);
  return { ca, tfp, foprolos, tcl, total: round3(irpp + tfp + foprolos + tcl + css) };
}

const SALARY_FIELDS = [['salaire_brut', 'Salaire brut'], ['salaire_imposable', 'Salaire imposable'], ['irpp', 'IRPP'], ['css', 'Contribution Sociale de Solidarité']];
const fromFeuilles = (feuilles) => feuilles.map((line) => ({ libelle: feuilleLabel(line), montant: formatAmount(line.montant) }));

// The printed return, laid out as the paper one.
function DeclarationSheet({ mois, header, salary, lignes, totals, onClose }) {
  const table = (head, rows, foot) => <table className="dmi-table">
    <thead><tr>{head.map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((cell, cellIndex) => <td key={cellIndex} className={cellIndex === 0 && head.length === 2 ? '' : 'num'}>{cell}</td>)}</tr>)}</tbody>
    {foot && <tfoot><tr>{foot.map((cell, index) => <td key={index} className={cell === '' ? 'dmi-blank' : 'num'}>{cell}</td>)}</tr></tfoot>}
  </table>;
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet">
        <div className="dmi-who">
          {header.declarant && <p>{header.declarant}</p>}
          {header.matricule_fiscal && <p><u>Mat Fiscal:</u> {header.matricule_fiscal}</p>}
          {header.adresse && <p><u>Adresse:</u> {header.adresse}</p>}
        </div>
        <div className="dmi-title"><p>Déclaration mensuelle d&apos;impôt</p><p>Mois de {monthTitle(mois)}</p></div>
        <h3>** R/S /Salaire</h3>
        {table(['Salaire Brut', 'Salaire imposable', 'IRPP'], [[formatAmount(salary.salaire_brut), formatAmount(salary.salaire_imposable), formatAmount(salary.irpp)]], [formatAmount(salary.salaire_brut), '', formatAmount(salary.irpp)])}
        <h3>** TFP</h3>
        {table(['Assiette', 'Taux', 'Montant'], [[formatAmount(salary.salaire_brut), '2%', formatAmount(totals.tfp)]], [formatAmount(salary.salaire_brut), '', formatAmount(totals.tfp)])}
        <h3>** FOPROLOS</h3>
        {table(['Assiette', 'Taux', 'Montant'], [[formatAmount(salary.salaire_brut), '1%', formatAmount(totals.foprolos)]], [formatAmount(salary.salaire_brut), '', formatAmount(totals.foprolos)])}
        <h3>** Chiffres d&apos;affaires</h3>
        {table(['Chiffres d\'affaires', 'Montant'], lignes.map((line) => [line.libelle, formatAmount(line.montant)]), ['', formatAmount(totals.ca)])}
        <h3>** TCL</h3>
        {table(['CA', 'Taux', 'Montant'], [[formatAmount(totals.ca), '0,2%', formatAmount(totals.tcl)]], [formatAmount(totals.ca), '', formatAmount(totals.tcl)])}
        <h3 className="dmi-recap-title">Récup d&apos;impôt à payer en <span>Mois de {monthTitle(mois)}</span></h3>
        <table className="dmi-table dmi-recap">
          <thead><tr><th>Désignation</th><th>Montant</th></tr></thead>
          <tbody>{[['IRPP', salary.irpp], ['TFP', totals.tfp], ['FOPROLOS', totals.foprolos], ['TCL', totals.tcl], ['Contribution Sociale de Solidarité', salary.css]].map(([label, value]) => <tr key={label}><th>{label}</th><td className="num">{formatAmount(value)}</td></tr>)}</tbody>
          <tfoot><tr><th>Total à payer</th><td className="num">{formatAmount(totals.total)}</td></tr></tfoot>
        </table>
      </article>
    </div>
  </div>;
}

// Module "Déclaration mensuelle d'impôt" (administrator): the month's salaries typed, the chiffre d'affaires taken from
// the feuilles de caisse of the month, TFP, FOPROLOS and TCL computed; saved per month and printed as the paper return.
export default function DeclarationImpotModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [mois, setMois] = useState(previousMonth);
  const [form, setForm] = useState(null); // { declarant, matricule_fiscal, adresse, salaire_brut…, lignes: [{ libelle, montant (text) }] }
  const [feuilles, setFeuilles] = useState([]);
  const [saved, setSaved] = useState(null);
  const [previousSaved, setPreviousSaved] = useState(false);
  const [state, setState] = useState({ loading: false, saving: false, error: '', notice: '' });
  const [report, setReport] = useState(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const load = useCallback(() => {
    if (!/^\d{4}-\d{2}$/.test(mois)) return undefined;
    let active = true;
    setState({ loading: true, saving: false, error: '', notice: '' });
    getTaxDeclaration(accessToken, mois)
      .then((body) => {
        if (!active) return;
        const kept = body.declaration;
        const who = kept || body.declarant || {};
        setFeuilles(body.feuilles || []);
        setSaved(kept);
        setPreviousSaved(!kept && Boolean(body.declarant));
        setForm({
          declarant: who.declarant || '', matricule_fiscal: who.matricule_fiscal || '', adresse: who.adresse || '',
          ...Object.fromEntries(SALARY_FIELDS.map(([key]) => [key, who[key] != null ? formatAmount(who[key]) : ''])),
          lignes: kept?.lignes ? kept.lignes.map((line) => ({ libelle: line.libelle, montant: formatAmount(line.montant) })) : fromFeuilles(body.feuilles || []),
        });
        setState({ loading: false, saving: false, error: '', notice: '' });
      })
      .catch((error) => { if (active) setState({ loading: false, saving: false, error: error.message, notice: '' }); });
    return () => { active = false; };
  }, [accessToken, mois]);
  useEffect(() => load(), [load]);

  const numbers = useMemo(() => {
    if (!form) return null;
    const salary = Object.fromEntries(SALARY_FIELDS.map(([key]) => [key, parseAmount(form[key])]));
    const lignes = form.lignes.map((line) => ({ libelle: line.libelle.trim(), montant: parseAmount(line.montant) }));
    const invalid = [...SALARY_FIELDS.filter(([key]) => Number.isNaN(salary[key]) || salary[key] < 0).map(([, label]) => label),
      ...(lignes.some((line) => Number.isNaN(line.montant) || !line.libelle) ? ['une ligne du chiffre d’affaires'] : [])];
    const totals = invalid.length ? null : computeDeclaration({ salaireBrut: salary.salaire_brut, irpp: salary.irpp, css: salary.css, lignes });
    return { salary, lignes, invalid, totals };
  }, [form]);

  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const setLine = (index, key, value) => setForm({ ...form, lignes: form.lignes.map((line, at) => (at === index ? { ...line, [key]: value } : line)) });
  const fromSheets = JSON.stringify(fromFeuilles(feuilles)) === JSON.stringify(form?.lignes);

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveTaxDeclaration(accessToken, {
        mois, declarant: form.declarant, matricule_fiscal: form.matricule_fiscal, adresse: form.adresse, ...numbers.salary,
        lignes: fromSheets ? null : numbers.lignes,
      });
      setSaved({ mois });
      setState({ loading: false, saving: false, error: '', notice: `Déclaration de ${monthTitle(mois).toLowerCase()} enregistrée.` });
    } catch (error) {
      setState({ loading: false, saving: false, error: error.message, notice: '' });
    }
  }

  function preview() {
    try {
      setReport({ popup: openReportWindow(`Déclaration d'impôt ${mois}`), mois, header: { declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim() }, ...numbers });
    } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  const { totals } = numbers || {};
  return <div className="expert-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="unpaid-modal dmi-modal" role="dialog" aria-modal="true" aria-labelledby="dmi-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="dmi-title">Déclaration mensuelle d&apos;impôt</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content dmi-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-date"><span>Mois</span><input type="month" value={mois} onChange={(event) => setMois(event.target.value)} autoFocus /></label>
          {saved?.update_date && <p className="jrn-hint">Enregistrée le {saved.update_date.replace('T', ' à ')} par {saved.update_user}.</p>}
          {form && !saved && <p className="jrn-hint">Pas encore enregistrée pour ce mois{previousSaved ? ' : déclarant et salaires repris du dernier mois enregistré' : ''}.</p>}
        </div>
        {state.loading && <p className="jrn-hint">Chargement des feuilles de caisse du mois…</p>}
        {form && !state.loading && <>
          <fieldset className="dmi-group"><legend>Déclarant</legend>
            <label className="acompte-field"><span>Nom</span><input value={form.declarant} maxLength={100} onChange={set('declarant')} /></label>
            <label className="acompte-field"><span>Matricule fiscal</span><input value={form.matricule_fiscal} maxLength={50} onChange={set('matricule_fiscal')} /></label>
            <label className="acompte-field dmi-wide"><span>Adresse</span><input value={form.adresse} maxLength={200} onChange={set('adresse')} /></label>
          </fieldset>
          <fieldset className="dmi-group"><legend>R/S salaire (saisi chaque mois)</legend>
            {SALARY_FIELDS.map(([key, label]) => <label key={key} className="acompte-field"><span>{label}</span><input value={form[key]} inputMode="decimal" placeholder="0,000" onChange={set(key)} onBlur={() => { const value = parseAmount(form[key]); if (!Number.isNaN(value)) setForm((current) => ({ ...current, [key]: formatAmount(value) })); }} /></label>)}
          </fieldset>
          <fieldset className="dmi-group dmi-lines"><legend>Chiffres d&apos;affaires (feuilles de caisse du mois)</legend>
            <table className="dmi-edit">
              <thead><tr><th>Libellé</th><th>Montant</th><th aria-label="Retirer" /></tr></thead>
              <tbody>
                {form.lignes.map((line, index) => <tr key={index}>
                  <td><input value={line.libelle} maxLength={150} aria-label={`Libellé ligne ${index + 1}`} onChange={(event) => setLine(index, 'libelle', event.target.value)} /></td>
                  <td><input className="num" value={line.montant} inputMode="decimal" aria-label={`Montant ligne ${index + 1}`} onChange={(event) => setLine(index, 'montant', event.target.value)} /></td>
                  <td><button type="button" className="dmi-remove" aria-label={`Retirer la ligne ${index + 1}`} onClick={() => setForm({ ...form, lignes: form.lignes.filter((_, at) => at !== index) })}>×</button></td>
                </tr>)}
                {!form.lignes.length && <tr><td colSpan={3} className="jrn-sheet-state">Aucune feuille de caisse ce mois.</td></tr>}
              </tbody>
              <tfoot><tr><td>Total</td><td className="num">{totals ? formatAmount(totals.ca) : '—'}</td><td /></tr></tfoot>
            </table>
            <div className="dmi-line-tools">
              <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, lignes: [...form.lignes, { libelle: 'Feuille de caisse ', montant: '' }] })}>Ajouter une ligne</button>
              {!fromSheets && <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, lignes: fromFeuilles(feuilles) })}>Reprendre les feuilles de caisse</button>}
            </div>
          </fieldset>
          {totals && <table className="dmi-edit dmi-summary">
            <tbody>{[['IRPP', numbers.salary.irpp], ['TFP (2 % du brut)', totals.tfp], ['FOPROLOS (1 % du brut)', totals.foprolos], ['TCL (0,2 % du CA)', totals.tcl], ['Contribution Sociale de Solidarité', numbers.salary.css]].map(([label, value]) => <tr key={label}><td>{label}</td><td className="num">{formatAmount(value)}</td></tr>)}</tbody>
            <tfoot><tr><td>Total à payer</td><td className="num">{formatAmount(totals.total)}</td></tr></tfoot>
          </table>}
          {numbers.invalid.length > 0 && <div className="expert-error unpaid-error" role="alert">Montant invalide : {numbers.invalid.join(', ')}.</div>}
          <div className="dmi-actions">
            <button type="button" className="expert-cancel" onClick={preview} disabled={!totals}>Aperçu</button>
            <button type="button" className="expert-submit" onClick={save} disabled={!totals || state.saving}>{state.saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </>}
        {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
        {state.notice && <p className="dmi-notice" role="status">{state.notice}</p>}
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`Déclaration mensuelle d'impôt ${monthTitle(report.mois)}`} onClose={() => setReport(null)}>
      <DeclarationSheet mois={report.mois} header={report.header} salary={report.salary} lignes={report.lignes} totals={report.totals} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
