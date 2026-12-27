import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getDeclarationEmployeur, saveDeclarationEmployeur } from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { formatAmount, parseAmount } from '../DeclarationImpotModal/DeclarationImpotModal';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../JournalModal/JournalModal.css';
import '../DeclarationImpotModal/DeclarationImpotModal.css';
import '../BilanModal/BilanModal.css';
import './DeclarationEmployeurModal.css';

export const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const SALARY_KEYS = [['brut', 'Salaire brut'], ['cnss', 'CNSS'], ['imposable', 'Salaire imposable'], ['irpp', 'Retenue IRPP'], ['css', 'CSS']];
// the keys of the monthly déclaration (module 405), which has no CNSS
const DECLARED_KEYS = SALARY_KEYS.filter(([key]) => key !== 'cnss');
export const CNSS_RATE = 0.0966; // part salariale CNSS: brut × 9,66 % (rounded to the millime) when not typed
export const cnssOf = (brut) => round3(Number(brut || 0) * CNSS_RATE);
const TOTAL_KEYS = ['brut', 'cnss', 'imposable', 'irpp', 'css', 'net'];
const TABS = [['salaires', 'Salaires'], ['loyers', 'Loyers'], ['recap', 'Récapitulatif']];
const DEFAULT_RATE = 10; // retenue à la source on the loyers, in % (editable per bailleur)
const round3 = (value) => Math.round(value * 1000) / 1000;
const sum = (values) => round3(values.reduce((total, value) => total + Number(value || 0), 0));
const shown = (value) => (Number(value) ? formatAmount(value) : '');
const emptySalary = () => ({ brut: '', cnss: '', imposable: '', irpp: '', css: '', net: '' });
// The net servi of a month as calculated: salaire imposable − IRPP − CSS.
export const netCalcule = (m) => round3(Number(m.imposable || 0) - Number(m.irpp || 0) - Number(m.css || 0));
const newSalarie = () => ({ identifiant: '', nom: '', adresse: '', situation: '', emploi: '', archive: false, mois: Array.from({ length: 12 }, emptySalary) });
// A salarié just added with nothing typed yet (it may be taken back; any other one is archived, never deleted).
const isBlank = (item) => !['identifiant', 'nom', 'adresse', 'situation', 'emploi'].some((key) => String(item[key] || '').trim())
  && item.mois.every((m) => [...SALARY_KEYS.map(([key]) => key), 'net'].every((key) => !String(m[key] || '').trim()));
const newBailleur = () => ({ identifiant: '', nom: '', adresse: '', local: '', taux: String(DEFAULT_RATE), mois: Array(12).fill('') });

// Loyer: the retenue of a month is brut × taux, rounded to the millime; the net servi is what is left.
export function loyerOf(bailleur) {
  const rate = Number(bailleur.taux || 0) / 100;
  const mois = bailleur.mois.map((brut) => { const rs = round3(Number(brut || 0) * rate); return { brut: Number(brut || 0), rs, net: round3(Number(brut || 0) - rs) }; });
  return { mois, brut: sum(mois.map((m) => m.brut)), rs: sum(mois.map((m) => m.rs)), net: sum(mois.map((m) => m.net)) };
}
// Salarié: the totals of the year; the net servi is the one typed, else the salaire imposable less the IRPP and the CSS.
export function salaireOf(salarie) {
  const mois = salarie.mois.map((m) => ({ ...m, net: m.net != null && m.net !== '' ? round3(Number(m.net)) : netCalcule(m) }));
  const totals = Object.fromEntries([...SALARY_KEYS.map(([key]) => key), 'net'].map((key) => [key, sum(mois.map((m) => m[key]))]));
  const worked = mois.map((m, index) => (Number(m.brut) || Number(m.imposable) ? index : -1)).filter((index) => index >= 0);
  return { mois, ...totals, periode: worked.length ? [worked[0] + 1, worked[worked.length - 1] + 1] : null };
}

