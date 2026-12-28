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

// The month opened: the previous month until the 15th (its declaration is made by then), the current month after the
// 15th (26/12/2026 -> décembre 2026, 10/01/2027 -> décembre 2026, 16/01/2027 -> janvier 2027).
export const defaultMonth = (now = new Date()) => {
  const date = new Date(now.getFullYear(), now.getMonth() - (now.getDate() > 15 ? 0 : 1), 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};
const monthTitle = (mois) => { const [year, month] = mois.split('-'); return `${MONTHS[Number(month) - 1]} ${year}`; };
export const feuilleLabel = (line) => `Feuille de caisse ${line.jour.split('-').reverse().join('-')} "${line.compagnie}"`;

// irppTotal: the IRPP to pay, the RS on the salaires and the other retenues à la source (loyers, service, placements).
export function computeDeclaration({ salaireBrut, irpp, css, lignes, autresRs = 0 }) {
  const ca = round3(lignes.reduce((total, line) => total + Number(line.montant || 0), 0));
  const tfp = cut(salaireBrut * TFP_RATE);
  const foprolos = cut(salaireBrut * FOPROLOS_RATE);
  const tcl = cut(ca * TCL_RATE);
  const irppTotal = round3(irpp + autresRs);
  return { ca, tfp, foprolos, tcl, autresRs: round3(autresRs), irppTotal, total: round3(irppTotal + tfp + foprolos + tcl + css) };
}

const SALARY_FIELDS = [['salaire_brut', 'Salaire brut'], ['salaire_imposable', 'Salaire imposable'], ['irpp', 'IRPP'], ['css', 'Contribution Sociale de Solidarité']];
// The other retenues à la source of the month, added to the IRPP (the service: with its objet, below).
const RS_FIELDS = [['rs_loyer_tunis', 'Loyer Tunis'], ['rs_loyer_hammamet', 'Loyer Hammamet'], ['rs_placement', 'Revenus de placement']];
// Each article has a case à cocher, checked by default: an article unchecked keeps its montant (saved, and the loyers kept
// for the next month) but is left out of the IRPP and of the printed return.
export const RS_KEYS = ['rs_loyer_tunis', 'rs_loyer_hammamet', 'rs_placement', 'rs_service'];
export const countedRetenues = (rs, exclus = []) => ({ ...rs, ...Object.fromEntries(exclus.filter((key) => RS_KEYS.includes(key)).map((key) => [key, 0])) });
// [label, amount] of the other retenues typed (those at 0 left out), for the screen and the printed return.
export const otherRetenues = (rs) => [['Loyer Tunis', rs.rs_loyer_tunis], ['Loyer Hammamet', rs.rs_loyer_hammamet],
  [rs.rs_service_objet ? `Service : ${rs.rs_service_objet}` : 'Service', rs.rs_service], ['Revenus de placement', rs.rs_placement]]
  .filter(([, amount]) => Number(amount) > 0);
const fromFeuilles = (feuilles) => [...feuilles].sort((a, b) => a.compagnie.localeCompare(b.compagnie, 'fr') || a.jour.localeCompare(b.jour))
  .map((line) => ({ libelle: feuilleLabel(line), montant: formatAmount(line.montant) }));

// The chiffre d'affaires lines by company (the name between quotes at the end of the libellé), companies in alphabetical
// order, the lines without one last: [{ compagnie, items: [{ line, index }] }].
export function groupByCompany(lignes) {
  const groups = new Map();
  lignes.forEach((line, index) => {
    const compagnie = /"([^"]+)"\s*$/.exec(line.libelle)?.[1]?.trim() || '';
    if (!groups.has(compagnie)) groups.set(compagnie, []);
    groups.get(compagnie).push({ line, index });
  });
  return [...groups.entries()].map(([compagnie, items]) => ({ compagnie, items }))
    .sort((a, b) => (!a.compagnie) - (!b.compagnie) || a.compagnie.localeCompare(b.compagnie, 'fr'));
}
const groupTotal = (items, amount) => round3(items.reduce((total, { line }) => total + (Number(amount(line)) || 0), 0));

// The date of a feuille in its libellé ("Feuille de caisse 15-11-2026 …" -> "15/11/2026"); else the libellé itself.
const feuilleDate = (libelle) => { const found = /(\d{2})-(\d{2})-(\d{4})/.exec(libelle); return found ? `${found[1]}/${found[2]}/${found[3]}` : libelle; };
const todayText = () => new Date().toLocaleDateString('fr-FR');

