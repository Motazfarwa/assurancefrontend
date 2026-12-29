import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import {
  getCashAdjustment, getCashPeriods, getCashSheet, getCashValidation, getCompanyAccounts, getExpensesJournal, getReceiptsJournal, listJournalCompanies, saveCashAdjustment, unvalidateCashSheet, validateCashSheet,
} from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { pageDate } from './JournalPeriods';
import OrdreVirementDialog from '../OrdreVirement/OrdreVirementDialog';
import { rsApartOf } from '../OrdreVirement/virement';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../EtatImpayeModal/EtatImpayeModal.css';
import './JournalModal.css';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt = (value) => money.format(Number(value || 0));
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => new Date().toISOString().slice(0, 10);
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
// Retenue à la source on the agency's commission, given back to the company as a recette.
const RS_RATE = 0.1;

const compact = (value) => String(value).slice(0, 10).replaceAll('-', '');
const iso = (year, month, day) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const lastDay = (year, month) => new Date(year, month, 0).getDate(); // month: 1-12

// The journals and the feuille de caisse are made on the 15th and on the last day of the month (28, 29, 30 or 31):
// by default the next of them (the 15th until the 15th, then the end of the month).
export const journalDay = (now = new Date()) => {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  return iso(year, month, now.getDate() <= 15 ? 15 : lastDay(year, month));
};
// A journal day: the 15th, the 30th (also in a month of 31 days) or the last day of the month.
export const isJournalDay = (value) => {
  if (!value) return false;
  const [year, month, day] = String(value).slice(0, 10).split('-').map(Number);
  return day === 15 || day === 30 || day === lastDay(year, month);
};

// Lines of the feuille de caisse of a company over a period, from the client settlements (TRegCli): for each day what the
// clients paid and the commission of the quittances settled, every claim and rebate paid, and the RS on the net commission.
export function cashSheetLines(journals, expenses) {
  const jeqCommission = sum(journals, 'commission');
  const rebateCommission = sum(expenses.filter((row) => row.nature === 'R'), 'd_com');
  const commission = jeqCommission - rebateCommission;
  const lines = [
    ...journals.flatMap((day) => [
      { label: `Encaissements déclarés le ${formatDate(day.jour)} (${day.quittances} quittance${day.quittances > 1 ? 's' : ''})`, primes: Number(day.primes || 0), tq: Number(day.tq || 0), commission: Number(day.commission || 0), depenses: 0 },
      ...(Number(day.frais || 0) ? [{ label: `FSSR ${compact(day.jour)}`, primes: Number(day.frais), tq: 0, commission: 0, depenses: 0 }] : []),
    ]),
    ...expenses.map((row) => ({
      label: `${row.nature === 'R' ? 'Ristourne' : 'Sinistre'} N° ${row.numero || ''}`,
      primes: 0, tq: 0, commission: row.nature === 'R' ? -Number(row.d_com || 0) : 0, depenses: Number(row.montant || 0),
    })),
    { label: 'RS Commission', primes: Math.round(commission * RS_RATE * 1000) / 1000, tq: 0, commission: 0, depenses: 0 },
  ];
  const totals = { primes: sum(lines, 'primes'), tq: sum(lines, 'tq'), commission: sum(lines, 'commission'), depenses: sum(lines, 'depenses') };
  return { lines, totals, recettes: totals.primes + totals.tq, sorties: totals.commission + totals.depenses, summary: cashSummary(journals, expenses) };
}

const rs = (value) => Math.round(value * RS_RATE * 1000) / 1000;
// The "Détails" page of the feuille (the company's Excel sheet): encaissements against décaissements, the solde owed
// to the company, the net commission and the amount to declare (the net commission before its RS).
function cashSummary(journals, expenses) {
  const rebates = expenses.filter((row) => row.nature === 'R');
  const s = {
    primes: sum(journals, 'primes') + sum(journals, 'tq') + sum(journals, 'frais'),
    commissionBrute: sum(journals, 'commission'),
    commRistourne: sum(rebates, 'd_com'),
    sinistres: sum(expenses.filter((row) => row.nature !== 'R'), 'montant'),
    ristournes: sum(rebates, 'montant'),
    miseEnDemeure: 0,
  };
  s.rsCommissions = rs(s.commissionBrute);
  s.rsCommRistourne = rs(s.commRistourne);
  s.encaissements = s.primes + s.rsCommissions + s.commRistourne + s.miseEnDemeure;
  s.solde = s.encaissements - s.commissionBrute - s.sinistres - s.ristournes - s.rsCommRistourne;
  s.commissionNette = s.commissionBrute + s.rsCommRistourne - s.commRistourne - s.rsCommissions;
  s.aDeclarer = Math.round((s.commissionNette / (1 - RS_RATE)) * 1000) / 1000;
  return s;
}

const MOIS = ['JANVIER', 'FÉVRIER', 'MARS', 'AVRIL', 'MAI', 'JUIN', 'JUILLET', 'AOÛT', 'SEPTEMBRE', 'OCTOBRE', 'NOVEMBRE', 'DÉCEMBRE'];
// « Virement   15 / DÉCEMBRE / 2026 »: the day of the feuille, as the company's sheet
const virementLine = (jour) => {
  const [year, month, day] = String(jour || '').slice(0, 10).split('-');
  return year ? <p className="jrn-detail-virement"><b>Virement</b><span>{Number(day)}</span><span>/</span><span>{MOIS[Number(month) - 1]}</span><span>/</span><span>{year}</span></p> : null;
};

