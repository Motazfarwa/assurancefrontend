import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getClientByCode } from '../../services/clientApi';
import { searchRecords, updateClientRecord } from '../../services/clientRecordsApi';
import { isBordereauCompany, listCompanies } from '../../services/companyApi';
import { RecordsDialog } from '../../pages/ClientPreview/ClientPreviewPage';
import EditQuittanceDialog from './EditQuittanceDialog';
import ModuleLinks from '../ModuleLinks/ModuleLinks';
import NewQuittanceDialog from './NewQuittanceDialog';
import QuittancePrintPreview from './QuittancePrintPreview';
import ChequeModal from '../ChequeModal/ChequeModal';
import '../JournalModal/JournalModal.css';
// the cachet (stamp and signature) put on a quittance printed: the agency's own for GAT, BH ASSURANCES, MAGHREBIA and
// LLOYD, « Cabinet d'Assurance JEMMALI » for ASTREE and CARTE (public/cachets), the cachet of the agency for any other
export const CACHET = `${process.env.PUBLIC_URL || ''}/cachets/cachet.png`;
const COMPANY_CACHETS = { GAT: 'gat.png', 'BH ASSURANCES': 'bh.png', MAGHREBIA: 'maghrebia.png', LLOYD: 'lloyd.png', ASTREE: 'jemmali.png', CARTE: 'jemmali.png' };
export const cachetOf = (compagnie) => {
  const file = COMPANY_CACHETS[String(compagnie || '').trim().toUpperCase()];
  return file ? `${process.env.PUBLIC_URL || ''}/cachets/${file}` : CACHET;
};

// A quittance not réglée: a solde left, and neither a date de règlement nor a feuille de caisse.
const empty = (value) => ['', '—', '-', '...'].includes(String(value ?? '').trim());
export const notPaid = (record) => Number(record?.solde_quittance || 0) > 0.0005 && empty(record?.Date_Reglement) && empty(record?.feuille_caisse);