// The form (amounts as typed text) of the year saved, else the employees and bailleurs of the year before, amounts empty.
function formOf(body) {
  const saved = body.declaration?.donnees;
  const previous = body.precedent?.donnees;
  const header = saved || previous || body.declarant || {};
  const text = (value) => (Number(value) ? formatAmount(value) : '');
  const salaries = saved ? saved.salaries.map((item) => ({ ...newSalarie(), ...item, archive: Boolean(item.archive), mois: item.mois.map((m) => ({ ...Object.fromEntries(SALARY_KEYS.map(([key]) => [key, text(m[key])])), net: m.net == null ? '' : formatAmount(m.net) })) }))
    : (previous?.salaries || []).filter((item) => !item.archive).map((item) => ({ ...newSalarie(), identifiant: item.identifiant, nom: item.nom, adresse: item.adresse, situation: item.situation, emploi: item.emploi }));
  const bailleurs = saved ? saved.bailleurs.map((item) => ({ ...newBailleur(), ...item, taux: String(item.taux).replace('.', ','), mois: item.mois.map(text) }))
    : (previous?.bailleurs || []).map((item) => ({ ...newBailleur(), identifiant: item.identifiant, nom: item.nom, adresse: item.adresse, local: item.local, taux: String(item.taux).replace('.', ',') }));
  return { declarant: header.declarant || '', matricule_fiscal: header.matricule_fiscal || '', adresse: header.adresse || '', salaries, bailleurs };
}

// The form read as numbers: the payload to save and the values that are not amounts.
export function readForm(form) {
  const invalid = [];
  const amount = (value, label) => { const number = parseAmount(value); if (Number.isNaN(number) || number < 0) { invalid.push(label); return 0; } return round3(number); };
  const salaries = form.salaries.map((item, index) => {
    const who = item.nom.trim() || `salarié ${index + 1}`;
    if (!item.nom.trim()) invalid.push(`nom du salarié ${index + 1}`);
    return { identifiant: item.identifiant.trim(), nom: item.nom.trim(), adresse: item.adresse.trim(), situation: item.situation.trim(), emploi: item.emploi.trim(),
      archive: Boolean(item.archive), mois: item.mois.map((m, month) => {
        const line = Object.fromEntries(SALARY_KEYS.map(([key, label]) => [key, amount(m[key], `${label} ${MONTHS[month]} (${who})`)]));
        // not typed: CNSS = brut × 9,66 %, salaire imposable = brut − CNSS
        if (!String(m.cnss ?? '').trim()) line.cnss = cnssOf(line.brut);
        if (!String(m.imposable ?? '').trim()) line.imposable = round3(line.brut - line.cnss);
        // net servi: the one typed, else null (calculated: imposable − IRPP − CSS)
        line.net = String(m.net ?? '').trim() ? amount(m.net, `Net servi ${MONTHS[month]} (${who})`) : null;
        return line;
      }) };
  });
  const bailleurs = form.bailleurs.map((item, index) => {
    const who = item.nom.trim() || `bailleur ${index + 1}`;
    if (!item.nom.trim()) invalid.push(`nom du bailleur ${index + 1}`);
    const taux = parseAmount(item.taux);
    if (Number.isNaN(taux) || taux < 0 || taux > 100) invalid.push(`taux de retenue (${who})`);
    return { identifiant: item.identifiant.trim(), nom: item.nom.trim(), adresse: item.adresse.trim(), local: item.local.trim(), taux: Number.isNaN(taux) ? 0 : taux,
      mois: item.mois.map((value, month) => amount(value, `Loyer ${MONTHS[month]} (${who})`)) };
  });
  return { payload: { declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim(), salaries, bailleurs }, invalid };
}
// The value an empty CNSS / salaire imposable takes, shown greyed in its box.
function placeholderOf(m, key) {
  if (key !== 'cnss' && key !== 'imposable') return undefined;
  const brut = parseAmount(m.brut);
  if (Number.isNaN(brut) || !brut) return undefined;
  const typed = parseAmount(m.cnss);
  const cnss = String(m.cnss ?? '').trim() && !Number.isNaN(typed) ? typed : cnssOf(brut);
  return formatAmount(key === 'cnss' ? cnss : round3(brut - cnss));
}
const signatureOf = (form) => JSON.stringify(readForm(form).payload);
const periodLabel = (periode) => (periode ? `${String(periode[0]).padStart(2, '0')} à ${String(periode[1]).padStart(2, '0')}` : '—');