// adjusted: the solde / montant à déclarer / RS / commissions kept by the user and the remarque (the RS changes the
// total of the encaissements, the RS nette and the commission nette shown).
// The montant à verser to the company (its solde; for MAGHREBIA and BH less the RS, transferred apart) and the
// retenue à la source nette (RS / commissions − RS / comm / ristournes), each paid by virement on the day of the feuille.
export function CashDetails({ company, title, jour, summary: s, adjusted }) {
  const kept = (key, fallback) => { const value = adjusted?.[key] == null ? NaN : amountOf(adjusted[key]); return Number.isNaN(value) ? fallback : value; };
  const solde = kept('solde', s.solde);
  const aDeclarer = kept('a_declarer', s.aDeclarer);
  const rsCommissions = kept('rs', s.rsCommissions);
  const encaissements = round3(s.encaissements - s.rsCommissions + rsCommissions);
  const commissionNette = round3(s.commissionNette + s.rsCommissions - rsCommissions);
  const rsNette = round3(rsCommissions - s.rsCommRistourne);
  const aVerser = round3(solde - (rsApartOf(company.code_compagnie) ? rsNette : 0));
  const left = [['PRIMES ENCAISSÉES', s.primes], ['RS / COMMISSIONS', rsCommissions], ['COMM / RISTOURNE', s.commRistourne]];
  const right = [['COMMISSIONS', s.commissionBrute], ['SINISTRES', s.sinistres], ['RISTOURNES', s.ristournes], ['RS / COMM / RIST', s.rsCommRistourne]];
  const steps = (rows) => <table className="jrn-detail-steps"><tbody>{rows.map(([sign, label, value]) => <tr key={label}><td>{sign} {label}</td><td>:</td><td className="num">{fmt(value)}</td></tr>)}</tbody></table>;
  return <div className="jrn-details">
    <header className="jrn-details-head"><strong>AGENCE JEMMALI - CODE {company.code_agent}</strong><span>FEUILLE DE CAISSE {company.nom_compagnie}</span><span>{title}</span></header>
    <table className="jrn-sheet-table jrn-details-table">
      <thead><tr><th colSpan={2}>ENCAISSEMENTS</th><th colSpan={2}>DÉCAISSEMENTS</th></tr></thead>
      <tbody>{right.map(([label, value], index) => <tr key={label}>
        <td>{left[index]?.[0] || ''}</td><td className="num">{left[index] ? fmt(left[index][1]) : ''}</td><td>{label}</td><td className="num">{fmt(value)}</td>
      </tr>)}
        <tr><td /><td /><td><b>SOLDE {company.nom_compagnie}</b></td><td className="num"><b>{fmt(solde)}</b></td></tr>
      </tbody>
      <tfoot><tr><td>TOTAL</td><td className="num">{fmt(encaissements)}</td><td>TOTAL</td><td className="num">{fmt(encaissements)}</td></tr></tfoot>
    </table>
    {steps([['+', 'PRIMES ENCAISSÉES', s.primes], ['+', 'RS / COMMISSIONS', rsCommissions], ['+', 'COMM / RISTOURNES', s.commRistourne], ['+', 'COÛT DE MISE EN DEMEURE', s.miseEnDemeure],
      ['-', 'COMMISSION BRUTE', s.commissionBrute], ['-', 'SINISTRES', s.sinistres], ['-', 'RISTOURNES', s.ristournes], ['-', 'RS / COMM / RISTOURNES', s.rsCommRistourne]])}
    <p className="jrn-detail-result"><b>SOLDE {company.nom_compagnie}</b><b className="num">{fmt(solde)}</b></p>
    <p className="jrn-detail-result"><b>MONTANT À VERSER À {company.nom_compagnie}</b><b className="num">{fmt(aVerser)}</b></p>
    {virementLine(jour)}
    <h4>MONTANT DE LA RETENUE À LA SOURCE :</h4>
    {steps([['+', 'RS / COMMISSIONS', rsCommissions], ['-', 'RS / COMM / RISTOURNES', s.rsCommRistourne]])}
    <p className="jrn-detail-result"><b>RETENUE À LA SOURCE NETTE</b><b className="num">{fmt(rsNette)}</b></p>
    {virementLine(jour)}
    <h4>MONTANT DE LA COMMISSION NETTE :</h4>
    {steps([['+', 'COMMISSION BRUTE', s.commissionBrute], ['+', 'RS / COMM / RISTOURNES', s.rsCommRistourne], ['-', 'COMM / RISTOURNES', s.commRistourne], ['-', 'RS / COMMISSIONS', rsCommissions]])}
    <p className="jrn-detail-result"><b>COMMISSION NETTE</b><b className="num">{fmt(commissionNette)}</b></p>
    <p className="jrn-detail-result"><b>MONTANT À DÉCLARER</b><b className="num jrn-detail-box">{fmt(aDeclarer)}</b></p>
    {adjusted && <p className="jrn-detail-remark"><b>Remarque :</b> {adjusted.remarque}
      <small>Montants calculés : solde {fmt(adjusted.solde_calcule)} · à déclarer {fmt(adjusted.a_declarer_calcule)}{adjusted.rs_calcule != null ? ` · RS / commissions ${fmt(adjusted.rs_calcule)}` : ''}</small></p>}
  </div>;
}

const round3 = (value) => Math.round(Number(value) * 1000) / 1000;
// The solde, montant à déclarer and RS / commissions can be modified freely (no limit around the computed value), with a remarque.
// "12 327,165", "12327,165" or "12327.165" -> 12327.165 (NaN when not a number).
const amountOf = (text) => { const value = String(text ?? '').replace(/\s/g, ''); return value === '' ? NaN : Number(value.includes(',') ? value.replace(/\./g, '').replace(',', '.') : value); };

