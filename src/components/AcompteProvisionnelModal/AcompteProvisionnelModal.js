import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getAcompteProvisionnel, getBilan, saveAcompteProvisionnel } from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { formatAmount, parseAmount } from '../DeclarationImpotModal/DeclarationImpotModal';
import { computeBilan } from '../BilanModal/BilanModal';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../JournalModal/JournalModal.css';
import '../DeclarationImpotModal/DeclarationImpotModal.css';
import '../BilanModal/BilanModal.css';
import './AcompteProvisionnelModal.css';

const BASE_MISSING = 'base (impôt de l’année précédente)';
export const RATE = 0.3; // 30 % of the impôt of the year before
const ORDINALS = { 1: '1er', 2: '2ème', 3: '3ème' };
const MONTH_OF = { 1: 'JUIN', 2: 'SEPTEMBRE', 3: 'DÉCEMBRE' };
const CODES = [['0', 'Spontanée'], ['1', 'Régularisation'], ['2', 'Rectificative'], ['3', 'Taxation d’office']];
const DEDUCTIONS = [
  ['excedent_declaration', 'Excédent de la déclaration annuelle de l’année précédente'],
  ['retenues', 'Montants retenus à la source (certificats ci-dessous)'],
  ['avance_10', 'Avance de 10 % sur les produits importés'],
  ['avance_1', 'Avance de 1 % sur les ventes des industriels et grossistes'],
  ['excedent_precedent', 'Excédent de l’acompte provisionnel précédent'],
  ['acompte_paye', 'Montant de l’acompte payé (déclaration rectificative)'],
];
const TYPED = ['excedent_declaration', 'avance_10', 'avance_1', 'excedent_precedent', 'acompte_paye'];
const round3 = (value) => Math.round(value * 1000) / 1000;
const sum = (values) => round3(values.reduce((total, value) => total + Number(value || 0), 0));
const text = (value) => (Number(value) ? formatAmount(value) : '');
// The acompte of a month: until June the 1st, until September the 2nd, then the 3rd.
export const numeroOf = (month) => (month <= 6 ? 1 : month <= 9 ? 2 : 3);
// « COM FC GAT DU 30/09/2026 » -> « 30/09/2026 »; else the date of the line.
const dateLabel = (item) => (String(item.libelle || '').match(/(\d{2}\/\d{2}\/\d{4})\s*$/)?.[1] || String(item.date || '').split('-').reverse().join('/'));

// (I), (II) and (III) of an acompte read as numbers.
export function computeAcompte(values) {
  const theorique = round3(Number(values.base || 0) * RATE);
  const retenues = sum((values.certificats || []).map((item) => item.retenue));
  const deductions = { ...Object.fromEntries(TYPED.map((key) => [key, Number(values[key] || 0)])), retenues };
  const total = sum(Object.values(deductions));
  return { theorique, retenues, deductions, total, reste: round3(theorique - total) };
}

// The form (amounts as typed text): the acompte as saved; else the base, the déclarant and the excédent of the acomptes
// saved before it; the certificats of the year not declared in another acompte, ticked.
function formOf(body) {
  const saved = body.acompte?.donnees;
  const sameYear = body.autres.filter((item) => item.annee === body.annee);
  const before = [...body.autres].filter((item) => item.annee < body.annee || item.numero < body.numero).pop();
  const previous = sameYear.find((item) => item.numero === body.numero - 1);
  // each field: as saved, else as in the acompte before, else the déclarant of the monthly déclaration
  const pick = (key) => (saved ? saved[key] || '' : before?.donnees?.[key] || body.declarant?.[key] || '');
  const used = {};
  body.autres.forEach((item) => (item.donnees.certificats || []).forEach((line) => { if (line.cle) used[line.cle] = `acompte n° ${item.numero} de ${item.annee}`; }));
  const kept = Object.fromEntries((saved?.certificats || []).filter((line) => line.cle).map((line) => [line.cle, line]));
  const appRows = body.certificats.map((item) => {
    const line = kept[item.cle];
    return { cle: item.cle, libelle: item.libelle, date: line?.date ?? dateLabel(item), organisme: line?.organisme ?? item.compagnie,
      brut: text(line?.brut ?? item.brut), retenue: text(line?.retenue ?? item.rs), chosen: saved ? Boolean(line) : !used[item.cle], usedIn: used[item.cle] || null };
  });
  const manual = (saved?.certificats || []).filter((line) => !line.cle).map((line) => ({ cle: '', libelle: '', date: line.date, organisme: line.organisme, brut: text(line.brut), retenue: text(line.retenue), chosen: true, usedIn: null }));
  // the excédent (III negative) of the acompte before, carried to this one
  const carried = previous ? -computeAcompte(previous.donnees).reste : 0;
  const base = saved?.base ?? sameYear.find((item) => item.donnees.base)?.donnees.base;
  return {
    code_declaration: saved?.code_declaration || '0', declarant: pick('declarant'), matricule_fiscal: pick('matricule_fiscal'), adresse: pick('adresse'),
    code_postal: pick('code_postal'), activite: pick('activite'), base: text(base),
    ...Object.fromEntries(TYPED.map((key) => [key, text(saved ? saved[key] : key === 'excedent_precedent' && carried > 0 ? carried : 0)])),
    rows: [...appRows, ...manual],
  };
}

