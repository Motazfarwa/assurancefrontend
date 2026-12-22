import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getAccountsVerification, saveAccountsVerification } from '../../services/journalApi';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { formatAmount, parseAmount } from '../DeclarationImpotModal/DeclarationImpotModal';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../JournalModal/JournalModal.css';
import '../DeclarationImpotModal/DeclarationImpotModal.css';
import './VerificationComptesModal.css';

const round3 = (value) => Math.round(value * 1000) / 1000;
const iso = (day) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
const dateText = (value) => (value ? value.split('-').reverse().join('/') : '');
const ETATS = { non_comptabilise: 'Pas encore sur une feuille de caisse', fc_non_remise: 'Sur la FC du {jour}, non remise' };
const etatText = (item) => ETATS[item.etat].replace('{jour}', dateText(item.jour_fc));

// The écart of an account (relevé − attendu; negative: money missing) from the balance typed, null when none is typed.
export function ecartOf(attendu, releve) {
  return releve == null ? null : round3(releve - attendu);
}

// The balances typed read back: { code_banque: number | null } and the accounts whose value is not a number.
export function readReleves(texts) {
  const releves = {};
  const invalid = [];
  Object.entries(texts).forEach(([code, value]) => {
    if (!String(value).trim()) { releves[code] = null; return; }
    const parsed = parseAmount(value);
    if (Number.isNaN(parsed)) invalid.push(code); else releves[code] = parsed;
  });
  return { releves, invalid };
}

// Totals of a company (or all of them) with the balances typed: the écart only when every account has its balance.
export function totalsOf(accounts, releves) {
  const attendu = round3(accounts.reduce((total, account) => total + account.solde_attendu, 0));
  const typed = accounts.map((account) => releves[account.code_banque]);
  const releve = typed.length && typed.every((value) => value != null) ? round3(typed.reduce((total, value) => total + value, 0)) : null;
  return {
    primes: round3(accounts.reduce((total, account) => total + account.primes_non_remises, 0)),
    sinistres: round3(accounts.reduce((total, account) => total + account.sinistres_non_passes, 0)),
    attendu, releve, ecart: ecartOf(attendu, releve),
  };
}

const ecartClass = (value) => (value == null ? '' : Math.abs(value) < 0.0005 ? 'is-ok' : value < 0 ? 'is-missing' : 'is-over');
const ecartLabel = (value) => (value == null ? '—' : Math.abs(value) < 0.0005 ? '0,000' : `${value > 0 ? '+' : ''}${formatAmount(value)}`);

function Details({ account }) {
  return <div className="vcc-details">
    <h4>Primes encaissées non remises ({account.primes.length})</h4>
    <table className="dmi-edit">
      <thead><tr><th>Date</th><th>Client</th><th>N° quittance</th><th>État</th><th className="num">Montant</th></tr></thead>
      <tbody>{account.primes.map((item, index) => <tr key={`${item.num_reg_cli}-${item.num_quittance}-${index}`}>
        <td>{dateText(item.date)}</td><td>{item.code_client} {item.nom_client}</td>
        <td>{item.num_quittance}{item.autre_compagnie && <em className="vcc-flag"> autre compagnie</em>}{item.sans_compagnie && <em className="vcc-flag"> sans police</em>}</td>
        <td>{etatText(item)}</td><td className="num">{formatAmount(item.montant)}</td>
      </tr>)}
      {!account.primes.length && <tr><td colSpan={5} className="jrn-sheet-state">Aucune.</td></tr>}</tbody>
    </table>
    <h4>Sinistres / ristournes réglés non passés sur FC ({account.sinistres.length})</h4>
    <table className="dmi-edit">
      <thead><tr><th>Date</th><th>Client</th><th>Nature / N°</th><th>État</th><th className="num">Montant</th></tr></thead>
      <tbody>{account.sinistres.map((item) => <tr key={item.num_dep}>
        <td>{dateText(item.date)}</td><td>{item.code_client} {item.nom_client}</td><td>{item.libelle} {item.numero}</td>
        <td>{etatText(item)}</td><td className="num">{formatAmount(item.montant)}</td>
      </tr>)}
      {!account.sinistres.length && <tr><td colSpan={5} className="jrn-sheet-state">Aucun.</td></tr>}</tbody>
    </table>
  </div>;
}

