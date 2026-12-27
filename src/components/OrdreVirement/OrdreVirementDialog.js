import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getCashAdjustment, getCashPeriods, getCashSheet, getCompanyAccounts, listJournalCompanies } from '../../services/journalApi';
import { listTransferAccounts, saveTransferAccount } from '../../services/virementApi';
import { cashSheetLines, journalDay } from '../JournalModal/FeuilleCaisse';
import NewWindow, { openReportWindow } from '../NewWindow/NewWindow';
import { RS_APART, amountSentence, completeRib, ibanOfRib, ibanOk, letterIban, ribBy4, ribOfIban, ribOk, showRib } from './virement';
import './OrdreVirement.css';

const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const digitsOnly = (value) => String(value || '').replace(/\D/g, '').slice(0, 20);
const round3 = (value) => Math.round(Number(value) * 1000) / 1000;
const EMPTY = { beneficiaire: '', banque: '', adresse: '', iban: '', banque_debit: '', compte_debit: '' };
const payeeOk = (account) => Boolean(account.beneficiaire.trim() && account.banque.trim() && account.adresse.trim() && ibanOk(account.iban));
const debitOk = (account) => Boolean(account.banque_debit.trim() && ribOk(account.compte_debit));
// What is missing in an account, as named on the form.
const payeeGaps = (account) => [[!account.beneficiaire.trim(), 'bénéficiaire'], [!account.banque.trim(), 'banque du bénéficiaire'],
  [!account.adresse.trim(), 'adresse'], [!ibanOk(account.iban), 'RIB']].filter(([gap]) => gap).map(([, label]) => label);
const debitGaps = (account) => [[!account.banque_debit.trim(), 'banque'], [!ribOk(account.compte_debit), 'N° de compte']].filter(([gap]) => gap).map(([, label]) => label);
const AGENCY = '0'; // the agency's own account, the same for every compagnie
// MAGHREBIA and BH: the RS on the commission is kept from the solde and transferred apart to the agency (every feuille of
// 2026 in the sorties diverses: « FC BH », « COM FC BH », « RS COM FC BH »), then paid by the agency to the compagnie:
// 4 ordres per feuille, as the agency's Word letters (FC, COMM, Agence RS COMM, RS COMM); sometimes for LLOYD, never others.
// (RS_APART, in virement.js: also used by the « Détails » of the feuille de caisse)
// The letterhead of the agency's ordres de virement (as its Word letters): the logo on top, the address in the footer.
export const LOGO = `${process.env.PUBLIC_URL || ''}/logos/cabinet-jemmali.png`;

// One letter to the bank, on an A4 page.
function Letter({ date, debit, amount, payee, motif }) {
  // the accounts as the agency's Word letters: the account debited « 04 076 161 0094992211 63 », the payee's IBAN
  // « TN59 040761610095194965 88 »
  const rib = showRib(debit.compte_debit);
  const lines = [['Bénéficiaire', payee.beneficiaire], ['Banque du bénéficiaire', payee.banque], ['Adresse', payee.adresse], ['IBAN', letterIban(payee.iban)], ['Motif', motif]];
  return <article className="ov-letter">
    <header className="ov-letterhead"><img src={LOGO} alt="Cabinet d’Assurances Jemmali" /></header>
    {/* the layout of the Word letters: 10 pt for the date, the bank, the objet and the signature, 11 pt for the rest */}
    <p className="ov-small ov-date">Tunis, le {formatDate(date)}</p>
    <p className="ov-small ov-bank">{debit.banque_debit}</p>
    <p className="ov-small ov-director">M. le directeur d’agence</p>
    <p className="ov-small ov-objet">Objet : Ordre de virement</p>
    <p>Compte : {rib}</p>
    <p className="ov-text">Je vous prie de bien vouloir virer par le débit de mon compte N° {rib} la somme de {amountSentence(amount)} au compte suivant :</p>
    <table><tbody>{lines.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>:</td><td>{value}</td></tr>)}</tbody></table>
    <p className="ov-regards">Je vous prie d’agréer, Monsieur, mes salutations les plus respectueuses.</p>
    <p className="ov-small ov-right ov-sign">M. Walid JEMMALI</p>
    <footer className="ov-letterfoot">
      <p>4, Rue Ohod Mutuelleville – Tél. : (71) 893-000</p>
      <p>e-mail : <a href="mailto:wj@assurances.tn">wj@assurances.tn</a>  site internet : www.assurance.tn</p>
    </footer>
  </article>;
}

