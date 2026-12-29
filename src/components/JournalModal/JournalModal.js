import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import JournalPeriods from './JournalPeriods';
import { getExpensesJournal, getReceiptsJournal, listJournalCompanies, postExpenses, postReceipts, tickExpenses, tickReceipts } from '../../services/journalApi';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import '../AcompteModal/AcompteModal.css';
import '../ChequeInstanceModal/ChequeInstanceModal.css';
import { CashSheet, isJournalDay, journalDay } from './FeuilleCaisse';
import './JournalModal.css';
import { AGENCY_PYRAMID } from '../../data/agencyInfo';


// The printed journal always on one A4 portrait page, its text as big as possible: the more lines, the smaller the text
// (px, from the height left for the table, about 255 mm, a margin kept for the fonts of tablets and phones): up to
// 8.8 px (the width of the columns, each line on one line), 8.5 px for 70 lines, down to 4.5 px (about 140 lines).
export function journalPrintScale(lines) {
  const rowPx = (255 * 3.78) / (Math.max(lines, 1) + 3.5);
  const font = Math.min(8.8, Math.max(4.5, (rowPx - 2) / 1.3));
  const pad = Math.min(4, Math.max(0.3, (rowPx - 1 - font * 1.15) / 2));
  return { '--jeq-font': `${font.toFixed(2)}px`, '--jeq-pad': `${pad.toFixed(2)}px` };
}

const filled = (value) => Boolean(String(value ?? '').replace(/[.\s-]/g, ''));

export const CONFIRM_CHANGE = 'Êtes-vous sûr de vouloir confirmer votre modification ?';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt = (value) => money.format(Number(value || 0));
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => new Date().toISOString().slice(0, 10);
const sum = (rows, key) => rows.reduce((total, row) => total + Number(row[key] || 0), 0);
// What the journal line of a quittance is: [label, explanation shown on hover].
// An encaissement is declared (by the validation of the feuille de caisse) once the client has paid something not
// declared yet: all of it, or an acompte.
export const canDeclare = (row) => !row.comptabilise && (row.paye || row.a_s === 'A');
// The day a line is (or will be) declared: the day it was comptabilisée, else the journal date. Journals are made on the
// 15th and the last day of the month: a line declared on another day is shown in red.
export const offDay = (row, date) => !isJournalDay(row.comptabilise ? row.date_comptabilise : date);
const receiptStatus = (row) => {
  if (row.comptabilise) return ['Déjà déclarée', `Comptabilisée au journal (${row.a_s === 'A' ? 'acompte' : 'solde'}).`];
  if (row.paye) return ['Payée intégralement', 'Le client a tout réglé : la quittance est déclarée pour son montant.'];
  if (row.a_s === 'A') return ['Acompte', `Paiement partiel : l’acompte de ${fmt(row.montant)} est à déclarer, il reste ${fmt(row.solde_quittance)} dû par le client.`];
  return ['Reste dû', `Les acomptes (${fmt(row.regle)}) sont déjà déclarés : la ligne déclarerait les ${fmt(row.solde_quittance)} que le client n’a pas encore payés.`];
};