// The printed return on one A4 page: the déclarant and the month, then numbered sections (salaires, taxes on the
// salaires, chiffre d'affaires by company with the TCL) and the récapitulatif of what is to pay, with the signature.
export function DeclarationSheet({ mois, header, salary, lignes, totals, rs = {}, onClose }) {
  const groups = groupByCompany(lignes);
  const others = otherRetenues(rs);
  const recap = [['IRPP', others.length ? 'Retenues à la source (salaires et autres retenues)' : 'Retenue à la source sur salaires', totals.irppTotal ?? salary.irpp], ['TFP', 'Taxe de formation professionnelle', totals.tfp],
    ['FOPROLOS', 'Fonds de promotion des logements sociaux', totals.foprolos], ['TCL', 'Taxe sur les collectivités locales', totals.tcl],
    ['CSS', 'Contribution Sociale de Solidarité', salary.css]];
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet">
        <header className="dmi-head">
          <div className="dmi-who">
            <strong>{header.declarant || '—'}</strong>
            <span><b>Matricule fiscal :</b> {header.matricule_fiscal || '—'}</span>
            <span><b>Adresse :</b> {header.adresse || '—'}</span>
          </div>
          <div className="dmi-title">
            <h1>Déclaration mensuelle d&apos;impôt</h1>
            <p>Mois de {monthTitle(mois)}</p>
          </div>
        </header>

        <section className="dmi-section">
          <h2>Retenue à la source sur salaires</h2>
          <table className="dmi-table">
            <thead><tr><th>Salaire brut</th><th>Salaire imposable</th><th>IRPP retenu</th></tr></thead>
            <tbody><tr><td className="num">{formatAmount(salary.salaire_brut)}</td><td className="num">{formatAmount(salary.salaire_imposable)}</td><td className="num dmi-strong">{formatAmount(salary.irpp)}</td></tr></tbody>
          </table>
        </section>

        {others.length > 0 && <section className="dmi-section">
          <h2>Autres retenues à la source</h2>
          <table className="dmi-table">
            <thead><tr><th className="dmi-label">Désignation</th><th>Montant</th></tr></thead>
            <tbody>{others.map(([label, amount]) => <tr key={label}><td>{label}</td><td className="num">{formatAmount(amount)}</td></tr>)}</tbody>
            <tfoot><tr><td>Total autres retenues (ajouté à l&apos;IRPP)</td><td className="num">{formatAmount(totals.autresRs)}</td></tr></tfoot>
          </table>
        </section>}

        <section className="dmi-section">
          <h2>Taxes sur salaires</h2>
          <table className="dmi-table">
            <thead><tr><th className="dmi-label">Taxe</th><th>Assiette (salaire brut)</th><th className="dmi-rate">Taux</th><th>Montant</th></tr></thead>
            <tbody>
              <tr><td>TFP</td><td className="num">{formatAmount(salary.salaire_brut)}</td><td className="dmi-rate">2 %</td><td className="num">{formatAmount(totals.tfp)}</td></tr>
              <tr><td>FOPROLOS</td><td className="num">{formatAmount(salary.salaire_brut)}</td><td className="dmi-rate">1 %</td><td className="num">{formatAmount(totals.foprolos)}</td></tr>
            </tbody>
            <tfoot><tr><td colSpan={3}>Total taxes sur salaires</td><td className="num">{formatAmount(totals.tfp + totals.foprolos)}</td></tr></tfoot>
          </table>
        </section>

        <section className="dmi-section">
          <h2>Chiffre d&apos;affaires (feuilles de caisse)</h2>
          <table className="dmi-table">
            <thead><tr><th className="dmi-label">Compagnie</th><th className="dmi-label">Feuille de caisse du</th><th>Montant</th></tr></thead>
            {groups.map(({ compagnie, items }) => <tbody key={compagnie || '-'} className="dmi-company">
              {items.map(({ line, index }, at) => <tr key={index}>
                {at === 0 && <td rowSpan={items.length + (items.length > 1 ? 1 : 0)} className="dmi-company-name">{compagnie || 'Autres'}</td>}
                <td>{compagnie ? feuilleDate(line.libelle) : line.libelle}</td><td className="num">{formatAmount(line.montant)}</td>
              </tr>)}
              {items.length > 1 && <tr className="dmi-subtotal"><td>Sous-total</td><td className="num">{formatAmount(groupTotal(items, (line) => line.montant))}</td></tr>}
            </tbody>)}
            {!lignes.length && <tbody><tr><td colSpan={3} className="dmi-empty">Aucune feuille de caisse ce mois.</td></tr></tbody>}
            <tfoot><tr><td colSpan={2}>Total chiffre d&apos;affaires</td><td className="num">{formatAmount(totals.ca)}</td></tr></tfoot>
          </table>
          <table className="dmi-table dmi-tcl">
            <thead><tr><th className="dmi-label">Taxe</th><th>Assiette (chiffre d&apos;affaires)</th><th className="dmi-rate">Taux</th><th>Montant</th></tr></thead>
            <tbody><tr><td>TCL</td><td className="num">{formatAmount(totals.ca)}</td><td className="dmi-rate">0,2 %</td><td className="num dmi-strong">{formatAmount(totals.tcl)}</td></tr></tbody>
          </table>
        </section>

        <section className="dmi-section dmi-recap">
          <h2>Récapitulatif de l&apos;impôt à payer — {monthTitle(mois)}</h2>
          <table className="dmi-table">
            <thead><tr><th className="dmi-label">Désignation</th><th className="dmi-label">Libellé</th><th>Montant</th></tr></thead>
            <tbody>{recap.map(([code, label, value]) => <tr key={code}><td><b>{code}</b></td><td>{label}</td><td className="num">{formatAmount(value)}</td></tr>)}</tbody>
            <tfoot><tr className="dmi-total"><td colSpan={2}>TOTAL À PAYER</td><td className="num">{formatAmount(totals.total)} DT</td></tr></tfoot>
          </table>
        </section>

        <footer className="dmi-foot">
          <span>Édité le {todayText()}</span>
          <div className="dmi-sign"><span>Signature</span></div>
        </footer>
      </article>
    </div>
  </div>;
}