function Head({ header, annee, title, subtitle }) {
  return <header className="bil-head">
    <div className="dmi-who"><strong>{header.declarant || '—'}</strong><span><b>Matricule fiscal :</b> {header.matricule_fiscal || '—'}</span><span><b>Adresse :</b> {header.adresse || '—'}</span></div>
    <div className="dmi-title"><h1>{title}</h1><p>{subtitle ? `${subtitle} · ` : ''}Année {annee}</p></div>
  </header>;
}

// The person of a line (salarié or bailleur) in one cell, as in the récapitulatif: the name, then the identifiant (and the
// situation), then the address, each on its line (no narrow column of its own that runs over the next one).
function Person({ item, extra }) {
  return <td className="dem-person"><b>{item.nom || '—'}</b>
    <span>{[item.identifiant, extra].filter(Boolean).join(' · ') || '—'}</span>
    {item.adresse && <span className="dem-address">{item.adresse}</span>}</td>;
}

function SalairesTable({ salaries }) {
  const rows = salaries.map((item) => ({ item, total: salaireOf(item) }));
  return <table className="dmi-table dem-annexe dem-salaires">
    <colgroup><col className="dem-col-n" /><col className="dem-col-person" /><col className="dem-col-period" />{TOTAL_KEYS.map((key) => <col key={key} />)}</colgroup>
    <thead><tr><th className="dem-n">N°</th><th className="dmi-label">Salarié · identifiant · situation · adresse</th><th className="dem-center">Période (mois)</th><th>Salaire brut</th><th>CNSS</th><th>Salaire imposable</th><th>Retenue IRPP</th><th>CSS</th><th>Net servi</th></tr></thead>
    <tbody>{rows.map(({ item, total }, index) => <tr key={index}><td className="dem-n">{index + 1}</td><Person item={item} extra={item.situation} /><td className="dem-center">{periodLabel(total.periode)}</td>
      <td className="num">{formatAmount(total.brut)}</td><td className="num">{formatAmount(total.cnss)}</td><td className="num">{formatAmount(total.imposable)}</td><td className="num">{formatAmount(total.irpp)}</td><td className="num">{formatAmount(total.css)}</td><td className="num">{formatAmount(total.net)}</td></tr>)}
      {!rows.length && <tr><td colSpan={9} className="dmi-empty">Aucun salarié.</td></tr>}</tbody>
    <tfoot><tr><td colSpan={3}>TOTAL</td>{TOTAL_KEYS.map((key) => <td key={key} className="num">{formatAmount(sum(rows.map(({ total }) => total[key])))}</td>)}</tr></tfoot>
  </table>;
}

function LoyersTable({ bailleurs }) {
  const rows = bailleurs.map((item) => ({ item, total: loyerOf(item) }));
  return <table className="dmi-table dem-annexe dem-loyers">
    <colgroup><col className="dem-col-n" /><col className="dem-col-person" /><col className="dem-col-local" /><col /><col className="dem-col-rate" /><col /><col /></colgroup>
    <thead><tr><th className="dem-n">N°</th><th className="dmi-label">Bailleur · identifiant · adresse</th><th className="dmi-label">Local loué</th><th>Montant brut</th><th className="dem-center">Taux</th><th>Retenue à la source</th><th>Net servi</th></tr></thead>
    <tbody>{rows.map(({ item, total }, index) => <tr key={index}><td className="dem-n">{index + 1}</td><Person item={item} /><td>{item.local}</td>
      <td className="num">{formatAmount(total.brut)}</td><td className="dem-center">{String(item.taux).replace('.', ',')} %</td><td className="num">{formatAmount(total.rs)}</td><td className="num">{formatAmount(total.net)}</td></tr>)}
      {!rows.length && <tr><td colSpan={7} className="dmi-empty">Aucun bailleur.</td></tr>}</tbody>
    <tfoot><tr><td colSpan={3}>TOTAL</td><td className="num">{formatAmount(sum(rows.map(({ total }) => total.brut)))}</td><td /><td className="num">{formatAmount(sum(rows.map(({ total }) => total.rs)))}</td><td className="num">{formatAmount(sum(rows.map(({ total }) => total.net)))}</td></tr></tfoot>
  </table>;
}

