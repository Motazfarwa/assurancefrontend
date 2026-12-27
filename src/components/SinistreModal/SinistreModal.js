import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getClientByCode, searchClients } from '../../services/clientApi';
import {
  createSinistre, deleteSinistre, extractSinistre, findClaimPolicy, getSinistre, getSinistreLookups, listClientPolicies, listSinistres, nextSinistreNumber, updateSinistre,
} from '../../services/sinistreApi';
import { listAccounts } from '../../services/chequeApi';
import { showToast } from '../../services/toast';
import SinistreSuivi from './SinistreSuivi';
import DocumentImportDialog from '../DocumentImportDialog/DocumentImportDialog';
import ModuleLinks from '../ModuleLinks/ModuleLinks';
import ExpertManagementModal from '../ExpertManagementModal/ExpertManagementModal';
import { SendDialog } from '../QuittancesModal/QuittancePrintPreview';
import '../QuittancesModal/QuittancePrintPreview.css';
import { drawSinistre, sinistreVars } from './sinistrePdf';
import LastSend from '../LastSend/LastSend';
import { getLastSending } from '../../services/unpaidApi';
import './SinistreModal.css';

// The journal day of a date: the 15th until the 15th, then the last day of the month (the feuille de caisse it goes in).
export const journalDayOf = (value) => {
  const [year, month, dayOfMonth] = String(value || '').slice(0, 10).split('-').map(Number);
  if (!year || !month || !dayOfMonth) return '';
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(dayOfMonth <= 15 ? 15 : last).padStart(2, '0')}`;
};
const frenchDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
// Mode de dépense of a claim settlement (TDepense.mod_dep).
// The accounts a claim can be paid from: the comptes techniques (TBanque.Type_Dep T), not the frais généraux (D / F).
export const technicalAccounts = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => !['D', 'F'].includes(String(row.type_dep || 'T').trim().toUpperCase()));
const DEPENSE_MODES = [['C', 'Chèque'], ['T', 'Traite'], ['V', 'Virement'], ['B', 'Carte bancaire']];
const today = () => new Date().toISOString().slice(0, 10);
const shortDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const money = (value) => (value == null || value === '' ? '' : Number(value).toLocaleString('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
// A client's policies as listed by the server, trimmed, state in capitals.
const asPolicies = (rows) => (Array.isArray(rows) ? rows : []).map((row) => ({ ...row, num_int: String(row.num_int || '').trim(), num_police: String(row.num_police || '').trim(), etat: String(row.etat || '').trim().toUpperCase() }));

const DATES = ['Date_Saisie', 'Date_Reglement', 'Date_Cloture'];
const FLAGS = ['IDA', 'Regle', 'Cloture'];
// Only the main fields are on screen. The other columns of a stored claim are kept as loaded and saved back unchanged.
const blank = () => ({
  Num_Sinistre_Agence: '', Date_Saisie: today(), Date_Sinistre: '', Lieu_Sinistre: '', Num_Sinistre_Compagnie_Assure: '',
  Num_Int: '', Num_Imat: '', Code_Client: '', nom_client: '', Code_Compagnie_Assure: '', Code_Type_Branche: '', code_branche: '', Risque: '',
  Tiers1: '', Code_Compagnie_Advers1: '0', Num_Imat1: '', Num_Int1: '', Num_Sinistre_Compagnie_Advers1: '',
  Type_Sinistre: '', Garantie: '', Type_Degats: '', Degats: '', Code_Responsabilite: '0', IDA: false,
  Code_Expert1: '0', Montant_Devis: '0', Montant_Facture: '0', Montant_Rapport: '0', Montant_Quittance: '0', Montant_Reglement: '0', Regle: false, Date_Reglement: '', Cloture: false, Date_Cloture: '',
  Observation: '',
});

function toForm(record) {
  const form = { ...blank() };
  Object.entries(record).forEach(([key, value]) => {
    if (value == null) return;
    if (key === 'Date_Sinistre') form[key] = String(value).length <= 10 ? `${String(value).slice(0, 10)}T00:00` : String(value).slice(0, 16);
    else if (DATES.includes(key)) form[key] = String(value).slice(0, 10);
    else if (FLAGS.includes(key)) form[key] = Boolean(value);
    else if (key in form) form[key] = String(value).trim();
  });
  return form;
}

// Police flotte: a registration compared without spaces; a vehicle covered on the claim's day (entered, not gone).
const plateKey = (value) => String(value || '').replace(/\s/g, '').toUpperCase();
function coveredOn(vehicle, when) {
  const day = String(when || '').slice(0, 10);
  if (!day) return vehicle.actif !== false;
  return (!vehicle.effet || String(vehicle.effet).slice(0, 10) <= day) && (!vehicle.date_re || String(vehicle.date_re).slice(0, 10) > day);
}
// Claims list filters: not closed ("Cloture" false, ticked at first), all dates. The two dates go from 01/01/2020 to the
// day OVERDUE_MONTHS months before today (04/11/2026 -> 04/01/2025, moving every day); the claims between them are red
// (not closed ones, or all of them once "Entre deux dates" is ticked, which also limits the list to those dates).
const STATUS_FILTERS = [['nonCloture', 'non_cloture', 'Non clôturés']];
const LIST_START = '2020-01-01';
const OVERDUE_MONTHS = 22;
// The same day "months" months before today (a day missing in that month gives its last day: 31/12 -> 30/02 -> 28/02).
function monthsAgo(months) {
  const now = new Date();
  const lastDay = new Date(Date.UTC(now.getFullYear(), now.getMonth() - months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth() - months, Math.min(now.getDate(), lastDay))).toISOString().slice(0, 10);
}
// A claim that happened between the two dates (both included).
function inRange(row, list) {
  const day = String(row.Date_Sinistre || '').slice(0, 10);
  return Boolean(day) && day >= list.dateMin && day <= list.dateMax;
}
const redReason = (row, list) => (inRange(row, list) && (list.byDate || !row.Cloture)
  ? `Sinistre${row.Cloture ? '' : ' non clôturé'} survenu entre le ${shortDate(list.dateMin)} et le ${shortDate(list.dateMax)}` : '');
// The values read on a constat / déclaration (server field names), with their labels in the import window.
const VEHICLE_LABELS = [
  ['compagnie', 'Compagnie'], ['num_police', 'N° police'], ['agence', 'Agence'], ['attestation', 'Attestation'],
  ['nom_assure', 'Assuré'], ['adresse_assure', 'Adresse de l’assuré'], ['telephone_assure', 'Téléphone de l’assuré'],
  ['conducteur', 'Conducteur'], ['adresse_conducteur', 'Adresse du conducteur'], ['permis', 'Permis de conduire'],
  ['marque', 'Marque / type'], ['immatriculation', 'Immatriculation'], ['trajet', 'Trajet'], ['cases', 'Circonstances cochées'],
  ['degats', 'Dégâts apparents'], ['observations', 'Observations'],
];
const READ_LABELS = {
  date_sinistre: 'Date', heure_sinistre: 'Heure', lieu_sinistre: 'Lieu', blesses: 'Blessés', degats_autres: 'Dégâts à d’autres biens',
  temoins: 'Témoins', num_sinistre_compagnie: 'N° sinistre compagnie',
  ...Object.fromEntries(VEHICLE_LABELS.map(([key, label]) => [`a_${key}`, `Véhicule A · ${label}`])),
  ...Object.fromEntries(VEHICLE_LABELS.map(([key, label]) => [`b_${key}`, `Véhicule B · ${label}`])),
  circonstances: 'Résumé des circonstances',
};

// "N° sinistre" with a dropdown of the claims, by number in ascending order: all of them when the field is opened,
// those whose number starts with what is typed while typing (pages of PICKER_PAGE, more loaded on scroll).
const PICKER_PAGE = 50;
function SinistreNumberPicker({ accessToken, value, opened, ignored, missing, onChange, onType, onLeave, onPick }) {
  const [menu, setMenu] = useState({ open: false, items: [], total: 0, loading: false, prefix: '', active: -1 });
  const [place, setPlace] = useState(null);
  const requestId = useRef(0);
  const timer = useRef(null);
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const leaving = useRef(false); // the field let go after a dossier opened: not a « leave » that searches again
  useEffect(() => () => clearTimeout(timer.current), []);

  // A dossier opened (picked or typed): the list closes and the field lets go of the cursor, so the list does not
  // come back over the dossier's information.
  function release() {
    clearTimeout(timer.current);
    requestId.current += 1; // a search still running is dropped
    setMenu((current) => ({ ...current, open: false, loading: false }));
    if (document.activeElement === inputRef.current) { leaving.current = true; inputRef.current.blur(); }
  }
  useEffect(() => {
    if (opened) release();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  // The menu floats over the dialog (whose body scrolls and would cut it), right under the field.
  useEffect(() => {
    if (!menu.open) return undefined;
    const measure = () => {
      const input = inputRef.current;
      const box = input?.getBoundingClientRect();
      if (!box) return;
      // The application zoom (CSS zoom on the page, "ZoomControl"): the field is measured on screen, but the menu's
      // top / left / width are zoomed again; they are given in unzoomed pixels so the menu sits right under the field.
      const zoom = input.currentCSSZoom || parseFloat(document.documentElement.style.zoom) || 1;
      const screenWidth = window.innerWidth;
      const width = Math.min(Math.max(box.width, 440 * zoom), screenWidth - 24);
      const left = Math.max(12, Math.min(box.left, screenWidth - width - 12));
      const maxHeight = Math.max(160 * zoom, Math.min(320 * zoom, window.innerHeight - box.bottom - 60));
      setPlace({ top: (box.bottom + 3) / zoom, left: left / zoom, width: width / zoom, maxHeight: maxHeight / zoom });
    };
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => { window.removeEventListener('resize', measure); window.removeEventListener('scroll', measure, true); };
  }, [menu.open]);

  // The proposed number of a new claim or the number of the opened one is not a search: the whole list is shown.
  const prefixOf = (text) => { const typed = String(text || '').trim(); return ignored.includes(typed) ? '' : typed; };

  async function load(prefix, offset = 0) {
    const id = ++requestId.current;
    setMenu((current) => ({ ...current, open: true, loading: true, prefix, ...(offset ? {} : { items: [], active: -1 }) }));
    try {
      const result = await listSinistres(accessToken, { numero: prefix, limit: PICKER_PAGE, offset, ordre: 'desc' }); // the most recent first
      if (id !== requestId.current) return; // typed on meanwhile
      setMenu((current) => ({ ...current, loading: false, total: result.total, items: offset ? [...current.items, ...result.items] : result.items }));
    } catch {
      if (id === requestId.current) setMenu((current) => ({ ...current, loading: false }));
    }
  }

  function pick(row) {
    release();
    onPick(String(row.Num_Sinistre_Agence).trim());
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!menu.open) { load(prefixOf(value)); return; }
      setMenu((current) => {
        const last = current.items.length - 1;
        const active = event.key === 'ArrowDown' ? Math.min(last, current.active + 1) : Math.max(0, current.active - 1);
        listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
        return { ...current, active };
      });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (menu.open && menu.items[menu.active]) pick(menu.items[menu.active]);
      else { setMenu((current) => ({ ...current, open: false })); onLeave(); }
    } else if (event.key === 'Escape' && menu.open) {
      event.stopPropagation();
      setMenu((current) => ({ ...current, open: false }));
    }
  }

  const more = menu.items.length < menu.total;
  return (
    <label className={`snr-span-3 snr-search snr-picker${missing ? ' is-missing' : ''}`}>
      <span>N° sinistre</span>
      <input
        ref={inputRef} value={value} maxLength={12} placeholder="🔍 Ex : 202610003" autoComplete="off"
        role="combobox" aria-expanded={menu.open} aria-controls="snr-picker-list" aria-autocomplete="list"
        onFocus={() => load(prefixOf(value))}
        onClick={() => { if (!menu.open) load(prefixOf(value)); }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setMenu((current) => ({ ...current, open: false }));
          if (leaving.current) { leaving.current = false; return; }
          onLeave();
        }}
        onChange={(event) => {
          const typed = event.target.value;
          onChange(typed);
          clearTimeout(timer.current);
          // a digit erased (backspace) is a search too: what is left is the prefix, never the opened number
          const erased = typed.length < String(value || '').length;
          timer.current = setTimeout(() => { load(erased ? typed.trim() : prefixOf(typed)); if (!erased) onType(); }, 200);
        }}
      />
      {menu.open && place && (
        <div className="snr-picker-menu" style={{ top: place.top, left: place.left, width: place.width, '--snr-picker-height': `${place.maxHeight}px` }} onMouseDown={(event) => event.preventDefault() /* keeps the focus: a click picks, it does not leave */}>
          <div className="snr-picker-head">
            {menu.loading && !menu.items.length ? 'Recherche…' : menu.prefix ? `${menu.total} sinistre${menu.total > 1 ? 's' : ''} commençant par « ${menu.prefix} » · les plus récents d’abord` : `${menu.total} sinistres · les plus récents d’abord`}
          </div>
          <ul id="snr-picker-list" role="listbox" ref={listRef}
            onScroll={(event) => { const box = event.currentTarget; if (more && !menu.loading && box.scrollTop + box.clientHeight >= box.scrollHeight - 40) load(menu.prefix, menu.items.length); }}>
            {menu.items.map((row, index) => (
              <li key={row.Num_Sinistre_Agence} role="option" aria-selected={index === menu.active} className={index === menu.active ? 'is-active' : undefined}
                onMouseEnter={() => setMenu((current) => ({ ...current, active: index }))} onClick={() => pick(row)}>
                <b>{String(row.Num_Sinistre_Agence).trim()}</b>
                <span>{shortDate(row.Date_Sinistre) || '—'}</span>
                <span className="snr-picker-client">{[String(row.Code_Client || '').trim(), row.nom_client].filter(Boolean).join(' · ') || '—'}</span>
                {row.Cloture ? <em className="is-closed">Clôturé</em> : row.Regle ? <em className="is-paid">Réglé</em> : <em>En cours</em>}
              </li>
            ))}
            {!menu.loading && !menu.items.length && <li className="snr-picker-empty">Aucun sinistre {menu.prefix ? `commençant par « ${menu.prefix} »` : ''}</li>}
            {menu.loading && menu.items.length > 0 && <li className="snr-picker-empty">Chargement…</li>}
          </ul>
        </div>
      )}
    </label>
  );
}

// Opened from a client file, the list starts on that client's claims, closed ones included, all dates.
const newList = (clientCode = '') => ({
  q: '', codeClient: clientCode, nomClient: '', nonCloture: !clientCode, byEtape: false, byDate: false, dateMin: LIST_START, dateMax: monthsAgo(OVERDUE_MONTHS),
  typeSinistre: '', etape: '', items: null, total: 0, counts: null,
});
// Claims list shown as one table per opposing company: the claims without one first, then the companies by name.
// Columns of the claims list: [field, label, kind]; a click on a header sorts by it, a second click reverses the order.
const CLAIM_COLUMNS = [
  ['Num_Sinistre_Agence', 'N° sinistre', 'text'], ['Date_Sinistre', 'Date sinistre', 'date'], ['Code_Client', 'Client', 'text'],
  ['nom_client', 'Nom client', 'text'], ['Num_Int', 'N° police', 'text'], ['Num_Imat', 'Immat.', 'text'], ['Type_Sinistre', 'Type', 'text'],
  ['nom_expert', 'Expert', 'text'], ['Risque', 'Observation', 'text'], ['Montant_Devis', 'Devis', 'number'], ['Montant_Reglement', 'Réglé', 'number'],
];
const KINDS = Object.fromEntries(CLAIM_COLUMNS.map(([key, , kind]) => [key, kind]));
// Empty values always go last, whatever the order.
function sortClaims(rows, { key, dir }) {
  const kind = KINDS[key];
  const valueOf = (row) => {
    const value = row[key];
    if (value === null || value === undefined || String(value).trim() === '') return null;
    if (kind === 'number') return Number(value) || 0;
    if (kind === 'date') return String(value).slice(0, 19);
    return String(value).trim();
  };
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const left = valueOf(a);
    const right = valueOf(b);
    if (left === null || right === null) return left === right ? 0 : left === null ? 1 : -1;
    const order = kind === 'number' ? left - right : String(left).localeCompare(String(right), 'fr', { numeric: true, sensitivity: 'base' });
    return order * sign || String(a.Num_Sinistre_Agence).localeCompare(String(b.Num_Sinistre_Agence), 'fr', { numeric: true });
  });
}

function byAdverseCompany(items, compagnies) {
  const names = new Map(compagnies.map((option) => [String(option.id), option.label]));
  const groups = new Map();
  items.forEach((row) => {
    const code = row.Code_Compagnie_Advers1 && String(row.Code_Compagnie_Advers1) !== '0' ? String(row.Code_Compagnie_Advers1) : '';
    if (!groups.has(code)) groups.set(code, { code, label: code ? names.get(code) || `Compagnie ${code}` : 'Sans compagnie adverse', rows: [] });
    groups.get(code).rows.push(row);
  });
  return [...groups.values()].sort((a, b) => (!a.code ? -1 : !b.code ? 1 : a.label.localeCompare(b.label, 'fr')));
}
// "Répartis par étape": one table per step reached (the highest Code_Etape of its Sinistre_Suivi), in the order of the
// steps, its libellé above it; the files with no step recorded last.
function byStep(items) {
  const groups = new Map();
  items.forEach((row) => {
    const code = row.code_etape ?? '';
    if (!groups.has(code)) groups.set(code, { code: String(code), label: code === '' ? 'Sans étape' : `${code} · ${row.libelle_etape || `Étape ${code}`}`, rows: [] });
    groups.get(code).rows.push(row);
  });
  return [...groups.values()].sort((a, b) => (a.code === '' ? 1 : b.code === '' ? -1 : Number(a.code) - Number(b.code)));
}
const statusOf = (row) => (row.Cloture ? ['Clôturé', 'is-closed'] : row.Regle ? ['Réglé', 'is-paid'] : ['En cours', 'is-open']);

// policyNumber: a new claim on this policy (the "Saisir sinistre" step of a new client), its client and company filled.
// vehicle: { num_imat, code_client, nom_client } of a police flotte: the claim is on that vehicle and its client.
// onSaved(numero) runs once a claim is stored.
export default function SinistreModal({ onClose, mode = 'manage', moduleId = '620', clientCode = '', policyNumber = '', vehicle, onSaved, onNavigate, available }) {
  const { accessToken, user } = useAuth();
  const isAdmin = Boolean(user?.isAdmin);
  const fileInput = useRef(null);
  const [addingExpert, setAddingExpert] = useState(false);
  const [lookups, setLookups] = useState({ responsabilites: [], types_sinistre: [], branches: [], compagnies: [], compagnies_adverses: [], experts: [], garanties: [], types_degats: [], etapes: [], urgences: [] });
  const [form, setForm] = useState(blank);
  const [current, setCurrent] = useState(''); // number of the stored claim being edited ('' = new claim)
  const [proposed, setProposed] = useState('');
  const autoNumber = useRef(''); // the proposed number written in "N° sinistre" of a new claim (not typed by the user)
  const [dirty, setDirty] = useState(false);
  // A stored claim opens locked: "Modifier" opens its fields, "Enregistrer" stores them, "Annuler" puts it back.
  const [editing, setEditing] = useState(false);
  const locked = Boolean(current) && !editing;
  // A vehicle branch (famille AUTO: auto, transport, vol, bris de glaces) has an immatriculation; habitation, incendie,
  // RC… do not. No branch chosen yet: the immatriculation stays (it finds the police).
  const branchFamily = lookups.branches.find((branch) => String(branch.id) === String(form.Code_Type_Branche))?.famille || '';
  const vehicleBranch = !branchFamily || branchFamily === 'AUTO';
  useEffect(() => { setEditing(false); }, [current]);
  const [tried, setTried] = useState(false); // a save was attempted: required fields are highlighted
  const [busy, setBusy] = useState(false);
  const [importFile, setImportFile] = useState(null); // the constat / déclaration being read in the import window
  const scanning = Boolean(importFile);
  const [message, setMessage] = useState(null); // { kind: 'error' | 'info', text }
  // A claim just created: the popup that offers to send it to the client (email / WhatsApp), with its PDF.
  const [sendOffer, setSendOffer] = useState(null);
  // the sinistre shown was never sent to its client (by its N°, sendings recorded since it is kept): « Envoyer » shown
  const [unsent, setUnsent] = useState(false);
  const [sentCount, setSentCount] = useState(0); // a sinistre sent: its « Dernier envoi » read again
  // Module 620 opens on a new claim ("Lister" shows the list); from a client file it opens on that client's claims.
  const [list, setList] = useState(() => (mode === 'manage' && clientCode ? newList(clientCode) : null));
  const [claimSort, setClaimSort] = useState({ key: 'Date_Sinistre', dir: 'asc' }); // the oldest claims first
  const [clientPolicies, setClientPolicies] = useState([]); // the typed client's policies, proposed in "N° police"
  const [fleetVehicles, setFleetVehicles] = useState([]); // police flotte: its vehicles, one of them is the claim's
  const [tab, setTab] = useState('sinistre'); // 'sinistre' | 'suivi' (steps, calls and letters of a stored claim)
  // Ticking "Réglé" asks for the settlement (piece, date, agency account): kept here and stored in TRegCli with the claim.
  const [reglement, setReglement] = useState(null);
  const [payDraft, setPayDraft] = useState(null); // the settlement popup, open while not null
  const [accounts, setAccounts] = useState([]);
  const formRef = useRef(form); // the latest values, for the lookups that run once typing pauses
  formRef.current = form;
  const typingTimers = useRef({});
  useEffect(() => () => Object.values(typingTimers.current).forEach(clearTimeout), []);

  const info =(text) => setMessage(text ? { kind: 'info', text } : null);
  const fail = (text) => setMessage({ kind: 'error', text });

  useEffect(() => {
    let active = true;
    getSinistreLookups(accessToken).then((data) => { if (active) setLookups((current) => ({ ...current, ...data })); }).catch((requestError) => { if (active) fail(requestError.message); });
    return () => { active = false; };
  }, [accessToken]);

  // Number a new claim will get: year and month of the claim date, then the next sequence of that month.
  // It is written in "N° sinistre" unless the user typed a number of their own there.
  useEffect(() => {
    if (current) { setProposed(''); autoNumber.current = ''; return undefined; }
    let active = true;
    const timer = setTimeout(() => {
      nextSinistreNumber(accessToken, form.Date_Sinistre ? form.Date_Sinistre.slice(0, 10) : today())
        .then((result) => {
          if (!active) return;
          setProposed(result.numero);
          setForm((value) => {
            const typed = String(value.Num_Sinistre_Agence || '').trim();
            if (typed && typed !== autoNumber.current) return value;
            autoNumber.current = result.numero;
            return { ...value, Num_Sinistre_Agence: result.numero };
          });
        })
        .catch(() => { if (active) setProposed(''); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, current, form.Date_Sinistre]);

  // Claims list: search as you type (the expert's name too), filtered by status, type and date.
  const listKey = list ? JSON.stringify([
    list.q, list.codeClient.trim(), list.nomClient.trim(), list.nonCloture, list.byDate ? list.dateMin : '', list.byDate ? list.dateMax : '', list.typeSinistre, list.etape,
  ]) : null;
  useEffect(() => {
    if (listKey === null) return undefined;
    const [q, codeClient, nomClient, nonCloture, dateMin, dateMax, typeSinistre, etape] = JSON.parse(listKey);
    let active = true;
    const timer = setTimeout(() => {
      listSinistres(accessToken, {
        q, code_client: codeClient, nom_client: nomClient, non_cloture: nonCloture || '', date_min: dateMin, date_max: dateMax, type_sinistre: typeSinistre, code_etape: etape || '', limit: 2000,
      })
        .then((result) => { if (active) setList((value) => value && { ...value, items: result.items, total: result.total, counts: result.counts || null }); })
        .catch((requestError) => { if (active) fail(requestError.message); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, listKey]);

  function change(patch) {
    setForm((value) => ({ ...value, ...patch }));
    setDirty(true);
    if (message?.kind === 'info') setMessage(null);
  }

  const confirmLeave = () => !dirty || window.confirm('Les modifications non enregistrées seront perdues. Continuer ?');
  // "Nouveau sinistre": an empty form for a new claim (after confirmation when the current one has changes).
  function startNew() {
    if (!confirmLeave()) return;
    autoNumber.current = '';
    setForm(blank()); setCurrent(''); setDirty(false); setTried(false); setClientPolicies([]); setTab('sinistre'); setReglement(null); setMessage(null);
  }
  // Was the sinistre shown already sent to its client? (asked again after each sending)
  const sendCode = String(form.Code_Client || '').trim();
  useEffect(() => {
    setUnsent(false);
    if (!current || !sendCode) return undefined;
    let active = true;
    getLastSending(accessToken, sendCode, 'sinistre', current)
      .then((body) => { if (active) setUnsent(!body?.dernier); })
      .catch(() => {});
    return () => { active = false; };
  }, [accessToken, current, sendCode, sentCount]);

  // « Supprimer » (the administrator only): the sinistre and its suivi; refused by the server when its règlement is in
  // the dépenses.
  async function removeClaim() {
    if (!current || !window.confirm(`Supprimer définitivement le sinistre N° ${current} et son suivi ?`)) return;
    setBusy(true);
    try {
      await deleteSinistre(accessToken, current);
      const numero = current;
      autoNumber.current = '';
      setForm(blank()); setCurrent(''); setEditing(false); setDirty(false); setTried(false); setClientPolicies([]); setTab('sinistre'); setReglement(null);
      setMessage({ kind: 'success', text: `Sinistre N° ${numero} supprimé.` });
    } catch (error) {
      setMessage({ kind: 'error', text: error.message });
    } finally {
      setBusy(false);
    }
  }

  // Another module (Gestion des polices / quittances): this one closes, after confirmation when it has changes.
  const goTo = onNavigate ? (id) => { if (confirmLeave()) onNavigate(id); } : undefined;

  // A stored claim may lack the client name, company or branch: they are taken from its client and policy.
  async function completed(loaded) {
    const next = { ...loaded };
    if (next.Num_Int && (!next.Code_Client || !next.nom_client || !next.Code_Compagnie_Assure || !next.Code_Type_Branche)) {
      try {
        const policy = await findClaimPolicy(accessToken, { numero: next.Num_Int });
        next.Code_Client = next.Code_Client || policy.code_client || '';
        next.nom_client = next.nom_client || policy.nom_client || '';
        next.Num_Imat = next.Num_Imat || policy.num_imat || '';
        if (!next.Code_Compagnie_Assure && policy.code_compagnie != null) next.Code_Compagnie_Assure = String(policy.code_compagnie);
        if (!next.Code_Type_Branche && policy.code_type_branche != null) next.Code_Type_Branche = String(policy.code_type_branche);
        next.code_branche = next.code_branche || policy.code_branche || '';
        next.Risque = next.Risque || (policy.risque || '').slice(0, 50);
      } catch { /* policy no longer in the portfolio: the claim is shown as stored */ }
    }
    if (next.Code_Client && !next.nom_client) {
      try {
        const client = await getClientByCode(accessToken, next.Code_Client);
        next.nom_client = client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ');
      } catch { /* unknown client: name left empty */ }
    }
    return next;
  }

  async function open(numero, { ask = true } = {}) {
    if (ask && !confirmLeave()) return false;
    setBusy(true); setMessage(null);
    try {
      const record = await getSinistre(accessToken, numero);
      const loaded = await completed(toForm(record));
      setForm(loaded); setCurrent(String(record.Num_Sinistre_Agence).trim()); setDirty(false); setTried(false); setList(null);
      setClientPolicies([]); setReglement(null);
      if (loaded.Code_Client) {
        listClientPolicies(accessToken, loaded.Code_Client)
          .then((rows) => setClientPolicies(asPolicies(rows)))
          .catch(() => {});
      }
      return true;
    } catch (requestError) {
      fail(requestError.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  // A claim number typed in "N° sinistre" (agency) or "N° sinistre compagnie": the stored claim is opened with all its information.
  // While typing (quiet), only an exact match does something; on leaving the field, misses are reported.
  async function openByNumber(field, { quiet = false } = {}) {
    const numero = String(formRef.current[field] || '').trim();
    // Only an opened claim gets its number back: in a new one, the typed number is kept and used to create it.
    const restore = () => { if (!quiet && current && field === 'Num_Sinistre_Agence') setForm((value) => ({ ...value, Num_Sinistre_Agence: current })); };
    if (!numero || numero === current) { restore(); return; }
    if (!current && numero === autoNumber.current) return; // the proposed number of this new claim
    try {
      const result = await listSinistres(accessToken, { q: numero, limit: 50 });
      if (String(formRef.current[field] || '').trim() !== numero) return; // typed on meanwhile
      const same = (value) => String(value || '').trim().toLowerCase() === numero.toLowerCase();
      const byAgency = result.items.find((row) => same(row.Num_Sinistre_Agence));
      const byCompany = result.items.find((row) => same(row.Num_Sinistre_Compagnie_Assure));
      const found = field === 'Num_Sinistre_Agence' ? byAgency || byCompany : byCompany || byAgency;
      if (!found) {
        if (quiet) return;
        restore();
        if (field === 'Num_Sinistre_Agence') { if (current) fail(`Aucun dossier n° ${numero}.`); else info(`Aucun dossier n° ${numero} : nouveau dossier sous ce numéro.`); }
        else if (!current) info(`Aucun dossier avec le n° sinistre compagnie ${numero} : nouveau dossier.`);
        return;
      }
      const foundNumber = String(found.Num_Sinistre_Agence).trim();
      if (foundNumber === current) { restore(); return; }
      // Only the number was typed in a new file: nothing to lose, no confirmation.
      const typedOnlyNumber = !current && Object.entries(blank()).every(([key, value]) => key === field || String(formRef.current[key]) === String(value)
        || (key === 'Num_Sinistre_Agence' && String(formRef.current[key]).trim() === autoNumber.current));
      if (await open(foundNumber, { ask: !typedOnlyNumber })) info(`Dossier ${foundNumber} chargé.`);
      else restore();
    } catch (requestError) {
      restore();
      if (!quiet) fail(requestError.message);
    }
  }

  // Police flotte: the vehicles of the policy typed (also for a claim opened), to choose the one of the claim.
  useEffect(() => {
    const number = form.Num_Int.trim();
    if (number.replace(/\D/g, '').length < 5) { setFleetVehicles([]); return undefined; }
    let active = true;
    const timer = setTimeout(() => {
      findClaimPolicy(accessToken, { numero: number })
        .then((policy) => { if (active) setFleetVehicles(policy.num_int === number ? policy.vehicules_flotte || [] : []); })
        .catch(() => { if (active) setFleetVehicles([]); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, form.Num_Int]);

  // The vehicle chosen gives the claim its registration and its client (the vehicle's, not the souscripteur's).
  function chooseFleetVehicle(ordre) {
    const vehicle = fleetVehicles.find((item) => item.ordre === ordre);
    if (!vehicle) return;
    change({ Num_Imat: (vehicle.num_imat || '').slice(0, 12), Code_Client: vehicle.code_client || '', nom_client: vehicle.nom_client || '', Risque: (vehicle.risque || formRef.current.Risque || '').slice(0, 50) });
    if (!coveredOn(vehicle, formRef.current.Date_Sinistre)) info(`${vehicle.num_imat} n’était pas dans la flotte à la date du sinistre : l’enregistrement sera refusé.`);
  }

  // N° police or immatriculation: the insured's policy fills the client, company, branch and risk.
  // `plate` searches by the typed registration only, so a half-typed policy number never picks another vehicle's policy.
  async function fillFromPolicy({ numero, plate = false, quiet = false } = {}) {
    const typed = formRef.current;
    const number = plate ? '' : (numero ?? typed.Num_Int.trim());
    const immat = plate ? typed.Num_Imat.trim() : '';
    if (!number && !immat) return;
    try {
      const policy = await findClaimPolicy(accessToken, { numero: number, immat });
      const latest = formRef.current;
      if (plate ? latest.Num_Imat.trim() !== immat : !numero && latest.Num_Int.trim() !== number) return; // typed on meanwhile
      const clientCode = String(policy.code_client || '').trim();
      if (clientCode && clientCode !== latest.Code_Client.trim()) {
        listClientPolicies(accessToken, clientCode)
          .then((rows) => setClientPolicies(asPolicies(rows)))
          .catch(() => setClientPolicies([]));
      }
      change({
        Num_Int: policy.num_int || number, Num_Imat: (plate ? latest.Num_Imat : policy.num_imat || latest.Num_Imat) || '', Code_Client: policy.code_client || '',
        nom_client: policy.nom_client || latest.nom_client, Code_Compagnie_Assure: policy.code_compagnie != null ? String(policy.code_compagnie) : latest.Code_Compagnie_Assure,
        code_branche: policy.code_branche || '', Code_Type_Branche: policy.code_type_branche != null ? String(policy.code_type_branche) : latest.Code_Type_Branche,
        Risque: (policy.risque || latest.Risque).slice(0, 50),
      });
      info(`Police ${policy.num_int} : ${policy.code_client} ${policy.nom_client || ''}${policy.etat && !['AN', 'RV'].includes(policy.etat) ? ` — police ${policy.etat}` : ''}`);
    } catch (requestError) {
      if (!quiet) info(requestError.message);
    }
  }

  // Opened on a policy (the new client's): the claim starts on it, its client, company, branch and risk filled.
  useEffect(() => {
    const number = String(policyNumber || '').trim();
    if (!number) return;
    setForm((value) => ({ ...value, Num_Int: number }));
    fillFromPolicy({ numero: number }).then(() => {
      if (vehicle) change({ Num_Imat: vehicle.num_imat.slice(0, 12), Code_Client: vehicle.code_client, nom_client: vehicle.nom_client || '' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policyNumber]);

  // Client code typed: its name, then its policies; the most recent policy in force fills the police fields.
  async function fillFromClient() {
    const code = formRef.current.Code_Client.trim();
    const stale = () => formRef.current.Code_Client.trim() !== code;
    if (!code) { setClientPolicies([]); return; }
    let client;
    try {
      client = await getClientByCode(accessToken, code);
    } catch {
      if (stale()) return;
      setClientPolicies([]);
      change({ nom_client: '' });
      info(`Client ${code} introuvable.`);
      return;
    }
    if (stale()) return;
    change({ nom_client: client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ') });
    try {
      const rows = await listClientPolicies(accessToken, code);
      if (stale()) return;
      const policies = asPolicies(rows);
      setClientPolicies(policies);
      if (!policies.length) { info(`Client ${code} : aucune police enregistrée.`); return; }
      const typedPolicy = formRef.current.Num_Int.trim();
      if (typedPolicy && policies.some((row) => row.num_int === typedPolicy || row.num_police === typedPolicy)) return; // already one of this client's policies
      const chosen = policies.find((row) => ['AN', 'RV'].includes(row.etat)) || policies[0];
      await fillFromPolicy({ numero: chosen.num_int || chosen.num_police });
      if (policies.length > 1) info(`${policies.length} polices pour ce client — police ${chosen.num_int || chosen.num_police} affichée, choisissez-en une autre dans « N° police ».`);
    } catch { /* policies unavailable: the name alone is shown */ }
  }

  // Nom client typed (as the code client): the matching clients are proposed under the field; the one chosen fills
  // its code, its name and its polices (as a code typed).
  const [nameMatches, setNameMatches] = useState({ open: false, items: [], active: -1 });
  const nameTimer = useRef(null);
  function typeClientName(value) {
    change({ nom_client: value });
    clearTimeout(nameTimer.current);
    const typed = value.trim();
    if (typed.length < 3) { setNameMatches({ open: false, items: [], active: -1 }); return; }
    nameTimer.current = setTimeout(async () => {
      try {
        const items = await searchClients(accessToken, typed, 12);
        if (formRef.current.nom_client.trim() !== typed) return; // typed on meanwhile
        setNameMatches({ open: items.length > 0, items, active: -1 });
      } catch { setNameMatches({ open: false, items: [], active: -1 }); }
    }, 350);
  }
  function chooseClient(client) {
    setNameMatches({ open: false, items: [], active: -1 });
    change({ Code_Client: client.clientCode, nom_client: client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ') });
    formRef.current = { ...formRef.current, Code_Client: client.clientCode };
    fillFromClient();
  }
  function nameKeys(event) {
    if (!nameMatches.open) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setNameMatches((current) => ({ ...current, active: (current.active + step + current.items.length) % current.items.length }));
    } else if (event.key === 'Enter' && nameMatches.active >= 0) {
      event.preventDefault();
      chooseClient(nameMatches.items[nameMatches.active]);
    } else if (event.key === 'Escape') setNameMatches((current) => ({ ...current, open: false }));
  }

  function chooseImport(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) { setMessage(null); setImportFile(file); }
  }

  // The fields of the claim read from the document (its number is never taken: it is the agency's own).
  const importPatch = (result) => Object.fromEntries(Object.entries(result.sinistre || {}).filter(([key]) => key !== 'Num_Sinistre_Agence').map(([key, value]) => [
    key, key === 'Date_Sinistre' ? String(value).slice(0, 16) : String(value),
  ]));

  // Once the import window has read the constat / déclaration: the claim form is filled.
  function applyImport(result) {
    setImportFile(null);
    const patch = importPatch(result);
    if (!Object.keys(patch).length) { fail('Aucune information lisible dans ce document : saisissez le dossier à la main.'); return; }
    change(patch);
    const kindLabel = result.fields?.type_document === 'constat' ? 'Constat' : result.fields?.type_document === 'declaration' ? 'Déclaration' : 'Document';
    info(`${kindLabel} lu (${result.source === 'ai' ? 'IA' : 'OCR'}) · ${result.police ? `véhicule ${result.vehicule_assure} = votre assuré (police ${result.police.num_int})` : 'aucune police de l’agence reconnue'} · vérifiez puis enregistrez.`);
  }

  // Everything read on the constat / déclaration, vehicle A then vehicle B (what fills the form is listed first).
  const summarizeImport = (result) => {
    const patch = importPatch(result);
    const fields = result.fields || {};
    const filled = Object.entries(patch).filter(([, value]) => value !== '' && value !== 'null')
      .map(([key, value]) => [`Dossier · ${key.replace(/_/g, ' ')}`, key === 'Date_Sinistre' ? value.replace('T', ' ') : value]);
    const read = Object.entries(READ_LABELS).filter(([key]) => fields[key] && String(fields[key]).trim() && String(fields[key]) !== 'null')
      .map(([key, label]) => [label, String(fields[key]).trim()]);
    const kind = fields.type_document === 'constat' ? 'Constat amiable' : fields.type_document === 'declaration' ? 'Déclaration de sinistre' : 'Document';
    return {
      rows: filled.length || read.length ? [['Type de document', kind], ['Police de l’agence', result.police ? `${result.police.num_int} (véhicule ${result.vehicule_assure})` : 'Aucune reconnue'], ...filled, ...read] : [],
      empty: 'Aucune information lisible dans ce document : saisissez le dossier à la main.',
      note: `${result.engine === 'serveur' ? 'Lu par OCR (texte imprimé et manuscrit).' : 'Lu par OCR dans le navigateur (texte imprimé ; le manuscrit peut manquer).'} Les lignes « Dossier » remplissent le formulaire ; vérifiez-les avec le document.`,
    };
  };

  const problem = () => {
    if (!form.Date_Sinistre) return 'La date du sinistre est obligatoire.';
    if (form.Date_Sinistre.slice(0, 10) > today()) return 'La date du sinistre ne peut pas être dans le futur.';
    if (!form.Code_Client.trim() && !form.Num_Int.trim()) return 'Indiquez la police ou le client assuré.';
    if (form.Regle && !(Number(form.Montant_Reglement) > 0)) return 'Renseignez le montant du règlement.';
    return '';
  };

  // "Enregistrer" (an opened claim) keeps the claim on screen; "Soumettre" (`reset`) leaves an empty form for the next one.
  const save = useCallback(async ({ reset = false } = {}) => {
    setTried(true);
    const issue = problem();
    if (issue) { fail(issue); return null; }
    setBusy(true); setMessage(null);
    try {
      const payload = { ...form };
      // Left empty or still the proposed number: numbered by the server (never twice the same number).
      const typedNumber = String(payload.Num_Sinistre_Agence || '').trim();
      if (!current && (!typedNumber || typedNumber === autoNumber.current)) delete payload.Num_Sinistre_Agence;
      if (form.Regle && reglement) payload.reglement = { ...reglement, date_reglement: form.Date_Reglement || reglement.date_reglement };
      const numero = current
        ? (await updateSinistre(accessToken, current, payload)).numero
        : (await createSinistre(accessToken, payload)).numero;
      setReglement(null); // stored with the claim
      showToast(current ? `Sinistre N° ${numero} modifié avec succès.` : `Sinistre N° ${numero} créé avec succès.`);
      if (!current) offerSending(numero, form);
      onSaved?.(numero);
      if (reset === true) {
        autoNumber.current = '';
        setForm(blank()); setCurrent(''); setDirty(false); setTried(false); setClientPolicies([]); setTab('sinistre');
        return numero;
      }
      const record = await getSinistre(accessToken, numero);
      setForm(await completed(toForm(record))); setCurrent(numero); setDirty(false); setTried(false); setEditing(false);
      return numero;
    } catch (requestError) {
      fail(requestError.message);
      return null;
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, current, form, reglement]);

  // After a claim is created: what is sent to its client (names, not codes), and the popup asking to send it. The client
  // is the one of the form, else the one the server stored (from the police); no client: nothing is offered.
  async function offerSending(numero, saved, created = true) {
    const labelOf = (list, id) => (String(id ?? '').trim() && String(id) !== '0' ? (list.find((option) => String(option.id) === String(id))?.label || '') : '');
    let code = String(saved.Code_Client || '').trim();
    let nom = String(saved.nom_client || '').trim();
    if (!code) {
      try { const stored = await getSinistre(accessToken, numero); code = String(stored.Code_Client || '').trim(); nom = nom || String(stored.nom_client || '').trim(); } catch { /* no client: not offered */ }
    }
    if (!code) return;
    setSendOffer({
      numero: String(numero), numeroCompagnie: saved.Num_Sinistre_Compagnie_Assure, dateSinistre: saved.Date_Sinistre, dateSaisie: saved.Date_Saisie,
      lieu: saved.Lieu_Sinistre, client: { code, nom }, police: saved.Num_Int, immatriculation: saved.Num_Imat,
      compagnie: labelOf(lookups.compagnies, saved.Code_Compagnie_Assure), branche: labelOf(lookups.branches, saved.Code_Type_Branche),
      type: labelOf(lookups.types_sinistre, saved.Type_Sinistre) || saved.Type_Sinistre, garantie: saved.Garantie, typeDegats: saved.Type_Degats,
      degats: saved.Degats, tiers: saved.Tiers1, compagnieAdverse: labelOf(lookups.compagnies_adverses, saved.Code_Compagnie_Advers1),
      numeroAdverse: saved.Num_Sinistre_Compagnie_Advers1, created,
    });
  }

  // A new claim is created first: its follow-up needs the stored claim number.
  async function openFollowUp() {
    if (current || await save()) setTab('suivi');
  }

  function close() {
    if (confirmLeave()) onClose();
  }

  // Ctrl+S saves, Échap closes the list.
  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (!busy && !scanning && !payDraft && !locked) save({ reset: !current }); }
      if (event.key === 'Escape' && payDraft) setPayDraft(null);
      else if (event.key === 'Escape' && list) setList(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, scanning, save, list, payDraft, current, locked]);

  // Agency accounts (TBanque), loaded with the screen: the settlement popup proposes the claim company's account.
  // Only the comptes techniques: a claim is never paid from the frais généraux account (Type_Dep D / F).
  useEffect(() => {
    let active = true;
    listAccounts(accessToken).then((rows) => { if (active) setAccounts(technicalAccounts(rows)); }).catch(() => {});
    return () => { active = false; };
  }, [accessToken]);

  // The company of the claim's policy (Compagnie field, filled from the policy) collects on its own account: the
  // newest active account of that company (TBanque.Code_Compagnie), '' when it has none.
  const companyAccount = (rows, company) => {
    const own = rows.filter((row) => company && String(row.code_compagnie) === String(company));
    own.sort((a, b) => String(b.date_ini || '').localeCompare(String(a.date_ini || '')));
    return own[0]?.code_banque || '';
  };

  // Accounts arriving after the popup opened: the default is filled in if nothing was chosen yet.
  useEffect(() => {
    if (payDraft && !payDraft.code_banque && !payDraft.chosen) {
      const code = companyAccount(accounts, form.Code_Compagnie_Assure);
      if (code) setPayDraft((value) => value && ({ ...value, code_banque: value.code_banque || code }));
    }
  }, [accounts, payDraft, form.Code_Compagnie_Assure]);

  // "Réglé" ticked: the settlement popup opens; the claim is marked settled once the popup is validated.
  function tickRegle(checked) {
    if (!checked) { setReglement(null); change({ Regle: false }); return; }
    setPayDraft({
      num_piece: reglement?.num_piece || '', date_reglement: form.Date_Reglement || today(),
      code_banque: reglement?.code_banque || companyAccount(accounts, form.Code_Compagnie_Assure),
      // « Comptabiliser » ticked by default; « Réglé par le siège » / « Pris en charge »: paid by the compagnie, never in the
      // feuille de caisse
      mod_dep: reglement?.mod_dep || 'C', typ_dep: 'T', comptabiliser: reglement ? Boolean(reglement.comptabiliser) : true,
      regle_siege: Boolean(reglement?.regle_siege), pris_en_charge: Boolean(reglement?.pris_en_charge), tried: false,
    });
  }

  const horsCaissePay = Boolean(payDraft?.regle_siege || payDraft?.pris_en_charge);

  function validatePay(event) {
    event.preventDefault();
    const horsCaisse = Boolean(payDraft.regle_siege || payDraft.pris_en_charge);
    const draft = { num_piece: payDraft.num_piece.trim(), date_reglement: payDraft.date_reglement, code_banque: payDraft.code_banque, mod_dep: payDraft.mod_dep || 'C', typ_dep: 'T',
      regle_siege: Boolean(payDraft.regle_siege), pris_en_charge: Boolean(payDraft.pris_en_charge), comptabiliser: !horsCaisse && Boolean(payDraft.comptabiliser) };
    if (!draft.date_reglement || (!horsCaisse && (!draft.num_piece || !draft.code_banque))) { setPayDraft((value) => ({ ...value, tried: true })); return; }
    setReglement(draft); setPayDraft(null);
    change({ Regle: true, Date_Reglement: draft.date_reglement, ...closeWhenSettled({ Regle: true, Date_Reglement: draft.date_reglement }) });
  }

  // Field helpers -----------------------------------------------------------------------------
  const missing = (name) => tried && ((name === 'Date_Sinistre' && !form.Date_Sinistre) || (['Num_Int', 'Code_Client'].includes(name) && !form.Code_Client.trim() && !form.Num_Int.trim()));
  const input = (label, name, { type = 'text', span = 3, maxLength, onBlur, onType, list, placeholder, required = false, search = false } = {}) => (
    <label className={`snr-span-${span}${missing(name) ? ' is-missing' : ''}${search ? ' snr-search' : ''}`}>
      <span>{label}{required && <i> *</i>}</span>
      <input
        type={type} value={form[name]} maxLength={maxLength} onBlur={onBlur} placeholder={placeholder} list={list} readOnly={locked && !search}
        onKeyDown={onBlur ? (event) => { if (event.key === 'Enter') { event.preventDefault(); onBlur(); } } : undefined}
        step={type === 'number' ? 'any' : undefined} min={type === 'number' ? '0' : undefined} max={type === 'datetime-local' ? `${today()}T23:59` : undefined}
        onChange={(event) => {
          change({ [name]: event.target.value });
          // Like the policy screen: the lookup runs as soon as typing pauses.
          if (onType) { clearTimeout(typingTimers.current[name]); typingTimers.current[name] = setTimeout(onType, 450); }
        }}
      />
    </label>
  );
  const branchLabel = lookups.branches.find((branch) => String(branch.id) === String(form.Code_Type_Branche))?.label || '';
  const inBranch = (expert) => form.Code_Type_Branche !== '' && (expert.branches || []).map(String).includes(String(form.Code_Type_Branche));
  const branchExperts = lookups.experts.filter(inBranch);
  const otherExperts = lookups.experts.filter((expert) => !inBranch(expert));

  const choose = (label, name, options, { none = '', noneLabel = '—', span = 3 } = {}) => {
    const known = options.some((option) => String(option.id) === String(form[name])) || String(form[name]) === String(none);
    return (
      <label className={`snr-span-${span}`}>
        <span>{label}</span>
        <select value={form[name]} disabled={locked} onChange={(event) => change({ [name]: event.target.value })}>
          <option value={none}>{noneLabel}</option>
          {!known && form[name] !== '' && <option value={form[name]}>{form[name]}</option>}
          {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
        </select>
      </label>
    );
  };
  const asOptions = (values) => values.map((value) => ({ id: value, label: value }));
  // `follow(patch)` adds to the change the fields that go with it (a settled claim is closed on the same day).
  // `onTick(checked)`, when given, handles the checkbox instead (Réglé opens the settlement popup).
  const flag = (label, name, dateName, follow = () => ({}), onTick = null) => (
    <div className="snr-span-3 snr-flag">
      <label className="snr-check">
        <input type="checkbox" checked={form[name]} onChange={(event) => {
          if (onTick) { onTick(event.target.checked); return; }
          const patch = { [name]: event.target.checked, ...(event.target.checked && !form[dateName] ? { [dateName]: today() } : {}) };
          change({ ...patch, ...follow({ [dateName]: form[dateName], ...patch }) });
        }} />
        {label}
      </label>
      <input type="date" value={form[dateName]} disabled={!form[name]} onChange={(event) => { const patch = { [dateName]: event.target.value }; change({ ...patch, ...follow({ [name]: form[name], ...patch }) }); }} aria-label={`Date ${label}`} />
    </div>
  );
  const closeWhenSettled = (values) => (values.Regle ? { Cloture: true, Date_Cloture: values.Date_Reglement } : {});

  const [statusLabel, statusClass] = statusOf(form);

  return (
    <div className="snr-backdrop" role="presentation">
      <section className="snr-dialog" role="dialog" aria-modal="true" aria-labelledby="snr-title">
        <header className="snr-header">
          <div><span>SINISTRES · MODULE {moduleId}</span><h2 id="snr-title">{mode === 'new' ? 'Déclarer un sinistre' : 'Gestion des sinistres'}</h2></div>
          <div className="snr-header-actions">
            <ModuleLinks current={moduleId} available={available} onNavigate={goTo} />
            <input ref={fileInput} type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,image/*,application/pdf" hidden onChange={chooseImport} />
            <button type="button" className="snr-import" onClick={() => fileInput.current?.click()} disabled={scanning || busy || locked} title="Scanner un constat amiable ou une déclaration (image ou PDF) pour remplir le dossier">
              Importer
            </button>
            <button type="button" className="snr-close" onClick={close} aria-label="Fermer">×</button>
          </div>
        </header>

        <div className="snr-toolbar">
          {current && locked && <button type="button" className="snr-tool snr-primary" onClick={() => { setMessage(null); setEditing(true); }} disabled={busy || scanning}>Modifier</button>}
          {current && !locked && <>
            <button type="button" className="snr-tool snr-primary" onClick={() => save()} disabled={busy || scanning || !dirty} title="Ctrl+S">{busy ? 'Patientez…' : 'Enregistrer'}</button>
            <button type="button" className="snr-tool" onClick={() => (dirty ? open(current) : Promise.resolve(true)).then((done) => { if (done) setEditing(false); })} disabled={busy || scanning}>Annuler</button>
          </>}
          <button type="button" className="snr-tool snr-submit" onClick={() => save({ reset: true })} disabled={busy || scanning || (!dirty && Boolean(current))} title="Enregistre le sinistre puis vide le formulaire pour un nouveau sinistre">{busy && !current ? 'Patientez…' : 'Soumettre'}</button>
          <button type="button" className="snr-tool" onClick={() => setList(newList(clientCode))} disabled={busy}>Lister</button>
          {current && unsent && !dirty && !sendOffer && <button type="button" className="snr-tool" onClick={() => offerSending(current, form, false)} disabled={busy || scanning} title="Ce sinistre n’a pas encore été envoyé au client">Envoyer</button>}
          {current && isAdmin && <button type="button" className="snr-tool snr-danger" onClick={removeClaim} disabled={busy || scanning} title="Supprimer ce sinistre (administrateur)">Supprimer</button>}
          <button type="button" className="snr-tool" onClick={startNew} disabled={busy || scanning || (!current && !dirty)} title="Vider le formulaire pour saisir un nouveau sinistre">＋ Nouveau sinistre</button>
          {!current && <button type="button" className="snr-tool" onClick={() => setList(newList(clientCode))} disabled={busy} title="Choisissez dans la liste le sinistre à modifier">Modifier</button>}
          {message && <p className={`snr-message is-${message.kind}`} role={message.kind === 'error' ? 'alert' : 'status'} title={message.text}>{message.text}</p>}
          <span className="snr-spacer" />
          <span className="snr-number">{current ? `N° ${current}` : proposed ? `Nouveau · n° ${proposed}` : 'Nouveau dossier'}{dirty && <em> · modifié</em>}</span>
          <span className={`snr-badge ${statusClass}`}>{statusLabel}</span>
        </div>

        <div className="snr-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'sinistre'} className={tab === 'sinistre' ? 'is-active' : ''} onClick={() => setTab('sinistre')}>Sinistre</button>
          <button type="button" role="tab" aria-selected={tab === 'suivi'} className={tab === 'suivi' ? 'is-active' : ''} onClick={openFollowUp} disabled={busy} title={current ? 'Étapes, appels et courriers du dossier' : 'Crée le dossier puis ouvre son suivi'}>Suivi</button>
        </div>

        {tab === 'suivi' && current ? (
          <div className="snr-body snr-body-suivi">
            <SinistreSuivi accessToken={accessToken} numero={current} etapes={lookups.etapes} urgences={lookups.urgences} />
          </div>
        ) : (
        <div className="snr-body">
          <fieldset className="snr-group">
            <legend>Dossier</legend>
            {/* Both claim numbers first: typing either one opens that claim with all its information. */}
            <SinistreNumberPicker
              accessToken={accessToken} value={form.Num_Sinistre_Agence} opened={current} missing={missing('Num_Sinistre_Agence')}
              ignored={[current, autoNumber.current].filter(Boolean).map(String)}
              onChange={(typed) => change({ Num_Sinistre_Agence: typed })}
              onType={() => openByNumber('Num_Sinistre_Agence', { quiet: true })}
              onLeave={() => openByNumber('Num_Sinistre_Agence')}
              onPick={(numero) => { if (numero !== current) open(numero); }}
            />
            {input('N° sinistre compagnie', 'Num_Sinistre_Compagnie_Assure', { span: 3, maxLength: 20, onBlur: () => openByNumber('Num_Sinistre_Compagnie_Assure'), onType: () => openByNumber('Num_Sinistre_Compagnie_Assure', { quiet: true }), placeholder: '🔍 Ex : 20260125954V', search: true })}
            {input('Date et heure du sinistre', 'Date_Sinistre', { type: 'datetime-local', span: 3, required: true })}
            {input('Date saisie', 'Date_Saisie', { type: 'date', span: 3 })}
            {input('Lieu du sinistre', 'Lieu_Sinistre', { span: 3, maxLength: 50, placeholder: 'Adresse, route…' })}
            {choose('Branche', 'Code_Type_Branche', lookups.branches)}
          </fieldset>

          <fieldset className="snr-group" disabled={locked}>
            <legend>Assuré et police</legend>
            {input('N° police', 'Num_Int', { maxLength: 15, onBlur: () => fillFromPolicy(), onType: () => fillFromPolicy({ quiet: true }), list: 'snr-client-policies', placeholder: 'Recherche auto', required: true })}
            {/* the plate typed (at any time, client already filled or not): the police of that vehicle, its client, company, branch and risk */}
            {vehicleBranch && input('Immatriculation', 'Num_Imat', { maxLength: 12, onBlur: () => fillFromPolicy({ plate: true, quiet: true }), onType: () => fillFromPolicy({ plate: true, quiet: true }), placeholder: '209 TU 2222' })}
            {vehicleBranch && fleetVehicles.length > 0 && <label className="snr-span-6 snr-fleet">
              <span>Véhicule de la flotte<i> *</i></span>
              <select value={fleetVehicles.find((vehicle) => plateKey(vehicle.num_imat) === plateKey(form.Num_Imat))?.ordre || ''} onChange={(event) => chooseFleetVehicle(event.target.value)}>
                <option value="">— Choisir le véhicule sinistré —</option>
                {fleetVehicles.map((vehicle) => <option key={vehicle.ordre} value={vehicle.ordre}>
                  {[vehicle.num_imat, vehicle.marque, `${vehicle.code_client} ${vehicle.nom_client || ''}`.trim()].filter(Boolean).join(' · ')}{coveredOn(vehicle, form.Date_Sinistre) ? '' : ' (hors flotte à cette date)'}
                </option>)}
              </select>
            </label>}
            <datalist id="snr-client-policies">{clientPolicies.map((row) => <option key={row.num_int || row.num_police} value={row.num_int || row.num_police}>{[row.num_police, row.num_imat, row.nom_branche, row.etat].filter(Boolean).join(' · ')}</option>)}</datalist>
            {input('Code client', 'Code_Client', { span: 2, maxLength: 8, onType: fillFromClient })}
            <label className="snr-span-4 snr-name-search">
              <span>Nom client</span>
              <input value={form.nom_client} maxLength={255} readOnly={locked} autoComplete="off" placeholder="Nom ou prénom du client"
                onChange={(event) => typeClientName(event.target.value)} onKeyDown={nameKeys}
                onBlur={() => setTimeout(() => setNameMatches((current) => ({ ...current, open: false })), 150)} />
              {nameMatches.open && !locked && <ul className="snr-name-matches" role="listbox" aria-label="Clients correspondants">
                {nameMatches.items.map((client, index) => <li key={client.clientCode} role="option" aria-selected={index === nameMatches.active}
                  className={index === nameMatches.active ? 'is-active' : undefined} onMouseDown={(event) => { event.preventDefault(); chooseClient(client); }}>
                  <b>{client.clientCode}</b> {client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(' ')}
                </li>)}
              </ul>}
            </label>
            {/* the client found (its name filled): when a sinistre was last sent to that client */}
            {String(form.Code_Client || '').trim() && String(form.nom_client || '').trim() && <LastSend code={form.Code_Client} objet="sinistre" label="Dernier envoi de sinistre" refresh={sentCount} className="snr-span-6 snr-last-send" />}
            {choose('Compagnie', 'Code_Compagnie_Assure', lookups.compagnies, { span: 6 })}
          </fieldset>

          <fieldset className="snr-group" disabled={locked}>
            <legend>Partie adverse</legend>
            {input('Tiers', 'Tiers1', { span: 6, maxLength: 50 })}
            {choose('Compagnie adverse', 'Code_Compagnie_Advers1', lookups.compagnies_adverses, { none: '0', noneLabel: '(Aucune)' })}
            {input('N° sinistre adverse', 'Num_Sinistre_Compagnie_Advers1', { maxLength: 20 })}
          </fieldset>

          <fieldset className="snr-group" disabled={locked}>
            <legend>Nature du sinistre</legend>
            {choose('Type sinistre', 'Type_Sinistre', lookups.types_sinistre)}
            {choose('Garantie', 'Garantie', asOptions(lookups.garanties))}
            {choose('Type dégâts', 'Type_Degats', asOptions(lookups.types_degats))}
            {choose('Responsabilité', 'Code_Responsabilite', lookups.responsabilites, { none: '0', noneLabel: 'Non définie' })}
            {/* Dégâts: a short text on two lines (the column holds 50 characters) */}
            <label className="snr-span-4 snr-degats">
              <span>Dégâts</span>
              <textarea rows={2} value={form.Degats} maxLength={50} readOnly={locked} onChange={(event) => change({ Degats: event.target.value })} />
            </label>
            <div className="snr-span-2 snr-flag"><label className="snr-check"><input type="checkbox" checked={form.IDA} onChange={(event) => change({ IDA: event.target.checked })} />Convention IDA</label></div>
          </fieldset>

          <fieldset className="snr-group" disabled={locked}>
            <legend>Expertise et règlement</legend>
            {/* the experts of the claim's branch first, then the others; a new expert can be added here */}
            <label className="snr-span-6 snr-expert">
              <span>Expert<button type="button" className="snr-expert-add" onClick={() => setAddingExpert(true)} disabled={locked}>+ Nouvel expert</button></span>
              <select value={form.Code_Expert1} disabled={locked} onChange={(event) => change({ Code_Expert1: event.target.value })}>
                <option value="0">(Aucun)</option>
                {form.Code_Expert1 !== '' && String(form.Code_Expert1) !== '0' && !lookups.experts.some((expert) => String(expert.id) === String(form.Code_Expert1)) && <option value={form.Code_Expert1}>{form.Code_Expert1}</option>}
                {branchExperts.length > 0 && <optgroup label={`Experts ${branchLabel}`}>{branchExperts.map((expert) => <option key={expert.id} value={expert.id}>{expert.label}</option>)}</optgroup>}
                {branchExperts.length > 0
                  ? <optgroup label="Autres experts">{otherExperts.map((expert) => <option key={expert.id} value={expert.id}>{expert.label}</option>)}</optgroup>
                  : otherExperts.map((expert) => <option key={expert.id} value={expert.id}>{expert.label}</option>)}
              </select>
            </label>
            {input('Montant devis', 'Montant_Devis', { type: 'number' })}
            {input('Montant facture', 'Montant_Facture', { type: 'number' })}
            {input('Montant rapport', 'Montant_Rapport', { type: 'number' })}
            {input('Montant quittance', 'Montant_Quittance', { type: 'number' })}
            {input('Montant réglé', 'Montant_Reglement', { type: 'number' })}
            {flag('Réglé', 'Regle', 'Date_Reglement', closeWhenSettled, tickRegle)}
            {flag('Clôturé', 'Cloture', 'Date_Cloture')}
            {reglement && form.Regle && (
              <p className="snr-span-6 snr-pay-note">
                Règlement{reglement.regle_siege ? ' réglé par le siège' : reglement.pris_en_charge ? ' pris en charge' : ''} : pièce <b>{reglement.num_piece || '—'}</b> · {DEPENSE_MODES.find(([code]) => code === reglement.mod_dep)?.[1] || 'Chèque'} · compte <b>{reglement.code_banque || '—'}</b> · {reglement.regle_siege || reglement.pris_en_charge ? 'hors feuille de caisse' : reglement.comptabiliser ? <>comptabilisé dans la feuille de caisse du <b>{frenchDate(journalDayOf(reglement.date_reglement))}</b></> : 'à comptabiliser'} · enregistré avec le dossier
                <button type="button" onClick={() => tickRegle(true)}>Modifier</button>
              </p>
            )}
          </fieldset>

          <fieldset className="snr-group snr-observation" disabled={locked}>
            <legend>Observation</legend>
            <textarea value={form.Observation} maxLength={200} onChange={(event) => change({ Observation: event.target.value })} placeholder="Circonstances, suivi, pièces attendues…" aria-label="Observation" />
            <small>{form.Observation.length}/200</small>
          </fieldset>
        </div>
        )}
      </section>

      {payDraft && (
        <div className="snr-nested" role="presentation">
          <form className="snr-pay" role="dialog" aria-modal="true" aria-labelledby="snr-pay-title" onSubmit={validatePay}>
            <header><h3 id="snr-pay-title">Règlement du sinistre</h3><button type="button" className="snr-close" onClick={() => setPayDraft(null)} aria-label="Fermer">×</button></header>
            {/* paid by the compagnie: the N° pièce and the compte banque are optional, never in the feuille de caisse */}
            <div className="snr-pay-row snr-pay-checks">
              <label className="snr-pay-check"><input type="checkbox" checked={Boolean(payDraft.regle_siege)} onChange={(event) => { const regle_siege = event.target.checked; setPayDraft((value) => ({ ...value, regle_siege, pris_en_charge: regle_siege ? false : value.pris_en_charge })); }} />Réglé par le siège</label>
              <label className="snr-pay-check"><input type="checkbox" checked={Boolean(payDraft.pris_en_charge)} onChange={(event) => { const pris_en_charge = event.target.checked; setPayDraft((value) => ({ ...value, pris_en_charge, regle_siege: pris_en_charge ? false : value.regle_siege })); }} />Pris en charge</label>
            </div>
            <label className={payDraft.tried && !payDraft.num_piece.trim() && !horsCaissePay ? 'is-missing' : ''}>
              <span>N° pièce {!horsCaissePay && <i>*</i>}</span>
              <input autoFocus value={payDraft.num_piece} maxLength={20} onChange={(event) => { const num_piece = event.target.value; setPayDraft((value) => ({ ...value, num_piece })); }} placeholder="Ex : STB 612440" />
            </label>
            <label className={payDraft.tried && !payDraft.date_reglement ? 'is-missing' : ''}>
              <span>Date de règlement <i>*</i></span>
              <input type="date" value={payDraft.date_reglement} onChange={(event) => { const date_reglement = event.target.value; setPayDraft((value) => ({ ...value, date_reglement })); }} />
            </label>
            <label className={payDraft.tried && !payDraft.code_banque && !horsCaissePay ? 'is-missing' : ''}>
              <span>Compte banque {!horsCaissePay && <i>*</i>}</span>
              <select value={payDraft.code_banque} onChange={(event) => { const code_banque = event.target.value; setPayDraft((value) => ({ ...value, code_banque, chosen: true })); }}>
                <option value="">—</option>
                {accounts.map((row) => <option key={row.code_banque} value={row.code_banque}>{row.nom_banque && row.nom_banque !== row.code_banque ? `${row.code_banque} · ${row.nom_banque}` : row.code_banque}</option>)}
              </select>
            </label>
            <div className="snr-pay-row">
              <label>
                <span>Mode de dépense <i>*</i></span>
                <select value={payDraft.mod_dep} onChange={(event) => { const mod_dep = event.target.value; setPayDraft((value) => ({ ...value, mod_dep })); }}>
                  {DEPENSE_MODES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                </select>
              </label>
              <label>
                <span>Type de dépense</span>
                <select value="T" disabled aria-describedby="snr-pay-type"><option value="T">Technique</option></select>
              </label>
            </div>
            {/* ticked: comptabilisé on the journal day of its date (cochée in that journal de dépense, counted in that feuille de
                caisse); unticked: it stays to comptabiliser, as a pièce « à verser » not comptabilisée */}
            <label className="snr-pay-check">
              <input type="checkbox" checked={!horsCaissePay && Boolean(payDraft.comptabiliser)} disabled={horsCaissePay} onChange={(event) => { const comptabiliser = event.target.checked; setPayDraft((value) => ({ ...value, comptabiliser })); }} />
              Comptabiliser dans la feuille de caisse du {frenchDate(journalDayOf(payDraft.date_reglement)) || '…'}
            </label>
            <small id="snr-pay-type" className="snr-pay-note">{horsCaissePay ? 'Réglé par la compagnie : le règlement reste un sinistre du client (état des comptes client) mais n’entre ni dans le Journal de dépense ni dans la feuille de caisse. N° pièce et compte banque facultatifs. ' : ''}Le règlement est enregistré comme dépense technique. Coché : il est comptabilisé à cette date (coché dans le Journal de dépense et compté dans la feuille de caisse de ce jour). Non coché : il reste à comptabiliser dans le Journal de dépense.</small>
            {payDraft.tried && <p className="snr-message is-error">{horsCaissePay ? 'Renseignez la date de règlement.' : 'Renseignez le N° pièce, la date de règlement et le compte banque.'}</p>}
            <footer>
              <button type="button" className="snr-tool" onClick={() => setPayDraft(null)}>Annuler</button>
              <button type="submit" className="snr-tool snr-primary">Valider</button>
            </footer>
          </form>
        </div>
      )}

      {list && (
        <div className="snr-nested" role="presentation">
          <section className="snr-list" role="dialog" aria-modal="true" aria-label="Dossiers sinistres">
            <header>
              <h3>Dossiers sinistres</h3>
              <div className="snr-filters" role="group" aria-label="Statut">
                {STATUS_FILTERS.map(([key, countKey, label]) => (
                  <label key={key} className={`snr-filter-check${list[key] ? ' is-active' : ''}`}>
                    <input type="checkbox" checked={list[key]} onChange={(event) => { const on = event.target.checked; setList((value) => ({ ...value, [key]: on, items: null })); }} />
                    {label}
                    <b className="snr-count">{list.counts ? list.counts[countKey] : '…'}</b>
                  </label>
                ))}
                <label className={`snr-filter-check${list.byEtape ? ' is-active' : ''}`}>
                  <input type="checkbox" checked={list.byEtape} onChange={(event) => { const byEtape = event.target.checked; setList((value) => ({ ...value, byEtape })); }} />
                  Répartis par étape
                </label>
              </div>
              <label className="snr-date-filter">
                <span>Code client</span>
                <input className="snr-client-code" value={list.codeClient} maxLength={8} onChange={(event) => { const codeClient = event.target.value; setList((value) => ({ ...value, codeClient, items: null })); }} placeholder="Tous" aria-label="Filtrer par code client" />
              </label>
              <label className="snr-date-filter">
                <span>Nom client</span>
                <input className="snr-client-name" value={list.nomClient} maxLength={60} onChange={(event) => { const nomClient = event.target.value; setList((value) => ({ ...value, nomClient, items: null })); }} placeholder="Tous" aria-label="Filtrer par nom client" />
              </label>
              <label className="snr-date-filter">
                <span>Type</span>
                <select value={list.typeSinistre} onChange={(event) => { const typeSinistre = event.target.value; setList((value) => ({ ...value, typeSinistre, items: null })); }} aria-label="Filtrer par type de sinistre">
                  <option value="">Tous</option>
                  {lookups.types_sinistre.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                </select>
              </label>
              {/* the step reached by the file (its highest step in the suivi), by its libellé */}
              <label className="snr-date-filter">
                <span>Étape</span>
                <select className="snr-etape-filter" value={list.etape} onChange={(event) => { const etape = event.target.value; setList((value) => ({ ...value, etape, items: null })); }} aria-label="Filtrer par étape">
                  <option value="">Toutes</option>
                  {lookups.etapes.map((option) => <option key={option.id} value={String(option.id)}>{option.id} · {option.label || `Étape ${option.id}`}</option>)}
                  <option value="aucune">Sans étape</option>
                </select>
              </label>
              <div className="snr-date-filter">
                <label className="snr-filter-check-inline"><input type="checkbox" checked={list.byDate} onChange={(event) => { const byDate = event.target.checked; setList((value) => ({ ...value, byDate, items: null })); }} /> Entre deux dates</label>
                <span>Du</span>
                <input type="date" value={list.dateMin} onChange={(event) => { const dateMin = event.target.value; if (dateMin) setList((value) => ({ ...value, dateMin, items: null })); }} aria-label="Sinistres survenus à partir du" />
                <span>Jusqu’au</span>
                <input type="date" value={list.dateMax} min={list.dateMin} onChange={(event) => { const dateMax = event.target.value; if (dateMax) setList((value) => ({ ...value, dateMax, items: null })); }} aria-label="Sinistres survenus jusqu’au" />
              </div>
              {/* Phone: the list shows cards (no column headers), so the order is chosen here */}
              <label className="snr-mobile-sort">
                <span>Trier par</span>
                <select value={`${claimSort.key}:${claimSort.dir}`} onChange={(event) => { const [key, dir] = event.target.value.split(':'); setClaimSort({ key, dir }); }}>
                  {CLAIM_COLUMNS.flatMap(([key, label, kind]) => [
                    <option key={`${key}:asc`} value={`${key}:asc`}>{label} {kind === 'date' ? '(anciens d’abord)' : kind === 'number' ? '(croissant)' : '(A → Z)'}</option>,
                    <option key={`${key}:desc`} value={`${key}:desc`}>{label} {kind === 'date' ? '(récents d’abord)' : kind === 'number' ? '(décroissant)' : '(Z → A)'}</option>,
                  ])}
                </select>
              </label>
              <input autoFocus value={list.q} onChange={(event) => setList((value) => ({ ...value, q: event.target.value }))} placeholder="N° sinistre, code ou nom client, police, immatriculation, tiers, expert…" />
              <button type="button" className="snr-close" onClick={() => setList(null)} aria-label="Fermer">×</button>
            </header>
            <div className="snr-table-wrap">
              {list.items === null ? <p className="snr-empty">Chargement…</p>
                : list.items.length === 0 ? <p className="snr-empty">Aucun dossier trouvé.</p>
                : (list.byEtape ? byStep(list.items) : byAdverseCompany(list.items, lookups.compagnies_adverses)).map((group) => (
                  <section key={group.code || 'none'} className="snr-claims-group">
                    <h4>{group.label} <b className="snr-count">{group.rows.length}</b></h4>
                    <table className="snr-table snr-claims">
                      <thead><tr>{CLAIM_COLUMNS.map(([key, label, kind]) => {
                        const active = claimSort.key === key;
                        return <th key={key} className={kind === 'number' ? 'is-number' : undefined} aria-sort={active ? (claimSort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                          <button type="button" className={`snr-sort${active ? ' is-active' : ''}`} onClick={() => setClaimSort((current) => ({ key, dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc' }))} title="Trier par cette colonne (cliquez de nouveau pour inverser)">
                            {label}<span aria-hidden="true">{active ? (claimSort.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                          </button>
                        </th>;
                      })}</tr></thead>
                      <tbody>
                        {sortClaims(group.rows, claimSort).map((row) => (
                          <tr key={row.Num_Sinistre_Agence} className={`is-clickable${redReason(row, list) ? ' is-overdue' : ''}`} title={redReason(row, list) || undefined} onClick={() => open(row.Num_Sinistre_Agence)}>
                            <td data-label="N° sinistre">{row.Num_Sinistre_Agence}</td><td data-label="Date sinistre">{shortDate(row.Date_Sinistre)}</td><td data-label="Client">{row.Code_Client}</td><td data-label="Nom client" title={row.nom_client || ''}>{row.nom_client}</td>
                            <td data-label="N° police">{row.Num_Int}</td><td data-label="Immat.">{row.Num_Imat}</td><td data-label="Type">{row.Type_Sinistre}</td><td data-label="Expert" title={row.nom_expert || ''}>{row.nom_expert || ''}</td><td data-label="Observation" className="snr-risque" title={row.Risque || ''}>{row.Risque}</td>
                            <td data-label="Devis" className="is-number">{row.Montant_Devis ? money(row.Montant_Devis) : ''}</td><td data-label="Réglé" className="is-number">{row.Montant_Reglement ? money(row.Montant_Reglement) : ''}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </section>
                ))}
            </div>
            <footer><span>{list.items ? `${list.items.length} dossier(s) affiché(s) sur ${list.total}` : ''} · {list.byDate ? `sinistres du ${shortDate(list.dateMin)} au ${shortDate(list.dateMax)}` : `toutes les dates · en rouge : non clôturés du ${shortDate(list.dateMin)} au ${shortDate(list.dateMax)}`} · cliquez une ligne pour l’ouvrir · Échap pour fermer</span><button type="button" className="snr-tool" onClick={() => setList(null)}>Fermer</button></footer>
          </section>
        </div>
      )}
      {addingExpert && <ExpertManagementModal onClose={() => {
        setAddingExpert(false);
        // the expert just saved appears in the list
        getSinistreLookups(accessToken).then((data) => setLookups((current) => ({ ...current, experts: data.experts || current.experts }))).catch(() => {});
      }} />}
      {sendOffer && <SendDialog code={sendOffer.client.code} title={`Envoyer le sinistre N° ${sendOffer.numero} au client`}
        reference={sendOffer.numero}
        intro={`Sinistre N° ${sendOffer.numero}${sendOffer.created ? ' créé' : ' non encore envoyé'}. Voulez-vous l’envoyer au client ${sendOffer.client.code}${sendOffer.client.nom ? ` ${sendOffer.client.nom}` : ''} par WhatsApp ou par email ?`}
        fichier={`Sinistre ${sendOffer.numero.replace(/[^\w .-]/g, '')}.pdf`}
        template="sinistre" vars={(values, lang) => sinistreVars(sendOffer, lang)} makePdf={() => Promise.resolve(new Blob([drawSinistre(sendOffer, frenchDate(today()))], { type: 'application/pdf' }))}
        closeLabel="Ne pas envoyer" sent="Sinistre envoyé" onClose={() => { setSendOffer(null); setSentCount((count) => count + 1); }} />}
      {importFile && <DocumentImportDialog file={importFile} kicker={`SINISTRES · MODULE ${moduleId} · IMPORT`} title="Importer un constat / une déclaration" read={(onProgress) => extractSinistre(accessToken, importFile, onProgress)} summarize={summarizeImport} applyLabel="Appliquer au dossier" onApply={applyImport} onClose={() => setImportFile(null)} />}
    </div>
  );
}