const COLUMNS = [
  ['num_quittance', 'N° quittance'], ['num_police', 'N° police'], ['code_client', 'Code client'], ['nom_client', 'Nom client'],
  ['nom_compagnie', 'Compagnie'], ['echeance', 'Échéance'], ['tc', 'TC'], ['Periode', 'Période'], ['prime_total', 'Prime totale'],
  ['commission', 'Commission'], ['solde_quittance', 'Solde'], ['Date_Reglement', 'Date Reg'], ['feuille_caisse', 'Feuille de caisse'], ['observation', 'Observation'],
];
const STATUSES = [['tous', 'Toutes'], ['impayees', 'Impayées'], ['reglees', 'Réglées']];
const iso = (day) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
// By default the quittances due this month.
const blankFilters = () => {
  const now = new Date();
  return {
    code_client: '', nom_client: '', num_police: '', num_quittance: '', code_compagnie: '', date_saisie: '', reglement: 'tous',
    date_min: iso(new Date(now.getFullYear(), now.getMonth(), 1)), date_max: iso(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
  };
};
// A quittance searched by its number, its police, its client or its date de saisie is found whatever its échéance:
// typing one of them empties the échéance dates of the month (put back once they are all emptied again).
const SEARCH_KEYS = ['num_quittance', 'num_police', 'code_client', 'nom_client', 'date_saisie'];
const searching = (values) => SEARCH_KEYS.some((key) => String(values[key] || '').trim());
export function nextFilters(current, key, value, monthDates) {
  const next = { ...current, [key]: value };
  if (key === 'date_min' || key === 'date_max') return { ...next, autoDates: false };
  if (!SEARCH_KEYS.includes(key)) return next;
  if (searching(next) && !current.autoDates && current.date_min === monthDates.date_min && current.date_max === monthDates.date_max) {
    return { ...next, date_min: '', date_max: '', autoDates: true };
  }
  if (!searching(next) && current.autoDates) return { ...next, ...monthDates, autoDates: false };
  return next;
}
// Only the administrator modifies a quittance; another user may only correct a commission already set.
const hasCommission = (record) => Number(record?.commission || 0) !== 0;

// Module "Gestion des quittances": the quittances of every client, found by client, police, quittance, company,
// échéance or date de saisie, like the policies window of Gestion des polices; a row opens its modification.
export default function QuittancesModal({ moduleId, onClose, onNavigate, available }) {
  const { accessToken, user } = useAuth();
  const [filters, setFilters] = useState(blankFilters);
  const [companies, setCompanies] = useState([]);
  const [state, setState] = useState({ loading: true, error: '', records: [] });
  const [editing, setEditing] = useState(null);
  const [creating, setCreating] = useState(false);
  const [printed, setPrinted] = useState(null); // { record, signature }: the signed quittance shown, ready to print
  // « régler ? » asked: { code, nom, rows: the quittances not réglées, print: the quittance asked to be printed (or none) }
  const [unpaid, setUnpaid] = useState(null);
  const [paying, setPaying] = useState(null); // { code, rows } opened in « Saisir pièce de règlement »
  const asked = useRef(new Set()); // the clients already asked since the window was opened (asked once each)
  const print = (record) => { setNotice(''); setPrinted({ record, signature: cachetOf(record.nom_compagnie) }); };
  const [notice, setNotice] = useState('');
  const latest = useRef(0); // only the answer of the last search is shown (an older, slower one is dropped)

  useEffect(() => {
    let active = true;
    listCompanies(accessToken)
      // Without STAR, MAE, SALIM, EUROP ASSISTANCE and EL AMANA TAKAFUL, as in Réception comptant.
      .then((result) => { if (active) setCompanies((Array.isArray(result) ? result : result.items || []).filter(isBordereauCompany)); })
      .catch(() => {});
    return () => { active = false; };
  }, [accessToken]);

  async function load(current = filters) {
    const request = latest.current + 1;
    latest.current = request;
    setState((previous) => ({ ...previous, loading: true, error: '' }));
    const { autoDates, ...criteria } = current;
    // A typed code finds the client by its code: the name shown beside it is not a second filter.
    if (criteria.code_client.trim()) criteria.nom_client = '';
    try {
      const records = await searchRecords(accessToken, 'receipts', { ...criteria, limit: 1000 });
      if (latest.current !== request) return;
      setState({ loading: false, error: '', records });
      // a client searched (its code or its name) with quittances not réglées: « régler ? » asked at once, once per client
      if (criteria.code_client.trim() || criteria.nom_client.trim()) {
        const rows = records.filter(notPaid);
        const codes = [...new Set(rows.map((row) => String(row.code_client || '').trim()))];
        if (rows.length && codes.length === 1 && codes[0] && !asked.current.has(codes[0])) {
          asked.current.add(codes[0]);
          setUnpaid({ code: codes[0], nom: String(rows[0].nom_client || '').trim(), rows });
        }
      }
    } catch (error) {
      if (latest.current === request) setState({ loading: false, error: error.message, records: [] });
    }
  }

  useEffect(() => {
    const timer = setTimeout(() => load(filters), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // A typed code brings the client's name into "Nom client" (cleared with the code).
  const code = filters.code_client.trim();
  useEffect(() => {
    if (!code) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      getClientByCode(accessToken, code)
        .then((client) => { if (active) setFilters((current) => (current.code_client.trim() === code ? { ...current, nom_client: (client?.nom_client || '').trim() } : current)); })
        .catch(() => { if (active) setFilters((current) => (current.code_client.trim() === code ? { ...current, nom_client: '' } : current)); });
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [accessToken, code]);

  const canEdit = (record) => Boolean(user?.isAdmin) || hasCommission(record);

  async function save(changes) {
    await updateClientRecord(accessToken, 'receipts', editing.num_quittance, changes);
    setEditing(null);
    await load();
  }

  return <>
    <RecordsDialog
      wide
      className="quittances-dialog"
      kicker={`PRODUCTION · MODULE ${moduleId}`}
      title="Gestion des quittances"
      subtitle={notice || undefined}
      headerActions={<ModuleLinks current={moduleId} available={available} onNavigate={onNavigate}>
        <button type="button" className="module-links-action is-primary" onClick={() => { setNotice(''); setCreating(true); }}>＋ Nouvelle quittance</button>
        <button type="button" className="module-links-action" onClick={() => setNotice(user?.isAdmin ? 'Modifier : cliquez sur la quittance à modifier dans la liste.' : 'Modifier : seule la commission d’une quittance peut être corrigée, cliquez sur la quittance dans la liste.')}>Modifier</button>
      </ModuleLinks>}
      columns={COLUMNS}
      {...state}
      filters={[
        { key: 'num_quittance', label: 'N° quittance', value: filters.num_quittance, placeholder: 'Ex : 2026…', maxLength: 30 },
        { key: 'num_police', label: 'N° police', value: filters.num_police, placeholder: 'Ex : 0522…', maxLength: 30 },
        { key: 'code_client', label: 'Code client', value: filters.code_client, placeholder: 'Tous', maxLength: 8 },
        { key: 'nom_client', label: 'Nom client', value: filters.nom_client, placeholder: 'Nom ou prénom' },
        { key: 'code_compagnie', label: 'Compagnie', type: 'select', value: filters.code_compagnie, options: [['', 'Toutes'], ...companies.map((item) => [String(item.code_compagnie), item.nom_compagnie])] },
        { key: 'date_min', label: 'Échéance du', type: 'date', value: filters.date_min },
        { key: 'date_max', label: 'au', type: 'date', value: filters.date_max },
        { key: 'date_saisie', label: 'Date saisie', type: 'date', value: filters.date_saisie },
      ]}
      onFilterChange={(key, value) => setFilters((current) => {
        const next = nextFilters(current, key, value, (({ date_min, date_max }) => ({ date_min, date_max }))(blankFilters()));
        return key === 'code_client' && !String(value).trim() && current.code_client.trim() ? { ...next, nom_client: '' } : next;
      })}
      statusTabs={{ options: STATUSES, value: filters.reglement, onChange: (reglement) => setFilters((current) => ({ ...current, reglement })) }}
      onRowClick={(record) => { if (canEdit(record)) setEditing(record); }}
      onClose={onClose}
      actions={(record) => <>
        {canEdit(record) && <button type="button" onClick={() => setEditing(record)}>{user?.isAdmin ? 'Modifier' : 'Modifier la commission'}</button>}
        {/* the quittance shown as its PDF, to print or download */}
        <button type="button" onClick={() => (notPaid(record) ? setUnpaid({ code: String(record.code_client || '').trim(), nom: String(record.nom_client || '').trim(), rows: [record], print: record }) : print(record))} aria-label={`Imprimer la quittance ${record.num_quittance} en PDF`}>Imprimer PDF</button>
      </>}
    />
    {/* « Imprimer PDF »: the quittance shown at once in PDF, with the cachet of its compagnie (cachetOf) */}
    {printed && <QuittancePrintPreview record={printed.record} signature={printed.signature} onClose={() => setPrinted(null)} />}
    {/* a quittance not réglée: régler it first (« Saisir pièce de règlement » opened on it), or print it as it is */}
    {/* above the list of the quittances (its window is at z-index 1000) */}
    {unpaid && <div className="jrn-confirm-backdrop" role="presentation" style={{ zIndex: 1100 }}>
      <section className="jrn-confirm" role="alertdialog" aria-modal="true" aria-labelledby="qtc-unpaid-title" aria-describedby="qtc-unpaid-text">
        <h3 id="qtc-unpaid-title">Quittance non réglée</h3>
        {unpaid.rows.length === 1
          ? <p id="qtc-unpaid-text">La quittance <b>{String(unpaid.rows[0].num_quittance).trim()}</b> du client {unpaid.code} {unpaid.nom} n’est pas réglée (solde {unpaid.rows[0].solde_quittance}, ni date de règlement ni feuille de caisse). Voulez-vous la régler ?</p>
          : <p id="qtc-unpaid-text">{unpaid.rows.length} quittances du client {unpaid.code} {unpaid.nom} ne sont pas réglées (ni date de règlement ni feuille de caisse) : {unpaid.rows.map((row) => `${String(row.num_quittance).trim()} (solde ${row.solde_quittance})`).join(', ')}. Voulez-vous les régler ?</p>}
        <footer>
          <button type="button" className="jrn-confirm-cancel" onClick={() => setUnpaid(null)}>{unpaid.print ? 'Annuler' : 'Non'}</button>
          {unpaid.print && <button type="button" className="jrn-confirm-cancel" onClick={() => { const record = unpaid.print; setUnpaid(null); print(record); }}>Imprimer sans régler</button>}
          <button type="button" className="jrn-confirm-ok" onClick={() => { setPaying(unpaid); setUnpaid(null); }}>Oui, régler</button>
        </footer>
      </section>
    </div>}
    {paying && <div style={{ position: 'relative', zIndex: 1100 }}><ChequeModal initialClientCode={paying.code} initialQuittance={paying.rows.map((row) => row.num_quittance)}
      onClose={() => { setPaying(null); load(); }} /></div>}
    {creating && <NewQuittanceDialog moduleId={moduleId} onClose={() => setCreating(false)}
      onSaved={(number, client, numbers = [number]) => {
        setCreating(false);
        setNotice(`${numbers.length > 1 ? 'Quittances' : 'Quittance'} ${number} ${numbers.length > 1 ? 'enregistrées' : 'enregistrée'} pour le client ${client.code}${client.nom ? ` ${client.nom}` : ''}.`);
        // one quittance: shown by its number; several: the client's quittances
        setFilters((current) => (numbers.length > 1
          ? nextFilters(current, 'code_client', client.code, (({ date_min, date_max }) => ({ date_min, date_max }))(blankFilters()))
          : nextFilters(current, 'num_quittance', number, (({ date_min, date_max }) => ({ date_min, date_max }))(blankFilters()))));
      }} />}
    {editing && <EditQuittanceDialog key={editing.num_quittance} moduleId={moduleId} record={editing} isAdmin={Boolean(user?.isAdmin)} onSave={save} onClose={() => setEditing(null)} />}
  </>;
}