// Month by month: the salaires of every employee, their retenues, and the loyers with their retenue.
function MonthlyTable({ salaries, bailleurs }) {
  const pay = salaries.map(salaireOf);
  const rent = bailleurs.map(loyerOf);
  const line = (month) => ({
    brut: sum(pay.map((p) => p.mois[month].brut)), cnss: sum(pay.map((p) => p.mois[month].cnss)), imposable: sum(pay.map((p) => p.mois[month].imposable)), irpp: sum(pay.map((p) => p.mois[month].irpp)),
    css: sum(pay.map((p) => p.mois[month].css)), loyer: sum(rent.map((r) => r.mois[month].brut)), rs: sum(rent.map((r) => r.mois[month].rs)),
  });
  const lines = MONTHS.map((_, month) => line(month));
  const keys = ['brut', 'cnss', 'imposable', 'irpp', 'css', 'loyer', 'rs'];
  return <table className="dmi-table dem-annexe dem-recap">
    <thead><tr><th className="dmi-label">Mois</th><th>Salaires bruts</th><th>CNSS</th><th>Salaires imposables</th><th>Retenue IRPP</th><th>CSS</th><th>Loyers bruts</th><th>RS loyers</th><th>Total retenues</th></tr></thead>
    <tbody>{lines.map((item, month) => <tr key={month}><td>{MONTHS[month]}</td>{keys.map((key) => <td key={key} className="num">{formatAmount(item[key])}</td>)}<td className="num">{formatAmount(round3(item.irpp + item.css + item.rs))}</td></tr>)}</tbody>
    <tfoot><tr><td>TOTAL</td>{keys.map((key) => <td key={key} className="num">{formatAmount(sum(lines.map((item) => item[key])))}</td>)}<td className="num">{formatAmount(sum(lines.map((item) => item.irpp + item.css + item.rs)))}</td></tr></tfoot>
  </table>;
}

export function DeclarationSheets({ annee, header, payload, onClose }) {
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet bil-sheet dem-sheet"><Head header={header} annee={annee} title="Déclaration employeur" subtitle="Salaires" /><SalairesTable salaries={payload.salaries} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet dem-sheet"><Head header={header} annee={annee} title="Déclaration employeur" subtitle="Loyers · retenue à la source" /><LoyersTable bailleurs={payload.bailleurs} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet dem-sheet"><Head header={header} annee={annee} title="Récapitulatif mensuel" /><MonthlyTable salaries={payload.salaries} bailleurs={payload.bailleurs} /></article>
    </div>
  </div>;
}