// The "Détails" of the feuille on an A4 page of its own tab: the solde and the montant à déclarer can be corrected by
// at most one dinar each way, with a remarque (kept for the company and the day).
function CashDetailsPage({ company, jour, title, summary, onClose }) {
  const { accessToken } = useAuth();
  const [adjusted, setAdjusted] = useState(null);
  const [form, setForm] = useState(null); // { solde, a_declarer, remarque } while modifying
  const [state, setState] = useState({ loading: Boolean(jour), saving: false, error: '' });
  const computed = { solde: round3(summary.solde), a_declarer: round3(summary.aDeclarer), rs: round3(summary.rsCommissions) };

  useEffect(() => {
    if (!jour) return undefined;
    let active = true;
    getCashAdjustment(accessToken, { compagnie: company.code_compagnie, jour })
      .then((body) => { if (active) { setAdjusted(body.ajustement); setState({ loading: false, saving: false, error: '' }); } })
      .catch((requestError) => { if (active) setState({ loading: false, saving: false, error: requestError.message }); });
    return () => { active = false; };
  }, [accessToken, company.code_compagnie, jour]);

  // An adjustment made on other figures (the day was comptabilisé again since) no longer applies.
  const current = adjusted && round3(adjusted.solde_calcule) === computed.solde && round3(adjusted.a_declarer_calcule) === computed.a_declarer
    && (adjusted.rs_calcule == null || round3(adjusted.rs_calcule) === computed.rs) ? adjusted : null;
  const KEYS = ['solde', 'a_declarer', 'rs'];
  const outside = (key) => form && Number.isNaN(amountOf(form[key]));
  const changed = form && KEYS.some((key) => round3(amountOf(form[key])) !== computed[key]);

  function edit() {
    setState((previous) => ({ ...previous, error: '' }));
    const start = (key) => String(current?.[key] != null ? round3(current[key]) : computed[key]);
    setForm({ solde: start('solde'), a_declarer: start('a_declarer'), rs: start('rs'), remarque: current?.remarque || '' });
  }

  async function save() {
    if (KEYS.some(outside)) { setState((previous) => ({ ...previous, error: 'Saisissez un montant valide (ex : 12327,165).' })); return; }
    if (changed && !form.remarque.trim()) { setState((previous) => ({ ...previous, error: 'Indiquez une remarque pour expliquer la modification.' })); return; }
    setState((previous) => ({ ...previous, saving: true, error: '' }));
    try {
      const body = await saveCashAdjustment(accessToken, {
        compagnie: company.code_compagnie, jour, solde_calcule: computed.solde, solde: round3(amountOf(form.solde)),
        a_declarer_calcule: computed.a_declarer, a_declarer: round3(amountOf(form.a_declarer)),
        rs_calcule: computed.rs, rs: round3(amountOf(form.rs)), remarque: form.remarque.trim() || null,
      });
      setAdjusted(body.ajustement);
      setForm(null);
      setState({ loading: false, saving: false, error: '' });
    } catch (saveError) {
      setState((previous) => ({ ...previous, saving: false, error: saveError.message }));
    }
  }

  const field = (key, label) => <label className="acompte-field"><span>{label} <small>(calculé : {fmt(computed[key])})</small></span>
    <input inputMode="decimal" value={form[key]} className={outside(key) ? 'is-invalid' : undefined}
      onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>;

  return <div className="jrn-page">
    <div className="jrn-a4-tools">
      {jour && !form && <button type="button" className="expert-cancel" onClick={edit} disabled={state.loading}>Modifier</button>}
      <button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()} disabled={Boolean(form)}>Imprimer</button>
      <button type="button" className="expert-cancel" onClick={onClose}>Fermer</button>
    </div>
    {form && <div className="jrn-a4-edit">
      {field('solde', `Solde ${company.nom_compagnie}`)}
      {field('a_declarer', 'Montant à déclarer')}
      {field('rs', 'RS / Commissions')}
      <label className="acompte-field jrn-a4-remark"><span>Remarque {changed ? '(obligatoire)' : ''}</span><input value={form.remarque} maxLength={200} onChange={(event) => setForm({ ...form, remarque: event.target.value })} placeholder="Ex : arrondi au dinar" /></label>
      <div className="jrn-a4-edit-actions"><button type="button" className="expert-cancel" onClick={() => setForm(null)} disabled={state.saving}>Annuler</button><button type="button" className="expert-submit" onClick={save} disabled={state.saving}>{state.saving ? 'Enregistrement…' : 'Enregistrer'}</button></div>
    </div>}
    {state.error && <p className="expert-error jrn-a4-error" role="alert">{state.error}</p>}
    {adjusted && !current && !form && <p className="jrn-a4-note">Une modification avait été enregistrée sur d’autres montants calculés : elle n’est plus appliquée.</p>}
    <article className="jrn-sheet jrn-a4">
      <CashDetails company={company} title={title} jour={jour} summary={summary} adjusted={form ? { ...form, solde_calcule: computed.solde, a_declarer_calcule: computed.a_declarer, rs_calcule: computed.rs } : current} />
    </article>
  </div>;
}

const periodTitle = (debut, fin) => {
  if (!debut && !fin) return 'FEUILLE DE CAISSE (TOUTES DATES)';
  if (debut === fin) return `FEUILLE DE CAISSE LE ${formatDate(debut)}`;
  return `FEUILLE DE CAISSE DU ${formatDate(debut)} AU ${formatDate(fin)}`;
};