function SummaryTable({ data, releves, inputs, open, onToggle }) {
  const all = data.compagnies.flatMap((company) => company.comptes);
  const total = totalsOf(all, releves);
  return <table className="dmi-table vcc-table">
    <thead><tr><th className="dmi-label">Compagnie / compte</th><th>Primes non remises</th><th>Sinistres non passés</th><th>Solde attendu</th><th>Solde relevé</th><th>Écart</th><th>Solde calculé (app)</th></tr></thead>
    {data.compagnies.map((company) => {
      const sub = totalsOf(company.comptes, releves);
      return <tbody key={company.code_compagnie} className="dmi-company">
        <tr className="vcc-company"><td colSpan={7}>{company.nom_compagnie}
          {company.dernieres_remises.length > 0 && <small> · dernière FC remise : {dateText(company.dernieres_remises[0].jour)}</small>}</td></tr>
        {company.comptes.map((account) => {
          const ecart = ecartOf(account.solde_attendu, releves[account.code_banque]);
          return <Fragment key={account.code_banque}>
            <tr>
              <td>{onToggle ? <button type="button" className="vcc-toggle" aria-expanded={open === account.code_banque} onClick={() => onToggle(account.code_banque)}>{open === account.code_banque ? '▾' : '▸'} {account.code_banque}</button> : account.code_banque}
                {account.archive && <em className="vcc-flag"> archivé</em>}</td>
              <td className="num" title={`Pas encore sur FC ${formatAmount(account.primes_non_comptabilisees)} · sur FC non remise ${formatAmount(account.primes_fc_non_remise)}`}>{formatAmount(account.primes_non_remises)}</td>
              <td className="num">{formatAmount(account.sinistres_non_passes)}</td>
              <td className="num vcc-strong">{formatAmount(account.solde_attendu)}</td>
              <td className="num">{inputs ? inputs(account) : (releves[account.code_banque] == null ? '—' : formatAmount(releves[account.code_banque]))}</td>
              <td className={`num vcc-ecart ${ecartClass(ecart)}`}>{ecartLabel(ecart)}</td>
              <td className="num vcc-muted">{formatAmount(account.solde_app)}</td>
            </tr>
            {open === account.code_banque && <tr className="vcc-details-row"><td colSpan={7}><Details account={account} /></td></tr>}
          </Fragment>;
        })}
        {company.comptes.length > 1 && <tr className="dmi-subtotal"><td>Total {company.nom_compagnie}</td><td className="num">{formatAmount(sub.primes)}</td><td className="num">{formatAmount(sub.sinistres)}</td><td className="num">{formatAmount(sub.attendu)}</td><td className="num">{sub.releve == null ? '—' : formatAmount(sub.releve)}</td><td className={`num vcc-ecart ${ecartClass(sub.ecart)}`}>{ecartLabel(sub.ecart)}</td><td /></tr>}
      </tbody>;
    })}
    <tfoot><tr><td>TOTAL</td><td className="num">{formatAmount(total.primes)}</td><td className="num">{formatAmount(total.sinistres)}</td><td className="num">{formatAmount(total.attendu)}</td><td className="num">{total.releve == null ? '—' : formatAmount(total.releve)}</td><td className={`num vcc-ecart ${ecartClass(total.ecart)}`}>{ecartLabel(total.ecart)}</td><td /></tr></tfoot>
  </table>;
}

export function VerificationSheet({ data, releves, onClose }) {
  return <div className="jrn-page">
    <div className="jrn-sheet-frame">
      <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={onClose}>Fermer</button></div>
      <article className="jrn-sheet dmi-sheet vcc-sheet">
        <header className="dmi-head"><div className="dmi-who"><strong>Assurance Jemmali</strong><span>Primes encaissées depuis le {dateText(data.date_debut)}</span></div>
          <div className="dmi-title"><h1>Vérification des comptes compagnies</h1><p>au {dateText(data.date_fin)}</p></div></header>
        <SummaryTable data={data} releves={releves} />
        <p className="vcc-note">Solde attendu = primes encaissées non remises à la compagnie (pas encore sur une feuille de caisse, ou sur une feuille non remise) − sinistres et ristournes réglés non passés sur une feuille remise. Écart = solde relevé − solde attendu (négatif : manque).</p>
      </article>
    </div>
  </div>;
}

