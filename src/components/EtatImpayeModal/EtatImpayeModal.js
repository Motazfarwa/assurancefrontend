import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { downloadMemoirePdf, fetchMemoirePdf, getClientLinks, getMemoireContacts, getRecoveryRate, getUnpaidStatement, listStatementCompanies, saveFile, sendMemoire } from '../../services/unpaidApi';
import { getClientReglements } from '../../services/reglementClientApi';
import { searchClients } from '../../services/clientApi';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../AgencyUnpaidModal/AgencyUnpaidModal.css';
import './EtatImpayeModal.css';
import { AGENCY } from '../../data/agencyInfo';
import { DEFAULT_MEMOIRE_MESSAGE, DEFAULT_MEMOIRE_SUBJECT, defaultsOf, fillMemoire, langOf, messageKind, templateKey } from '../../data/messageTemplates';
import { getMessageType } from '../../services/fraisApi';
import BulkSendDialog from './BulkSendDialog';
import { forMemoire } from './memoireRows';
import LastSend, { LastSendLine } from '../LastSend/LastSend';
import { listBanques } from '../../services/banqueApi';
import { agenceOfClient, agenceOfVille } from '../../data/agences';
import { completeRib } from '../OrdreVirement/virement';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const amount = (value) => Number(value || 0);
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => new Date().toISOString().slice(0, 10);
// The last day of a month "2027-01" -> "2027-01-31".
export const monthEnd = (month) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10);
};
const DAY = 86400000;
// The month after today's, "2027-01" in December 2026.
export const nextMonth = (day = today()) => {
  const [year, number] = day.slice(0, 7).split('-').map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, '0')}`;
};
// The month of « Période » by default: the current one until the 22nd, the next one after (26/12/2026 -> janvier 2027).
export const periodMonth = (day = today()) => (Number(day.slice(8, 10)) > 22 ? nextMonth(day) : day.slice(0, 7));
// An amount typed as on the screen: « 1 000,500 », « 1000.5 »; null when not a number.
export const parseMontant = (value) => {
  const text = String(value ?? '').replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : null;
};
// « Total client »: only the clients whose total to pay (all their quittances listed) is between min and max (both
// included), or above min when max is null; each client kept with all its quittances.
export function clientsByTotal(rows, min, max = null) {
  const totals = new Map();
  rows.forEach((row) => totals.set(row.code_client, (totals.get(row.code_client) || 0) + amount(row.solde)));
  const kept = (value) => (max == null ? value > min + 0.0005 : value >= min - 0.0005 && value <= max + 0.0005);
  return rows.filter((row) => kept(totals.get(row.code_client)));
}
const initialFilters = {
  code_client: '', nom_client: '', view: 'global', piece: 'avec',
  // TC of the quittances: '' every one, 'C' comptant, 'T' terme
  tc: '',
  // '' débitées et non débitées, 'O' débitées (with a période), 'N' non débitées (comptant still sans période)
  debitee: '',
  dates: false, date_debut: '2020-01-01', date_fin: today(),
  // Période (a month, "2027-01"): the clients with a quittance to pay whose échéance is in that month, each with every
  // quittance still unpaid (the older ones and the later ones too).
  periode: false, mois: periodMonth(),
  // Every client type (particuliers and sociétés), as the legacy report; "Type client" narrows it to one.
  typed: false, type_client: 'P',
  // "Automobile": only the automobile policies (O) or only the others (N), as the mise en demeure groups tell them apart.
  auto: false, automobile: 'O',
  // with "Automobile": Période (du ... au ...): the clients with an automobile (or non automobile) quittance to pay whose
  // échéance is between the two dates, each with every quittance still unpaid (of every branch). By default the next month.
  auto_periode: false, auto_debut: `${nextMonth()}-01`, auto_fin: monthEnd(nextMonth()),
  compagnie: false, code_compagnie: '', mise_en_demeure: false, jours: 15, jours_autres: 60,
  // « Total client »: 'entre' two amounts, or 'sup' (supérieur à) one amount
  montant: false, montant_mode: 'entre', montant_min: '', montant_max: '',
};
// The defaults with today's dates (the screen may stay open from one day / month to the next).
const freshFilters = () => ({ ...initialFilters, date_fin: today(), mois: periodMonth(), auto_debut: `${nextMonth()}-01`, auto_fin: monthEnd(nextMonth()) });
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthLabel = (month) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
// Période: only the clients that have, in that month, a quittance with something left to pay, with all their unpaid
// quittances (of the months before and after it too).
// automobile: 'O' / 'N' only an automobile / non automobile quittance of the month chooses its client ('' any).
// Automobile Période: the clients with an automobile ('O') / non automobile ('N') quittance to pay whose échéance is
// between debut and fin (both included), with all their unpaid quittances.
export function inRange(rows, debut, fin, automobile = '') {
  const due = new Set(rows.filter((row) => {
    const day = String(row.echeance || '').slice(0, 10);
    return day >= debut && day <= fin && amount(row.solde) > 0.0005
      && (!automobile || Boolean(row.automobile) === (automobile === 'O'));
  }).map((row) => row.code_client));
  return rows.filter((row) => due.has(row.code_client));
}
export function inPeriod(rows, month, automobile = '') {
  const due = new Set(rows.filter((row) => String(row.echeance || '').slice(0, 7) === month && amount(row.solde) > 0.0005
    && (!automobile || Boolean(row.automobile) === (automobile === 'O'))).map((row) => row.code_client));
  return rows.filter((row) => due.has(row.code_client));
}
const shiftDate = (iso, days) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10);
const daysLate = (row) => Math.floor((Date.parse(today()) - Date.parse(String(row.echeance).slice(0, 10))) / DAY);
// "T" + "10/2026" as the legacy report prints it; a comptant quittance is just "C".
const termOf = (row) => (row.tc === 'T' && row.periode ? `T${row.periode}` : row.tc || '');
const total = (rows) => rows.reduce((sum, row) => sum + amount(row.solde), 0);
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + amount(row[key]), 0);
const percent = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Taux de recouvrement = (primes exigibles - reste impayé) / primes exigibles: only the rate of this year and of the
// previous one, of the company chosen (all the companies when none is).
export const RecoveryRate = ({ rate }) => <div className="eti-recovery" aria-label="Taux de recouvrement">
  <span>Taux de recouvrement {rate.annee}{rate.compagnie ? ` · ${rate.compagnie}` : ''}</span>
  <strong>{rate.taux == null ? '—' : `${percent.format(rate.taux)} %`}</strong>
  {rate.precedente && <em className="eti-recovery-before">Taux {rate.precedente.annee} : <b>{rate.precedente.taux == null ? '—' : `${percent.format(rate.precedente.taux)} %`}</b></em>}
</div>;
// summary: [label, amount] lines printed under the date (the mise en demeure totals, on its first page);
// recovery: the taux de recouvrement of the statement's scope; filtres: [label, value] of the criteria chosen, printed
// at the top of every page (the dates first).
const FiltersContext = createContext([]);
function CriteriaLine() {
  const filtres = useContext(FiltersContext);
  if (!filtres.length) return null;
  return <p className="eti-criteria" aria-label="Critères">{filtres.map(([label, value]) => <span key={label}>{label} : <b>{value}</b></span>)}</p>;
}
// criteria: false on a mémoire de règlement (sent to the client: no criteria line).
const letterhead = (title, summary, recovery, criteria = true) => <div className="eti-letterhead">
  <address>{AGENCY.map((line) => <span key={line}>{line}</span>)}</address>
  <div className="eti-head-side">
    <span className="eti-date">Date : <b>{formatDate(today())}</b></span>
    {recovery && <RecoveryRate rate={recovery} />}
    {summary && <table className="eti-summary"><tbody>{summary.map(([label, value], index) => <tr key={label} className={index === summary.length - 1 ? 'is-total' : ''}><td>{label}</td><td>{money.format(value)} TND</td></tr>)}</tbody></table>}
  </div>
  {criteria && <CriteriaLine />}
  <h3>{title}</h3>
</div>;
// Rows (already sorted by code client, compagnie, échéance) grouped by client, then, for the mémoire, by compagnie.
function byClient(rows) {
  const groups = [];
  rows.forEach((row) => {
    let group = groups[groups.length - 1];
    if (!group || group.code_client !== row.code_client) { group = { ...row, rows: [] }; groups.push(group); }
    group.rows.push(row);
  });
  return groups;
}
function byCompany(rows) {
  const groups = new Map();
  rows.forEach((row) => {
    const name = row.nom_compagnie || 'Sans compagnie';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  });
  return [...groups.entries()];
}
// Printed under « Total client » on the mémoire de règlement (the same text is on the PDF sent, memoire.py). The RIB is
// the N° compte bancaire of the compagnie's account in « Gestion des banques » (active, technique, of that compagnie).
export const MEMOIRE_REMARQUE = [
  'Nous vous informons que vous avez la possibilité de régler votre/vos prime(s) d’assurance par virement bancaire, en utilisant les coordonnées du compte ci-dessous :',
  'RIB',
  'Nous vous prions de bien vouloir nous transmettre une copie de l’ordre de virement afin de nous permettre d’identifier votre règlement.',
  'Nous vous remercions pour votre confiance et restons à votre entière disposition pour tout renseignement complémentaire.',
];

// Etat des impayés: quittances still unpaid, "avec pièce" (a cheque / traite en instance covers them, the solde is what it
// leaves) or "sans pièce" (nothing given yet, solde > 0). The modal only takes the criteria; "Aperçu" opens the preview page:
// "Global" lists the quittances by client, "Détaillé" the mémoire de règlement of each client by compagnie. A client asked
// for by code gets its mémoire de règlement only, and so do its liens, each in its own dossier.
export default function EtatImpayeModal({ onClose, moduleId = '340' }) {
  const { accessToken } = useAuth();
  const [filters, setFilters] = useState(freshFilters);
  const [companies, setCompanies] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(null); // { items, limit, detail, sans, groups? }: the report being shown
  // Mise en demeure: two groups, the automobile particuliers past "jours" days and the others past "jours_autres" days.
  const relance = filters.mise_en_demeure;
  // "Automobile" with its Période: the clients are chosen by their quittances of the month, all their quittances kept
  const autoPeriode = filters.auto && filters.auto_periode && !relance;
  const chosen = (rows) => {
    const inMonth = filters.periode ? inPeriod(rows, filters.mois) : rows;
    return autoPeriode ? inRange(inMonth, filters.auto_debut, filters.auto_fin, filters.automobile) : inMonth;
  };

  useEffect(() => {
    listStatementCompanies(accessToken).then((body) => setCompanies(body.items || [])).catch(() => setCompanies([]));
  }, [accessToken]);

  // A typed code brings the client's name, as in the legacy screen.
  useEffect(() => {
    const code = filters.code_client.trim();
    if (!code) return undefined;
    let active = true;
    const timer = window.setTimeout(() => {
      getClientReglements(accessToken, code)
        .then((body) => { if (active && body.client) setFilters((current) => ({ ...current, nom_client: (body.client.nom_client || '').trim() })); })
        .catch(() => {});
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [accessToken, filters.code_client]);

  // The name only filters when no code is typed. In relance every client type is read (the "Autres" group holds the
  // sociétés too). "Entre deux dates" bounds the échéance; without it, relance keeps the échéances at least as old as
  // the shorter of the two delays.
  const query = () => {
    const overdue = shiftDate(today(), -Math.min(Number(filters.jours), Number(filters.jours_autres)));
    return {
      code_client: filters.code_client.trim(),
      nom_client: filters.code_client.trim() ? '' : filters.nom_client.trim(),
      piece: filters.piece,
      tc: filters.tc,
      debitee: filters.debitee,
      // Période: every échéance (the month only chooses the clients); else "Entre deux dates".
      date_debut: !filters.periode && !autoPeriode && filters.dates ? filters.date_debut : '',
      // In relance the échéance is also at least as old as the shorter delay, dates ticked or not.
      date_fin: (() => {
        const fin = filters.periode || autoPeriode ? '' : filters.dates ? filters.date_fin : '';
        return relance && (!fin || fin > overdue) ? overdue : fin;
      })(),
      // Type client when ticked, except in mise en demeure (its "Autres" group holds the sociétés too) and when one client
      // is asked for by code or name.
      type_client: filters.typed && !relance && !filters.code_client.trim() && !filters.nom_client.trim() ? filters.type_client : '',
      code_compagnie: filters.compagnie ? filters.code_compagnie : '',
      // not in mise en demeure: its two groups already split automobile particuliers and the others
      // with its Période every quittance of the clients is read (the month's automobile ones only choose them)
      automobile: filters.auto && !relance && !autoPeriode ? filters.automobile : '',
    };
  };
  // The client's dossier, then one per lien (its own Lien and the clients whose Lien it is) that has impayés, read with
  // the same criteria. The client's own dossier is kept even when empty, so its liens can still be reached.
  async function linkedDossiers(code, items) {
    let links = { client: { code_client: code, nom_client: filters.nom_client }, liens: [] };
    try { links = await getClientLinks(accessToken, code); } catch { /* no lien: the client alone */ }
    const others = [];
    for (let start = 0; start < links.liens.length; start += 6) {
      const batch = links.liens.slice(start, start + 6);
      // eslint-disable-next-line no-await-in-loop
      const bodies = await Promise.all(batch.map((lien) => getUnpaidStatement(accessToken, { ...query(), code_client: lien.code_client })));
      batch.forEach((lien, index) => {
        const rows = chosen(bodies[index].items || []);
        if (rows.length) others.push({ ...lien, items: rows });
      });
    }
    return [{ ...links.client, relation: 'client', items }, ...others];
  }

  async function apercu() {
    if (filters.periode && !/^\d{4}-\d{2}$/.test(filters.mois || '')) { setError('Choisissez le mois de la période.'); return; }
    if (autoPeriode && !(filters.auto_debut && filters.auto_fin)) { setError('Choisissez les dates de début et de fin de la période automobile.'); return; }
    if (autoPeriode && filters.auto_debut > filters.auto_fin) { setError('La date de début de la période automobile doit précéder la date de fin.'); return; }
    if (!filters.periode && filters.dates && filters.date_debut && filters.date_fin && filters.date_debut > filters.date_fin) { setError('La date de début doit précéder la date de fin.'); return; }
    const jours = Number(filters.jours);
    const joursAutres = Number(filters.jours_autres);
    if (relance && ![jours, joursAutres].every((value) => Number.isInteger(value) && value >= 1 && value <= 365)) { setError('Le nombre de jours doit être entre 1 et 365.'); return; }
    // « Total client » (not for one client asked for by code: its mémoire and its liens are shown whatever their total)
    const byTotal = filters.montant && !filters.code_client.trim();
    const minimum = parseMontant(filters.montant_min);
    const maximum = filters.montant_mode === 'entre' ? parseMontant(filters.montant_max) : null;
    if (byTotal && minimum == null) { setError(filters.montant_mode === 'entre' ? 'Saisissez le montant minimum du total client.' : 'Saisissez le montant du total client.'); return; }
    if (byTotal && filters.montant_mode === 'entre' && maximum == null) { setError('Saisissez le montant maximum du total client.'); return; }
    if (byTotal && maximum != null && minimum > maximum) { setError('Le montant minimum doit être inférieur au montant maximum.'); return; }
    setLoading(true);
    setError('');
    try {
      const params = query();
      // The company chosen, named on the état and on its taux de recouvrement.
      const compagnie = params.code_compagnie ? (companies.find((item) => String(item.id) === String(params.code_compagnie))?.label || '') : '';
      // The taux de recouvrement of the company chosen, else of every company (the report is shown without it if it fails).
      const [body, rate] = await Promise.all([
        getUnpaidStatement(accessToken, params),
        getRecoveryRate(accessToken, { code_compagnie: params.code_compagnie }).catch(() => null),
      ]);
      const recovery = rate ? { ...rate, compagnie } : null;
      // Mise en demeure: automobile particuliers past "jours" days; every other quittance (particulier non automobile,
      // société) past "jours_autres" days. "Entre deux dates" only narrows the échéances: the delays still apply.
      const autoParticulier = (row) => row.type_client === 'P' && row.automobile;
      // Every overdue quittance, with the report's solde: "Avec pièce", net of the pièces en instance (listed under
      // Pièce(s)), so each group's Total général is its total net of the pièces en instance.
      const owed = byTotal ? clientsByTotal(chosen(body.items || []), minimum, maximum) : chosen(body.items || []);
      const range = filters.periode ? ` (PÉRIODE ${monthLabel(filters.mois).toUpperCase()})` : filters.dates ? ` (ÉCHÉANCES DU ${formatDate(filters.date_debut)} AU ${formatDate(filters.date_fin)})` : '';
      const groups = relance ? [
        { title: `AUTOMOBILE PARTICULIERS — IMPAYÉS DE PLUS DE ${jours} JOURS${range}`, rows: owed.filter((row) => autoParticulier(row) && daysLate(row) >= jours) },
        { title: `AUTRES — IMPAYÉS DE PLUS DE ${joursAutres} JOURS${range}`, rows: owed.filter((row) => !autoParticulier(row) && daysLate(row) >= joursAutres) },
      ] : null;
      const items = groups ? groups.flatMap((group) => group.rows) : owed;
      // One client asked for by code: its mémoire de règlement, then those of its liens, each in its own dossier.
      const dossiers = !relance && filters.code_client.trim() ? await linkedDossiers(filters.code_client.trim(), items) : null;
      const filtres = [
        ...(filters.periode ? [['Période', monthLabel(filters.mois)]] : []),
        ['Échéances', params.date_debut && params.date_fin ? `du ${formatDate(params.date_debut)} au ${formatDate(params.date_fin)}`
          : params.date_fin ? `jusqu’au ${formatDate(params.date_fin)}` : 'toutes'],
        ...(filters.code_client.trim() ? [['Client', `${filters.code_client.trim()} ${filters.nom_client.trim()}`.trim()]]
          : params.nom_client ? [['Client', params.nom_client]] : []),
        ...(relance ? [['Mise en demeure', `${jours} jours (auto particuliers) · ${joursAutres} jours (autres)`]] : [['Affichage', filters.view === 'detail' ? 'Détaillé' : 'Global']]),
        ['Pièce', filters.piece === 'sans' ? 'Sans pièce' : 'Avec pièce'],
        ['Quittances', `${{ C: 'Comptant', T: 'Terme' }[params.tc] || 'Tous'}${{ O: ' · débitées', N: ' · non débitées' }[params.debitee] || ''}`],
        ['Compagnie', compagnie || 'Toutes'],
        ...(params.type_client ? [['Type client', params.type_client === 'S' ? 'Société' : 'Particulier']] : []),
        ...(params.automobile ? [['Branche', params.automobile === 'O' ? 'Automobile' : 'Non automobile']] : []),
        ...(byTotal ? [['Total client', maximum == null ? `supérieur à ${money.format(minimum)} TND` : `entre ${money.format(minimum)} et ${money.format(maximum)} TND`]] : []),
        ...(autoPeriode ? [[`Période ${filters.automobile === 'O' ? 'automobile' : 'non automobile'}`, `du ${formatDate(filters.auto_debut)} au ${formatDate(filters.auto_fin)} (toutes les quittances de ces clients)`]] : []),
      ];
      // Global and Détaillé: the clients with something to pay only (as the preview shows them).
      const toPay = !relance && !dossiers ? byClient(items).some((client) => total(client.rows) > 0.0005) : items.length > 0;
      if (dossiers ? !dossiers.some((dossier) => dossier.items.length) : !toPay) setError('Aucune quittance impayée ne correspond aux critères.');
      else setPreview({ filtres, items, limit: body.limit, detail: !relance && filters.view === 'detail', sans: filters.piece === 'sans', groups, dossiers, recovery, compagnie,
        criteria: { piece: params.piece, date_debut: params.date_debut, date_fin: params.date_fin, code_compagnie: params.code_compagnie, tc: params.tc, automobile: params.automobile } });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  const set = (patch) => setFilters((current) => ({ ...current, ...patch }));
  const update = (event) => {
    const { name, type, checked, value } = event.target;
    set({ [name]: type === 'checkbox' ? checked : value, ...(name === 'code_client' && !value.trim() ? { nom_client: '' } : {}) });
    setError('');
  };
  // Nom client typed: the matching clients proposed; the one chosen is searched by its code (and its liens), as a code typed.
  const [nameMatches, setNameMatches] = useState({ open: false, items: [], active: -1 });
  const nameTimer = useRef(null);
  const latestName = useRef('');
  function typeName(event) {
    update(event);
    const typed = event.target.value.trim();
    latestName.current = typed;
    clearTimeout(nameTimer.current);
    if (typed.length < 3) { setNameMatches({ open: false, items: [], active: -1 }); return; }
    nameTimer.current = setTimeout(async () => {
      try {
        const items = await searchClients(accessToken, typed, 12);
        if (latestName.current === typed) setNameMatches({ open: items.length > 0, items, active: -1 });
      } catch { setNameMatches({ open: false, items: [], active: -1 }); }
    }, 350);
  }
  function chooseName(client) {
    setNameMatches({ open: false, items: [], active: -1 });
    set({ code_client: client.clientCode, nom_client: client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ') });
    setError('');
  }
  function nameKeys(event) {
    if (!nameMatches.open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setNameMatches((current) => ({ ...current, active: (current.active + step + current.items.length) % current.items.length }));
    } else if (event.key === 'Enter' && nameMatches.active >= 0) {
      event.preventDefault();
      chooseName(nameMatches.items[nameMatches.active]);
    } else if (event.key === 'Escape') setNameMatches((current) => ({ ...current, open: false }));
  }
  const detail = filters.view === 'detail';
  const sans = filters.piece === 'sans';

  if (preview) return <EtatImpayePreview {...preview} onBack={() => setPreview(null)} onClose={onClose} />;

  return <div className="expert-modal-backdrop eti-backdrop">
    <section className="unpaid-modal eti-modal" role="dialog" aria-modal="true" aria-labelledby="eti-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>RECOUVREMENT · MODULE {moduleId}</span><h2 id="eti-title">Etat des impayés agence</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="unpaid-content">
        <div className="unpaid-filter-form eti-filters">
          <div className="eti-row">
            <label className="eti-field eti-code"><span>Code client</span><input name="code_client" value={filters.code_client} onChange={update} maxLength={8} placeholder="Tous" /></label>
            <label className="eti-field eti-name"><span>Nom client</span><input name="nom_client" value={filters.nom_client} onChange={typeName} onKeyDown={nameKeys} autoComplete="off" maxLength={30} placeholder="Tous les clients" readOnly={Boolean(filters.code_client.trim())}
              onBlur={() => setTimeout(() => setNameMatches((current) => ({ ...current, open: false })), 150)} />
              {nameMatches.open && !filters.code_client.trim() && <ul className="eti-name-matches" role="listbox" aria-label="Clients correspondants">
                {nameMatches.items.map((client, index) => <li key={client.clientCode} role="option" aria-selected={index === nameMatches.active} className={index === nameMatches.active ? 'is-active' : undefined}
                  onMouseDown={(event) => { event.preventDefault(); chooseName(client); }}><b>{client.clientCode}</b> {client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ')}</li>)}
              </ul>}</label>
            <div className="eti-buttons">
              <button type="button" className="expert-submit" onClick={apercu} disabled={loading}>{loading ? 'Préparation…' : 'Aperçu'}</button>
              <button type="button" className="expert-cancel" onClick={() => setFilters(freshFilters())}>Effacer</button>
            </div>
          </div>
          <div className="eti-row">
            <fieldset className="unpaid-filter-set unpaid-choice"><legend>Affichage</legend>
              <label><input type="radio" name="view" value="detail" checked={detail} onChange={update} /> Détaillé</label>
              <label><input type="radio" name="view" value="global" checked={!detail} onChange={update} /> Global</label>
            </fieldset>
            <fieldset className="unpaid-filter-set unpaid-choice"><legend>Pièce</legend>
              <label><input type="radio" name="piece" value="avec" checked={!sans} onChange={update} /> Avec pièce</label>
              <label><input type="radio" name="piece" value="sans" checked={sans} onChange={update} /> Sans pièce</label>
            </fieldset>
            <fieldset className="unpaid-filter-set unpaid-choice"><legend>Quittances</legend>
              <label><input type="radio" name="tc" value="" checked={!filters.tc} onChange={update} /> Tous</label>
              <label><input type="radio" name="tc" value="C" checked={filters.tc === 'C'} onChange={update} /> Comptant</label>
              <label><input type="radio" name="tc" value="T" checked={filters.tc === 'T'} onChange={update} /> Terme</label>
              <span className="eti-debit" role="group" aria-label="Débit">
                <label><input type="radio" name="debitee" value="" checked={!filters.debitee} onChange={update} /> Débitées et non débitées</label>
                <label><input type="radio" name="debitee" value="O" checked={filters.debitee === 'O'} onChange={update} /> Débitées</label>
                <label><input type="radio" name="debitee" value="N" checked={filters.debitee === 'N'} onChange={update} /> Non débitées</label>
              </span>
            </fieldset>
            <fieldset className="unpaid-filter-set eti-dates"><legend><label><input type="checkbox" name="dates" checked={filters.dates && !filters.periode} onChange={update} disabled={filters.periode} /> Entre deux dates</label></legend>
              <label className="eti-field"><span>Date début</span><input type="date" name="date_debut" value={filters.date_debut} onChange={update} disabled={!filters.dates || filters.periode} /></label>
              <label className="eti-field"><span>Date fin</span><input type="date" name="date_fin" value={filters.date_fin} onChange={update} disabled={!filters.dates || filters.periode} /></label>
            </fieldset>
            <fieldset className="unpaid-filter-set eti-dates"><legend><label><input type="checkbox" name="periode" checked={filters.periode} onChange={update} /> Période <span className="eti-periode-note">(ayant au moins une quittance durant ce mois)</span></label></legend>
              <label className="eti-field"><span>Mois</span><input type="month" name="mois" value={filters.mois} onChange={update} disabled={!filters.periode} /></label>
            </fieldset>
          </div>
          <div className="eti-row">
            <div className="eti-checks">
              <label className="eti-check"><input type="checkbox" name="compagnie" checked={filters.compagnie} onChange={update} /> Compagnie :
                <select name="code_compagnie" value={filters.code_compagnie} onChange={update} disabled={!filters.compagnie}>
                  <option value="">Toutes</option>
                  {companies.map((company) => <option key={company.id} value={company.id}>{company.label}</option>)}
                </select>
              </label>
              {!relance && <fieldset className="unpaid-filter-set unpaid-choice"><legend><label><input type="checkbox" name="typed" checked={filters.typed} onChange={update} /> Type client</label></legend>
                <label><input type="radio" name="type_client" value="P" checked={filters.type_client === 'P'} onChange={update} disabled={!filters.typed} /> Particulier</label>
                <label><input type="radio" name="type_client" value="S" checked={filters.type_client === 'S'} onChange={update} disabled={!filters.typed} /> Société</label>
              </fieldset>}
              {!relance && <fieldset className="unpaid-filter-set unpaid-choice"><legend><label><input type="checkbox" name="auto" checked={filters.auto} onChange={update} /> Automobile</label></legend>
                <label><input type="radio" name="automobile" value="O" checked={filters.automobile === 'O'} onChange={update} disabled={!filters.auto} /> Automobile</label>
                <label><input type="radio" name="automobile" value="N" checked={filters.automobile === 'N'} onChange={update} disabled={!filters.auto} /> Non automobile</label>
                <span className="eti-auto-periode">
                  <label><input type="checkbox" name="auto_periode" checked={filters.auto_periode} onChange={update} disabled={!filters.auto} /> Période</label>
                  <label>Du <input type="date" name="auto_debut" aria-label="Début de la période automobile" value={filters.auto_debut} onChange={update} disabled={!filters.auto || !filters.auto_periode} /></label>
                  <label>Au <input type="date" name="auto_fin" aria-label="Fin de la période automobile" value={filters.auto_fin} onChange={update} disabled={!filters.auto || !filters.auto_periode} /></label>
                </span>
              </fieldset>}
              <fieldset className="unpaid-filter-set unpaid-choice eti-total"><legend><label><input type="checkbox" name="montant" checked={filters.montant && !filters.code_client.trim()} onChange={update} disabled={Boolean(filters.code_client.trim())} /> Total client</label></legend>
                <label><input type="radio" name="montant_mode" value="entre" checked={filters.montant_mode === 'entre'} onChange={update} disabled={!filters.montant} /> Entre</label>
                <label><input type="radio" name="montant_mode" value="sup" checked={filters.montant_mode === 'sup'} onChange={update} disabled={!filters.montant} /> Supérieur à</label>
                <span className="eti-total-amounts">
                  <input name="montant_min" inputMode="decimal" placeholder={filters.montant_mode === 'entre' ? 'Minimum' : 'Montant'} aria-label={filters.montant_mode === 'entre' ? 'Total client minimum' : 'Total client supérieur à'} value={filters.montant_min} onChange={update} disabled={!filters.montant} />
                  {filters.montant_mode === 'entre' && <>et<input name="montant_max" inputMode="decimal" placeholder="Maximum" aria-label="Total client maximum" value={filters.montant_max} onChange={update} disabled={!filters.montant} /></>}
                  TND
                </span>
              </fieldset>
              <div className="eti-check">
                <label className="eti-check"><input type="checkbox" name="mise_en_demeure" checked={filters.mise_en_demeure} onChange={update} /> Mise en demeure</label>
                {relance && <label className="eti-check eti-days">Nombre jours<input type="number" name="jours" min={1} max={365} value={filters.jours} onChange={update} /> jours (auto particuliers)</label>}
                {relance && <label className="eti-check eti-days">Autres<input type="number" name="jours_autres" min={1} max={365} value={filters.jours_autres} onChange={update} /> jours</label>}
              </div>
            </div>
          </div>
        </div>

        {error && <div className="expert-error unpaid-error" role="alert">{error}</div>}
      </div>
    </section>
  </div>;
}

// The preview page (as the legacy report viewer): a toolbar, then the report on paper sheets; "Imprimer" prints only them.
// One "Etat des impayées" sheet: the quittances by client, with what the client already paid on them (its règlements) and
// client and general totals. "Avec pièce": a line whose pièces leave a solde to pay is shown in red.
function StatementPage({ title, rows, sans, summary, recovery }) {
  const clients = useMemo(() => byClient(rows), [rows]);
  const span = sans ? 2 : 3;
  return <article className="eti-page">
    {letterhead(title, summary, recovery)}
    {rows.length ? <div className="eti-scroll"><table className="eti-table">
      <thead><tr><th>N° Police</th><th>TC</th><th>Échéance</th><th className="eti-num">Prime</th><th className="eti-num">Réglé</th><th className="eti-num">Solde</th><th>N° quittance</th>{!sans && <th>Pièce(s)</th>}<th>Observation</th></tr></thead>
      {clients.map((client) => <tbody key={client.code_client}>
        <tr className="eti-client"><td colSpan={sans ? 8 : 9}>Code client : <b>{client.code_client}</b><span>Nom client : <b>{client.nom_client || '—'}</b></span></td></tr>
        {client.rows.map((row) => <tr key={row.num_quittance} className={!sans && amount(row.solde) > 0.0005 ? 'is-due' : undefined}>
          <td data-label="N° Police">{row.num_int}</td><td data-label="TC">{termOf(row)}</td><td data-label="Échéance">{formatDate(row.echeance)}</td>
          <td data-label="Prime" className="eti-num">{money.format(amount(row.montant_quittance))}</td>
          <td data-label="Réglé" className="eti-num" title={row.date_reglement ? `Dernier règlement le ${formatDate(row.date_reglement)}` : undefined}>{money.format(amount(row.regle))}</td>
          <td data-label="Solde" className="eti-num">{money.format(amount(row.solde))}</td>
          <td data-label="N° quittance">{row.num_quittance}</td>{!sans && <td data-label="Pièce(s)">{row.pieces}</td>}<td data-label="Observation">{row.observation}</td>
        </tr>)}
        <tr className="eti-subtotal"><td colSpan={4}>Total client</td><td className="eti-num">{money.format(sumOf(client.rows, 'regle'))}</td><td className="eti-num">{money.format(total(client.rows))}</td><td colSpan={span} /></tr>
      </tbody>)}
      <tfoot><tr className="eti-grand"><td colSpan={4}>Total général</td><td className="eti-num">{money.format(sumOf(rows, 'regle'))}</td><td className="eti-num">{money.format(total(rows))}</td><td colSpan={span} /></tr></tfoot>
    </table></div> : <p className="eti-empty">Aucune quittance impayée dans ce groupe.</p>}
  </article>;
}

// One client's "Mémoire de règlement": its unpaid quittances by compagnie.
// The accounts of « Gestion des banques », read once by the preview.
const BanquesContext = createContext([]);
export function accountOf(banques, codeCompagnie) {
  if (codeCompagnie == null || codeCompagnie === '') return null;
  const account = banques
    .filter((bank) => !bank.archive && (bank.type_dep || 'T') === 'T' && String(bank.code_compagnie) === String(codeCompagnie) && String(bank.num_compte_b || '').trim())
    .sort((a, b) => String(a.code_banque).localeCompare(String(b.code_banque)))[0];
  if (!account) return null;
  // « Bénéficiaire » and « Banque de l'agence » of Gestion des banques; empty: Assurance Jemmali, and Attijari Bank for an
  // account held there (as company_rib of memoire.py)
  const beneficiaire = String(account.prenom_proprietaire || '').trim() || 'Assurance Jemmali';
  // the whole RIB (20 digits): the Attijari accounts are kept without the code of the bank (04) and sometimes without
  // the key (076 161 00949921 46 -> 0407 6161 0094 9921 4664), as complete_rib of memoire.py; else as kept
  const kept = String(account.num_compte_b).trim();
  const attijari = /ATTIJ/i.test(`${account.code_banque || ''} ${account.nom_banque || ''}`) && !/[^\d\s-]/.test(kept);
  return { rib: (attijari && completeRib(kept, true)) || kept, beneficiaire, banque: String(account.nom_proprietaire || '').trim() || bankName(account) };
}
// The agency of a client (src/data/agences.js): the one it is rattaché to in its file (« agence » given by the API), else
// the one of the ville of its mémoire.
export { agenceOfVille };
// The users who choose the agency of the mémoires de règlement: the administrator and Bouazzi (« Bouazzi M. », however
// it is written: case, dot, spaces).
const AGENCE_USERS = ['bouazzi'];
export function canChooseAgence(user) {
  if (!user) return false;
  const name = String(user.username || user.name || '').toLowerCase().replace(/[^a-z]/g, '');
  return Boolean(user.isAdmin) || name === 'admin' || AGENCE_USERS.some((key) => name === key || name === `${key}m`);
}

export const AGENCE_CHOICES = [['', 'Toutes les agences'], ['tunis', 'Agence Tunis'], ['hammamet', 'Agence Hammamet']];

// The RIB as printed on the mémoire: its digits by 4, separated by a space (0407 6161 0094 9921 4664), as in Gestion des
// banques; a N° holding letters
// (an old partial one, « ATB 20 1107 0090 33 ») as kept. As rib_display of memoire.py.
export function ribDisplay(rib) {
  const value = String(rib || '').trim();
  const digits = value.replace(/\D/g, '');
  if (!digits || /[^\d\s-]/.test(value)) return value;
  return digits.match(/.{1,4}/g).join(' ');
}
// « Attijari Bank » only for an account held there (its name in Gestion des banques, or a RIB starting with 04, the code of
// Attijari): the compte ASTREE is at the ATB, the line is then left out. As bank_name of memoire.py.
function bankName(account) {
  const rib = String(account.num_compte_b || '').replace(/\D/g, '');
  return /ATTIJ/i.test(`${account.code_banque || ''} ${account.nom_banque || ''}`) || (rib.length === 20 && rib.startsWith('04')) ? 'Attijari Bank' : '';
}

function MemoirePage({ client: shown }) {
  const banques = useContext(BanquesContext);
  const client = { ...shown, rows: forMemoire(shown.rows) };
  // every compagnie of the client is on its mémoire (its total is the état's), but one RIB only: that of the compagnie
  // with the highest Total compagnie (a tie: the first table); without an account in Gestion des banques, the next
  // highest with one (no RIB made up). As company_ribs of memoire.py.
  const accounts = byCompany(client.rows)
    .map(([name, rows]) => [name, accountOf(banques, rows.find((row) => row.code_compagnie != null)?.code_compagnie), total(rows)])
    .filter(([, account]) => account)
    .sort((a, b) => b[2] - a[2])
    .slice(0, 1);
  return <article className="eti-page">
    {letterhead('MÉMOIRE DE RÈGLEMENT', null, null, false)}
    <dl className="eti-client-card">
      <dt>Client</dt><dd><b>{client.code_client}</b>&nbsp;&nbsp;{client.nom_client}</dd>
      <dt>Adresse</dt><dd>{client.adresse || '—'}</dd>
      <dt>Ville</dt><dd>{client.ville || '—'}</dd>
      <dt>Code postal</dt><dd>{client.cp ?? '—'}</dd>
    </dl>
    {byCompany(client.rows).map(([name, rows]) => {
      // automobile policies (Nature Tarif « A » of their branch): their immatriculation is shown
      const auto = rows.some((row) => row.nature_auto);
      return <section key={name} className="eti-company">
      <h4>Compagnie : {name}</h4>
      {/* fixed column widths (eti-memoire-table): the same on every compagnie and every mémoire; the Immatriculation
          between Risque and Observation */}
      <div className="eti-scroll"><table className={`eti-table eti-memoire-table${auto ? ' is-auto' : ''}`}>
        <colgroup><col className="c-police" /><col className="c-tc" /><col className="c-date" /><col className="c-money" /><col className="c-money" /><col className="c-risque" />{auto && <col className="c-imat" />}<col className="c-obs" /></colgroup>
        <thead><tr><th>N° Police</th><th>TC</th><th>Échéance</th><th className="eti-num">Prime</th><th className="eti-num">Solde</th><th>Risque</th>{auto && <th>Immatriculation</th>}<th>Observation</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.num_quittance}>
          <td data-label="N° Police">{row.num_int}</td><td data-label="TC">{termOf(row)}</td><td data-label="Échéance">{formatDate(row.echeance)}</td>
          <td data-label="Prime" className="eti-num">{money.format(amount(row.montant_quittance))}</td><td data-label="Solde" className="eti-num">{money.format(amount(row.solde))}</td>
          <td data-label="Risque">{row.risque}</td>{auto && <td data-label="Immatriculation">{row.immatriculation || (row.nature_auto ? '—' : '')}</td>}<td data-label="Observation">{row.observation}</td>
        </tr>)}</tbody>
        <tfoot><tr className="eti-subtotal"><td colSpan={4}>Total compagnie</td><td className="eti-num">{money.format(total(rows))}</td><td colSpan={auto ? 3 : 2} /></tr></tfoot>
      </table></div>
    </section>;
    })}
    <p className="eti-client-total">Total client <b>{money.format(total(client.rows))}</b></p>
    {/* no account of the compagnie in Gestion des banques: no virement note (no RIB made up) */}
    {accounts.length > 0 && <div className="eti-remarque" aria-label="Règlement par virement">
      <p>{MEMOIRE_REMARQUE[0]}</p>
      {/* the boxes of the one account: Bénéficiaire, Banque, RIB */}
      {accounts.map(([name, account]) => <dl key={name} className="eti-compte" aria-label={`Compte ${name}`}>
        <div><dt>Bénéficiaire</dt><dd>{account.beneficiaire}</dd></div>
        {account.banque && <div><dt>Banque</dt><dd>{account.banque}</dd></div>}
        <div className="eti-compte-rib"><dt>RIB</dt><dd>{ribDisplay(account.rib)}</dd></div>
      </dl>)}
      <p>{MEMOIRE_REMARQUE[2]}</p>
      <p>{MEMOIRE_REMARQUE[3]}</p>
    </div>}
  </article>;
}

const RELATIONS = { client: 'Client recherché', lien: 'Son lien', lie: 'Client lié' };

// "Envoyer par email" / "Envoyer par WhatsApp": the mémoire de règlement of the client shown, as a PDF (made by the server
// from the same criteria), with a message. The addresses offered are those of the client file; they can be changed.
// The message and the email subject: the ones written in the module « Messages types » (onglet Mémoire de règlement) (the default until
// one is saved), filled with this client's values.
const memoireValues = (client, rows) => ({ client: (client.nom_client || client.code_client || '').trim(), date: formatDate(today()), nombre: rows.length, total: money.format(total(forMemoire(rows))) });
const defaultMessage = (client, rows) => fillMemoire(DEFAULT_MEMOIRE_MESSAGE, memoireValues(client, rows));

// The browser can give a file to another app (WhatsApp) through the share menu: phones, Windows Chrome / Edge.
const canShareFile = (file) => Boolean(file && typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] }));

// The canal (email / WhatsApp) is the « Type d'envoi » of the client file (given by the server with the contacts).
const canalOf = (body) => (body?.canal === 'email' || body?.canal === 'whatsapp' ? body.canal
  : (body?.telephones || []).length || !(body?.emails || []).length ? 'whatsapp' : 'email');

function SendMemoireDialog({ client, rows, criteria, onClose }) {
  const { accessToken } = useAuth();
  const [contacts, setContacts] = useState(null);
  const channel = contacts ? canalOf(contacts) : null;
  const email = channel === 'email';
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState(() => fillMemoire(DEFAULT_MEMOIRE_SUBJECT, memoireValues(client, rows)));
  const [message, setMessage] = useState(() => defaultMessage(client, rows));
  const typed = useRef(false); // the message typed here: the message type loaded does not replace it
  // the language of the client: Italian for a client of Italian nationality (given with its contacts)
  const lang = contacts ? langOf(contacts) : 'fr';
  // the message saved in « Messages types » (onglet Mémoire de règlement, in the client's language) replaces the default
  // (unless already changed here)
  useEffect(() => {
    let active = true;
    const values = memoireValues(client, rows);
    const fallback = defaultsOf(messageKind('memoire'), lang);
    const apply = (chosen) => {
      if (!typed.current) setMessage(fillMemoire(chosen.message, values, lang));
      setSubject(fillMemoire(chosen.sujet, values, lang));
    };
    if (lang !== 'fr') apply(fallback);
    getMessageType(accessToken, templateKey('memoire', lang))
      .then((body) => { if (active && body?.message) apply({ sujet: body.sujet || fallback.sujet, message: body.message }); })
      .catch(() => {});
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, lang]);
  const [state, setState] = useState({ busy: false, error: '', done: null });
  useEffect(() => {
    let active = true;
    getMemoireContacts(accessToken, client.code_client)
      .then((body) => {
        if (!active) return;
        const contactsBody = { emails: [], telephones: [], ...body };
        setContacts(contactsBody);
        setTo(((canalOf(contactsBody) === 'email' ? contactsBody.emails : contactsBody.telephones) || [])[0] || '');
      })
      .catch(() => { if (active) setContacts({ emails: [], telephones: [] }); });
    return () => { active = false; };
  }, [accessToken, client.code_client]);
  const options = contacts ? (email ? contacts.emails : contacts.telephones) : [];

  async function send(event) {
    event.preventDefault();
    setState({ busy: true, error: '', done: null });
    try {
      const result = await sendMemoire(accessToken, client.code_client, { canal: channel, destinataire: to.trim(), sujet: subject, message, ...criteria });
      // WhatsApp without the (paid) API: the PDF is prepared here and given to WhatsApp through the share menu of the
      // phone / of Windows, with the message; where the browser cannot share files it is downloaded and wa.me opens.
      let file = null;
      if (!result.envoye) {
        file = await fetchMemoirePdf(accessToken, client.code_client, criteria);
        if (!canShareFile(file)) saveFile(file);
      }
      setState({ busy: false, error: '', done: { ...result, file } });
    } catch (requestError) {
      setState({ busy: false, error: requestError.message, done: null });
    }
  }
  const [shareError, setShareError] = useState('');
  async function share() {
    setShareError('');
    try {
      await navigator.share({ files: [state.done.file], title: state.done.fichier, text: message });
    } catch (shareFailure) {
      if (shareFailure?.name !== 'AbortError') { saveFile(state.done.file); setShareError('Partage impossible ici : le PDF a été téléchargé, joignez-le dans WhatsApp.'); }
    }
  }
  const preview = () => downloadMemoirePdf(accessToken, client.code_client, criteria).catch((requestError) => setState((value) => ({ ...value, error: requestError.message })));

  const done = state.done;
  return <div className="eti-send-backdrop" role="presentation">
    <form className="eti-send" role="dialog" aria-modal="true" aria-labelledby="eti-send-title" onSubmit={send} data-keep-case>
      <h3 id="eti-send-title">{channel ? (email ? 'Envoyer par email' : 'Envoyer par WhatsApp') : 'Envoyer'} · {client.code_client} {client.nom_client}</h3>
      {done ? <>
        {done.envoye
          ? <p className="eti-send-ok" role="status">Mémoire de règlement envoyé {email ? 'par email' : 'par WhatsApp'} à <b>{done.destinataire}</b>, avec le PDF « {done.fichier} ».</p>
          : canShareFile(done.file)
            ? <p className="eti-send-ok" role="status">Le PDF « {done.fichier} » est prêt. Cliquez sur <b>Partager dans WhatsApp</b>, choisissez WhatsApp puis le client (<b>+{done.destinataire}</b>) : le PDF et le message sont déjà joints, il reste à appuyer sur Envoyer.</p>
            : <p className="eti-send-ok" role="status">Le PDF « {done.fichier} » a été téléchargé. Ouvrez WhatsApp : le message est déjà écrit pour le <b>+{done.destinataire}</b> ; joignez-y le fichier téléchargé puis envoyez.</p>}
        {done.avertissement && <p className="expert-error">{done.avertissement}</p>}
        {shareError && <p className="expert-error" role="alert">{shareError}</p>}
        <footer>
          {!done.envoye && canShareFile(done.file) && <button type="button" className="expert-submit" onClick={share}>Partager dans WhatsApp</button>}
          {!done.envoye && done.lien && <a className={canShareFile(done.file) ? 'expert-cancel eti-send-link' : 'expert-submit eti-send-link'} href={done.lien} target="_blank" rel="noreferrer">{canShareFile(done.file) ? 'Ouvrir la discussion' : 'Ouvrir WhatsApp'}</a>}
          <button type="button" className="expert-cancel" onClick={onClose}>Fermer</button>
        </footer>
      </> : <>
        <label className="eti-send-field"><span>{email ? 'Adresse email du client' : 'Numéro WhatsApp du client'}</span>
          <input type={email ? 'email' : 'tel'} value={to} onChange={(event) => setTo(event.target.value)} list="eti-send-options" required autoFocus placeholder={contacts ? (email ? 'nom@domaine.tn' : '22 123 456') : 'Chargement…'} />
          <datalist id="eti-send-options">{options.map((value) => <option key={value} value={value} />)}</datalist>
          {contacts && !options.length && <small>Aucun {email ? 'email' : 'numéro'} n’est enregistré sur la fiche du client : saisissez-le.</small>}
        </label>
        {email && <label className="eti-send-field"><span>Objet</span><input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} required /></label>}
        <label className="eti-send-field"><span>Message</span><textarea rows={8} value={message} maxLength={email ? 4000 : 1000} onChange={(event) => { typed.current = true; setMessage(event.target.value); }} /></label>
        {lang === 'it' && <p className="eti-send-attachment" role="note">Client de nationalité italienne : message en italien.</p>}
        <p className="eti-send-attachment">Pièce jointe : <b>Mémoire de règlement (PDF)</b> · {rows.length} quittance{rows.length > 1 ? 's' : ''} · {money.format(total(forMemoire(rows)))} TND
          <button type="button" className="eti-send-preview" onClick={preview}>Voir le PDF</button></p>
        {state.error && <p className="expert-error" role="alert">{state.error}</p>}
        <footer>
          <button type="button" className="expert-cancel" onClick={onClose} disabled={state.busy}>Annuler</button>
          <button type="submit" className="expert-submit" disabled={state.busy || !channel || !to.trim()}>{state.busy ? 'Envoi…' : 'Envoyer'}</button>
        </footer>
      </>}
    </form>
  </div>;
}

function EtatImpayePreview({ filtres = [], items: allItems, limit, detail, sans, groups, dossiers, recovery, compagnie, criteria, onBack, onClose }) {
  // A client searched by code: one dossier at a time (the client, then its liens), "◀ / ▶" to move between them.
  const [current, setCurrent] = useState(0);
  const dossier = dossiers ? dossiers[current] : null;
  const rawItems = dossier ? dossier.items : allItems;
  // Mémoire de règlement (a client searched by code, or Détaillé): each client keeps only its compagnie with the
  // highest amount to pay; the bar's totals and the mémoires sent are those of what is shown.
  const memoire = Boolean(dossier || detail);
  const { accessToken: banquesToken, user } = useAuth();
  // The administrator and Bouazzi M. choose the mémoires of one agency (its clients by their ville); the other users
  // already receive only those of their agency from the server.
  const [agence, setAgence] = useState('');
  const chooseAgence = canChooseAgence(user) && detail && !dossier && !groups;
  const [banques, setBanques] = useState([]);
  useEffect(() => {
    if (!memoire) return undefined;
    let active = true;
    listBanques(banquesToken).then((rows) => { if (active) setBanques(Array.isArray(rows) ? rows : rows?.items || []); }).catch(() => {});
    return () => { active = false; };
  }, [banquesToken, memoire]);
  // A mémoire with nothing to pay (Total client 0,000: its quittances covered by pièces en instance) is not shown nor sent.
  // A mémoire holds every compagnie of its client: the totals are the état's.
  const listed = useMemo(() => byClient(rawItems)
    .filter((client) => !chooseAgence || !agence || agenceOfClient(client) === agence), [rawItems, chooseAgence, agence]);
  // Global and Détaillé: a client whose total is 0,000 (its quittances covered by pièces en instance) is left out of
  // both (not listed, not counted, no mémoire): the same quittances, clients and total in the two.
  const clients = useMemo(() => listed.filter((client) => dossier || groups || total(client.rows) > 0.0005), [listed, dossier, groups]);
  const items = useMemo(() => (dossier || groups ? rawItems : clients.flatMap((client) => client.rows)), [dossier, groups, clients, rawItems]);
  const grandTotal = useMemo(() => total(items), [items]);
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onBack();
      if (dossiers && event.key === 'ArrowRight') setCurrent((index) => Math.min(index + 1, dossiers.length - 1));
      if (dossiers && event.key === 'ArrowLeft') setCurrent((index) => Math.max(index - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack, dossiers]);
  const pages = dossier ? 1 : detail ? clients.length : 1;
  // The mémoire of one client is shown: it can be sent to that client.
  const [sending, setSending] = useState(false); // canal of each client: its « Type d'envoi »
  const [sentCount, setSentCount] = useState(0); // a mémoire sent: its « Dernier envoi » read again
  const single = (dossier || detail) && clients.length === 1 ? clients[0] : null;
  // Détaillé with several clients: each one's mémoire sent to the email / WhatsApp of its client file.
  const many = !dossier && !groups && detail && clients.length > 1;
  const heading = dossier || detail ? 'Mémoire de règlement' : 'Etat des impayées';
  // The column titles stay visible while scrolling, just under the bar (its height changes when it wraps).
  const previewRef = useRef(null);
  const barRef = useRef(null);
  useEffect(() => {
    const bar = barRef.current;
    if (!bar || typeof ResizeObserver === 'undefined') return undefined;
    const apply = () => previewRef.current?.style.setProperty('--eti-bar', `${bar.offsetHeight}px`);
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => observer.disconnect();
  }, []);

  return <FiltersContext.Provider value={filtres}><BanquesContext.Provider value={banques}><div className="eti-preview" ref={previewRef} role="dialog" aria-modal="true" aria-label={heading}>
    <header className="eti-preview-bar" ref={barRef}>
      <button type="button" className="expert-cancel" onClick={onBack}>← Retour aux critères</button>
      <div className="eti-preview-title"><strong>{heading}</strong>
        <span>{groups ? `Mise en demeure · auto particuliers : ${groups[0].rows.length} (${money.format(total(groups[0].rows))} TND) · autres : ${groups[1].rows.length} (${money.format(total(groups[1].rows))} TND) · ` : ''}{sans ? 'Sans pièce' : 'Avec pièce'} · {items.length} quittance{items.length > 1 ? 's' : ''} · {clients.length} client{clients.length > 1 ? 's' : ''}{detail || dossier ? ` · ${pages} page${pages > 1 ? 's' : ''}` : ''} · total {money.format(grandTotal)} TND</span></div>
      <div className="eti-preview-actions">
        {chooseAgence && <label className="eti-agence"><span>Agence</span><select value={agence} onChange={(event) => setAgence(event.target.value)} aria-label="Agence des mémoires">
          {AGENCE_CHOICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>}
        {(single || many) && <button type="button" className="expert-cancel eti-send-button" onClick={() => setSending(true)}>{many ? `Envoyer (${clients.length} clients)` : 'Envoyer'}</button>}
        <button type="button" className="expert-submit" onClick={() => window.print()}>Imprimer</button>
        <button type="button" className="expert-close" onClick={onClose} aria-label="Fermer">×</button>
      </div>
    </header>
    {dossiers && <nav className="eti-dossiers" aria-label="Client et ses liens">
      <button type="button" className="expert-cancel" onClick={() => setCurrent(current - 1)} disabled={current === 0} aria-label="Dossier précédent">◀</button>
      <div className="eti-dossier-tabs">{dossiers.map((item, index) => (
        <button key={item.code_client} type="button" className={index === current ? 'is-current' : ''} onClick={() => setCurrent(index)} aria-current={index === current ? 'page' : undefined}>
          <small>{RELATIONS[item.relation]}</small><b>{item.code_client}</b> {item.nom_client}<em>{money.format(total(item.items))}</em>
          {/* the date its mémoire was last sent to this client (by email or WhatsApp): the client searched and each lien */}
          <LastSendLine code={item.code_client} objet="memoire" refresh={sentCount} />
        </button>
      ))}</div>
      <button type="button" className="expert-cancel" onClick={() => setCurrent(current + 1)} disabled={current === dossiers.length - 1} aria-label="Dossier suivant">▶</button>
    </nav>}
    {!dossiers && single && <nav className="eti-dossiers" aria-label="Dernier envoi"><LastSend code={single.code_client} objet="memoire" label="Dernier envoi du mémoire" refresh={sentCount} /></nav>}
    {sending && many && <BulkSendDialog clients={clients} criteria={criteria} onClose={() => setSending(false)} />}
    {sending && single && <SendMemoireDialog key={single.code_client} client={single} rows={single.rows} criteria={criteria} onClose={() => { setSending(false); setSentCount((count) => count + 1); }} />}
    {dossiers && dossiers.length === 1 && <p className="eti-limit eti-preview-limit">Aucun lien de ce client n’a de quittance impayée.</p>}
    {limit > 0 && items.length >= limit && <p className="eti-limit eti-preview-limit">Résultats limités à {limit} quittances : précisez les critères.</p>}
    <div className="eti-report">
      {dossier ? (items.length ? clients.map((client) => <MemoirePage key={client.code_client} client={client} />)
        : <article className="eti-page">{letterhead('MÉMOIRE DE RÈGLEMENT', null, null, false)}<p className="eti-empty">Aucune quittance impayée pour le client {dossier.code_client} {dossier.nom_client} : voyez ses liens.</p></article>)
        : groups ? groups.map((group, index) => <StatementPage key={group.title} title={compagnie ? `${group.title} — ${compagnie}` : group.title} rows={group.rows} sans={sans}
          summary={index === 0 ? [['Total automobile particuliers', total(groups[0].rows)], ['Total autres', total(groups[1].rows)], ['Total général', grandTotal]] : undefined}
          recovery={index === 0 ? recovery : undefined} />)
          : !detail ? <StatementPage title={compagnie ? `ETAT DES IMPAYÉES — ${compagnie}` : 'ETAT DES IMPAYÉES'} rows={items} sans={sans} recovery={recovery} />
            : clients.map((client) => <MemoirePage key={client.code_client} client={client} />)}
    </div>
  </div></BanquesContext.Provider></FiltersContext.Provider>;
}
