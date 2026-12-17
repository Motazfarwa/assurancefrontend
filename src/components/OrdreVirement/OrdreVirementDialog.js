import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getCashAdjustment, getCashPeriods, getCashSheet, getCompanyAccounts, listJournalCompanies } from '../../services/journalApi';
import { listTransferAccounts, saveTransferAccount } from '../../services/virementApi';
import { cashSheetLines, journalDay } from '../JournalModal/FeuilleCaisse';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { amountSentence, completeRib, ibanOk, plainAmount, ribOk, showIban, showRib } from './virement';
import './OrdreVirement.css';

const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const round3 = (value) => Math.round(Number(value) * 1000) / 1000;
const EMPTY = { beneficiaire: '', banque: '', adresse: '', iban: '', banque_debit: '', compte_debit: '' };
const payeeOk = (account) => Boolean(account.beneficiaire.trim() && account.banque.trim() && account.adresse.trim() && ibanOk(account.iban));
const debitOk = (account) => Boolean(account.banque_debit.trim() && ribOk(account.compte_debit));
const AGENCY = '0'; // the agency's own account, the same for every compagnie
// MAGHREBIA and BH: the RS on the commission is kept from the solde and transferred apart to the agency (every feuille of
// 2026 in the sorties diverses: « FC BH », « COM FC BH », « RS COM FC BH »); sometimes for LLOYD, never for the others.
const RS_APART = ['3', '14'];
// An amount typed: « 27 200,528 », « 27200.528 »; NaN when it is not one.
const readAmount = (value) => { const typed = String(value).replace(/\s/g, '').replace(',', '.'); return /^\d+(\.\d{1,3})?$/.test(typed) ? Number(typed) : NaN; };

const signedAmount = (amount) => `${amount < 0 ? '-' : ''}${plainAmount(Math.abs(amount))}`;

// One letter to the bank, on an A4 page.
function Letter({ date, debit, amount, payee, motif }) {
  const rib = showRib(debit.compte_debit);
  const lines = [['Bénéficiaire', payee.beneficiaire], ['Banque du bénéficiaire', payee.banque], ['Adresse', payee.adresse], ['IBAN', showIban(payee.iban)], ['Motif', motif]];
  return <article className="ov-letter">
    <p className="ov-right">Tunis, le {formatDate(date)}</p>
    <p className="ov-bank">{debit.banque_debit}<br />M. le directeur d’agence</p>
    <p>Objet : Ordre de virement<br />Compte : {rib}</p>
    <p>Je vous prie de bien vouloir virer par le débit de mon compte N° {rib} la somme de {amountSentence(amount)} au compte suivant :</p>
    <table><tbody>{lines.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>:</td><td>{value}</td></tr>)}</tbody></table>
    <p>Je vous prie d’agréer, Monsieur, mes salutations les plus respectueuses.</p>
    <p className="ov-right ov-sign">M. Walid JEMMALI</p>
  </article>;
}