export function readForm(form) {
  const invalid = [];
  const amount = (value, label) => { const number = parseAmount(value); if (Number.isNaN(number) || number < 0) { invalid.push(label); return 0; } return round3(number); };
  const certificats = form.rows.filter((row) => row.chosen && !row.usedIn).map((row, index) => {
    const who = row.organisme.trim() || `ligne ${index + 1}`;
    if (!row.organisme.trim()) invalid.push(`organisme du certificat ${index + 1}`);
    return { cle: row.cle, date: row.date.trim(), organisme: row.organisme.trim(), brut: amount(row.brut, `montant brut (${who})`), retenue: amount(row.retenue, `retenue (${who})`) };
  });
  // the base not typed yet: no calcul, said by the hint under the base (not an error)
  const missingBase = !String(form.base).trim();
  if (missingBase) invalid.push(BASE_MISSING);
  return {
    payload: { code_declaration: form.code_declaration, declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim(),
      code_postal: form.code_postal.trim(), activite: form.activite.trim(), base: amount(form.base, 'base'),
      ...Object.fromEntries(TYPED.map((key) => [key, amount(form[key], DEDUCTIONS.find(([name]) => name === key)[1])])), certificats },
    invalid,
  };
}
const signatureOf = (form) => JSON.stringify(readForm(form).payload);

function Head({ payload, annee, numero, title }) {
  return <header className="bil-head">
    <div className="dmi-who"><strong>{payload.declarant || '—'}</strong><span><b>Matricule fiscal :</b> {payload.matricule_fiscal || '—'}</span><span><b>Adresse :</b> {[payload.adresse, payload.code_postal].filter(Boolean).join(' ') || '—'}</span>{payload.activite && <span><b>Activité :</b> {payload.activite}</span>}</div>
    <div className="dmi-title"><h1>{title}</h1><p>Année {annee} · {ORDINALS[numero]} acompte · {CODES.find(([code]) => code === payload.code_declaration)?.[1]}</p></div>
  </header>;
}

function CalculTable({ payload }) {
  const result = computeAcompte(payload);
  return <table className="dmi-table apv-calcul">
    <tbody>
      <tr><td>Base de calcul : impôt sur le revenu de l’année précédente</td><td className="num">{formatAmount(payload.base)}</td></tr>
      <tr className="bil-total"><td>(I) 30 % de l’impôt théorique</td><td className="num">{formatAmount(result.theorique)}</td></tr>
      <tr className="bil-group"><td colSpan={2}>(II) Déductions</td></tr>
      {DEDUCTIONS.map(([key, label]) => <tr key={key}><td className="apv-indent">{label}</td><td className="num">{formatAmount(result.deductions[key])}</td></tr>)}
      <tr className="bil-total"><td>Total (II)</td><td className="num">{formatAmount(result.total)}</td></tr>
      <tr className="bil-result"><td>(III) = (I) − (II) : {result.reste >= 0 ? 'montant à payer' : 'excédent (reporté sur l’acompte suivant)'}</td><td className="num">{formatAmount(Math.abs(result.reste))}</td></tr>
    </tbody>
  </table>;
}