// "Valider" the feuille de caisse of a company on a day, after a confirmation: the encaissements and the dépenses still to
// declare (or those chosen in a journal: selection { quittances } / { depenses }) are declared on that day. Once validated,
// who validated it and when.
// onState(validation): the validation of the feuille as it is read or made (null: not validated).
export function CashValidation({ company, jour, selection, summary, onValidated, onState }) {
  const { accessToken, user } = useAuth();
  const [validation, setValidation] = useState(undefined); // undefined: loading, null: not validated
  const [asking, setAsking] = useState(false);
  const [undoing, setUndoing] = useState(false); // the administrator's « Annuler la validation » confirmation
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accounts, setAccounts] = useState(undefined); // the company's bank accounts (undefined: loading)
  // the account, the N° of the cheques (several), and « Virement »: paid (also) by an ordre de virement
  const [payment, setPayment] = useState({ code_banque: '', cheques: [''], virement: false });
  const cheques = payment.cheques.map((value) => value.trim()).filter(Boolean);
  const setCheque = (index, value) => setPayment((current) => ({ ...current, cheques: current.cheques.map((item, at) => (at === index ? value : item)) }));

  useEffect(() => {
    if (!asking) return undefined;
    let active = true;
    setAccounts(undefined);
    getCompanyAccounts(accessToken, company.code_compagnie)
      .then((body) => {
        if (!active) return;
        const items = body.items || [];
        setAccounts(items);
        setPayment((current) => ({ ...current, code_banque: items.some((item) => item.code_banque === current.code_banque) ? current.code_banque : items[0]?.code_banque || '' }));
      })
      .catch((requestError) => { if (active) { setAccounts([]); setError(requestError.message); } });
    return () => { active = false; };
  }, [accessToken, asking, company.code_compagnie]);

  useEffect(() => {
    let active = true;
    setValidation(undefined); setError('');
    getCashValidation(accessToken, { compagnie: company.code_compagnie, jour })
      .then((body) => { if (active) { setValidation(body.validation); onState?.(body.validation); } })
      .catch((requestError) => { if (active) { setValidation(null); setError(requestError.message); } });
    return () => { active = false; };
  }, [accessToken, company.code_compagnie, jour, onState]); // onState: a state setter (stable)

  async function validate() {
    setBusy(true); setError('');
    try {
      const body = await validateCashSheet(accessToken, { compagnie: company.code_compagnie, jour, ...(selection || {}), code_banque: payment.code_banque, num_cheques: cheques, virement: payment.virement });
      setValidation(body.validation);
      onState?.(body.validation);
      setAsking(false);
      onValidated?.(body.validation);
    } catch (requestError) {
      setAsking(false);
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  // The administrator takes the validation back: the feuille is « Non validée » again and can be validated again.
  async function unvalidate() {
    setBusy(true); setError('');
    try {
      await unvalidateCashSheet(accessToken, { compagnie: company.code_compagnie, jour });
      setValidation(null);
      onState?.(null);
      setUndoing(false);
      onValidated?.(null);
    } catch (requestError) {
      setUndoing(false);
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  if (validation) {
    return <><span className="jrn-cash-validated" role="status">✓ Feuille validée le {formatDate(validation.date_saisie)}{validation.utilisateur ? ` par ${validation.utilisateur}` : ''}
      {(validation.num_cheque || validation.virement) && <small>{validation.num_cheque ? `Chèque${validation.num_cheque.includes(',') ? 's' : ''} N° ${validation.num_cheque}` : ''}{validation.num_cheque && validation.virement ? ' · ' : ''}{validation.virement ? 'Virement' : ''} · compte {validation.code_banque}</small>}
      <small>{validation.quittances} encaissement{validation.quittances > 1 ? 's' : ''} ({fmt(validation.encaissements)}) · {validation.depenses} dépense{validation.depenses > 1 ? 's' : ''} ({fmt(validation.montant_depenses)})</small></span>
      {user?.isAdmin && <button type="button" className="expert-cancel jrn-cash-unvalidate" onClick={() => setUndoing(true)} disabled={busy}>Annuler la validation</button>}
      {error && <span className="jrn-cash-error" role="alert">{error}</span>}
      {undoing && <div className="jrn-confirm-backdrop" role="presentation">
        <section className="jrn-confirm" role="alertdialog" aria-modal="true" aria-labelledby="jrn-cash-undo-title" aria-describedby="jrn-cash-undo-text">
          <h3 id="jrn-cash-undo-title">Annuler la validation ?</h3>
          <p id="jrn-cash-undo-text">La feuille de caisse de <strong>{company.nom_compagnie}</strong> du <strong>{formatDate(jour)}</strong> redeviendra « Non validée » et pourra être validée à nouveau (compte, chèques, virement).
            {' Les encaissements et dépenses déclarés restent déclarés (leurs coches dans les journaux).'}</p>
          <footer>
            <button type="button" className="jrn-confirm-cancel" onClick={() => setUndoing(false)} disabled={busy}>Non</button>
            <button type="button" className="jrn-confirm-ok" onClick={unvalidate} disabled={busy}>{busy ? 'Annulation…' : 'Oui, annuler la validation'}</button>
          </footer>
        </section>
      </div>}
    </>;
  }
  const chosen = selection?.quittances || selection?.depenses;
  return <>
    <button type="button" className="jrn-validate jrn-cash-validate" onClick={() => setAsking(true)} disabled={validation === undefined || busy}>Valider</button>
    {error && <span className="jrn-cash-error" role="alert">{error}</span>}
    {asking && <div className="jrn-confirm-backdrop" role="presentation">
      <section className="jrn-confirm" role="alertdialog" aria-modal="true" aria-labelledby="jrn-cash-confirm-title" aria-describedby="jrn-cash-confirm-text">
        <h3 id="jrn-cash-confirm-title">Valider la feuille de caisse ?</h3>
        <p id="jrn-cash-confirm-text">Êtes-vous sûr de vouloir valider la feuille de caisse de <strong>{company.nom_compagnie}</strong> du <strong>{formatDate(jour)}</strong> ?
          {/* the encaissements are the quittances cochées in the journal d'encaissement (its « Montant à déclarer ») */}
          {' Ses encaissements sont les quittances cochées dans le journal d’encaissement (son montant à déclarer).'}
          {selection?.depenses ? ` Les ${chosen.length} dépense${chosen.length > 1 ? 's' : ''} cochée${chosen.length > 1 ? 's' : ''} dans le journal de dépense seront déclarées à cette date.`
            : ' Les dépenses encore à déclarer seront déclarées à cette date.'} La feuille ne pourra être validée qu’une fois (l’administrateur peut annuler la validation).</p>
        {summary && <dl>
          <div><dt>Encaissements de la feuille</dt><dd>{fmt(summary.encaissements)} TND</dd></div>
          <div><dt>Dépenses de la feuille</dt><dd>{fmt(summary.montant_depenses)} TND</dd></div>
        </dl>}
        <div className="jrn-cash-payment">
          <label><span>Compte bancaire de {company.nom_compagnie}</span>
            <select value={payment.code_banque} onChange={(event) => setPayment({ ...payment, code_banque: event.target.value })} disabled={!accounts?.length || busy}>
              {accounts === undefined ? <option value="">Chargement des comptes…</option> : !accounts.length ? <option value="">Aucun compte pour cette compagnie</option>
                : accounts.map((item) => <option key={item.code_banque} value={item.code_banque}>{item.code_banque} — {item.nom_banque}{item.num_compte ? ` · ${item.num_compte}` : ''}</option>)}
            </select>
          </label>
          <div className="jrn-cash-cheques" role="group" aria-label="N° des chèques"><span>N° du chèque{payment.cheques.length > 1 ? 's' : ''}</span>
            {payment.cheques.map((value, index) => <div key={index} className="jrn-cash-cheque">
              <input value={value} maxLength={30} onChange={(event) => setCheque(index, event.target.value)} disabled={busy} aria-label={`N° du chèque ${index + 1}`} />
              {payment.cheques.length > 1 && <button type="button" onClick={() => setPayment((current) => ({ ...current, cheques: current.cheques.filter((_, at) => at !== index) }))} disabled={busy} aria-label={`Retirer le chèque ${index + 1}`}>×</button>}
            </div>)}
            {payment.cheques.length < 10 && <button type="button" className="jrn-cash-add" onClick={() => setPayment((current) => ({ ...current, cheques: [...current.cheques, ''] }))} disabled={busy}>+ Ajouter un chèque</button>}
          </div>
          {/* paid (also) by an ordre de virement: its « Ordre virement » is then offered beside « Détails » */}
          <label className="jrn-cash-virement"><input type="checkbox" checked={payment.virement} onChange={(event) => setPayment({ ...payment, virement: event.target.checked })} disabled={busy} /> Virement</label>
          {accounts && !accounts.length && <p className="jrn-cash-warn">Aucun compte bancaire n’est rattaché à {company.nom_compagnie} : ajoutez-le dans « Gestion des banques » (module 740).</p>}
        </div>
        {!isJournalDay(jour) && <p className="jrn-cash-warn">Attention : le {formatDate(jour)} n’est ni le 15, ni le 30, ni le dernier jour du mois.</p>}
        <footer>
          <button type="button" className="jrn-confirm-cancel" onClick={() => setAsking(false)} disabled={busy}>Annuler</button>
          <button type="button" className="jrn-confirm-ok" onClick={validate} disabled={busy || !payment.code_banque || (!cheques.length && !payment.virement)}>{busy ? 'Validation…' : 'Oui, valider'}</button>
        </footer>
      </section>
    </div>}
  </>;
}

// The printable feuille de caisse of a company: one day (date), a period (debut, fin) or, without dates, every day.
// On one day it can be validated (selection: the lines chosen in the journal it is opened from).
// The feuille of one day can be validated ("Valider" in its toolbar, after a confirmation), as in the legacy software.
export function CashSheet({ company, date, debut = date, fin = date, selection, onValidated, onClose, canValidate = true }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', sheet: null, summary: null });
  const [version, setVersion] = useState(0); // read again once validated
  const [details, setDetails] = useState(null); // { popup } of the "Détails" tab
  const [detailsError, setDetailsError] = useState('');
  const [validation, setValidation] = useState(null); // the validation of the day, when validated
  const [transfer, setTransfer] = useState(false); // « Ordre virement » of a feuille validated with « Virement »
  // Adjustments are kept per day: only a feuille of one day can be modified.
  const jour = debut && debut === fin ? debut : '';
  const title = periodTitle(debut, fin).replace('FEUILLE DE CAISSE ', '');

  function openDetails() {
    setDetailsError('');
    try { setDetails({ popup: openReportWindow(`Détails feuille de caisse ${company.nom_compagnie}`) }); } catch (openError) { setDetailsError(openError.message); }
  }

  useEffect(() => {
    let active = true;
    setState({ loading: true, error: '', sheet: null });
    getCashSheet(accessToken, { compagnie: company.code_compagnie, debut: debut || '', fin: fin || '' })
      .then((body) => {
        if (!active) return;
        const journals = body.journaux || [];
        const expenses = body.depenses || [];
        // what the validation declares on the day (shown in its confirmation): the whole feuille of the day
        const summary = { quittances: journals.reduce((total, row) => total + Number(row.quittances || 0), 0), encaissements: sum(journals, 'primes'),
          depenses: expenses.length, montant_depenses: sum(expenses, 'montant') };
        setState({ loading: false, error: '', sheet: cashSheetLines(journals, expenses), summary });
      })
      .catch((requestError) => { if (active) setState({ loading: false, error: requestError.message, sheet: null, summary: null }); });
    return () => { active = false; };
  }, [accessToken, company.code_compagnie, debut, fin, version]);

  const { sheet } = state;
  return <div className="jrn-sheet-backdrop">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools">
        {jour && canValidate && <CashValidation company={company} jour={jour} selection={selection} summary={state.summary} onState={setValidation} onValidated={(made) => { setVersion((value) => value + 1); onValidated?.(made); }} />}
        <button type="button" className="expert-cancel" onClick={openDetails} disabled={!sheet}>Détails</button>
        {jour && validation?.virement && <button type="button" className="expert-cancel" onClick={() => setTransfer(true)}>Ordre virement</button>}
        <button type="button" className="expert-submit" onClick={() => window.print()} disabled={!sheet}>Imprimer</button>
        <button type="button" className="expert-cancel" onClick={onClose}>Fermer</button>
      </div>
      {detailsError && <p className="expert-error" role="alert">{detailsError}</p>}
      {transfer && <OrdreVirementDialog initialCompagnie={company.code_compagnie} initialJour={jour} onClose={() => setTransfer(false)} />}
      {details && sheet && <NewWindow popup={details.popup} title={`Détails feuille de caisse ${company.nom_compagnie} ${title}`} onClose={() => setDetails(null)}>
        <CashDetailsPage company={company} jour={jour} title={title} summary={sheet.summary} onClose={() => setDetails(null)} />
      </NewWindow>}
      <article className="jrn-sheet">
        <header className="jrn-sheet-head">
          <div className="jrn-cash-company"><strong>{company.nom_compagnie}</strong><strong>{periodTitle(debut, fin)}</strong></div>
          <div className="jrn-sheet-title"><h1>AGENCE : {company.code_agent}</h1><p>Encaissements et dépenses déclarés au journal</p></div>
          <div className="jrn-agency jrn-printed"><span>Date impression : {formatDate(today())}</span></div>
        </header>
        {state.loading ? <p className="jrn-sheet-state">Chargement…</p> : state.error ? <p className="jrn-sheet-state" role="alert">{state.error}</p> : <table className="jrn-sheet-table jrn-cash-table">
          <thead>
            <tr><th rowSpan={2}>LIBELLÉ ET RÉFÉRENCES</th><th colSpan={2}>RECETTES</th><th colSpan={2}>DÉPENSES</th></tr>
            <tr><th>Primes et autres recettes</th><th>T.Q.</th><th>Commission</th><th>Sinistres et autres dépenses</th></tr>
          </thead>
          <tbody>{sheet.lines.map((line, index) => <tr key={`${index}-${line.label}`}>
            <td>{line.label}</td><td className="num">{fmt(line.primes)}</td><td className="num">{fmt(line.tq)}</td><td className="num">{fmt(line.commission)}</td><td className="num">{fmt(line.depenses)}</td>
          </tr>)}</tbody>
          <tfoot>
            <tr><td>Total</td><td className="num">{fmt(sheet.totals.primes)}</td><td className="num">{fmt(sheet.totals.tq)}</td><td className="num">{fmt(sheet.totals.commission)}</td><td className="num">{fmt(sheet.totals.depenses)}</td></tr>
            <tr className="jrn-cumul"><td>Cumul des totaux</td><td className="num" colSpan={2}>{fmt(sheet.recettes)}</td><td className="num" colSpan={2}>{fmt(sheet.sorties)}</td></tr>
            {/* the solde of the feuille: cumul of the recettes less cumul of the dépenses */}
            <tr className="jrn-cumul jrn-solde"><td>Solde</td><td className="num" colSpan={4}>{fmt(round3(sheet.recettes - sheet.sorties))}</td></tr>
          </tfoot>
        </table>}
      </article>
    </div>
  </div>;
}

// "Lister": the lines of the feuille of the company on the day, those still to declare and those declared in its period.
function CashLines({ lines }) {
  const pendingReceipts = lines.receipts.filter((row) => !row.comptabilise);
  const declarable = pendingReceipts.filter((row) => row.paye || row.a_s === 'A');
  const pendingExpenses = lines.expenses.filter((row) => !row.comptabilise);
  const state = (row) => (row.comptabilise ? `Déclarée le ${formatDate(row.date_comptabilise)}` : row.paye || row.a_s === 'A' ? 'À déclarer' : 'Reste dû (non déclaré)');
  return <div className="jrn-cash-lines">
    <h4>Encaissements <small>{declarable.length} à déclarer · {fmt(sum(declarable, 'montant'))} TND</small></h4>
    {lines.receipts.length === 0 ? <p className="jrn-hint">Aucun encaissement.</p> : <div className="unpaid-table-scroll cqi-scroll"><table className="unpaid-table jrn-table">
      <thead><tr><th>N° quittance</th><th>Échéance</th><th>N° contrat</th><th>Assuré</th><th>A/S</th><th className="cqi-number">Montant</th><th className="cqi-number">Réglé</th><th>Dernier règlement</th><th>État</th></tr></thead>
      <tbody>{lines.receipts.map((row) => <tr key={row.num_quittance} className={`${row.comptabilise ? 'is-done' : ''}${isJournalDay(row.comptabilise ? row.date_comptabilise : lines.jour) ? '' : ' is-offday'}`}>
        <td><strong>{row.num_quittance}</strong></td><td>{formatDate(row.echeance)}</td><td>{row.num_police}</td><td>{row.assure}</td><td>{row.a_s}</td>
        <td className="cqi-number">{fmt(row.montant)}</td><td className="cqi-number">{fmt(row.regle)}</td><td>{formatDate(row.date_reglement)}</td><td>{state(row)}</td>
      </tr>)}</tbody>
    </table></div>}
    <h4>Dépenses (sinistres et ristournes) <small>{pendingExpenses.length} à comptabiliser · {fmt(sum(pendingExpenses, 'montant'))} TND</small></h4>
    {lines.expenses.length === 0 ? <p className="jrn-hint">Aucune dépense.</p> : <div className="unpaid-table-scroll cqi-scroll"><table className="unpaid-table jrn-table">
      <thead><tr><th>N° sinistre / ristourne</th><th>Type</th><th>Date</th><th>N° contrat</th><th>Assuré</th><th className="cqi-number">Montant</th><th>Chèque</th><th>État</th></tr></thead>
      <tbody>{lines.expenses.map((row) => <tr key={row.num_dep} className={row.comptabilise ? 'is-done' : ''}>
        <td><strong>{row.numero}</strong></td><td>{row.nature === 'R' ? 'Ristourne' : 'Sinistre'}</td><td>{formatDate(row.date_dep)}</td><td>{row.num_police}</td><td>{row.assure}</td>
        <td className="cqi-number">{fmt(row.montant)}</td><td>{row.num_cheq}</td><td>{row.comptabilise ? `Comptabilisée le ${formatDate(row.date_comptabilise)}` : 'À comptabiliser'}</td>
      </tr>)}</tbody>
    </table></div>}
  </div>;
}

const PAGE = 12; // feuilles per page (6 months)
const shortDate = (value) => formatDate(value).slice(0, 5);
const stamp = (value) => (value ? `${formatDate(value)} à ${String(value).slice(11, 16)}` : '');

// "Lister": one line per feuille de caisse of the company, as the journals' "Lister": the half months (the 15th, the last
// day of the month) from the one of the date back, 6 months per page, and the other days lines were declared on.
// "Détails" shows the lines of that feuille.
function CashPeriods({ accessToken, company, date, reloadKey, onOpen }) {
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, error: '', items: [] });
  useEffect(() => { setPage(1); }, [date, company.code_compagnie, reloadKey]);
  useEffect(() => {
    let active = true;
    setState((current) => ({ ...current, loading: true, error: '' }));
    getCashPeriods(accessToken, { compagnie: company.code_compagnie, date: pageDate(date, page), nombre: PAGE })
      .then((body) => { if (active) setState({ loading: false, error: '', items: body.items || [] }); })
      .catch((requestError) => { if (active) setState({ loading: false, error: requestError.message, items: [] }); });
    return () => { active = false; };
  }, [accessToken, company.code_compagnie, date, page, reloadKey]);

  return <section className="unpaid-results jrn-periods" aria-label="Feuilles de caisse par quinzaine">
    <div className="unpaid-results-heading">
      <div><span>UNE FEUILLE PAR QUINZAINE (LE 15 ET LE DERNIER JOUR DU MOIS) ET PAR AUTRE DATE DE DÉCLARATION · {company.nom_compagnie}</span>
        <h3>{state.loading && !state.items.length ? 'Chargement…' : `${state.items.length} feuille${state.items.length > 1 ? 's' : ''} de caisse`}</h3></div>
    </div>
    {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
    <div className="unpaid-table-scroll cqi-scroll jrn-scroll"><table className="unpaid-table jrn-table jrn-period-table">
      <thead><tr><th>Feuille de caisse</th><th className="cqi-number">Encaissements</th><th className="cqi-number">Total encaissements</th><th className="cqi-number">Dépenses</th><th className="cqi-number">Total dépenses</th><th>État</th><th /></tr></thead>
      <tbody>{state.items.map((item) => <tr key={item.jour} className={item.validation ? '' : 'is-open'}>
        <td><button type="button" className="jrn-period-name" onClick={() => onOpen(item.jour)}>Feuille de caisse du {formatDate(item.jour)}</button><small>{item.quinzaine === false ? `déclaré le ${shortDate(item.jour)}` : `du ${shortDate(item.debut)} au ${shortDate(item.jour)}`}</small></td>
        <td className="cqi-number">{item.encaissements}</td>
        <td className="cqi-number"><b>{fmt(item.montant_encaissements)}</b></td>
        <td className="cqi-number">{item.depenses}</td>
        <td className="cqi-number"><b>{fmt(item.montant_depenses)}</b></td>
        <td>{item.validation ? <span className="jrn-period-state is-done" title={`Validée le ${stamp(item.validation.date_saisie)}${item.validation.utilisateur ? ` par ${item.validation.utilisateur}` : ''}`}>Validée</span>
          : <span className="jrn-period-state">Non validée</span>}</td>
        <td className="jrn-period-actions"><button type="button" className="expert-cancel" onClick={() => onOpen(item.jour)}>Détails</button></td>
      </tr>)}</tbody>
    </table></div>
    <nav className="jrn-period-more jrn-pagination" aria-label="Pages des feuilles de caisse">
      <button type="button" className="expert-cancel" onClick={() => setPage((value) => value - 1)} disabled={state.loading || page <= 1} aria-label="Page précédente">‹ Précédent</button>
      {Array.from({ length: page + (state.items.length ? 1 : 0) }, (_, index) => index + 1).slice(Math.max(0, page - 4)).map((number) => (
        <button type="button" key={number} className={`expert-cancel${number === page ? ' is-current' : ''}`} onClick={() => setPage(number)} disabled={state.loading} aria-current={number === page ? 'page' : undefined}>{number}</button>
      ))}
      <button type="button" className="expert-cancel" onClick={() => setPage((value) => value + 1)} disabled={state.loading || !state.items.length} aria-label="Page suivante">Suivant ›</button>
    </nav>
  </section>;
}

// Module "Feuille de caisse": the company and one day (the 15th or the end of the month by default); "Lister" opens the
// list of the company's feuilles (several months), whose "Détails" shows the lines of one; "Aperçu" the printable
// feuille (with "Valider" in its toolbar, after a confirmation).
export default function FeuilleCaisseModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [companies, setCompanies] = useState([]);
  const [compagnie, setCompagnie] = useState('');
  const [jour, setJour] = useState(() => journalDay());
  const currentJour = jour;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [lines, setLines] = useState(null); // { compagnie, jour, receipts, expenses } once listed
  const [listing, setListing] = useState(false);
  const [periods, setPeriods] = useState(null); // the "Lister" window: { key }
  const [wanted, setWanted] = useState(null); // the feuille whose "Détails" was asked: its lines are listed

  useEffect(() => { setLines(null); }, [compagnie, jour]);

  const list = useCallback(async (day) => {
    const jour = typeof day === 'string' ? day : currentJour;
    setListing(true); setError('');
    try {
      const params = { compagnie, date: jour, comptabilises: true };
      const [receipts, expenses] = await Promise.all([
        getReceiptsJournal(accessToken, { ...params, regles: true, periode: true }),
        getExpensesJournal(accessToken, params),
      ]);
      setLines({ compagnie, jour, receipts: receipts.items || [], expenses: expenses.items || [] });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setListing(false);
    }
  }, [accessToken, compagnie, currentJour]);
  // "Détails" of a feuille of the list: its date becomes the one of the module and its lines are shown
  const openSheet = (day) => { setPeriods(null); setJour(day); setWanted(day); };
  useEffect(() => { if (wanted && wanted === jour) { setWanted(null); list(wanted); } }, [wanted, jour, list]);

  useEffect(() => {
    let active = true;
    listJournalCompanies(accessToken).then((rows) => { if (active) setCompanies(rows || []); }).catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [accessToken]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') { if (open) setOpen(false); else if (periods) setPeriods(null); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, periods, onClose]);

  const company = companies.find((item) => String(item.code_compagnie) === String(compagnie));
  return <div className="expert-modal-backdrop">
    <section className={`unpaid-modal ${lines ? 'jrn-modal' : 'jrn-small'}`} role="dialog" aria-modal="true" aria-labelledby="fc-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="fc-title">Feuille de caisse</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-company"><span>Compagnie</span>
            <select value={compagnie} onChange={(event) => setCompagnie(event.target.value)} autoFocus>
              <option value="">Choisir la compagnie…</option>
              {companies.map((item) => <option key={item.code_compagnie} value={item.code_compagnie}>{item.nom_compagnie}</option>)}
            </select>
          </label>
          <label className="acompte-field jrn-date"><span>Date</span><input type="date" value={jour} onChange={(event) => setJour(event.target.value)} /></label>
          <button type="button" className="expert-cancel jrn-open" onClick={() => setPeriods({ key: Date.now() })} disabled={!company || !jour || listing}>{listing ? 'Chargement…' : 'Lister'}</button>
          <button type="button" className="expert-submit jrn-open" onClick={() => setOpen(true)} disabled={!company || !jour}>Aperçu</button>
        </div>
        {error && <div className="expert-error unpaid-error" role="alert">{error}</div>}
        {jour && !isJournalDay(jour) && <p className="jrn-cash-warn">Le {formatDate(jour)} n’est ni le 15, ni le 30, ni le dernier jour du mois.</p>}
        {lines && <CashLines lines={lines} />}
        <p className="jrn-hint">La feuille reprend ce qui est déclaré à cette date dans le journal d’encaissement (montants réglés par les clients, commission des quittances soldées) et dans le journal de dépense (sinistres et ristournes), quel que soit le jour du paiement. « Lister » affiche les feuilles de caisse de la compagnie sur plusieurs mois ; « Détails » d’une feuille en montre les lignes. Dans l’aperçu, « Détails » ouvre la page A4, où le solde et le montant à déclarer peuvent être arrondis de 1 DT au plus.</p>
      </div>
    </section>
    {periods && company && <div className="jrn-periods-backdrop" role="presentation">
      <section className="jrn-periods-window" role="dialog" aria-modal="true" aria-label="Feuilles de caisse par quinzaine">
        <header><h3>Feuille de caisse · {company.nom_compagnie} · feuilles par quinzaine</h3><button type="button" className="expert-close" onClick={() => setPeriods(null)} aria-label="Fermer les feuilles">×</button></header>
        <CashPeriods accessToken={accessToken} company={company} date={jour} reloadKey={periods.key} onOpen={openSheet} />
      </section>
    </div>}
    {open && company && <CashSheet company={company} date={jour} onValidated={() => { if (lines) list(); }} onClose={() => setOpen(false)} />}
  </div>;
}