// Each journal: how its lines are read, keyed, pre-chosen, searched and comptabilisées.
const KINDS = {
  encaissement: {
    title: 'Journal d’encaissement',
    heading: 'COMME LE JEQ DE L’ANCIEN LOGICIEL : DÉCLARÉES À CETTE DATE (COCHÉES) ET RÉGLÉES À DÉCLARER (NON COCHÉES) · « VALIDER » (LISTER) LES DÉCLARE À LA DATE DU JOURNAL',
    load: getReceiptsJournal,
    post: (token, compagnie, date, rows) => postReceipts(token, { compagnie, date, quittances: rows.map((row) => row.num_quittance) }),
    // A quittance declared in the journal and paid again since has two lines: the part declared, the part to declare.
    key: (row) => (row.partie === 'a_declarer' ? `${row.num_quittance} (à déclarer)` : row.num_quittance),
    number: (row) => row.num_quittance,
    // Ticked: comptabilisée in the half month of the journal (here, from Saisir les pièces or the feuille de caisse);
    // unticked: paid and still to declare.
    preselect: (row) => Boolean(row.comptabilise),
    text: (row) => `${row.num_quittance} ${row.num_police || ''} ${row.assure || ''} ${row.code_client || ''} ${row.nom_compagnie || ''}`,
    amount: 'montant',
    // Every company is listed until one is chosen.
    allCompanies: true,
    // The journal of the date: the quittances declared on it (in its period), and every quittance paid by then still to declare.
    settled: true,
    // No "Comptabiliser": the lines chosen are declared by the validation of the feuille de caisse ("Valider").
    readOnly: true,
    // The quittances comptabilisées in the half month of the journal (shown only in that journal), and those to declare.
    showDone: true,
    // The feuille de caisse validates the quittances chosen here.
    selection: (keys) => ({ quittances: keys }),
    // A tick comptabilises the quittance at once on the journal date (the 15th or the last day of the month):
    // Comptabiliser O, Date_Comptabiliser = that date; an untick takes it back out (to declare again).
    tick: tickReceipts,
    tickItem: (row, coche) => ({ num_quittance: row.num_quittance, coche }),
    // every day is a journal day: a quittance can be ticked on any date, no line shown in red for its date
    tickAnyDay: true,
    noun: ['quittance', 'quittances'],
  },
  depense: {
    title: 'Journal de dépense',
    heading: 'DÉPENSES DE TYPE T · COMPTABILISÉES DANS CE JOURNAL (COCHÉES) ET NON COMPTABILISÉES JUSQU’À CETTE DATE · COCHER UNE LIGNE LA COMPTABILISE, LA DÉCOCHER LA RETIRE',
    load: getExpensesJournal,
    post: (token, compagnie, date, rows) => postExpenses(token, { compagnie, date, depenses: rows.map((row) => row.num_dep) }),
    key: (row) => String(row.num_dep),
    preselect: (row) => Boolean(row.comptabilise), // as the legacy: what is still to comptabiliser comes unticked
    text: (row) => `${row.numero || ''} ${row.num_police || ''} ${row.num_imat || ''} ${row.assure || ''} ${row.num_cheq || ''}`,
    amount: 'montant',
    // The journal of the date (as in "Lister"): the dépenses comptabilisées on it, and every one paid up to it and still to
    // comptabiliser (type T, Comptabiliser N), whatever its date, until it is comptabilisé.
    showDone: true,
    journal: true,
    // "Lister" without a company: the dépenses of every company.
    allCompanies: true,
    selection: (keys) => ({ depenses: keys.map(Number) }),
    // No « Comptabiliser » button: a tick comptabilises the dépense at once on the journal date (any date), an untick
    // takes it back out (to comptabiliser again).
    readOnly: true,
    tick: tickExpenses,
    tickItem: (row, coche) => ({ num_dep: row.num_dep, coche }),
    number: (row) => row.num_dep,
    anyDay: true,
    noun: ['dépense', 'dépenses'],
  },
};