function CertificatsTable({ certificats }) {
  return <table className="dmi-table apv-certificats">
    <thead><tr><th className="dmi-label">Date</th><th className="dmi-label">Organisme débiteur</th><th>Montant brut</th><th>Retenue à la source</th><th>Montant net</th></tr></thead>
    <tbody>{certificats.map((item, index) => <tr key={index}><td>{item.date}</td><td>{item.organisme}</td><td className="num">{formatAmount(item.brut)}</td><td className="num">{formatAmount(item.retenue)}</td><td className="num">{formatAmount(round3(item.brut - item.retenue))}</td></tr>)}
      {!certificats.length && <tr><td colSpan={5} className="dmi-empty">Aucun certificat.</td></tr>}</tbody>
    <tfoot><tr><td colSpan={2}>TOTAL</td><td className="num">{formatAmount(sum(certificats.map((item) => item.brut)))}</td><td className="num">{formatAmount(sum(certificats.map((item) => item.retenue)))}</td><td className="num">{formatAmount(sum(certificats.map((item) => item.brut - item.retenue)))}</td></tr></tfoot>
  </table>;
}

export function AcompteSheets({ annee, numero, payload, onClose }) {
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head payload={payload} annee={annee} numero={numero} title="Déclaration de l’acompte provisionnel" /><CalculTable payload={payload} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head payload={payload} annee={annee} numero={numero} title={`Déclarées en ${ORDINALS[numero]} acompte provisionnel ${MONTH_OF[numero]} ${annee}`} /><CertificatsTable certificats={payload.certificats} /></article>
    </div>
  </div>;
}