// Module « Vérification des comptes compagnies » (administrator): for each company account, the money that should be
// on it (primes encaissées not remises − sinistres not passed on a feuille) against the balance of its bank statement.
export default function VerificationComptesModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const today = useMemo(() => new Date(), []);
  const [dates, setDates] = useState({ debut: iso(new Date(today.getFullYear(), today.getMonth() - 1, 16)), fin: iso(today) });
  const [data, setData] = useState(null);
  const [texts, setTexts] = useState({});
  const [open, setOpen] = useState(null);
  const [state, setState] = useState({ loading: false, saving: false, error: '', notice: '' });
  const [report, setReport] = useState(null);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const load = useCallback(async (withStart) => {
    setState({ loading: true, saving: false, error: '', notice: '' });
    try {
      const body = await getAccountsVerification(accessToken, { date_fin: dates.fin, ...(withStart ? { date_debut: dates.debut } : {}) });
      const saved = body.enregistrement?.releves || {};
      setData(body);
      if (!withStart && body.date_debut) setDates((current) => ({ ...current, debut: body.date_debut }));
      setTexts(Object.fromEntries(body.compagnies.flatMap((company) => company.comptes).map((account) => [account.code_banque, saved[account.code_banque] != null ? formatAmount(saved[account.code_banque]) : ''])));
      setOpen(null);
      setState({ loading: false, saving: false, error: '', notice: '' });
    } catch (error) {
      setState({ loading: false, saving: false, error: error.message, notice: '' });
    }
  }, [accessToken, dates.fin, dates.debut]);

  const { releves, invalid } = useMemo(() => readReleves(texts), [texts]);
  const input = (account) => <input className="num vcc-input" value={texts[account.code_banque] ?? ''} inputMode="decimal" placeholder="relevé"
    aria-label={`Solde relevé ${account.code_banque}`} onChange={(event) => setTexts({ ...texts, [account.code_banque]: event.target.value })}
    onBlur={() => { const value = parseAmount(texts[account.code_banque]); if (String(texts[account.code_banque] || '').trim() && !Number.isNaN(value)) setTexts((current) => ({ ...current, [account.code_banque]: formatAmount(value) })); }} />;

  async function save() {
    setState((previous) => ({ ...previous, saving: true, error: '', notice: '' }));
    try {
      await saveAccountsVerification(accessToken, { date_debut: data.date_debut, date_fin: data.date_fin, releves });
      setState({ loading: false, saving: false, error: '', notice: `Vérification du ${dateText(data.date_fin)} enregistrée.` });
    } catch (error) {
      setState({ loading: false, saving: false, error: error.message, notice: '' });
    }
  }

  function preview() {
    try { setReport({ popup: openReportWindow('Vérification des comptes'), data, releves }); } catch (error) { setState((previous) => ({ ...previous, error: error.message })); }
  }

  const stale = data && (data.date_debut !== dates.debut || data.date_fin !== dates.fin);
  return <div className="expert-modal-backdrop">
    <section className="unpaid-modal dmi-modal vcc-modal" role="dialog" aria-modal="true" aria-labelledby="vcc-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="vcc-title">Vérification des comptes compagnies</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content dmi-content">
        <form className="unpaid-filter-form acompte-filters" onSubmit={(event) => { event.preventDefault(); load(true); }}>
          <label className="acompte-field jrn-date"><span>Primes encaissées depuis le</span><input type="date" value={dates.debut} max={dates.fin} onChange={(event) => setDates({ ...dates, debut: event.target.value })} required /></label>
          <label className="acompte-field jrn-date"><span>Vérification au</span><input type="date" value={dates.fin} onChange={(event) => setDates({ ...dates, fin: event.target.value })} required /></label>
          <button type="submit" className="expert-submit" disabled={state.loading}>{state.loading ? 'Calcul…' : 'Calculer'}</button>
          <button type="button" className="expert-cancel" disabled={state.loading} onClick={() => load(false)} title="Reprendre la vérification enregistrée à cette date">Reprendre l&apos;enregistrée</button>
        </form>
        <p className="jrn-hint">Choisissez comme départ un jour où les comptes étaient justes (par exemple le lendemain d&apos;une feuille de caisse remise). Une FC est remise quand sa sortie « FC &lt;compagnie&gt; DU jj/mm/aaaa » est saisie sur un compte de la compagnie.</p>
        {data?.enregistrement?.update_date && <p className="jrn-hint">Enregistrée le {data.enregistrement.update_date.replace('T', ' à ')} par {data.enregistrement.update_user}.</p>}
        {stale && <p className="jrn-hint vcc-stale">Dates modifiées : cliquez sur Calculer.</p>}
        {data && !state.loading && <>
          <SummaryTable data={data} releves={releves} inputs={input} open={open} onToggle={(code) => setOpen(open === code ? null : code)} />
          <p className="jrn-hint">Solde attendu = primes non remises − sinistres non passés. Écart = solde relevé − solde attendu : négatif, il manque de l&apos;argent sur le compte ; positif, il y a plus que prévu (commission non virée, dépôt d&apos;une autre compagnie…). Cliquez sur un compte pour le détail.</p>
          {invalid.length > 0 && <div className="expert-error unpaid-error" role="alert">Solde invalide : {invalid.join(', ')}.</div>}
          <div className="dmi-actions">
            <button type="button" className="expert-cancel" onClick={preview} disabled={stale || invalid.length > 0}>Aperçu</button>
            <button type="button" className="expert-submit" onClick={save} disabled={stale || invalid.length > 0 || state.saving}>{state.saving ? 'Enregistrement…' : 'Enregistrer les soldes'}</button>
          </div>
        </>}
        {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
        {state.notice && <p className="dmi-notice" role="status">{state.notice}</p>}
      </div>
    </section>
    {report && <NewWindow popup={report.popup} title="Vérification des comptes compagnies" onClose={() => setReport(null)}>
      <VerificationSheet data={report.data} releves={report.releves} onClose={() => setReport(null)} />
    </NewWindow>}
  </div>;
}
