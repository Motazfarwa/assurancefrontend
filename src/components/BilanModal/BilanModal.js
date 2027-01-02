import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getBilan, saveBilan } from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { formatAmount, parseAmount } from '../DeclarationImpotModal/DeclarationImpotModal';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../JournalModal/JournalModal.css';
import '../DeclarationImpotModal/DeclarationImpotModal.css';
import './BilanModal.css';

const round3 = (value) => Math.round(value * 1000) / 1000;
const sum = (values) => round3(values.reduce((total, value) => total + (Number(value) || 0), 0));

// The barèmes of the impôt sur le revenu (IRPP): [upper bound of the tranche, rate]. BAREME_2017 for the revenus up to
// 2024; BAREME_2025 (loi de finances 2025, article 36) for the revenus realised since 1 January 2025.
export const BAREME_2017 = [[5000, 0], [20000, 0.26], [30000, 0.28], [50000, 0.32], [Infinity, 0.35]];
export const BAREME_2025 = [[5000, 0], [10000, 0.15], [20000, 0.25], [30000, 0.30], [40000, 0.33], [50000, 0.36], [70000, 0.38], [Infinity, 0.40]];
export const baremeOf = (annee) => (Number(annee) && Number(annee) < 2025 ? BAREME_2017 : BAREME_2025);
export const MINIMUM_RATE = 0.001; // minimum d'impôt: 0,1 % of the chiffre d'affaires
// The frais généraux types (Saisie frais généraux) of each line of the compte d'exploitation, as the accountant's
// workbook: achats D04 + D12; personnel: the salaire imposable + D03 less the RS and FOPROLOS declared; the others with
// the FOPROLOS. D01 (salaires) is not a charge here: the salaire imposable stands for it.
export const ACHATS_TYPES = ['D04', 'D12'];
export const AUTRES_TYPES = ['D02', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D13', 'D14', 'D15', 'D16'];

// The impôt of a revenu imposable by the barème of the year: [{ de, a, taux, base, impot }] and their total.
export function impotBareme(revenu, annee) {
  let from = 0;
  const tranches = baremeOf(annee).map(([to, taux]) => {
    const base = Math.max(0, Math.min(revenu, to) - from);
    const tranche = { de: from, a: to, taux, base: round3(base), impot: round3(base * taux) };
    from = to;
    return tranche;
  });
  return { tranches, impot: sum(tranches.map((tranche) => tranche.impot)) };
}

// An immobilisation's amortissement of the year: the one typed, else valeur × taux within what is left to amortize.
export function amortissement(item) {
  if (item.amort_exercice != null) return round3(item.amort_exercice);
  return round3(Math.max(0, Math.min(item.valeur * item.taux, item.valeur - (item.amort_anterieur || 0))));
}

// The immobilisations of a year not saved yet: those of the year before, their amortissements added to the antérieurs.
export const rollImmobilisations = (items = []) => items.map((item) => ({ ...item, amort_anterieur: round3((item.amort_anterieur || 0) + amortissement(item)), amort_exercice: null }));

// The bilan of a year from the app's figures (donnees: annee, frais by type, certificats, déclarations) and what was
// typed (inputs; a line typed replaces the computed one). The impôt follows the barème of donnees.annee.
export function computeBilan(donnees, inputs) {
  const frais = donnees?.frais || {};
  const fraisOf = (codes) => sum(codes.map((code) => frais[code]));
  const declarations = donnees?.declarations || null;
  const pick = (typed, fallback) => (typed != null ? typed : fallback);
  const certificats = donnees?.certificats || [];
  const ca = sum(certificats.map((line) => line.brut));
  const rs = sum(certificats.map((line) => line.rs));
  const salaireImposable = pick(inputs.salaire_imposable, declarations?.salaire_imposable ?? 0);
  const foprolos = pick(inputs.foprolos, declarations?.foprolos ?? 0);
  const rsFoprolos = pick(inputs.rs_foprolos, declarations ? round3((declarations.irpp || 0) + (declarations.css || 0) + (declarations.foprolos || 0)) : 0);
  const immobilisations = (inputs.immobilisations || []).map((item) => ({ ...item, exercice: amortissement(item) }));
  const computed = {
    revenus: ca,
    achats: fraisOf(ACHATS_TYPES),
    personnel: round3(salaireImposable + (frais.D03 || 0) - rsFoprolos),
    dotations: sum(immobilisations.map((item) => item.exercice)),
    autres_charges: round3(foprolos + fraisOf(AUTRES_TYPES)),
  };
  const lines = Object.fromEntries(Object.entries(computed).map(([key, value]) => [key, pick(inputs[key], value)]));
  const charges = sum([lines.achats, lines.personnel, lines.dotations, lines.autres_charges]);
  const exploitation = round3(lines.revenus - charges);
  const placements = round3(inputs.revenus_placement || 0); // produits des placements (intérêts), typed
  const avantImpot = round3(exploitation + placements + (inputs.autres_gains || 0) - (inputs.autres_pertes || 0));
  const revenuImposable = Math.max(0, Math.ceil(avantImpot - 1e-9));
  const bareme = impotBareme(revenuImposable, donnees?.annee);
  const minimum = Math.round(lines.revenus * MINIMUM_RATE);
  const impot = Math.max(bareme.impot, minimum);
  const apresImpot = round3(avantImpot - impot);
  const net = round3(apresImpot + (inputs.elements_extraordinaires || 0));
  const reportAnterieur = inputs.report_anterieur || 0;
  return {
    computed, lines, charges, exploitation, placements, avantImpot, revenuImposable, bareme, minimum, impot, apresImpot, net,
    ca, rs, salaireImposable, foprolos, rsFoprolos, immobilisations, reportAnterieur, bilanInputs: inputs,
    report: round3(reportAnterieur + rs - impot),
  };
}

// The certificate lines by company, in the order they come: [{ compagnie, lines, brut, rs, net }].
export function byCompany(certificats = []) {
  const groups = new Map();
  certificats.forEach((line) => {
    if (!groups.has(line.compagnie)) groups.set(line.compagnie, []);
    groups.get(line.compagnie).push(line);
  });
  return [...groups.entries()].map(([compagnie, lines]) => ({
    compagnie, lines, brut: sum(lines.map((line) => line.brut)), rs: sum(lines.map((line) => line.rs)), net: sum(lines.map((line) => line.net)),
  }));
}

const AMOUNT_FIELDS = ['salaire_imposable', 'rs_foprolos', 'foprolos', 'revenus', 'achats', 'personnel', 'dotations', 'autres_charges', 'revenus_placement', 'autres_gains', 'autres_pertes', 'elements_extraordinaires', 'report_anterieur'];
const OPTIONAL = new Set(['salaire_imposable', 'rs_foprolos', 'foprolos', 'revenus', 'achats', 'personnel', 'dotations', 'autres_charges', 'report_anterieur']);
const EXPLOITATION = [
  ['achats', "Achats d'approvisionnement consommés", 'Frais D04 + D12'],
  ['personnel', 'Charges de personnel', 'Salaire imposable + frais D03 − (RS + FOPROLOS déclarés)'],
  ['dotations', 'Dotations aux amortissements et aux provisions', "Tableau d'amortissements"],
  ['autres_charges', "Autres charges d'exploitation", 'FOPROLOS + frais D02, D05 à D11, D13 à D16'],
];
const TABS = [['exploitation', "Compte d'exploitation"], ['impot', 'Impôt sur le revenu'], ['certificats', 'Certificats RS'], ['amortissements', 'Amortissements']];
const text = (value) => (value == null ? '' : formatAmount(value));
const percent = (taux) => `${String(round3(taux * 100)).replace('.', ',')} %`;
const dateText = (iso) => iso.split('-').reverse().join('/');

// The form of a year: the saved inputs, or for a year not saved yet the déclarant of the latest monthly déclaration
// and the immobilisations of the year before (rolled), the report of the year before.
function formOf(body, previousReport) {
  const kept = body.bilan?.donnees;
  const base = kept || {};
  const who = kept || body.declarant || {};
  const immobilisations = kept ? base.immobilisations || [] : rollImmobilisations(body.bilan_precedent?.donnees?.immobilisations);
  return {
    declarant: who.declarant || '', matricule_fiscal: who.matricule_fiscal || '', adresse: who.adresse || '',
    report_reference: base.report_reference || '',
    ...Object.fromEntries(AMOUNT_FIELDS.map((key) => [key, text(key === 'report_anterieur' && base[key] == null ? previousReport : base[key])])),
    immobilisations: immobilisations.map((item) => ({
      date: item.date || '', designation: item.designation || '', valeur: text(item.valeur), taux: String(round3((item.taux || 0) * 100)).replace('.', ','),
      amort_anterieur: text(item.amort_anterieur || 0), amort_exercice: text(item.amort_exercice),
    })),
  };
}

// The typed form read back: { inputs, invalid: [labels] }.
function readForm(form) {
  const invalid = [];
  const amount = (value, label, optional) => {
    if (optional && !String(value).trim()) return null;
    const parsed = parseAmount(value);
    if (Number.isNaN(parsed)) invalid.push(label);
    return Number.isNaN(parsed) ? 0 : parsed;
  };
  const inputs = Object.fromEntries(AMOUNT_FIELDS.map((key) => [key, amount(form[key], key.replace(/_/g, ' '), OPTIONAL.has(key))]));
  inputs.immobilisations = form.immobilisations.map((item, index) => {
    const taux = amount(item.taux, `taux de l'immobilisation ${index + 1}`) / 100;
    if (!item.designation.trim()) invalid.push(`désignation de l'immobilisation ${index + 1}`);
    if (taux > 1) invalid.push(`taux de l'immobilisation ${index + 1}`);
    return {
      date: item.date.trim(), designation: item.designation.trim(), valeur: amount(item.valeur, `valeur de l'immobilisation ${index + 1}`), taux,
      amort_anterieur: amount(item.amort_anterieur, `amortissement antérieur ${index + 1}`) || 0,
      amort_exercice: amount(item.amort_exercice, `amortissement de l'exercice ${index + 1}`, true),
    };
  });
  return { inputs, invalid };
}

// What a form saves, as text: two forms with the same signature save the same bilan (whatever the formatting typed).
function signatureOf(form) {
  return JSON.stringify({
    declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim(),
    report_reference: form.report_reference.trim(), ...readForm(form).inputs,
  });
}

function Head({ header, annee, title }) {
  return <header className="bil-head">
    <div className="dmi-who"><strong>{header.declarant || '—'}</strong><span><b>Matricule fiscal :</b> {header.matricule_fiscal || '—'}</span><span><b>Adresse :</b> {header.adresse || '—'}</span></div>
    <div className="dmi-title"><h1>{title}</h1><p>Exercice {annee}</p></div>
  </header>;
}

// The year before first (N-1, then N), as the accountant's états financiers.
function ExploitationTable({ bilan, previous, annee, previousSaved = true }) {
  const row = (label, key, value, previousValue, className) => <tr key={key} className={className}>
    <td>{label}</td>{previous && <td className="num">{formatAmount(previousValue)}</td>}<td className="num">{formatAmount(value)}</td>
  </tr>;
  const p = previous || {};
  return <table className="dmi-table bil-exploitation">
    <thead><tr><th className="dmi-label">Désignation</th>{previous && <th>Exercice {annee - 1} (N-1){previousSaved ? '' : ' *'}</th>}<th>Exercice {annee} (N)</th></tr></thead>
    <tbody>
      <tr className="bil-group"><td colSpan={previous ? 3 : 2}>Produits d&apos;exploitation</td></tr>
      {row('Revenus', 'revenus', bilan.lines.revenus, p.lines?.revenus)}
      {row("Total des produits d'exploitation", 'produits', bilan.lines.revenus, p.lines?.revenus, 'bil-total')}
      <tr className="bil-group"><td colSpan={previous ? 3 : 2}>Charges d&apos;exploitation</td></tr>
      {EXPLOITATION.map(([key, label]) => row(label, key, bilan.lines[key], p.lines?.[key]))}
      {row("Total charges d'exploitation", 'charges', bilan.charges, p.charges, 'bil-total')}
      {row("Résultat d'exploitation", 'exploitation', bilan.exploitation, p.exploitation, 'bil-result')}
      {row('Produits des placements', 'placements', bilan.placements, p.placements ?? 0)}
      {row('Autres gains / pertes ordinaires', 'gains', round3(bilan.avantImpot - bilan.exploitation - bilan.placements), previous && round3(p.avantImpot - p.exploitation - (p.placements ?? 0)))}
      {row('Résultat des activités ordinaires avant impôt', 'avant', bilan.avantImpot, p.avantImpot, 'bil-total')}
      {row('Impôt sur le revenu', 'impot', bilan.impot, p.impot)}
      {row('Résultat des activités ordinaires après impôt', 'apres', bilan.apresImpot, p.apresImpot, 'bil-total')}
      {row("Résultat net de l'exercice", 'net', bilan.net, p.net, 'bil-result')}
    </tbody>
    {previous && !previousSaved && <caption className="bil-note">* Exercice {annee - 1} calculé à partir des données de l&apos;application (bilan {annee - 1} non enregistré : sans amortissements ni montants saisis).</caption>}
  </table>;
}

function ImpotTable({ bilan, annee, reference }) {
  return <>
    <table className="dmi-table">
      <tbody>
        <tr><td>Résultat avant impôt</td><td className="num">{formatAmount(bilan.avantImpot)}</td></tr>
        <tr className="bil-total"><td>Revenu imposable (arrondi au dinar supérieur)</td><td className="num">{formatAmount(bilan.revenuImposable)}</td></tr>
      </tbody>
    </table>
    <table className="dmi-table">
      <thead><tr><th className="dmi-label">Tranche</th><th className="dmi-rate">Taux</th><th>Base</th><th>Impôt</th></tr></thead>
      <tbody>{bilan.bareme.tranches.map((tranche) => <tr key={tranche.de}><td>De {formatAmount(tranche.de)} {tranche.a === Infinity ? 'et plus' : `à ${formatAmount(tranche.a)}`}</td><td className="dmi-rate">{percent(tranche.taux)}</td><td className="num">{formatAmount(tranche.base)}</td><td className="num">{formatAmount(tranche.impot)}</td></tr>)}</tbody>
      <tfoot><tr><td colSpan={3}>Impôt exercice {annee} (barème)</td><td className="num">{formatAmount(bilan.bareme.impot)}</td></tr></tfoot>
    </table>
    <table className="dmi-table">
      <tbody>
        <tr><td>Minimum d&apos;impôt (0,1 % des revenus {formatAmount(bilan.lines.revenus)})</td><td className="num">{formatAmount(bilan.minimum)}</td></tr>
        <tr className="bil-total"><td>Impôt dû (le plus élevé des deux)</td><td className="num">{formatAmount(bilan.impot)}</td></tr>
        <tr><td>Report exercice {annee - 1}{reference ? ` (${reference})` : ''}</td><td className="num">{formatAmount(bilan.reportAnterieur)}</td></tr>
        <tr><td>Certificats de retenue d&apos;impôt</td><td className="num">{formatAmount(bilan.rs)}</td></tr>
        <tr className="bil-result"><td>{bilan.report >= 0 ? `Report exercice ${annee} (crédit d'impôt)` : 'Impôt restant à payer'}</td><td className="num">{formatAmount(Math.abs(bilan.report))}</td></tr>
      </tbody>
    </table>
  </>;
}

function CertificatsTable({ certificats }) {
  const groups = byCompany(certificats);
  return <table className="dmi-table bil-certificats">
    <thead><tr><th className="dmi-label">Compagnie</th><th className="dmi-label">Date</th><th className="dmi-label">Feuille de caisse</th><th>CA</th><th>R/S 10 %</th><th>Net reçu</th></tr></thead>
    {groups.map((group) => <tbody key={group.compagnie} className="dmi-company">
      {group.lines.map((line, at) => <tr key={`${line.date}-${at}`}>
        {at === 0 && <td rowSpan={group.lines.length + 1} className="dmi-company-name">{group.compagnie}</td>}
        <td>{dateText(line.date)}</td><td>{line.libelle}</td><td className="num">{formatAmount(line.brut)}</td><td className="num">{formatAmount(line.rs)}</td><td className="num">{formatAmount(line.net)}</td>
      </tr>)}
      <tr className="dmi-subtotal"><td colSpan={2}>Sous-total {group.compagnie}</td><td className="num">{formatAmount(group.brut)}</td><td className="num">{formatAmount(group.rs)}</td><td className="num">{formatAmount(group.net)}</td></tr>
    </tbody>)}
    {!groups.length && <tbody><tr><td colSpan={6} className="dmi-empty">Aucune commission reçue cette année (recettes « RCOMM »).</td></tr></tbody>}
    <tfoot><tr><td colSpan={3}>TOTAL</td><td className="num">{formatAmount(sum(certificats.map((line) => line.brut)))}</td><td className="num">{formatAmount(sum(certificats.map((line) => line.rs)))}</td><td className="num">{formatAmount(sum(certificats.map((line) => line.net)))}</td></tr></tfoot>
  </table>;
}

function AmortissementsTable({ items }) {
  return <table className="dmi-table">
    <thead><tr><th className="dmi-label">Date</th><th className="dmi-label">Acquisition</th><th>Val. acqui.</th><th className="dmi-rate">%</th><th>Amort. ant.</th><th>Amort. exercice</th><th>Cumulés</th><th>V.C.N</th></tr></thead>
    <tbody>{items.map((item, index) => <tr key={index}><td>{item.date}</td><td>{item.designation}</td><td className="num">{formatAmount(item.valeur)}</td><td className="dmi-rate">{percent(item.taux)}</td><td className="num">{formatAmount(item.amort_anterieur)}</td><td className="num">{formatAmount(item.exercice)}</td><td className="num">{formatAmount(item.amort_anterieur + item.exercice)}</td><td className="num">{formatAmount(item.valeur - item.amort_anterieur - item.exercice)}</td></tr>)}
      {!items.length && <tr><td colSpan={8} className="dmi-empty">Aucune immobilisation.</td></tr>}</tbody>
    <tfoot><tr><td colSpan={2}>TOTAL GÉNÉRAL</td><td className="num">{formatAmount(sum(items.map((item) => item.valeur)))}</td><td /><td className="num">{formatAmount(sum(items.map((item) => item.amort_anterieur)))}</td><td className="num">{formatAmount(sum(items.map((item) => item.exercice)))}</td><td className="num">{formatAmount(sum(items.map((item) => item.amort_anterieur + item.exercice)))}</td><td className="num">{formatAmount(sum(items.map((item) => item.valeur - item.amort_anterieur - item.exercice)))}</td></tr></tfoot>
  </table>;
}

// The four printed pages, as the accountant's workbook.
export function BilanSheets({ annee, header, bilan, previous, previousSaved = true, certificats, reference, onClose }) {
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head header={header} annee={annee} title={`Bilan — États financiers ${annee}`} /><ExploitationTable bilan={bilan} previous={previous} previousSaved={previousSaved} annee={annee} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head header={header} annee={annee} title="Impôt sur le revenu" /><ImpotTable bilan={bilan} annee={annee} reference={reference} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head header={header} annee={annee} title={`Certificats RS ${annee}`} /><CertificatsTable certificats={certificats} /></article>
      <article className="jrn-sheet dmi-sheet bil-sheet"><Head header={header} annee={annee} title={`Tableau d'amortissements au 31/12/${annee}`} /><AmortissementsTable items={bilan.immobilisations} /></article>
    </div>
  </div>;
}

// The exercice proposed: it runs from 26 May to 25 May of the next year and is named after its first year (from 26/05/2026
// to 25/05/2027: 2026; from 26/05/2027: 2027).
export const currentExercice = (now = new Date()) => {
  const year = now.getFullYear();
  return now >= new Date(year, 4, 26) ? year : year - 1;
};

// Module « Bilan annuel » (module 410, for the users given it in Access users): the compte d'exploitation, the impôt sur le revenu, the certificats RS and the
// tableau d'amortissements of a year, from the frais généraux and the commissions received in the app, with what the app
// does not hold typed and saved per year.
export default function BilanModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [annee, setAnnee] = useState(() => currentExercice()); // the current exercice (it changes on 26 May)
  const [body, setBody] = useState(null);
  const [form, setForm] = useState(null);
  const [tab, setTab] = useState('exploitation');
  const [state, setState] = useState({ loading: false, saving: false, error: '', notice: '' });
  const [report, setReport] = useState(null);
  const [saved, setSaved] = useState(null); // the signature of the bilan as saved (null: not saved yet)

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // the year before (N-1): as saved, else calculated from the app's figures of that year (nothing typed)
  const previousSaved = Boolean(body?.bilan_precedent?.donnees);
  const previousBilan = useMemo(() => {
    if (!body?.donnees_precedent) return null;
    return computeBilan(body.donnees_precedent, body.bilan_precedent?.donnees || {});
  }, [body]);

  const load = useCallback(() => {
    if (!(annee >= 2000 && annee <= 2100)) return undefined;
    let active = true;
    setState({ loading: true, saving: false, error: '', notice: '' });
    getBilan(accessToken, annee)
      .then((result) => {
        if (!active) return;
        const kept = result.bilan_precedent?.donnees;
        const loaded = formOf(result, kept ? computeBilan(result.donnees_precedent, kept).report : null);
        setBody(result);
        setForm(loaded);
        setSaved(result.bilan ? signatureOf(loaded) : null); // null: the year is not saved yet (new)
        setState({ loading: false, saving: false, error: '', notice: '' });
      })
      .catch((error) => { if (active) setState({ loading: false, saving: false, error: error.message, notice: '' }); });
    return () => { active = false; };
  }, [accessToken, annee]);
  useEffect(() => load(), [load]);

  const read = useMemo(() => (form ? readForm(form) : null), [form]);
  const modified = useMemo(() => (form ? saved === null || signatureOf(form) !== saved : false), [form, saved]);
  const bilan = useMemo(() => (read && !read.invalid.length ? computeBilan(body.donnees, read.inputs) : null), [read, body]);
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const tidy = (key) => () => { const value = parseAmount(form[key]); if (String(form[key]).trim() && !Number.isNaN(value)) setForm((current) => ({ ...current, [key]: formatAmount(value) })); };
  const setItem = (index, key, value) => setForm({ ...form, immobilisations: form.immobilisations.map((item, at) => (at === index ? { ...item, [key]: value } : item)) });
  const header = form ? { declarant: form.declarant.trim(), matricule_fiscal: form.matricule_fiscal.trim(), adresse: form.adresse.trim() } : {};
  const declarations = body?.donnees?.declarations;
  const amountInput = (key, label, placeholder) => <label key={key} className="acompte-field"><span>{label}</span><input value={form[key]} inputMode="decimal" placeholder={placeholder} onChange={set(key)} onBlur={tidy(key)} /></label>;

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveBilan(accessToken, { annee, ...header, report_reference: form.report_reference.trim(), ...read.inputs });
      setBody((current) => ({ ...current, bilan: { donnees: read.inputs } }));
      setSaved(signatureOf(form));
      setState({ loading: false, saving: false, error: '', notice: `Bilan ${annee} enregistré.` });
    } catch (error) {
      setState({ loading: false, saving: false, error: error.message, notice: '' });
    }
  }

  function preview() {
    try {
      setReport({ popup: openReportWindow(`Bilan ${annee}`), annee, header, bilan, previous: previousBilan, previousSaved, certificats: body.donnees.certificats, reference: form.report_reference.trim() });
    } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  return <div className="expert-modal-backdrop">
    <section className="unpaid-modal dmi-modal bil-modal" role="dialog" aria-modal="true" aria-labelledby="bil-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="bil-title">Bilan annuel</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content dmi-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-date"><span>Exercice (N)</span><input type="number" min="2000" max="2100" value={annee} onChange={(event) => setAnnee(Number(event.target.value))} autoFocus /></label>
          {annee >= 2000 && annee <= 2100 && <p className="jrn-hint bil-years">Exercice N : <b>{annee}</b> · comparé à N-1 : <b>{annee - 1}</b>{body && body.annee === annee ? (previousSaved ? ` (bilan ${annee - 1} enregistré)` : ` (bilan ${annee - 1} non enregistré : calculé à partir de l'application)`) : ''}</p>}
          {body?.bilan?.update_date && <p className="jrn-hint">Enregistré le {body.bilan.update_date.replace('T', ' à ')} par {body.bilan.update_user}.</p>}
          {form && !body?.bilan && <p className="jrn-hint">Pas encore enregistré pour {annee}{body?.bilan_precedent ? ` : immobilisations et report repris du bilan ${annee - 1}` : ''}.</p>}
        </div>
        {state.loading && <p className="jrn-hint">Chargement des frais généraux et des commissions de l&apos;année…</p>}
        {form && !state.loading && <>
          <fieldset className="dmi-group"><legend>Déclarant</legend>
            <label className="acompte-field"><span>Nom</span><input value={form.declarant} maxLength={100} onChange={set('declarant')} /></label>
            <label className="acompte-field"><span>Matricule fiscal</span><input value={form.matricule_fiscal} maxLength={50} onChange={set('matricule_fiscal')} /></label>
            <label className="acompte-field dmi-wide"><span>Adresse</span><input value={form.adresse} maxLength={200} onChange={set('adresse')} /></label>
          </fieldset>
          <div className="bil-tabs" role="tablist">{TABS.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>{label}</button>)}</div>

          {tab === 'exploitation' && <>
            <fieldset className="dmi-group"><legend>Déclarations fiscales de l&apos;année {declarations ? `(${declarations.mois} mois enregistrés dans la déclaration mensuelle)` : '(aucun mois enregistré dans la déclaration mensuelle : à saisir)'}</legend>
              {amountInput('salaire_imposable', 'Salaire imposable', declarations ? formatAmount(declarations.salaire_imposable) : '0,000')}
              {amountInput('rs_foprolos', 'Total RS + FOPROLOS', declarations ? formatAmount(round3(declarations.irpp + declarations.css + declarations.foprolos)) : '0,000')}
              {amountInput('foprolos', 'FOPROLOS', declarations ? formatAmount(declarations.foprolos) : '0,000')}
            </fieldset>
            <table className="dmi-edit bil-lines">
              <thead><tr><th>Désignation</th><th>{annee - 1} (N-1)</th><th>Calculé {annee}</th><th>Montant retenu {annee} (N)</th></tr></thead>
              <tbody>
                <tr><td><b>Revenus</b><small>Chiffre d&apos;affaires des certificats RS (commissions reçues ÷ 0,9)</small></td><td className="num">{previousBilan ? formatAmount(previousBilan.lines.revenus) : '—'}</td><td className="num">{bilan ? formatAmount(bilan.computed.revenus) : '—'}</td><td><input className="num" value={form.revenus} inputMode="decimal" aria-label="Revenus retenus" placeholder="calculé" onChange={set('revenus')} onBlur={tidy('revenus')} /></td></tr>
                <tr><td><b>Revenus de placement</b><small>Produits des placements : intérêts des dépôts et placements (montant brut)</small></td><td className="num">{previousBilan ? formatAmount(previousBilan.placements) : '—'}</td><td /><td><input className="num" value={form.revenus_placement} inputMode="decimal" aria-label="Revenus de placement" placeholder="0,000" onChange={set('revenus_placement')} onBlur={tidy('revenus_placement')} /></td></tr>
                {EXPLOITATION.map(([key, label, source]) => <tr key={key}><td><b>{label}</b><small>{source}</small></td><td className="num">{previousBilan ? formatAmount(previousBilan.lines[key]) : '—'}</td><td className="num">{bilan ? formatAmount(bilan.computed[key]) : '—'}</td><td><input className="num" value={form[key]} inputMode="decimal" aria-label={`${label} retenu`} placeholder="calculé" onChange={set(key)} onBlur={tidy(key)} /></td></tr>)}
                <tr><td><b>Autres gains ordinaires</b></td><td className="num">{previousBilan ? formatAmount(previousBilan.bilanInputs?.autres_gains || 0) : '—'}</td><td /><td><input className="num" value={form.autres_gains} inputMode="decimal" aria-label="Autres gains ordinaires" placeholder="0,000" onChange={set('autres_gains')} onBlur={tidy('autres_gains')} /></td></tr>
                <tr><td><b>Autres pertes ordinaires</b></td><td className="num">{previousBilan ? formatAmount(previousBilan.bilanInputs?.autres_pertes || 0) : '—'}</td><td /><td><input className="num" value={form.autres_pertes} inputMode="decimal" aria-label="Autres pertes ordinaires" placeholder="0,000" onChange={set('autres_pertes')} onBlur={tidy('autres_pertes')} /></td></tr>
                <tr><td><b>Éléments extraordinaires (gains / pertes)</b></td><td className="num">{previousBilan ? formatAmount(previousBilan.bilanInputs?.elements_extraordinaires || 0) : '—'}</td><td /><td><input className="num" value={form.elements_extraordinaires} inputMode="decimal" aria-label="Éléments extraordinaires" placeholder="0,000" onChange={set('elements_extraordinaires')} onBlur={tidy('elements_extraordinaires')} /></td></tr>
              </tbody>
            </table>
            <p className="jrn-hint">Un montant retenu laissé vide garde le calculé.{previousSaved ? '' : ` Colonne ${annee - 1} (N-1) : calculée à partir de l'application, sans amortissements ni montants saisis ; enregistrez le bilan ${annee - 1} pour la compléter.`}</p>
            {bilan && <ExploitationTable bilan={bilan} previous={previousBilan} previousSaved={previousSaved} annee={annee} />}
          </>}

          {tab === 'impot' && <>
            <fieldset className="dmi-group"><legend>Report de l&apos;exercice {annee - 1}</legend>
              {amountInput('report_anterieur', `Report exercice ${annee - 1}`, '0,000')}
              <label className="acompte-field dmi-wide"><span>Référence (N° et date)</span><input value={form.report_reference} maxLength={100} onChange={set('report_reference')} /></label>
            </fieldset>
            {bilan && <ImpotTable bilan={bilan} annee={annee} reference={form.report_reference.trim()} />}
          </>}

          {tab === 'certificats' && <CertificatsTable certificats={body.donnees.certificats} />}

          {tab === 'amortissements' && <>
            <table className="dmi-edit bil-immos">
              <thead><tr><th>Date</th><th>Acquisition</th><th>Val. acqui.</th><th>%</th><th>Amort. ant.</th><th>Amort. exercice</th><th aria-label="Retirer" /></tr></thead>
              <tbody>{form.immobilisations.map((item, index) => <tr key={index}>
                <td><input value={item.date} maxLength={20} aria-label={`Date ${index + 1}`} onChange={(event) => setItem(index, 'date', event.target.value)} /></td>
                <td><input value={item.designation} maxLength={100} aria-label={`Acquisition ${index + 1}`} onChange={(event) => setItem(index, 'designation', event.target.value)} /></td>
                <td><input className="num" value={item.valeur} inputMode="decimal" aria-label={`Valeur ${index + 1}`} onChange={(event) => setItem(index, 'valeur', event.target.value)} /></td>
                <td><input className="num bil-rate" value={item.taux} inputMode="decimal" aria-label={`Taux ${index + 1}`} onChange={(event) => setItem(index, 'taux', event.target.value)} /></td>
                <td><input className="num" value={item.amort_anterieur} inputMode="decimal" aria-label={`Amortissement antérieur ${index + 1}`} onChange={(event) => setItem(index, 'amort_anterieur', event.target.value)} /></td>
                <td><input className="num" value={item.amort_exercice} inputMode="decimal" aria-label={`Amortissement exercice ${index + 1}`} placeholder={bilan ? formatAmount(bilan.immobilisations[index]?.exercice) : ''} onChange={(event) => setItem(index, 'amort_exercice', event.target.value)} /></td>
                <td><button type="button" className="dmi-remove" aria-label={`Retirer l'immobilisation ${index + 1}`} onClick={() => setForm({ ...form, immobilisations: form.immobilisations.filter((_, at) => at !== index) })}>×</button></td>
              </tr>)}</tbody>
            </table>
            <div className="dmi-line-tools"><button type="button" className="expert-cancel" onClick={() => setForm({ ...form, immobilisations: [...form.immobilisations, { date: String(annee), designation: '', valeur: '', taux: '', amort_anterieur: '0,000', amort_exercice: '' }] })}>Ajouter une immobilisation</button></div>
            <p className="jrn-hint">Taux en % (20, 33,33). Amortissement de l&apos;exercice vide : valeur × taux, sans dépasser ce qui reste à amortir.</p>
            {bilan && <AmortissementsTable items={bilan.immobilisations} />}
          </>}

          {read.invalid.length > 0 && <div className="expert-error unpaid-error" role="alert">Valeur invalide : {read.invalid.join(', ')}.</div>}
          {bilan && <div className="bil-summary" aria-label="Résumé du bilan">
            {[['Revenus', bilan.lines.revenus], ['Charges', bilan.charges], ['Résultat avant impôt', bilan.avantImpot], ['Impôt', bilan.impot], ['Résultat net', bilan.net], [bilan.report >= 0 ? `Report ${annee}` : 'Impôt à payer', Math.abs(bilan.report)]].map(([label, value]) => <Fragment key={label}><span>{label}</span><b>{formatAmount(value)}</b></Fragment>)}
          </div>}
          {bilan && previousBilan && <div className="bil-summary bil-summary-previous" aria-label={`Résumé ${annee - 1} (N-1)`}>
            {[['Revenus', previousBilan.lines.revenus], ['Charges', previousBilan.charges], ['Résultat avant impôt', previousBilan.avantImpot], ['Impôt', previousBilan.impot], ['Résultat net', previousBilan.net]].map(([label, value]) => <Fragment key={label}><span>{label} {annee - 1}</span><b>{formatAmount(value)}</b></Fragment>)}
          </div>}
          <div className="dmi-actions">
            <button type="button" className="expert-cancel" onClick={preview} disabled={!bilan}>Aperçu</button>
            <button type="button" className="expert-submit" onClick={save} disabled={!bilan || !modified || state.saving} title={bilan && !modified ? 'Aucune modification à enregistrer' : undefined}>{state.saving ? 'Enregistrement…' : 'Enregistrer'}</button>
          </div>
        </>}
        {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
        {state.notice && <p className="dmi-notice" role="status">{state.notice}</p>}
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title={`Bilan ${report.annee}`} onClose={() => setReport(null)}>
      <BilanSheets annee={report.annee} header={report.header} bilan={report.bilan} previous={report.previous} previousSaved={report.previousSaved} certificats={report.certificats} reference={report.reference} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