// Module « Acompte provisionnel » (module 416): each of the three acomptes of a year, its calcul (30 % of the impôt of the
// year before, less the retenues à la source and the excédents) and the list of the certificats RS it declares.
export default function AcompteProvisionnelModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [annee, setAnnee] = useState(() => new Date().getFullYear());
  const [numero, setNumero] = useState(() => numeroOf(new Date().getMonth() + 1));
  const [body, setBody] = useState(null);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [state, setState] = useState({ loading: false, saving: false, error: '', notice: '' });
  const [report, setReport] = useState(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const load = useCallback(() => {
    if (!(annee >= 2000 && annee <= 2100)) return undefined;
    let active = true;
    setState({ loading: true, saving: false, error: '', notice: '' });
    getAcompteProvisionnel(accessToken, annee, numero)
      .then((result) => {
        if (!active) return;
        const loaded = formOf(result);
        setBody(result); setForm(loaded); setSaved(result.acompte ? signatureOf(loaded) : null);
        setState({ loading: false, saving: false, error: '', notice: '' });
      })
      .catch((error) => { if (active) setState({ loading: false, saving: false, error: error.message, notice: '' }); });
    return () => { active = false; };
  }, [accessToken, annee, numero]);
  useEffect(() => load(), [load]);

  const read = useMemo(() => (form ? readForm(form) : null), [form]);
  const valid = read && !read.invalid.length;
  const payload = read?.payload;
  const result = useMemo(() => (payload ? computeAcompte(payload) : null), [payload]);
  const modified = useMemo(() => (form ? saved === null || signatureOf(form) !== saved : false), [form, saved]);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const tidy = (value) => { const number = parseAmount(value); return String(value).trim() && !Number.isNaN(number) ? formatAmount(number) : value; };
  const setRow = (index, change) => setForm((current) => ({ ...current, rows: current.rows.map((row, at) => (at === index ? { ...row, ...change } : row)) }));
  const amountInput = (key, label) => <label key={key} className="acompte-field"><span>{label}</span><input value={form[key]} inputMode="decimal" placeholder="0,000" aria-label={label} onChange={set(key)} onBlur={() => setForm((current) => ({ ...current, [key]: tidy(current[key]) }))} /></label>;

  // the impôt of the year before, from its Bilan annuel (module 410), on request
  async function baseFromBilan() {
    try {
      const bilan = await getBilan(accessToken, annee - 1);
      if (!bilan.bilan) { setState((previous) => ({ ...previous, error: `Le bilan ${annee - 1} n’est pas enregistré (module 410).`, notice: '' })); return; }
      const impot = computeBilan(bilan.donnees, bilan.bilan.donnees).impot;
      setForm((current) => ({ ...current, base: formatAmount(impot) }));
      setState((previous) => ({ ...previous, error: '', notice: `Base reprise de l’impôt du bilan ${annee - 1} : ${formatAmount(impot)}.` }));
    } catch (error) { setState((previous) => ({ ...previous, error: error.message, notice: '' })); }
  }

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveAcompteProvisionnel(accessToken, { annee, numero, ...payload });
      setBody((current) => ({ ...current, acompte: { donnees: payload } }));
      setSaved(signatureOf(form));
      setState({ loading: false, saving: false, error: '', notice: `${ORDINALS[numero]} acompte ${annee} enregistré.` });
    } catch (error) { setState({ loading: false, saving: false, error: error.message, notice: '' }); }
  }

  function preview() {
    try { setReport({ popup: openReportWindow(`Acompte provisionnel ${annee}`), annee, numero, payload }); } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  const chosenRows = form ? form.rows.filter((row) => row.chosen && !row.usedIn) : [];

  return <div className="expert-modal-backdrop">
    <section className="unpaid-modal dmi-modal bil-modal apv-modal" role="dialog" aria-modal="true" aria-labelledby="apv-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="apv-title">Acompte provisionnel</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content dmi-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-date"><span>Année</span><input type="number" min="2000" max="2100" value={annee} onChange={(event) => setAnnee(Number(event.target.value))} autoFocus /></label>
          <label className="acompte-field"><span>Acompte</span><select value={numero} onChange={(event) => setNumero(Number(event.target.value))}>{[1, 2, 3].map((value) => <option key={value} value={value}>{ORDINALS[value]} acompte ({MONTH_OF[value].toLowerCase()})</option>)}</select></label>
          {form && <label className="acompte-field"><span>Code déclaration</span><select value={form.code_declaration} onChange={set('code_declaration')}>{CODES.map(([code, label]) => <option key={code} value={code}>{code} : {label}</option>)}</select></label>}
          {body?.acompte?.update_date && <p className="jrn-hint">Enregistré le {body.acompte.update_date.replace('T', ' à ')} par {body.acompte.update_user}.</p>}
          {form && !body?.acompte && <p className="jrn-hint">Pas encore enregistré.</p>}
        </div>
        {state.loading && <p className="jrn-hint">Chargement…</p>}
        {form && !state.loading && <>
          <fieldset className="dmi-group"><legend>Contribuable</legend>
            <label className="acompte-field"><span>Nom</span><input value={form.declarant} maxLength={100} onChange={set('declarant')} /></label>
            <label className="acompte-field"><span>Matricule fiscal</span><input value={form.matricule_fiscal} maxLength={50} onChange={set('matricule_fiscal')} /></label>
            <label className="acompte-field"><span>Activité</span><input value={form.activite} maxLength={100} onChange={set('activite')} /></label>
            <label className="acompte-field dmi-wide"><span>Adresse</span><input value={form.adresse} maxLength={200} onChange={set('adresse')} /></label>
            <label className="acompte-field"><span>Code postal</span><input value={form.code_postal} maxLength={10} onChange={set('code_postal')} /></label>
          </fieldset>
          <fieldset className="dmi-group"><legend>Calcul</legend>
            {amountInput('base', 'Base : impôt de l’année précédente')}
            <button type="button" className="expert-cancel apv-bilan" onClick={baseFromBilan}>Reprendre l’impôt du bilan {annee - 1}</button>
            {!String(form.base).trim() && <p className="apv-base-hint dmi-wide">Pour calculer l’acompte, saisissez la base : l’impôt sur le revenu de l’année {annee - 1} (ligne « قاعدة احتساب الضريبة » du formulaire), ou cliquez sur « Reprendre l’impôt du bilan {annee - 1} » si ce bilan est enregistré (module 410). Elle est ensuite reprise pour les autres acomptes de {annee}.</p>}
            {TYPED.map((key) => amountInput(key, DEDUCTIONS.find(([name]) => name === key)[1]))}
          </fieldset>

          <h3 className="apv-subtitle">Certificats de retenue à la source : {chosenRows.length} retenu(s) · {result ? formatAmount(result.retenues) : '—'}</h3>
          <table className="dmi-edit apv-rows">
            <thead><tr><th aria-label="Déclarer" /><th>Date</th><th>Organisme débiteur</th><th>Montant brut</th><th>Retenue</th><th>Net</th><th /></tr></thead>
            <tbody>{form.rows.map((row, index) => <tr key={row.cle || `m${index}`} className={row.usedIn ? 'apv-used' : ''} title={row.libelle || undefined}>
              <td><input type="checkbox" checked={row.chosen && !row.usedIn} disabled={Boolean(row.usedIn)} aria-label={`Déclarer ${row.organisme} ${row.date}`} onChange={(event) => setRow(index, { chosen: event.target.checked })} /></td>
              <td><input value={row.date} maxLength={40} aria-label={`Date ${index + 1}`} disabled={Boolean(row.usedIn)} onChange={(event) => setRow(index, { date: event.target.value })} /></td>
              <td><input value={row.organisme} maxLength={60} aria-label={`Organisme ${index + 1}`} disabled={Boolean(row.usedIn)} onChange={(event) => setRow(index, { organisme: event.target.value })} /></td>
              <td><input className="num" value={row.brut} inputMode="decimal" aria-label={`Montant brut ${index + 1}`} disabled={Boolean(row.usedIn)} onChange={(event) => setRow(index, { brut: event.target.value })} onBlur={() => setRow(index, { brut: tidy(row.brut) })} /></td>
              <td><input className="num" value={row.retenue} inputMode="decimal" aria-label={`Retenue ${index + 1}`} disabled={Boolean(row.usedIn)} onChange={(event) => setRow(index, { retenue: event.target.value })} onBlur={() => setRow(index, { retenue: tidy(row.retenue) })} /></td>
              <td className="num">{row.usedIn ? <small>déclaré en {row.usedIn}</small> : formatAmount(round3((parseAmount(row.brut) || 0) - (parseAmount(row.retenue) || 0)))}</td>
              <td>{!row.cle && <button type="button" className="dmi-remove" aria-label={`Retirer la ligne ${index + 1}`} onClick={() => setForm({ ...form, rows: form.rows.filter((_, at) => at !== index) })}>×</button>}</td>
            </tr>)}
              {!form.rows.length && <tr><td colSpan={7} className="dmi-empty">Aucune commission reçue cette année.</td></tr>}</tbody>
          </table>
          <div className="dmi-line-tools">
            <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, rows: [...form.rows, { cle: '', libelle: '', date: '', organisme: '', brut: '', retenue: '', chosen: true, usedIn: null }] })}>Ajouter un certificat</button>
            <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, rows: form.rows.map((row) => ({ ...row, chosen: true })) })}>Tout cocher</button>
            <button type="button" className="expert-cancel" onClick={() => setForm({ ...form, rows: form.rows.map((row) => ({ ...row, chosen: false })) })}>Tout décocher</button>
          </div>
          <p className="jrn-hint">Les commissions reçues des compagnies dans l’année (frais « RCOMM » des feuilles de caisse : net ÷ 0,9, retenue de 10 %). Corrigez la retenue d’un certificat différent (20 % sur la vie…). Un certificat déjà déclaré dans un autre acompte est grisé.</p>

          {read.invalid.some((item) => item !== BASE_MISSING) && <div className="expert-error unpaid-error" role="alert">Valeur invalide ou manquante : {read.invalid.filter((item) => item !== BASE_MISSING).slice(0, 5).join(', ')}.</div>}
          {valid && <CalculTable payload={payload} />}
          {valid && <div className="bil-summary apv-summary" aria-label="Résumé de l’acompte">
            {[['(I) 30 %', result.theorique], ['(II) Déductions', result.total], [result.reste >= 0 ? '(III) À payer' : '(III) Excédent', Math.abs(result.reste)]].map(([label, value]) => <Fragment key={label}><span>{label}</span><b>{formatAmount(value)}</b></Fragment>)}
          </div>}
          <div className="dmi-actions">
            <button type="button" className="expert-cancel" onClick={preview} disabled={!valid}>Aperçu</button>
            <button type="button" className="expert-submit" onClick={save} disabled={!valid || !modified || state.saving} title={valid && !modified ? 'Aucune modification à enregistrer' : undefined}>{state.saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </>}
        {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
        {state.notice && <p className="dmi-notice" role="status">{state.notice}</p>}
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`Acompte provisionnel ${report.annee}`} onClose={() => setReport(null)}>
      <AcompteSheets annee={report.annee} numero={report.numero} payload={report.payload} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