// Journal d'encaissement / de dépense of a company on a date: the lines still to comptabiliser, chosen with "Choix";
// "Comptabiliser" records them on that date and shows the feuille de caisse to print.
export default function JournalModal({ kind = 'encaissement', moduleId, onClose }) {
  const config = KINDS[kind];
  const { accessToken } = useAuth();
  const [companies, setCompanies] = useState([]);
  const [compagnie, setCompagnie] = useState('');
  // The journal day: the 15th until the 15th, then the last day of the month (11/11 -> 15/11, 16/11 -> 30/11).
  const [date, setDate] = useState(journalDay);
  // Encaissement: only the quittances a client paid something on (a date de règlement and Réglé > 0).
  // Dépense: the journal of the half month of the date.
  // Both: the journal of the half month of the date, as counted in "Lister" (what is still to declare from an older half
  // month is in that half month's journal).
  const settledParams = () => (config.settled ? { regles: true, periode: true, journal: true } : config.journal ? { journal: true } : {});
  // A line that can be ticked / unticked: every line of the journal d'encaissement of a journal day (15th, end of month),
  // the dépenses not comptabilisées.
  const editable = (row) => (config.tick ? config.anyDay || config.tickAnyDay || isJournalDay(listedFor?.date) : !row.comptabilise);
  const [nature, setNature] = useState(''); // dépense: '' | S | R
  const [showDone, setShowDone] = useState(Boolean(config.showDone));
  const [search, setSearch] = useState('');
  const [state, setState] = useState({ loading: false, error: '', items: [] });
  const [chosen, setChosen] = useState(() => new Set());
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [sheet, setSheet] = useState(null); // the journal printout: { rows, preview }
  const [cashSheet, setCashSheet] = useState(false); // the feuille de caisse of the company on the date
  // "Lister": a window with one line per journal of the half months (Détails; validated with the feuille de caisse).
  const [periodsOpen, setPeriodsOpen] = useState(false);
  const [periodsKey, setPeriodsKey] = useState(0);
  // The lines listed: { compagnie, date, nature }. They are read when the journal opens and when a filter changes.
  const [listedFor, setListedFor] = useState(null);
  // The ticks sent to the server, one after the other in the order of the clicks; the journal is read again once they
  // are all done (not after each one: ticking stays fast)
  const tickQueue = useRef(Promise.resolve());
  const ticksPending = useRef(0);
  const reloadTimer = useRef(null);
  useEffect(() => () => clearTimeout(reloadTimer.current), []);

  useEffect(() => {
    let active = true;
    listJournalCompanies(accessToken)
      .then((rows) => { if (active) setCompanies(rows || []); })
      .catch((requestError) => { if (active) setState((current) => ({ ...current, error: requestError.message })); });
    return () => { active = false; };
  }, [accessToken]);

  useEffect(() => { setListedFor(date ? { compagnie, date, nature, at: Date.now() } : null); }, [compagnie, date, nature]);

  useEffect(() => {
    if (!listedFor) { setState({ loading: false, error: '', items: [] }); setChosen(new Set()); return undefined; }
    let active = true;
    // read again after ticks (quiet): the lines stay shown, no « Chargement… »
    if (!listedFor.quiet) setState((current) => ({ ...current, loading: true, error: '' }));
    Promise.all([
      config.load(accessToken, { compagnie: listedFor.compagnie, date: listedFor.date, nature: listedFor.nature, comptabilises: showDone, ...settledParams(listedFor.date) }),
    ])
      .then(([body]) => {
        if (!active) return;
        const items = body.items || [];
        // read again after ticks: an error of a tick stays shown
        setState((current) => ({ loading: false, error: listedFor.quiet ? current.error : '', items }));
        // ticks clicked while it was read: kept as they are (the journal is read again once they are saved)
        if (!ticksPending.current) setChosen(new Set(items.filter((row) => config.preselect(row)).map(config.key)));
      })
      .catch((requestError) => { if (active) setState({ loading: false, error: requestError.message, items: [] }); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- settledParams only depends on config
  }, [accessToken, config, listedFor, showDone]);
  const list = () => { setPeriodsKey((value) => value + 1); setPeriodsOpen(true); };
  // "Détails" of a journal: its date is listed here (the 15th or the last day of the month).
  const openJournal = (jour) => { setPeriodsOpen(false); if (jour === date) setListedFor({ compagnie, date, nature, at: Date.now() }); else setDate(jour); };
  // A journal validated in the window: the lines listed here are read again.

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') { if (cashSheet) setCashSheet(false); else if (sheet) setSheet(null); else if (periodsOpen) setPeriodsOpen(false); else onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sheet, cashSheet, periodsOpen, onClose]);

  const company = companies.find((item) => String(item.code_compagnie) === String(compagnie));
  const listed = Boolean(listedFor);
  const allListed = listed && !listedFor.compagnie;
  const shown = useMemo(() => {
    const text = search.trim().toLocaleLowerCase();
    return text ? state.items.filter((row) => config.text(row).toLocaleLowerCase().includes(text)) : state.items;
  }, [state.items, search, config]);
  const pending = shown.filter(editable);
  const selected = state.items.filter((row) => editable(row) && chosen.has(config.key(row)));
  const done = state.items.filter((row) => row.comptabilise);
  // "N choisies" and "Total choisi": every line ticked, the ones already comptabilisées in the journal included (the
  // same total as the journal in "Lister").
  const ticked = state.items.filter((row) => chosen.has(config.key(row)));
  const allChosen = pending.length > 0 && pending.every((row) => chosen.has(config.key(row)));
  // Encaissement, as the legacy JEQ: the journal is every line listed (declared on the date and still to declare); its
  // Total général is Solde + Acompte.
  // An acompte still to declare (the quittance not fully paid) is listed but, as in the legacy JEQ, not in the journal.
  const journalRows = shown.filter((row) => !row.hors_journal);
  // The total of the journal is that of its lines ticked (« Choix »): the montant à déclarer on the date.
  const isTicked = (row) => (editable(row) ? chosen.has(config.key(row)) : Boolean(row.comptabilise));
  const declaredRows = journalRows.filter(isTicked);
  const solde = (rows) => sum(rows.filter((row) => row.a_s === 'S'), 'montant');
  const acompte = (rows) => sum(rows.filter((row) => row.a_s === 'A'), 'montant');

  // Encaissement: a tick comptabilises the quittances on the journal date, an untick takes them back out. The box and the
  // totals change at once; the server is told in the background (in the order of the clicks), and the journal is read
  // again once every tick is done. A tick refused is put back, with the error.
  const setTicked = (rows, ticked) => setChosen((current) => {
    const next = new Set(current);
    rows.forEach((row) => (ticked ? next.add(config.key(row)) : next.delete(config.key(row))));
    return next;
  });
  function tick(rows, ticked) {
    if (!config.tick || !listedFor || !rows.length) return;
    const jour = listedFor.date;
    setTicked(rows, ticked);
    setNotice('');
    clearTimeout(reloadTimer.current);
    ticksPending.current += 1;
    tickQueue.current = tickQueue.current.then(async () => {
      try {
        const body = await config.tick(accessToken, jour, rows.map((row) => config.tickItem(row, ticked)));
        const done = ticked ? body.comptabilisees || [] : body.retirees || [];
        const [one, many] = config.noun;
        const what = done.length === 1 ? `${one[0].toUpperCase()}${one.slice(1)} ${done[0]}` : `${done.length} ${many}`;
        setNotice(ticked ? `${what} comptabilisée${done.length > 1 ? 's' : ''} au ${formatDate(jour)}.` : `${what} retirée${done.length > 1 ? 's' : ''} du journal du ${formatDate(jour)} : à déclarer.`);
      } catch (requestError) {
        setTicked(rows, !ticked);
        setState((current) => ({ ...current, error: requestError.message }));
      } finally {
        ticksPending.current -= 1;
        if (ticksPending.current === 0) {
          reloadTimer.current = setTimeout(() => {
            if (ticksPending.current === 0) setListedFor((current) => (current ? { ...current, at: Date.now(), quiet: true } : current));
          }, 700);
        }
      }
    });
  }
  // A « Choix » tick is applied at once (no confirmation).
  const toggle = (row) => {
    const ticked = !chosen.has(config.key(row));
    if (config.tick) { tick([row], ticked); return; }
    setChosen((current) => {
      const next = new Set(current);
      if (ticked) next.add(config.key(row)); else next.delete(config.key(row));
      return next;
    });
  };
  const toggleAll = () => {
    const ticked = !allChosen;
    if (config.tick) {
      const rows = pending.filter((row) => chosen.has(config.key(row)) !== ticked);
      if (!rows.length) return;
      tick(rows, ticked);
      return;
    }
    if (!pending.length) return;
    setChosen((current) => {
      const next = new Set(current);
      pending.forEach((row) => (ticked ? next.add(config.key(row)) : next.delete(config.key(row))));
      return next;
    });
  };

  async function comptabiliser() {
    if (!selected.length) return;
    const message = `Comptabiliser ${selected.length} ligne${selected.length > 1 ? 's' : ''} (${fmt(sum(selected, config.amount))} TND) pour ${company?.nom_compagnie || (compagnie ? 'la compagnie' : 'leurs compagnies')} au ${formatDate(date)} ?`;
    if (!window.confirm(message)) return;
    setSaving(true); setNotice('');
    try {
      // With every company listed, each company's lines go in its own journal.
      const groups = new Map();
      selected.forEach((row) => {
        const code = compagnie || row.code_compagnie;
        groups.set(code, [...(groups.get(code) || []), row]);
      });
      let count = 0;
      for (const [code, rows] of groups) {
        const result = await config.post(accessToken, Number(code), date, rows);
        count += result.comptabilisees;
      }
      const body = await config.load(accessToken, { compagnie, date, nature, comptabilises: true, ...settledParams(date) });
      const items = body.items || [];
      setShowDone(true);
      setState({ loading: false, error: '', items });
      setChosen(new Set(items.filter((row) => config.preselect(row)).map(config.key)));
      setNotice(`${count} ligne${count > 1 ? 's' : ''} comptabilisée${count > 1 ? 's' : ''} au ${formatDate(date)}${groups.size > 1 ? ` (${groups.size} compagnies)` : ''}.`);
      if (company) setCashSheet(true);
    } catch (requestError) {
      setState((current) => ({ ...current, error: requestError.message }));
    } finally {
      setSaving(false);
    }
  }

  // The feuille de caisse validates the lines ticked here (once listed); otherwise every line still to declare.
  const cashSelection = listed && config.selection && !config.tick ? config.selection(selected.filter((row) => !row.comptabilise).map(config.number || config.key)) : undefined;
  // After its validation the journal is read again: the lines declared stay listed, ticked.
  const afterCashValidation = () => { if (listed) setListedFor((current) => ({ ...current, at: Date.now(), quiet: false })); };

  // The feuille: what is comptabilisé on the date, or else a preview of the chosen lines.
  function openSheet() {
    // Encaissement: the whole journal, as the legacy JEQ (not validated while some lines are still to declare).
    // Encaissement: the quittances comptabilisées (ticked) on the date only, so its total is the « Montant à déclarer » shown
    // (the same lines as it: in the journal and ticked; a search typed does not cut the printout)
    if (config.tick && !config.anyDay) setSheet({ rows: state.items.filter((row) => !row.hors_journal && isTicked(row)), preview: false });
    else if (showDone && done.length) setSheet({ rows: done, preview: false });
    else setSheet({ rows: selected, preview: true });
  }

  return <div className="expert-modal-backdrop jrn-backdrop">
    <section className="unpaid-modal jrn-modal" role="dialog" aria-modal="true" aria-labelledby="jrn-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="jrn-title">{config.title}</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content">
        <div className="unpaid-filter-form acompte-filters">
          <label className="acompte-field jrn-company"><span>Compagnie</span>
            <select value={compagnie} onChange={(event) => setCompagnie(event.target.value)} autoFocus>
              <option value="">{config.allCompanies ? 'Toutes les compagnies' : 'Choisir la compagnie…'}</option>
              {companies.map((item) => <option key={item.code_compagnie} value={item.code_compagnie}>{item.nom_compagnie}</option>)}
            </select>
          </label>
          <label className="acompte-field jrn-date"><span>Date</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
          {kind === 'depense' && <label className="acompte-field jrn-date"><span>S/R</span>
            <select value={nature} onChange={(event) => setNature(event.target.value)}>
              <option value="">Tous</option><option value="S">Sinistres</option><option value="R">Ristournes</option>
            </select>
          </label>}
          <label className="acompte-field"><span>Rechercher</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={kind === 'depense' ? 'N° sinistre, police, immatriculation, assuré…' : 'N° quittance, police, assuré…'} /></label>
          <button type="button" className="expert-submit jrn-open" onClick={list} disabled={!date || state.loading}>{state.loading ? 'Chargement…' : 'Lister'}</button>
        </div>

        {state.error && <div className="expert-error unpaid-error" role="alert">{state.error}</div>}
        {notice && <div className="cqi-notice" role="status">{notice}<button type="button" onClick={() => setNotice('')} aria-label="Masquer">×</button></div>}
        <section className="unpaid-results">
          <div className="unpaid-results-heading">
            <div><span>{config.heading}</span><h3>{!listed ? 'Choisissez la date' : state.loading ? 'Chargement…' : `${shown.length} ligne${shown.length > 1 ? 's' : ''} · ${ticked.length} choisie${ticked.length > 1 ? 's' : ''}`}</h3></div>
            <div className="jrn-actions">
              {kind === 'encaissement'
                ? <div className="unpaid-total" aria-label="Montant à déclarer"><small>Montant à déclarer ({declaredRows.length} choisie{declaredRows.length > 1 ? 's' : ''})</small><strong>{fmt(sum(declaredRows, 'montant'))} TND</strong>
                  <small>sur {fmt(sum(journalRows, 'montant'))} listés ({journalRows.length} ligne{journalRows.length > 1 ? 's' : ''})</small></div>
                : <div className="unpaid-total"><small>Total choisi</small><strong>{fmt(sum(ticked, config.amount))} TND</strong></div>}
              <button type="button" className="expert-cancel" onClick={openSheet} disabled={!listed || !listedFor.compagnie || (config.tick ? !(config.anyDay ? state.items.length : state.items.some((row) => !row.hors_journal && isTicked(row))) : !selected.length && !(showDone && done.length))} title={listed && listedFor.compagnie ? undefined : 'Choisissez une compagnie puis « Lister »'}>Imprimer le journal</button>
              <button type="button" className="expert-cancel" onClick={() => setCashSheet(true)} disabled={!company} title={company ? undefined : 'Choisissez une compagnie'}>Feuille de caisse</button>
              {!config.readOnly && <button type="button" className="expert-submit" onClick={comptabiliser} disabled={saving || !selected.length}>{saving ? 'Comptabilisation…' : 'Comptabiliser'}</button>}
            </div>
          </div>
          {config.tick && !config.anyDay && !config.tickAnyDay && listed && !isJournalDay(listedFor.date) && <p className="jrn-offday-legend">Le {formatDate(listedFor.date)} n’est ni le 15, ni le 30, ni le dernier jour du mois : choisissez la date d’un journal pour cocher (comptabiliser) une quittance.</p>}
          {kind === 'encaissement' && !config.tickAnyDay && listed && shown.some((row) => offDay(row, listedFor.date)) && <p className="jrn-offday-legend"><i aria-hidden="true" /> En rouge : quittance déclarée (ou à déclarer) un autre jour que le 15, le 30 ou le dernier jour du mois.</p>}
          {listed && !state.loading && shown.length === 0 ? <div className="unpaid-empty">{kind === 'depense' ? `Aucune dépense à déclarer ${allListed ? '' : 'pour cette compagnie '}à cette date.` : `Aucune quittance déclarée ou à déclarer au ${formatDate(listedFor.date)}${allListed ? '' : ' pour cette compagnie'}.`}</div>
            : listed && <div className="unpaid-table-scroll cqi-scroll jrn-scroll"><table className="unpaid-table jrn-table">
              <thead><tr>
                <th className="cqi-verser"><input type="checkbox" aria-label="Tout choisir" checked={allChosen} onChange={toggleAll} disabled={!pending.length} /> Choix</th>
                {kind === 'encaissement'
                  ? <>{allListed && <th>Compagnie</th>}<th>TC</th><th>N° quittance</th><th>Échéance</th><th>N° contrat</th><th>Agence</th><th className="cqi-number">Prime nette + coût quitt.</th><th className="cqi-number">Solde</th><th className="cqi-number">Acompte</th><th className="cqi-number">Frais</th><th className="cqi-number">Timbre</th><th className="cqi-number">Comm.</th><th>Assuré</th><th className="cqi-number">Réglé</th><th>Dernier règlement</th></>
                  : <>{allListed && <th>Compagnie</th>}<th>N° sinistre / ristourne</th><th>Type</th><th>Date</th><th>N° contrat</th><th>Immatriculation</th><th className="cqi-number">Montant</th><th>Assuré</th><th>Chèque</th></>}
              </tr></thead>
              <tbody>{shown.map((row) => {
                const key = config.key(row);
                const on = editable(row) ? chosen.has(key) : row.comptabilise;
                const red = kind === 'encaissement' && !config.tickAnyDay && offDay(row, listedFor.date);
                const status = kind === 'encaissement' ? receiptStatus(row) : null;
                return <tr key={key} className={`${!editable(row) ? 'is-done' : on ? 'is-chosen' : ''}${red ? ' is-offday' : ''}${row.hors_journal ? ' is-outside' : ''}`} onClick={() => { if (editable(row)) toggle(row); }}
                  title={status ? `${status[0]} : ${status[1]}${row.comptabilise && row.date_comptabilise ? ` Déclarée le ${formatDate(row.date_comptabilise)}.` : ''}` : undefined}>
                  <td className="cqi-verser"><input type="checkbox" checked={on} disabled={!editable(row)} onChange={() => toggle(row)} onClick={(event) => event.stopPropagation()} aria-label={`Choisir ${key}`} /></td>
                  {kind === 'encaissement'
                    ? <>{allListed && <td>{row.nom_compagnie}</td>}<td>{row.tc}</td><td><strong>{row.num_quittance}</strong></td><td>{formatDate(row.echeance)}</td><td>{row.num_police}</td><td>{row.code_agence || '00'}</td>
                      <td className="cqi-number">{fmt(row.prime_cout)}</td><td className="cqi-number">{fmt(row.a_s === 'S' ? row.montant : 0)}</td><td className="cqi-number">{fmt(row.a_s === 'A' ? row.montant : 0)}</td><td className="cqi-number">{fmt(row.frais)}</td><td className="cqi-number">{fmt(row.timbre)}</td>
                      <td className="cqi-number">{fmt(row.comm)}</td><td>{row.assure}{row.hors_journal && <small className="jrn-outside-tag" title="Acompte encore à déclarer : comme dans l’ancien logiciel, il n’entre dans le journal qu’une fois déclaré (cochez-le pour le déclarer).">acompte hors journal</small>}</td>
                      {/* « Réglé »: the prime totale of the quittance; what the client paid in its title */}
                      <td className="cqi-number" title={`Payé par le client : ${fmt(row.regle)}${row.pieces_reglement ? ` · pièce(s) : ${row.pieces_reglement}` : ''}`}>{fmt(row.prime_total ?? row.regle)}</td><td>{formatDate(row.date_reglement)}</td></>
                    : <>{allListed && <td>{row.nom_compagnie}</td>}<td><strong>{row.numero}</strong></td><td>{row.nature === 'R' ? 'Ristourne' : 'Sinistre'}</td><td>{formatDate(row.date_dep)}</td><td>{row.num_police}</td><td>{row.num_imat}</td>
                      <td className="cqi-number">{fmt(row.montant)}</td><td>{row.assure}</td><td>{row.num_cheq}</td></>}
                </tr>;
              })}</tbody>
              {kind === 'encaissement' && <tfoot><tr className="jrn-total-row">
                <td colSpan={allListed ? 7 : 6}>Total à déclarer ({declaredRows.length} ligne{declaredRows.length > 1 ? 's' : ''} choisie{declaredRows.length > 1 ? 's' : ''})</td>
                <td className="cqi-number">{fmt(sum(declaredRows, 'prime_cout'))}</td><td className="cqi-number">{fmt(solde(declaredRows))}</td><td className="cqi-number">{fmt(acompte(declaredRows))}</td>
                <td className="cqi-number">{fmt(sum(declaredRows, 'frais'))}</td><td className="cqi-number">{fmt(sum(declaredRows, 'timbre'))}</td><td className="cqi-number">{fmt(sum(declaredRows, 'comm'))}</td>
                <td colSpan={3}>Total général : <b>{fmt(solde(declaredRows) + acompte(declaredRows))}</b></td>
              </tr></tfoot>}
            </table></div>}
        </section>
      </div>
    </section>

    {periodsOpen && <div className="jrn-periods-backdrop" role="presentation">
      <section className="jrn-periods-window" role="dialog" aria-modal="true" aria-label={`${config.title} · journaux par quinzaine`}>
        <header><h3>{config.title} · journaux par quinzaine</h3><button type="button" className="expert-close" onClick={() => setPeriodsOpen(false)} aria-label="Fermer les journaux">×</button></header>
        <JournalPeriods kind={kind} accessToken={accessToken} date={date} compagnie={compagnie} nature={nature} companyName={company?.nom_compagnie}
          reloadKey={periodsKey} onOpen={openJournal} />
      </section>
    </div>}

    {sheet && <div className="jrn-sheet-backdrop">
      <div className="jrn-sheet-frame">
        <div className="jrn-sheet-tools"><button type="button" className="expert-submit" onClick={() => window.print()}>Imprimer</button><button type="button" className="expert-cancel" onClick={() => setSheet(null)}>Fermer</button></div>
        <article className="jrn-sheet jrn-journal-sheet" style={journalPrintScale(sheet.rows.length)}>
          <header className="jrn-sheet-head">
            <div className="jrn-agency">{AGENCY_PYRAMID.map((line) => <span key={line}>{line}</span>)}</div>
            <div className="jrn-sheet-title">
              <h1>{kind === 'encaissement' ? 'JOURNAL D’ENCAISSEMENT DES QUITTANCES' : 'LISTE DES DÉPENSES (SINISTRE, RISTOURNE)'}</h1>
              <p>{sheet.preview ? 'APERÇU · NON COMPTABILISÉ' : kind === 'encaissement' ? 'NON VALIDÉ' : `Pour la date du ${formatDate(date)}`}</p>
            </div>
            <div className="jrn-agency jrn-printed"><span>Date impression : {formatDate(today())}</span></div>
          </header>
          <div className="jrn-sheet-info">
            {/* the adresse / ville of the company when filled (not the "." of the old data) */}
            <div><strong>{company?.nom_compagnie}</strong>{filled(company?.adresse) && <span>{company.adresse}</span>}{filled(company?.ville) && <span>{company.ville}</span>}</div>
            {kind === 'encaissement'
              ? <div><span>JEQ N° : <b>{date.replaceAll('-', '')}</b></span><span>Journée du : <b>{formatDate(date)}</b></span><span>Code : <b>{company?.code_agent}</b> · Assurance Jemmali</span></div>
              : <div><span>Nom compagnie : <b>{company?.nom_compagnie}</b></span></div>}
          </div>
          {kind === 'encaissement' ? <table className="jrn-sheet-table">
            <thead>
              <tr><th rowSpan={2}>TC</th><th colSpan={3}>Identification de la quittance encaissée</th><th rowSpan={2}>Prime nette + coût quit.</th><th colSpan={2}>Prime</th><th rowSpan={2}>Frais éventuels</th><th rowSpan={2}>Timbre quittance</th><th rowSpan={2}>Comm.</th><th rowSpan={2}>Assuré</th></tr>
              <tr><th>N° quittance</th><th>Échéance</th><th>N° contrat</th><th>Solde</th><th>Acompte</th></tr>
            </thead>
            <tbody>{sheet.rows.map((row) => <tr key={config.key(row)}>
              <td>{row.tc}</td><td>{row.num_quittance}</td><td>{formatDate(row.echeance)}</td><td>{row.num_police}</td><td className="num">{fmt(row.prime_cout)}</td>
              <td className="num">{row.a_s === 'S' ? fmt(row.montant) : fmt(0)}</td><td className="num">{row.a_s === 'A' ? fmt(row.montant) : fmt(0)}</td>
              <td className="num">{fmt(row.frais)}</td><td className="num">{fmt(row.timbre)}</td><td className="num">{fmt(row.comm)}</td><td>{row.assure}</td>
            </tr>)}</tbody>
            <tfoot><tr>
              <td colSpan={4} /><td className="num">{fmt(sum(sheet.rows, 'prime_cout'))}</td>
              <td className="num">{fmt(sum(sheet.rows.filter((row) => row.a_s === 'S'), 'montant'))}</td><td className="num">{fmt(sum(sheet.rows.filter((row) => row.a_s === 'A'), 'montant'))}</td>
              <td className="num">{fmt(sum(sheet.rows, 'frais'))}</td><td className="num">{fmt(sum(sheet.rows, 'timbre'))}</td><td className="num">{fmt(sum(sheet.rows, 'comm'))}</td><td />
            </tr></tfoot>
          </table> : null}
          {kind !== 'encaissement' && <table className="jrn-sheet-table">
            <thead><tr><th>Sinistre / ristourne</th><th>SR</th><th>N° police</th><th>Assuré</th><th>Montant</th><th>D.Com</th><th>N° chèque</th><th>Immatriculation</th></tr></thead>
            <tbody>{sheet.rows.map((row) => <tr key={config.key(row)}>
              <td>{row.numero}</td><td>{row.nature === 'R' ? 'RIS' : 'SIN'}</td><td>{row.num_police}</td><td>{row.assure}</td>
              <td className="num">{fmt(row.montant)}</td><td className="num">{fmt(row.d_com)}</td><td>{row.num_cheq}</td><td>{row.num_imat}</td>
            </tr>)}</tbody>
            <tfoot><tr><td colSpan={4}>Total</td><td className="num">{fmt(sum(sheet.rows, 'montant'))}</td><td className="num">{fmt(sum(sheet.rows, 'd_com'))}</td><td colSpan={2} /></tr></tfoot>
          </table>}
          <p className="jrn-grand-total">Total général : <b>{fmt(sum(sheet.rows, 'montant'))}</b></p>
        </article>
      </div>
    </div>}
    {cashSheet && company && <CashSheet company={company} date={date} selection={listedFor?.compagnie === compagnie && listedFor?.date === date ? cashSelection : undefined}
      onValidated={afterCashValidation} onClose={() => setCashSheet(false)} />}
  </div>;
}