// « Ordre virement » (module 560): the letters of a feuille de caisse, made every half month for each compagnie: its solde
// paid to the compagnie, the commission nette paid to the agency, and its RS when it is transferred apart (RS_APART).
// Only the compagnie, the feuille, its N° and the date are asked: the amounts are those of the feuille, the bank details those
// kept (the administrator enters them once under « Coordonnées bancaires »). Aperçu opens the letters at once.
// Opened from a feuille de caisse validated with « Virement »: initialCompagnie / initialJour are that feuille's.
export default function OrdreVirementDialog({ onClose, initialCompagnie = '', initialJour = '' }) {
  const { accessToken } = useAuth();
  const [companies, setCompanies] = useState([]);
  const [compagnie, setCompagnie] = useState(initialCompagnie ? String(initialCompagnie) : '');
  const [periods, setPeriods] = useState(null); // the feuilles of the compagnie, the latest first
  const [jour, setJour] = useState('');
  const [amounts, setAmounts] = useState(null); // { solde, commission, rs } of the feuille
  const [numero, setNumero] = useState('');
  const [date, setDate] = useState(localToday);
  const [accounts, setAccounts] = useState(null); // { comptes, modifiable }
  const [draft, setDraft] = useState(null); // the compagnie's details being typed
  const [base, setBase] = useState(null); // those it opened with (saved, or proposed from « Gestion des banques »)
  const [agency, setAgency] = useState(null); // the agency's details being typed
  const [showBank, setShowBank] = useState(false); // the administrator's « Coordonnées bancaires »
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
    setShowBank(false);
    setNotice('');
    setError('');
    if (!compagnie) return undefined;
    let active = true;
    getCashPeriods(accessToken, { compagnie, date: journalDay() })
      .then((body) => {
        if (!active) return;
        let items = body.items || [];
        // the feuille it was opened from (an older one may not be among the latest listed)
        const opened = initialJour && String(compagnie) === String(initialCompagnie) ? initialJour : '';
        if (opened && !items.some((item) => item.jour === opened)) items = [{ jour: opened }, ...items];
        setPeriods(items);
        setJour(opened || (items.find((item) => item.jour <= localToday() && item.quinzaine !== false) || items[0])?.jour || '');
      })
      .catch((requestError) => { if (active) { setPeriods([]); setError(requestError.message); } });
    return () => { active = false; };
  }, [accessToken, compagnie, initialCompagnie, initialJour]);

  // Its bank details: those kept, else only the agency account debited, completed from « Gestion des banques ».
  useEffect(() => {
    setDraft(null);
    setBase(null);
    if (!compagnie || !accounts) return undefined;
    const known = accounts.comptes[compagnie];
    if (known) { setDraft({ ...EMPTY, ...known }); setBase({ ...EMPTY, ...known }); return undefined; }
    let active = true;
    const propose = (items) => {
      if (!active) return;
      const account = items[0] || {};
      const attijari = /ATTIJ/i.test(`${account.code_banque || ''} ${account.nom_banque || ''}`);
      const proposed = { ...EMPTY, banque_debit: attijari ? 'ATTIJARI BANK Mutuelle Ville' : '', compte_debit: completeRib(account.num_compte, attijari) };
      setDraft(proposed);
      setBase(proposed); // taken from « Gestion des banques »: nothing typed to save
    };
    getCompanyAccounts(accessToken, compagnie).then((body) => propose(body.items || [])).catch(() => propose([]));
    return () => { active = false; };
  }, [accessToken, compagnie, accounts]);

  // The amounts: those of the « Détails » of the feuille de caisse, the solde as rounded there when it was.
  useEffect(() => {
    setAmounts(null);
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
  const same = (values, code) => Object.keys(EMPTY).every((key) => values[key] === (accounts?.comptes[code]?.[key] || ''));
  // details typed and not saved yet (the compagnie's, against those it opened with: saved, or proposed from the banques)
  const draftChanged = Boolean(draft && base) && Object.keys(EMPTY).some((key) => draft[key] !== base[key]);
  const unsaved = Boolean(draft && agency && accounts) && (draftChanged || !same(agency, AGENCY));
  const rsApart = RS_APART.includes(compagnie);
  // the agency's own account, debited for the RS paid back to the compagnie (« RS COMM »)
  const agencyDebit = agency ? { banque_debit: [agency.banque, agency.adresse].map((part) => part.trim()).filter(Boolean).join(' '), compte_debit: ribOfIban(agency.iban) } : null;
  const letters = amounts && draft && agency ? [
    { key: 'solde', label: `Solde à ${company?.nom_compagnie || 'la compagnie'}`, computed: round3(amounts.solde - (rsApart ? amounts.rs : 0)), payee: draft,
      motif: numero.trim() ? `Règlement Feuille De Caisse N°${numero.trim()}` : `Règlement Feuille De Caisse du ${formatDate(jour)}` },
    { key: 'commission', label: 'Commission nette à l’agence', computed: amounts.commission, payee: agency, motif: `Commission Feuille De Caisse du ${formatDate(jour)}` },
    ...(rsApart ? [
      { key: 'rs', label: 'RS sur commission à l’agence', computed: amounts.rs, payee: agency, motif: `RS Commission Feuille De Caisse du ${formatDate(jour)}` },
      { key: 'rs-compagnie', label: `RS sur commission de l’agence à ${company?.nom_compagnie || 'la compagnie'}`, computed: amounts.rs, payee: draft, debit: agencyDebit,
        motif: `RS COM Feuille De Caisse du ${formatDate(jour)}` },
    ] : []),
  ].map((letter) => ({ ...letter, amount: letter.computed, debit: letter.debit || draft })) : [];
  const chosen = letters.filter((letter) => letter.amount > 0); // nothing to transfer: no letter
  // the letters whose accounts are all known: shown even when the others wait for the compagnie's details (BH: the
  // commission letters to the agency, while BH's own account is not typed)
  const ready = chosen.filter((letter) => debitOk(letter.debit) && payeeOk(letter.payee));
  const complete = Boolean(draft) && ready.length === chosen.length;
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
      if (comptes[compagnie]) setBase({ ...EMPTY, ...comptes[compagnie] });
      setAccounts({ ...accounts, comptes });
      setNotice('Coordonnées bancaires enregistrées.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  // Why the letters cannot be shown yet, else ''.
  function missing() {
    if (!compagnie) return 'Choisissez la compagnie.';
    if (!periods) return 'Chargement des feuilles de caisse…';
    if (!jour) return `Aucune feuille de caisse pour ${company?.nom_compagnie || 'cette compagnie'}.`;
    if (!date) return 'Choisissez la date de la lettre.';
    if (!amounts || !draft || !agency) return 'Calcul des montants en cours : réessayez dans un instant.';
    if (!chosen.length) return `Rien à virer pour la feuille de caisse du ${formatDate(jour)}.`;
    if (!complete && (!ready.length || unsaved)) {
      // which block of the form, and which fields: the compagnie's own account is not the agency's (filled already)
      const gaps = [];
      if (chosen.some((letter) => letter.debit === draft) && debitGaps(draft).length) gaps.push(`compte à débiter : ${debitGaps(draft).join(', ')}`);
      if (chosen.some((letter) => letter.payee === draft) && payeeGaps(draft).length) gaps.push(`compte de ${company?.nom_compagnie} : ${payeeGaps(draft).join(', ')}`);
      if (chosen.some((letter) => letter.payee === agency) && payeeGaps(agency).length) gaps.push(`compte de l’agence : ${payeeGaps(agency).join(', ')}`);
      const what = gaps.length ? ` (${gaps.join(' ; ')})` : '';
      return readOnly ? `Coordonnées bancaires de ${company?.nom_compagnie} incomplètes${what} : l’administrateur doit les saisir.`
        : `Coordonnées bancaires de ${company?.nom_compagnie} incomplètes${what} : complétez-les puis enregistrez-les.`;
    }
    if (unsaved) return 'Enregistrez les coordonnées bancaires avant l’aperçu.';
    return '';
  }

  function preview() {
    setNotice('');
    const reason = missing();
    setError(reason);
    if (reason) { if (!readOnly && (unsaved || (amounts && !complete))) setShowBank(true); return; }
    // some letters wait for the compagnie's account: the others are shown, and it says which are left out
    if (!complete) {
      const left = chosen.filter((letter) => !ready.includes(letter)).map((letter) => letter.label);
      if (!readOnly) setShowBank(true);
      setNotice(`Lettre${left.length > 1 ? 's' : ''} non faite${left.length > 1 ? 's' : ''} (compte de ${company?.nom_compagnie} à compléter) : ${left.join(' ; ')}.`);
    }
    try {
      const title = `Ordre de virement ${company.nom_compagnie} ${formatDate(jour)}`;
      setReport({ popup: openReportWindow(title), title, date, letters: ready });
    } catch (openError) { setError(openError.message); }
  }

  const input = (values, setValues, key, label, show = (value) => value, invalid = false, parse = (value) => value) => <label key={key}>{label}
    <input value={show(values[key])} readOnly={readOnly} aria-invalid={invalid || undefined} onChange={(event) => { setNotice(''); setValues({ ...values, [key]: parse(event.target.value) }); }} /></label>;
  // a RIB typed by 4 digits as it is entered (20 digits)
  const ribInput = (value) => ribBy4(value).slice(0, 24);
  const payeeFields = (values, setValues) => [
    input(values, setValues, 'beneficiaire', 'Bénéficiaire'), input(values, setValues, 'banque', 'Banque du bénéficiaire'), input(values, setValues, 'adresse', 'Adresse'),
    // the RIB of the account (kept as its IBAN, TN59 + the RIB, as the server expects)
    input(values, setValues, 'iban', 'RIB (20 chiffres)', (value) => ribBy4(ribOfIban(value)), Boolean(values.iban) && !ibanOk(values.iban), (value) => ibanOfRib(ribOfIban(value))),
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
        {showBank && !readOnly && draft && agency && <>
          <fieldset className="chq-group ov-fields"><legend>Compte à débiter</legend>
            {input(draft, setDraft, 'banque_debit', 'Banque (destinataire de la lettre)')}
            {input(draft, setDraft, 'compte_debit', 'N° de compte (RIB, 20 chiffres)', ribInput, Boolean(draft.compte_debit) && !ribOk(draft.compte_debit), (value) => digitsOnly(value))}
          </fieldset>
          <fieldset className="chq-group ov-fields"><legend>Compte de {company?.nom_compagnie}</legend>{payeeFields(draft, setDraft)}</fieldset>
          <fieldset className="chq-group ov-fields"><legend>Compte de l’agence (commissions, toutes les compagnies)</legend>{payeeFields(agency, setAgency)}</fieldset>
        </>}
        {error && <p className="ov-error" role="alert">{error}</p>}
        {notice && <p className="ov-notice" role="status">{notice}</p>}
      </div>
      <footer className="ov-actions">
        {!readOnly && compagnie && draft && !showBank && <button type="button" className="chq-tool" onClick={() => setShowBank(true)}>Coordonnées bancaires</button>}
        {!readOnly && showBank && unsaved && <button type="button" className="chq-tool" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer les coordonnées'}</button>}
        <button type="button" className="chq-import" onClick={preview}>Aperçu</button>
        <button type="button" className="chq-tool" onClick={onClose}>Fermer</button>
      </footer>
    </section>
    {report && <NewWindow popup={report.popup} title={report.title} onClose={() => setReport(null)}>
      <div className="ov-page">
        <div className="ov-tools"><button type="button" onClick={(event) => event.currentTarget.ownerDocument.defaultView.print()}>Imprimer</button><button type="button" onClick={() => setReport(null)}>Fermer</button></div>
        {report.letters.map((letter) => <Letter key={letter.key} date={report.date} debit={letter.debit} amount={letter.amount} payee={letter.payee} motif={letter.motif} />)}
      </div>
    </NewWindow>}
  </div>;
}