// Module « Déclaration employeur » (module 415): the salaires of each employee and the loyers of each bailleur, month by
// month through the year, with their retenues à la source; checked against the monthly déclarations (module 405) and the
// salaires / loyers paid in the frais généraux.
export default function DeclarationEmployeurModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [annee, setAnnee] = useState(() => new Date().getFullYear());
  const [body, setBody] = useState(null);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null); // the signature as saved (null: the year is not saved yet)
  const [tab, setTab] = useState('salaires');
  const [pick, setPick] = useState({ salarie: 0, bailleur: 0 });
  const [showArchived, setShowArchived] = useState(false); // the archived salariés shown among the others
  const [netFocus, setNetFocus] = useState(null); // the month whose Net servi is being typed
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
    getDeclarationEmployeur(accessToken, annee)
      .then((result) => {
        if (!active) return;
        const loaded = formOf(result);
        setBody(result);
        setForm(loaded);
        setSaved(result.declaration ? signatureOf(loaded) : null);
        setPick({ salarie: 0, bailleur: 0 });
        setState({ loading: false, saving: false, error: '', notice: '' });
      })
      .catch((error) => { if (active) setState({ loading: false, saving: false, error: error.message, notice: '' }); });
    return () => { active = false; };
  }, [accessToken, annee]);
  useEffect(() => load(), [load]);

  const read = useMemo(() => (form ? readForm(form) : null), [form]);
  const modified = useMemo(() => (form ? saved === null || signatureOf(form) !== saved : false), [form, saved]);
  const valid = read && !read.invalid.length;
  const payload = read?.payload;

  const setHeader = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const setGroup = (group, index, change) => setForm((current) => ({ ...current, [group]: current[group].map((item, at) => (at === index ? change(item) : item)) }));
  const tidy = (value) => { const number = parseAmount(value); return String(value).trim() && !Number.isNaN(number) ? (number ? formatAmount(number) : '') : value; };

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveDeclarationEmployeur(accessToken, { annee, ...payload });
      setBody((current) => ({ ...current, declaration: { donnees: payload } }));
      setSaved(signatureOf(form));
      setState({ loading: false, saving: false, error: '', notice: `Déclaration employeur ${annee} enregistrée.` });
    } catch (error) {
      setState({ loading: false, saving: false, error: error.message, notice: '' });
    }
  }

  function preview() {
    try {
      setReport({ popup: openReportWindow(`Déclaration employeur ${annee}`), annee, header: { declarant: payload.declarant, matricule_fiscal: payload.matricule_fiscal, adresse: payload.adresse }, payload });
    } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  const salarie = form?.salaries[pick.salarie];
  const bailleur = form?.bailleurs[pick.bailleur];
  const app = body?.app;

  // The employees' months against the monthly déclaration (module 405) of the same month, when it was saved.
  const control = useMemo(() => {
    if (!payload || !app) return [];
    const pay = payload.salaries.map(salaireOf);
    return app.declarations.map((declared) => {
      const month = declared.mois - 1;
      const typed = { brut: sum(pay.map((p) => p.mois[month].brut)), imposable: sum(pay.map((p) => p.mois[month].imposable)), irpp: sum(pay.map((p) => p.mois[month].irpp)), css: sum(pay.map((p) => p.mois[month].css)) };
      const declaredValues = { brut: declared.salaire_brut, imposable: declared.salaire_imposable, irpp: declared.irpp, css: declared.css };
      return { month, typed, declared: declaredValues, ok: Object.keys(typed).every((key) => Math.abs(typed[key] - declaredValues[key]) < 0.0005) };
    });
  }, [payload, app]);

  const totals = useMemo(() => {
    if (!payload) return null;
    const pay = payload.salaries.map(salaireOf);
    const rent = payload.bailleurs.map(loyerOf);
    return { brut: sum(pay.map((p) => p.brut)), irpp: sum(pay.map((p) => p.irpp)), css: sum(pay.map((p) => p.css)), net: sum(pay.map((p) => p.net)),
      loyer: sum(rent.map((r) => r.brut)), rs: sum(rent.map((r) => r.rs)), loyerNet: sum(rent.map((r) => r.net)) };
  }, [payload]);

  return <div className="expert-modal-backdrop">
    <section className="unpaid-modal dmi-modal bil-modal dem-modal" role="dialog" aria-modal="true" aria-labelledby="dem-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="dem-title">Déclaration employeur</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content dmi-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-date"><span>Année</span><input type="number" min="2000" max="2100" value={annee} onChange={(event) => setAnnee(Number(event.target.value))} autoFocus /></label>
          {body?.declaration?.update_date && <p className="jrn-hint">Enregistrée le {body.declaration.update_date.replace('T', ' à ')} par {body.declaration.update_user}.</p>}
          {form && !body?.declaration && <p className="jrn-hint">Pas encore enregistrée pour {annee}{body?.precedent ? ` : salariés et bailleurs repris de ${annee - 1}, montants à saisir` : ''}.</p>}
        </div>
        {state.loading && <p className="jrn-hint">Chargement…</p>}
        {form && !state.loading && <>
          <fieldset className="dmi-group"><legend>Employeur</legend>
            <label className="acompte-field"><span>Nom</span><input value={form.declarant} maxLength={100} onChange={setHeader('declarant')} /></label>
            <label className="acompte-field"><span>Matricule fiscal</span><input value={form.matricule_fiscal} maxLength={50} onChange={setHeader('matricule_fiscal')} /></label>
            <label className="acompte-field dmi-wide"><span>Adresse</span><input value={form.adresse} maxLength={200} onChange={setHeader('adresse')} /></label>
          </fieldset>
          <div className="bil-tabs" role="tablist">{TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>

          {tab === 'salaires' && <>
            <div className="dem-people" aria-label="Salariés">
              {form.salaries.map((item, index) => (!item.archive || showArchived) && <button key={index} type="button" className={`${index === pick.salarie ? 'is-active' : ''}${item.archive ? ' dem-archived' : ''}`} onClick={() => setPick({ ...pick, salarie: index })}>{item.nom.trim() || `Salarié ${index + 1}`}{item.archive ? ' (archivé)' : ''}</button>)}
              <button type="button" className="dem-add" onClick={() => { setForm({ ...form, salaries: [...form.salaries, newSalarie()] }); setPick({ ...pick, salarie: form.salaries.length }); }}>+ Ajouter un salarié</button>
              {form.salaries.some((item) => item.archive) && <label className="dem-show-archived"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} /> Afficher les archivés ({form.salaries.filter((item) => item.archive).length})</label>}
            </div>
            {(!salarie || (salarie.archive && !showArchived)) && <p className="jrn-hint">{form.salaries.length ? 'Choisissez un salarié.' : 'Aucun salarié : ajoutez-en un.'}</p>}
            {salarie && (!salarie.archive || showArchived) && <>
              {salarie.archive && <p className="dem-archive-note">Salarié archivé : il reste dans la déclaration de {annee} pour les mois où il a été payé, il n&apos;est plus repris l&apos;année suivante.</p>}
              <fieldset className="dmi-group"><legend>Salarié</legend>
                <label className="acompte-field"><span>Nom et prénom</span><input value={salarie.nom} maxLength={100} aria-label="Nom du salarié" onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, nom: event.target.value }))} /></label>
                <label className="acompte-field"><span>CIN / Identifiant</span><input value={salarie.identifiant} maxLength={30} aria-label="Identifiant du salarié" onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, identifiant: event.target.value }))} /></label>
                <label className="acompte-field"><span>Emploi</span><input value={salarie.emploi} maxLength={60} onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, emploi: event.target.value }))} /></label>
                <label className="acompte-field"><span>Situation familiale</span><input value={salarie.situation} maxLength={50} placeholder="Marié, 2 enfants" onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, situation: event.target.value }))} /></label>
                <label className="acompte-field dmi-wide"><span>Adresse</span><input value={salarie.adresse} maxLength={200} onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, adresse: event.target.value }))} /></label>
              </fieldset>
              <table className="dmi-edit dem-months">
                <thead><tr><th>Mois</th>{SALARY_KEYS.map(([key, label]) => <th key={key}>{label}</th>)}<th>Net servi</th></tr></thead>
                <tbody>{salarie.mois.map((m, month) => <tr key={month}><td>{MONTHS[month]}</td>
                  {SALARY_KEYS.map(([key, label]) => <td key={key}><input className="num" value={m[key]} inputMode="decimal" aria-label={`${label} ${MONTHS[month]}`}
                    placeholder={placeholderOf(m, key)}
                    onChange={(event) => setGroup('salaries', pick.salarie, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === month ? { ...v, [key]: event.target.value } : v)) }))}
                    onBlur={() => setGroup('salaries', pick.salarie, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === month ? { ...v, [key]: tidy(v[key]) } : v)) }))} /></td>)}
                  {(() => {
                    // Net servi: shown like the other amounts — the one typed, else the calculated one (imposable − IRPP − CSS),
                    // which follows the other columns. Typing opens it with the calculated amount; left equal to it, it stays calculated.
                    const calcule = valid && payload.salaries[pick.salarie] ? shown(netCalcule(payload.salaries[pick.salarie].mois[month])) : '';
                    const typed = String(m.net ?? '').trim();
                    const setNet = (change) => setGroup('salaries', pick.salarie, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === month ? { ...v, net: change(v.net ?? '') } : v)) }));
                    return <td><input className="num" value={netFocus === month ? (m.net ?? '') : (typed ? m.net : calcule)} inputMode="decimal" aria-label={`Net servi ${MONTHS[month]}`}
                      onFocus={() => { setNetFocus(month); if (!typed && calcule) setNet(() => calcule); }}
                      onChange={(event) => setNet(() => event.target.value)}
                      onBlur={() => { setNetFocus(null); setNet((value) => { const tidied = tidy(value); return tidied === calcule ? '' : tidied; }); }} /></td>;
                  })()}</tr>)}</tbody>
                {valid && payload.salaries[pick.salarie] && (() => { const total = salaireOf(payload.salaries[pick.salarie]); return <tfoot><tr><td>Total</td>{TOTAL_KEYS.map((key) => <td key={key} className="num">{formatAmount(total[key])}</td>)}</tr></tfoot>; })()}
              </table>
              <div className="dmi-line-tools">
                <button type="button" className="expert-cancel" onClick={() => setGroup('salaries', pick.salarie, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === 0 ? v : { ...item.mois[0] })) }))}>Recopier janvier sur l&apos;année</button>
                {isBlank(salarie)
                  ? <button type="button" className="expert-cancel dem-danger" onClick={() => { setForm({ ...form, salaries: form.salaries.filter((_, at) => at !== pick.salarie) }); setPick({ ...pick, salarie: Math.max(0, pick.salarie - 1) }); }}>Annuler l&apos;ajout</button>
                  : <button type="button" className="expert-cancel dem-danger" onClick={() => {
                    const archive = !salarie.archive;
                    setGroup('salaries', pick.salarie, (item) => ({ ...item, archive }));
                    if (archive && !showArchived) { const next = form.salaries.findIndex((item, at) => at !== pick.salarie && !item.archive); setPick({ ...pick, salarie: next >= 0 ? next : pick.salarie }); }
                  }}>{salarie.archive ? 'Désarchiver ce salarié' : 'Archiver ce salarié'}</button>}
              </div>
            </>}
            <p className="jrn-hint">CNSS vide : salaire brut × 9,66 % ; salaire imposable vide : brut − CNSS (les deux modifiables). Net servi : salaire imposable − IRPP − CSS, modifiable comme les autres colonnes (le montant saisi est retenu). Les mois sans salaire restent vides (période d&apos;emploi).</p>
            {app && <details className="dem-check"><summary>Contrôle avec la déclaration mensuelle (module 405) : {app.declarations.length ? `${control.filter((c) => !c.ok).length} mois en écart sur ${app.declarations.length} enregistrés` : 'aucun mois enregistré'}</summary>
              {app.declarations.length > 0 && <table className="dmi-edit"><thead><tr><th>Mois</th>{DECLARED_KEYS.map(([key, label]) => <th key={key}>{label} saisi / déclaré</th>)}</tr></thead>
                <tbody>{control.map((c) => <tr key={c.month} className={c.ok ? '' : 'dem-gap'}><td>{MONTHS[c.month]}</td>{DECLARED_KEYS.map(([key]) => <td key={key} className="num">{formatAmount(c.typed[key])} / {formatAmount(c.declared[key])}</td>)}</tr>)}</tbody></table>}
              <p className="jrn-hint">Salaires payés dans les frais généraux (D01, montants nets, souvent plusieurs salariés par ligne) : {formatAmount(sum(app.salaires_payes.map((p) => p.montant)))} sur {app.salaires_payes.length} ligne(s){totals ? ` · net servi saisi : ${formatAmount(totals.net)}` : ''}.</p>
            </details>}
          </>}

          {tab === 'loyers' && <>
            <div className="dem-people" aria-label="Bailleurs">
              {form.bailleurs.map((item, index) => <button key={index} type="button" className={index === pick.bailleur ? 'is-active' : ''} onClick={() => setPick({ ...pick, bailleur: index })}>{item.nom.trim() || `Bailleur ${index + 1}`}{item.local.trim() ? ` · ${item.local.trim()}` : ''}</button>)}
              <button type="button" className="dem-add" onClick={() => { setForm({ ...form, bailleurs: [...form.bailleurs, newBailleur()] }); setPick({ ...pick, bailleur: form.bailleurs.length }); }}>+ Ajouter un bailleur</button>
            </div>
            {!bailleur && <p className="jrn-hint">Aucun bailleur : ajoutez-en un.</p>}
            {bailleur && <>
              <fieldset className="dmi-group"><legend>Bailleur</legend>
                <label className="acompte-field"><span>Nom / Raison sociale</span><input value={bailleur.nom} maxLength={100} aria-label="Nom du bailleur" onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, nom: event.target.value }))} /></label>
                <label className="acompte-field"><span>Matricule fiscal / CIN</span><input value={bailleur.identifiant} maxLength={30} aria-label="Identifiant du bailleur" onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, identifiant: event.target.value }))} /></label>
                <label className="acompte-field"><span>Local loué</span><input value={bailleur.local} maxLength={100} placeholder="Agence Tunis" onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, local: event.target.value }))} /></label>
                <label className="acompte-field"><span>Taux de retenue (%)</span><input value={bailleur.taux} inputMode="decimal" aria-label="Taux de retenue" onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, taux: event.target.value }))} /></label>
                <label className="acompte-field dmi-wide"><span>Adresse</span><input value={bailleur.adresse} maxLength={200} onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, adresse: event.target.value }))} /></label>
              </fieldset>
              <table className="dmi-edit dem-months">
                <thead><tr><th>Mois</th><th>Loyer brut</th><th>Retenue à la source</th><th>Net servi</th></tr></thead>
                <tbody>{bailleur.mois.map((value, month) => { const line = valid && payload.bailleurs[pick.bailleur] ? loyerOf(payload.bailleurs[pick.bailleur]).mois[month] : null; return <tr key={month}><td>{MONTHS[month]}</td>
                  <td><input className="num" value={value} inputMode="decimal" aria-label={`Loyer ${MONTHS[month]}`}
                    onChange={(event) => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === month ? event.target.value : v)) }))}
                    onBlur={() => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, mois: item.mois.map((v, at) => (at === month ? tidy(v) : v)) }))} /></td>
                  <td className="num">{line ? shown(line.rs) : '—'}</td><td className="num">{line ? shown(line.net) : '—'}</td></tr>; })}</tbody>
                {valid && payload.bailleurs[pick.bailleur] && (() => { const total = loyerOf(payload.bailleurs[pick.bailleur]); return <tfoot><tr><td>Total</td><td className="num">{formatAmount(total.brut)}</td><td className="num">{formatAmount(total.rs)}</td><td className="num">{formatAmount(total.net)}</td></tr></tfoot>; })()}
              </table>
              <div className="dmi-line-tools">
                <button type="button" className="expert-cancel" onClick={() => setGroup('bailleurs', pick.bailleur, (item) => ({ ...item, mois: item.mois.map(() => item.mois[0]) }))}>Recopier janvier sur l&apos;année</button>
                <button type="button" className="expert-cancel dem-danger" onClick={() => { setForm({ ...form, bailleurs: form.bailleurs.filter((_, at) => at !== pick.bailleur) }); setPick({ ...pick, bailleur: Math.max(0, pick.bailleur - 1) }); }}>Retirer ce bailleur</button>
              </div>
            </>}
            <p className="jrn-hint">Loyer payé par trimestre : saisissez-le dans le mois où il est payé. Retenue = loyer brut × taux (arrondi au millime), net servi = brut − retenue.</p>
            {app && <details className="dem-check"><summary>Loyers payés dans les frais généraux (D13 « LOYER », montants nets) : {formatAmount(sum(app.loyers_payes.map((p) => p.montant)))}{totals ? ` · net servi saisi : ${formatAmount(totals.loyerNet)}` : ''}</summary>
              <table className="dmi-edit"><thead><tr><th>Date</th><th>Libellé</th><th>Montant</th></tr></thead>
                <tbody>{app.loyers_payes.map((p, index) => <tr key={index}><td>{p.date.split('-').reverse().join('/')}</td><td>{p.libelle}</td><td className="num">{formatAmount(p.montant)}</td></tr>)}
                  {!app.loyers_payes.length && <tr><td colSpan={3} className="dmi-empty">Aucun loyer payé cette année.</td></tr>}</tbody></table>
            </details>}
          </>}

          {tab === 'recap' && valid && <>
            <h3 className="dem-subtitle">Salaires</h3><SalairesTable salaries={payload.salaries} />
            <h3 className="dem-subtitle">Loyers</h3><LoyersTable bailleurs={payload.bailleurs} />
            <h3 className="dem-subtitle">Par mois</h3><MonthlyTable salaries={payload.salaries} bailleurs={payload.bailleurs} />
          </>}

          {read.invalid.length > 0 && <div className="expert-error unpaid-error" role="alert">Valeur invalide : {read.invalid.slice(0, 6).join(', ')}{read.invalid.length > 6 ? '…' : ''}.</div>}
          {valid && totals && <div className="bil-summary dem-summary" aria-label="Résumé de la déclaration">
            {[['Salaires bruts', totals.brut], ['Retenue IRPP', totals.irpp], ['CSS', totals.css], ['Loyers bruts', totals.loyer], ['RS loyers', totals.rs], ['Total retenues', round3(totals.irpp + totals.css + totals.rs)]].map(([label, value]) => <Fragment key={label}><span>{label}</span><b>{formatAmount(value)}</b></Fragment>)}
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
    {report && <NewWindow popup={report.popup} title={`Déclaration employeur ${report.annee}`} onClose={() => setReport(null)}>
      <DeclarationSheets annee={report.annee} header={report.header} payload={report.payload} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