// Module "Déclaration mensuelle d'impôt" (the administrator and the users given it in « Access users »): the month's salaries typed, the chiffre d'affaires taken from
// the feuilles de caisse of the month, TFP, FOPROLOS and TCL computed; saved per month and printed as the paper return.
export default function DeclarationImpotModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [mois, setMois] = useState(defaultMonth);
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
          // the loyers are kept from the latest month as the salaires; the service and the placements are the month's own
          ...Object.fromEntries(RS_FIELDS.map(([key]) => { const value = key === 'rs_placement' ? kept?.[key] : who[key]; return [key, Number(value) > 0 ? formatAmount(value) : '']; })),
          rs_service_objet: kept?.rs_service_objet || '', rs_service: Number(kept?.rs_service) > 0 ? formatAmount(kept.rs_service) : '',
          // the cases unchecked of the month saved; a new month: all checked
          rs_exclus: Array.isArray(kept?.rs_exclus) ? kept.rs_exclus.filter((key) => RS_KEYS.includes(key)) : [],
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
    const objet = form.rs_service_objet.trim();
    // the service counts once its objet is typed (its montant is shown then)
    const rs = { ...Object.fromEntries(RS_FIELDS.map(([key]) => [key, parseAmount(form[key])])), rs_service_objet: objet, rs_service: objet ? parseAmount(form.rs_service) : 0 };
    const rsFields = [...RS_FIELDS, ['rs_service', `Montant du service ${objet}`]];
    const invalid = [...SALARY_FIELDS.filter(([key]) => Number.isNaN(salary[key]) || salary[key] < 0).map(([, label]) => label),
      ...rsFields.filter(([key]) => Number.isNaN(rs[key]) || rs[key] < 0).map(([, label]) => label),
      ...(lignes.some((line) => Number.isNaN(line.montant) || !line.libelle) ? ['une ligne du chiffre d’affaires'] : [])];
    const counted = countedRetenues(rs, form.rs_exclus);
    const autresRs = invalid.length ? 0 : counted.rs_loyer_tunis + counted.rs_loyer_hammamet + counted.rs_service + counted.rs_placement;
    const totals = invalid.length ? null : computeDeclaration({ salaireBrut: salary.salaire_brut, irpp: salary.irpp, css: salary.css, lignes, autresRs });
    return { salary, rs, counted, lignes, invalid, totals };
  }, [form]);

  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const tidy = (key) => () => { const value = parseAmount(form[key]); if (!Number.isNaN(value) && String(form[key]).trim()) setForm((current) => ({ ...current, [key]: formatAmount(value) })); };
  const included = (key) => !form.rs_exclus.includes(key);
  const toggle = (key) => (event) => setForm({ ...form, rs_exclus: event.target.checked ? form.rs_exclus.filter((one) => one !== key) : [...form.rs_exclus, key] });
  const check = (key, label) => <input type="checkbox" className="dmi-rs-check" checked={included(key)} onChange={toggle(key)} aria-label={`Inclure ${label}`} title="Décochez pour ne pas déclarer cet article ce mois" />;
  const setLine = (index, key, value) => setForm({ ...form, lignes: form.lignes.map((line, at) => (at === index ? { ...line, [key]: value } : line)) });
  const fromSheets = JSON.stringify(fromFeuilles(feuilles)) === JSON.stringify(form?.lignes);

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveTaxDeclaration(accessToken, {
        mois, declarant: form.declarant, matricule_fiscal: form.matricule_fiscal, adresse: form.adresse, ...numbers.salary, ...numbers.rs, rs_exclus: form.rs_exclus,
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
      setReport({ popup: openReportWindow(`Déclaration d'impôt ${mois}`), mois, header: { declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim() }, ...numbers, rs: numbers.counted });
    } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  const { totals } = numbers || {};
  return <div className="expert-modal-backdrop">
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
          <fieldset className="dmi-group"><legend>Autres retenues à la source (ajoutées à l&apos;IRPP)</legend>
            {RS_FIELDS.map(([key, label]) => <div key={key} className={`acompte-field dmi-rs${included(key) ? '' : ' dmi-rs-off'}`}>
              <span className="dmi-rs-head">{check(key, label)}<label htmlFor={`dmi-${key}`}>{label}</label></span>
              <input id={`dmi-${key}`} value={form[key]} inputMode="decimal" placeholder="0,000" disabled={!included(key)} onChange={set(key)} onBlur={tidy(key)} />
            </div>)}
            <div className={`acompte-field dmi-rs${included('rs_service') ? '' : ' dmi-rs-off'}`}>
              <span className="dmi-rs-head">{check('rs_service', 'Service')}<label htmlFor="dmi-rs_service_objet">Service (objet)</label></span>
              <input id="dmi-rs_service_objet" value={form.rs_service_objet} maxLength={100} placeholder="Ex : honoraires" disabled={!included('rs_service')} onChange={set('rs_service_objet')} />
            </div>
            {form.rs_service_objet.trim() && <label className={`acompte-field${included('rs_service') ? '' : ' dmi-rs-off'}`}><span>Montant du service</span><input value={form.rs_service} inputMode="decimal" placeholder="0,000" disabled={!included('rs_service')} onChange={set('rs_service')} onBlur={tidy('rs_service')} /></label>}
          </fieldset>
          <fieldset className="dmi-group dmi-lines"><legend>Chiffres d&apos;affaires (feuilles de caisse du mois)</legend>
            <table className="dmi-edit">
              <thead><tr><th>Libellé</th><th>Montant</th><th aria-label="Retirer" /></tr></thead>
              {groupByCompany(form.lignes).map(({ compagnie, items }) => <tbody key={compagnie || '-'} className="dmi-company">
                <tr className="dmi-company-head"><th colSpan={3}>{compagnie || 'Autres lignes'} <small>{items.length} feuille{items.length > 1 ? 's' : ''}</small></th></tr>
                {items.map(({ line, index }) => <tr key={index}>
                  <td><input value={line.libelle} maxLength={150} aria-label={`Libellé ligne ${index + 1}`} onChange={(event) => setLine(index, 'libelle', event.target.value)} /></td>
                  <td><input className="num" value={line.montant} inputMode="decimal" aria-label={`Montant ligne ${index + 1}`} onChange={(event) => setLine(index, 'montant', event.target.value)} /></td>
                  <td><button type="button" className="dmi-remove" aria-label={`Retirer la ligne ${index + 1}`} onClick={() => setForm({ ...form, lignes: form.lignes.filter((_, at) => at !== index) })}>×</button></td>
                </tr>)}
                <tr className="dmi-subtotal"><td>Total {compagnie || 'autres lignes'}</td><td className="num">{formatAmount(groupTotal(items, (line) => parseAmount(line.montant)))}</td><td /></tr>
              </tbody>)}
              {!form.lignes.length && <tbody><tr><td colSpan={3} className="jrn-sheet-state">Aucune feuille de caisse ce mois.</td></tr></tbody>}
              <tfoot><tr><td>Total</td><td className="num">{totals ? formatAmount(totals.ca) : '—'}</td><td /></tr></tfoot>
            </table>
            <div className="dmi-line-tools">
              <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, lignes: [...form.lignes, { libelle: 'Feuille de caisse ', montant: '' }] })}>Ajouter une ligne</button>
              {!fromSheets && <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, lignes: fromFeuilles(feuilles) })}>Reprendre les feuilles de caisse</button>}
            </div>
          </fieldset>
          {totals && <table className="dmi-edit dmi-summary">
            <tbody>{[[totals.autresRs ? `IRPP (salaires ${formatAmount(numbers.salary.irpp)} + autres retenues ${formatAmount(totals.autresRs)})` : 'IRPP', totals.irppTotal], ['TFP (2 % du brut)', totals.tfp], ['FOPROLOS (1 % du brut)', totals.foprolos], ['TCL (0,2 % du CA)', totals.tcl], ['Contribution Sociale de Solidarité', numbers.salary.css]].map(([label, value]) => <tr key={label}><td>{label}</td><td className="num">{formatAmount(value)}</td></tr>)}</tbody>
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
      <DeclarationSheet mois={report.mois} header={report.header} salary={report.salary} lignes={report.lignes} totals={report.totals} rs={report.rs} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