// « Ordre virement » (module 560): the letters of a feuille de caisse, made every half month for each compagnie: its solde
// paid to the compagnie, the commission nette paid to the agency, and its RS when it is transferred apart (RS_APART).
export default function OrdreVirementDialog({ onClose }) {
  const { accessToken } = useAuth();
  const [companies, setCompanies] = useState([]);
  const [compagnie, setCompagnie] = useState('');
  const [periods, setPeriods] = useState(null); // the feuilles of the compagnie, the latest first
  const [jour, setJour] = useState('');
  const [amounts, setAmounts] = useState(null); // { solde, commission, rs } of the feuille
  const [typed, setTyped] = useState({}); // the amounts changed by the user, per letter
  const [rsApart, setRsApart] = useState(false);
  const [numero, setNumero] = useState('');
  const [date, setDate] = useState(localToday);
  const [accounts, setAccounts] = useState(null); // { comptes, modifiable }
  const [draft, setDraft] = useState(null); // the compagnie's details being typed
  const [agency, setAgency] = useState(null); // the agency's details being typed
  const [wanted, setWanted] = useState({ solde: true, commission: true, rs: true });
  const [report, setReport] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([listJournalCompanies(accessToken), listTransferAccounts(accessToken)])
      .then(([rows, body]) => {
        if (!active) return;
        setCompanies(rows || []);
        setAccounts(body);
        setAgency({ ...EMPTY, ...body.comptes[AGENCY] });
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [accessToken]);

  // The feuilles of the compagnie: the latest half month reached is chosen (the next one is offered too, a feuille may be
  // made a few days before its date).
  useEffect(() => {
    setPeriods(null);
    setJour('');
    setRsApart(RS_APART.includes(compagnie));
    setNotice('');
    setError('');
    if (!compagnie) return undefined;
    let active = true;
    getCashPeriods(accessToken, { compagnie, date: journalDay() })
      .then((body) => {
        if (!active) return;
        const items = body.items || [];
        setPeriods(items);
        setJour((items.find((item) => item.jour <= localToday() && item.quinzaine !== false) || items[0])?.jour || '');
      })
      .catch((requestError) => { if (active) { setPeriods([]); setError(requestError.message); } });
    return () => { active = false; };
  }, [accessToken, compagnie]);

  // Its bank details: those kept, else only the agency account debited, completed from « Gestion des banques ».
  useEffect(() => {
    setDraft(null);
    if (!compagnie || !accounts) return undefined;
    const known = accounts.comptes[compagnie];
    if (known) { setDraft({ ...EMPTY, ...known }); return undefined; }
    let active = true;
    const propose = (items) => {
      if (!active) return;
      const account = items[0] || {};
      const attijari = /ATTIJ/i.test(`${account.code_banque || ''} ${account.nom_banque || ''}`);
      setDraft({ ...EMPTY, banque_debit: attijari ? 'ATTIJARI BANK Mutuelle Ville' : '', compte_debit: completeRib(account.num_compte, attijari) });
    };
    getCompanyAccounts(accessToken, compagnie).then((body) => propose(body.items || [])).catch(() => propose([]));
    return () => { active = false; };
  }, [accessToken, compagnie, accounts]);

  // The amounts: those of the « Détails » of the feuille de caisse, the solde as rounded there when it was.
  useEffect(() => {
    setAmounts(null);
    setTyped({});
    setNumero('');
    if (!compagnie || !jour) return undefined;
    let active = true;
    setError('');
    Promise.all([getCashSheet(accessToken, { compagnie, debut: jour, fin: jour }), getCashAdjustment(accessToken, { compagnie, jour })])
      .then(([sheet, { ajustement }]) => {
        if (!active) return;
        const { summary } = cashSheetLines(sheet.journaux || [], sheet.depenses || []);
        const solde = round3(summary.solde);
        const kept = ajustement && round3(ajustement.solde_calcule) === solde && round3(ajustement.a_declarer_calcule) === round3(summary.aDeclarer);
        setAmounts({ solde: kept ? round3(ajustement.solde) : solde, commission: round3(summary.commissionNette), rs: round3(summary.rsCommissions - summary.rsCommRistourne) });
      })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [accessToken, compagnie, jour]);

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const company = companies.find((item) => String(item.code_compagnie) === compagnie);
  const sheet = periods?.find((item) => item.jour === jour);
  const same = (values, code) => Object.keys(EMPTY).every((key) => values[key] === (accounts?.comptes[code]?.[key] || ''));
  const unsaved = Boolean(draft && agency && accounts) && (!same(draft, compagnie) || !same(agency, AGENCY));
  const letters = amounts && draft && agency ? [
    { key: 'solde', label: `Solde à ${company?.nom_compagnie || 'la compagnie'}`, computed: round3(amounts.solde - (rsApart ? amounts.rs : 0)), payee: draft,
      motif: numero.trim() ? `Règlement Feuille De Caisse N°${numero.trim()}` : `Règlement Feuille De Caisse du ${formatDate(jour)}` },
    { key: 'commission', label: 'Commission nette à l’agence', computed: amounts.commission, payee: agency, motif: `Commission Feuille De Caisse du ${formatDate(jour)}` },
    ...(rsApart ? [{ key: 'rs', label: 'RS sur commission à l’agence', computed: amounts.rs, payee: agency, motif: `RS Commission Feuille De Caisse du ${formatDate(jour)}` }] : []),
  ].map((letter) => ({ ...letter, amount: typed[letter.key] === undefined ? letter.computed : readAmount(typed[letter.key]) })) : [];
  const chosen = letters.filter((letter) => wanted[letter.key] && !(letter.amount <= 0)); // an amount badly typed blocks the aperçu
  const amountsOk = chosen.every((letter) => letter.amount > 0);
  const complete = letters.length > 0 && debitOk(draft) && chosen.every((letter) => payeeOk(letter.payee));
  const ready = chosen.length > 0 && amountsOk && Boolean(date) && !unsaved && complete;
  const readOnly = !accounts?.modifiable;

  async function save() {
    setSaving(true);
    setError('');
    setNotice('');
    const comptes = { ...accounts.comptes };
    try {
      if (!same(agency, AGENCY)) comptes[AGENCY] = await saveTransferAccount(accessToken, AGENCY, agency);
      if (!same(draft, compagnie)) comptes[compagnie] = await saveTransferAccount(accessToken, compagnie, draft);
      setAgency({ ...EMPTY, ...comptes[AGENCY] });
      setAccounts({ ...accounts, comptes });
      setNotice('Coordonnées bancaires enregistrées.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  function preview() {
    setError('');
    try {
      const title = `Ordre de virement ${company.nom_compagnie} ${formatDate(jour)}`;
      setReport({ popup: openReportWindow(title), title, date, debit: draft, letters: chosen });
    } catch (openError) { setError(openError.message); }
  }

  const input = (values, setValues, key, label, show = (value) => value, invalid = false) => <label key={key}>{label}
    <input value={show(values[key])} readOnly={readOnly} aria-invalid={invalid || undefined} onChange={(event) => { setNotice(''); setValues({ ...values, [key]: event.target.value }); }} /></label>;
  const payeeFields = (values, setValues) => [
    input(values, setValues, 'beneficiaire', 'Bénéficiaire'), input(values, setValues, 'banque', 'Banque du bénéficiaire'), input(values, setValues, 'adresse', 'Adresse'),
    input(values, setValues, 'iban', 'IBAN', (value) => (ibanOk(value) ? showIban(value) : value), Boolean(values.iban) && !ibanOk(values.iban)),
  ];

  return <div className="chq-backdrop" role="presentation">
    <section className="chq-dialog ov-dialog" role="dialog" aria-modal="true" aria-labelledby="ov-title">
      <header className="chq-header">
        <div><span>COMPTABILITE · MODULE 560</span><h2 id="ov-title">Ordre de virement</h2></div>
        <button type="button" onClick={onClose} aria-label="Fermer l’ordre de virement">×</button>
      </header>
      <div className="chq-body ov-body">
        <div className="ov-fields">
          <label>Compagnie<select value={compagnie} onChange={(event) => setCompagnie(event.target.value)} autoFocus>
            <option value="">Choisir la compagnie…</option>
            {companies.map((item) => <option key={item.code_compagnie} value={item.code_compagnie}>{item.nom_compagnie}</option>)}
          </select></label>
          <label>Feuille de caisse du<select value={jour} onChange={(event) => setJour(event.target.value)} disabled={!periods?.length}>
            {!periods?.length && <option value="">{compagnie && !periods ? 'Chargement…' : '—'}</option>}
            {periods?.map((item) => <option key={item.jour} value={item.jour}>{formatDate(item.jour)}{item.validation ? ' (validée)' : ''}</option>)}
          </select></label>
          <label>N° feuille de caisse<input value={numero} maxLength={20} placeholder="Facultatif" onChange={(event) => setNumero(event.target.value)} disabled={!jour} /></label>
          <label>Date de la lettre<input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        </div>
        {sheet && !sheet.validation && <p className="ov-warn">La feuille de caisse du {formatDate(jour)} n’est pas encore validée : ses montants peuvent changer.</p>}
        {compagnie && jour && !amounts && !error && <p>Calcul des montants…</p>}
        {letters.length > 0 && <>
          <div className="ov-amounts">
            {letters.map((letter) => <div key={letter.key}>
              <label><input type="checkbox" checked={chosen.includes(letter)} disabled={letter.amount <= 0} onChange={(event) => setWanted({ ...wanted, [letter.key]: event.target.checked })} />{letter.label}</label>
              <small>{letter.amount <= 0 ? 'Rien à virer' : ''}{typed[letter.key] !== undefined && letter.amount !== letter.computed ? ` Calculé : ${signedAmount(letter.computed)}` : ''}</small>
              <input aria-label={`Montant : ${letter.label}`} inputMode="decimal" value={typed[letter.key] ?? signedAmount(letter.computed)} aria-invalid={Number.isNaN(letter.amount) || undefined}
                onChange={(event) => setTyped({ ...typed, [letter.key]: event.target.value })} /> DT
            </div>)}
            <label className="ov-rs"><input type="checkbox" checked={rsApart} onChange={(event) => { setRsApart(event.target.checked); setTyped({}); }} />Retenir la RS sur commission du solde et la virer à l’agence</label>
          </div>
          <fieldset className="chq-group ov-fields"><legend>Compte à débiter</legend>
            {input(draft, setDraft, 'banque_debit', 'Banque (destinataire de la lettre)')}
            {input(draft, setDraft, 'compte_debit', 'N° de compte (RIB, 20 chiffres)', (value) => (ribOk(value) ? showRib(value) : value), Boolean(draft.compte_debit) && !ribOk(draft.compte_debit))}
          </fieldset>
          <fieldset className="chq-group ov-fields"><legend>Compte de {company?.nom_compagnie}</legend>{payeeFields(draft, setDraft)}</fieldset>
          <fieldset className="chq-group ov-fields"><legend>Compte de l’agence (commissions, toutes les compagnies)</legend>{payeeFields(agency, setAgency)}</fieldset>
          {!complete && <p className="ov-warn">{readOnly ? 'Coordonnées bancaires incomplètes : l’administrateur doit les saisir.' : 'Complétez les coordonnées bancaires, puis enregistrez-les : elles seront reprises la prochaine fois.'}</p>}
          {complete && unsaved && !readOnly && <p className="ov-warn">Enregistrez les coordonnées bancaires avant l’aperçu.</p>}
        </>}
        {error && <p className="ov-error" role="alert">{error}</p>}
        {notice && <p className="ov-notice" role="status">{notice}</p>}
      </div>
      <footer className="ov-actions">
        {!readOnly && unsaved && amounts && <button type="button" className="chq-tool" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer les coordonnées'}</button>}
        <button type="button" className="chq-import" onClick={preview} disabled={!ready}>Aperçu</button>
        <button type="button" className="chq-tool" onClick={onClose}>Fermer</button>
      </footer>
    </section>
    {report && <NewWindow popup={report.popup} title={report.title} onClose={() => setReport(null)}>
      <div className="ov-page">
        <div className="ov-tools"><button type="button" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" onClick={() => setReport(null)}>Fermer</button></div>
        {report.letters.map((letter) => <Letter key={letter.key} date={report.date} debit={report.debit} amount={letter.amount} payee={letter.payee} motif={letter.motif} />)}
      </div>
    </NewWindow>}
  </div>;
}
