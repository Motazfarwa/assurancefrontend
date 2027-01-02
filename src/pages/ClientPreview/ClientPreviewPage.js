import { useEffect, useState } from 'react';
import EditQuittanceDialog from '../../components/QuittancesModal/EditQuittanceDialog';
import { useAuth } from '../../auth/AuthContext';
import { useClient } from '../../contexts/ClientContext';
import { navigate } from '../../navigation';
import { listClientRecords, searchRecords, updateClientRecord } from '../../services/clientRecordsApi';
import { getClientByCode, nationalityLabel } from '../../services/clientApi';
import { agenceLabel, agenceOfClient } from '../../data/agences';
import { listCompanies } from '../../services/companyApi';
import { downloadClientExcel } from '../../services/clientExcelExport';
import '../ClientManagement/ClientManagementPage.css';

// Fiche client: a value is shown when it holds a letter or a digit (the legacy "." / "-" fillers are empty).
const shown = (value) => { const text = String(value ?? '').trim(); return /[\p{L}\p{N}]/u.test(text) ? text : ''; };
const frDate = (value) => { const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || '')); return match ? `${match[3]}/${match[2]}/${match[1]}` : ''; };

function Field({ label, value, wide = false }) {
  const text = shown(value);
  return <div className={`fc-field${wide ? ' is-wide' : ''}`}><span>{label}</span><strong className={text ? '' : 'is-empty'}>{text || '—'}</strong></div>;
}

function FicheCard({ title, className = '', children }) {
  return <section className={`fc-card${className ? ` ${className}` : ''}`}><h2>{title}</h2><div className="fc-fields">{children}</div></section>;
}

// One address of the client (Domicile / Bureau): address, ville · code postal and its phones; the one used for correspondence is marked.
function AddressBlock({ side, client, correspondence }) {
  const home = side === 'Domicile';
  const phones = [...new Set([...(client[home ? 'homePhones' : 'officePhones'] || []).map((item) => shown(item?.value)),
    shown(client[home ? 'homePhone' : 'officePhone']), home ? '' : shown(client.officePhone2)].filter(Boolean))];
  const city = [client[home ? 'homeCity' : 'officeCity'], client[home ? 'homePostalCode' : 'officePostalCode']].map(shown).filter(Boolean).join(' · ');
  const address = shown(client[home ? 'homeAddress' : 'officeAddress']);
  return <div className={`fc-address is-wide${correspondence ? ' is-correspondence' : ''}`}>
    <div className="fc-address-head"><b>{side}</b>{correspondence && <small>Adresse de correspondance</small>}</div>
    <p className={address || city ? '' : 'is-empty'}>{[address, city].filter(Boolean).join(' — ') || 'Adresse non renseignée'}</p>
    <p className="fc-address-phone"><span>Tél.</span>{phones.length ? phones.join(' · ') : <em>—</em>}</p>
  </div>;
}

const POLICY_COLUMNS = [['num_police', 'N° police'], ['nom_compagnie', 'Compagnie'], ['risque', 'Risque'], ['effet', 'Date effet'], ['echeance', 'Échéance'], ['expiration', 'Expiration'], ['prime_total_affiche', 'Prime totale'], ['obser', 'Observation'], ['commission_affiche', 'Commission']];
// The prime shown for a police (as the legacy software): its last terme quittance when the last quittance is a terme,
// otherwise its first comptant quittance (the API gives it as *_aff; ristournes never count). Without quittance: the police's.
export const shownPrime = (policy, key) => policy[`${key}_aff`] ?? policy[key];
const withShownPrimes = (policy) => ({ ...policy, prime_total_affiche: shownPrime(policy, 'prime_total'), commission_affiche: shownPrime(policy, 'commission') });
// Same columns as the legacy receipts grid. Effet = receipt start (emission) date; Reg = settled (has a settlement date).
const RECEIPT_COLUMNS = [['num_quittance', 'N° quittance'], ['date_saisie', 'Date Saisie'], ['date_emission', 'Effet'], ['tc', 'TC'], ['prime_net', 'P. Net'], ['reg', 'Reg'], ['Date_Reglement', 'Date Reg'], ['commission', 'MM. Comp'], ['Date_M', 'Date Mvt'], ['montant_quittance', 'Mont. Quit.'], ['solde_quittance', 'Solde']];

// key = API field, column = key in the record returned by the API when it differs.
const POLICY_FIELDS = [
  { key: 'effet', label: 'Date effet', type: 'date' }, { key: 'expiration', label: 'Expiration', type: 'date' },
  { key: 'echeance', label: 'Échéance' }, { key: 'duree', label: 'Durée', type: 'number' },
  { key: 'etat', label: 'État' }, { key: 'risque', label: 'Risque' },
  { key: 'num_imat', label: 'Immatriculation' }, { key: 'marque', label: 'Marque' },
  { key: 'garantie', label: 'Garantie' }, { key: 'franchise', label: 'Franchise', type: 'number' },
  { key: 'capital', label: 'Capital', type: 'number' }, { key: 'prime_net', label: 'Prime nette', type: 'number' },
  { key: 'commission', label: 'Commission', type: 'number' }, { key: 'prime_total', label: 'Prime totale', type: 'number' },
  { key: 'obser', label: 'Observation' },
];
// « Modifier la quittance »: EditQuittanceDialog (the fields of the legacy form).

const CLAIM_COLUMNS = [['Num_Sinistre_Agence', 'N° sinistre'], ['Date_Sinistre', 'Date sinistre'], ['Lieu_Sinistre', 'Lieu'], ['Type_Sinistre', 'Type'], ['Garantie', 'Garantie'], ['Montant_Reglement', 'Règlement'], ['Regle', 'Réglé'], ['Cloture', 'Clôturé'], ['Observation', 'Observation']];

const formatValue = (value) => {
  if (typeof value === 'boolean') return value ? 'Oui' : 'Non';
  if (value == null || value === '') return '—';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleDateString('fr-FR');
  return String(value);
};

const initialValue = (record, field) => {
  const value = record[field.column || field.key];
  if (value == null) return '';
  return field.type === 'date' ? String(value).slice(0, 10) : String(value);
};

// Policy status, as in the legacy "Liste des polices" (same rule as the API): AN = in force, expired once its
// expiration date is past; SS / RE / RV = suspended or terminated.
const POLICY_STATUSES = [['tous', 'Tous'], ['vigueur', 'En vigueur'], ['susp', 'Susp. / Rés.'], ['expirees', 'Expirées']];
// Ordre of the legacy "Liste des polices" (client or police), the newest date d'effet first by default.
const POLICY_ORDERS = [['effet', 'Date effet'], ['client', 'Client'], ['police', 'Police']];
const blankPolicyFilters = (code = '') => ({ code_client: code, nom_client: '', num_police: '', statut: 'vigueur', code_compagnie: '', ordre: 'effet', date_debut: '', date_fin: '', obs: '' });
function policyStatus(policy) {
  const etat = String(policy.etat || '').trim().toUpperCase();
  if (etat === 'AN' || etat === 'RV') return policy.expiration && String(policy.expiration).slice(0, 10) < new Date().toISOString().slice(0, 10) ? 'Expirée' : 'En vigueur';
  if (['SS', 'RE'].includes(etat)) return 'Suspendue / résiliée';
  return '';
}
// Fleet contracts and vehicles of a fleet are told apart in the Risque column (the policy's own risque is kept apart).
const flotteOf = (policy) => `Flotte ${policy.flotte_police} · ${[policy.souscripteur_code, policy.souscripteur_nom].filter(Boolean).join(' ')}`;
const isFleet = (policy) => String(policy.flotte || '').trim().toUpperCase() === 'O' || Number(policy.nb_vehicules || 0) > 0;
function withFleet(policy) {
  const risque = policy.risque_police ?? policy.risque;
  const own = String(risque || '').trim();
  // a vehicle of the client in another souscripteur's police flotte: its police fictive (prefix of the client mère + N° police mère,
  // 999012201038280), the flotte and its souscripteur
  if (policy.vehicules_client) return { ...policy, risque_police: risque, num_police_flotte: policy.num_police, num_police: policy.police_fictive || 'Sans police fictive', risque: `Véhicule de flotte · ${policy.vehicules_client}${policy.flotte_police ? ` · ${flotteOf(policy)}` : ''}` };
  // the client's police fictive of a vehicle in a police flotte
  if (policy.flotte_police) return { ...policy, risque_police: risque, risque: `${own ? `${own} · ` : ''}${flotteOf(policy)}` };
  if (!isFleet(policy)) return policy;
  const count = Number(policy.nb_vehicules || 0);
  return { ...policy, risque_police: risque, risque: `Flotte · ${count} véhicule${count > 1 ? 's' : ''}${own ? ` — ${own}` : ''}` };
}
const POLICY_DETAILS = [
  ['num_police', 'N° police'], ['num_int', 'N° dossier'], ['code_client', 'Code client'], ['nom_client', 'Nom client'],
  ['flotte_police', 'Police flotte'], ['souscripteur', 'Souscripteur'],
  ['nom_compagnie', 'Compagnie'], ['code_branche', 'Branche'], ['risque', 'Risque'], ['etat', 'État'],
  ['effet', 'Date effet'], ['echeance', 'Échéance'], ['expiration', 'Expiration'], ['duree', 'Durée'],
  ['num_imat', 'Immatriculation'], ['marque', 'Marque'], ['Garantie', 'Garantie'], ['Franchise', 'Franchise'],
  ['capital', 'Capital'], ['prime_net', 'Prime nette'], ['commission', 'Commission'], ['prime_total', 'Prime totale'],
  ['quittance_aff', 'Prime de la quittance'], ['obser', 'Observation'],
];

export function RecordsDialog({ kicker, title, subtitle, columns: fixedColumns, records, loading, error, onClose, actions, nested = false, wide = false, className = "", filters, onFilterChange, statusTabs, onRowClick, headerActions }) {
  const columns = fixedColumns || Object.keys(records[0] || {}).map((key) => [key, key]);
  return <div className={`client-records-backdrop${nested ? ' is-nested' : ''}`} role="presentation">
    <section className={`client-records-dialog${wide ? " is-wide" : ""}${className ? ` ${className}` : ""}`} role="dialog" aria-modal="true" aria-label={title}>
      <header><div><span>{kicker}</span><h2>{title}</h2>{subtitle && <p className="client-records-subtitle">{subtitle}</p>}</div>{headerActions}<button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      {(filters || statusTabs) && <div className="client-records-filters">
        {filters?.map((filter) => <label key={filter.key}><span>{filter.label}</span>{filter.type === 'select'
          ? <select value={filter.value} onChange={(event) => onFilterChange(filter.key, event.target.value)}>{filter.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          : <input type={filter.type || 'text'} value={filter.value} onChange={(event) => onFilterChange(filter.key, event.target.value)} placeholder={filter.placeholder} maxLength={filter.maxLength} />}</label>)}
        {statusTabs && <div className="client-records-status" role="group" aria-label="État des polices">{statusTabs.options.map(([value, label]) => <button type="button" key={value} className={statusTabs.value === value ? 'is-active' : ''} aria-pressed={statusTabs.value === value} onClick={() => statusTabs.onChange(value)}>{label}</button>)}</div>}
      </div>}
      {loading ? <p className="client-records-message">Chargement des enregistrements…</p> : error ? <p className="client-records-message is-error">{error}</p> : records.length === 0 ? <p className="client-records-message">Aucun enregistrement trouvé.</p> : <div className="client-records-table-wrap"><table><thead><tr>{columns.map(([, label]) => <th key={label}>{label}</th>)}{actions && <th />}</tr></thead><tbody>{records.map((record, index) => <tr key={`${record.num_quittance || record.num_int || record.num_police || ''}-${index}`} className={onRowClick ? 'is-clickable' : undefined} onClick={onRowClick ? () => onRowClick(record) : undefined} title={onRowClick ? 'Voir le détail' : undefined}>{columns.map(([key]) => <td key={key} className={`is-col-${key}`}>{formatValue(record[key])}</td>)}{actions && <td onClick={(event) => event.stopPropagation()}><div className="client-row-actions">{actions(record)}</div></td>}</tr>)}</tbody></table></div>}
      <footer><span>{loading ? '' : `${records.length} résultat${records.length > 1 ? 's' : ''}`}</span><button className="client-secondary-button" type="button" onClick={onClose}>Fermer</button></footer>
    </section>
  </div>;
}

// « Terme / Comptant » of the quittances window: the TC of the quittance (a prime saved without one is comptant, as the
// server reads it; a ristourne has none).
export const RECEIPT_TC = [['', 'Tous'], ['T', 'Terme'], ['C', 'Comptant']];
export const receiptTc = (receipt) => {
  const tc = String(receipt.tc ?? '').trim().toUpperCase();
  return tc || (String(receipt.type_quittance ?? '').trim().toUpperCase() === 'R' ? '' : 'C');
};

// « Détails » of a quittance: every field of the legacy form « GESTION DES QUITTANCES », read only.
const money3 = (value) => (value == null || value === '' ? '—' : Number(value).toLocaleString('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 }));
const field = (record, ...keys) => { for (const key of keys) { if (record[key] != null && record[key] !== '') return record[key]; if (record[key.toLowerCase()] != null && record[key.toLowerCase()] !== '') return record[key.toLowerCase()]; } return null; };
const RECEIPT_DETAILS = [
  ['N° quittance', (r) => field(r, 'num_quittance')], ['N° police', (r) => field(r, 'num_police', 'num_int')], ['Compagnie', (r) => field(r, 'nom_compagnie')],
  ['Branche', (r) => field(r, 'branche', 'code_branche')], ['Client', (r) => [field(r, 'code_client'), field(r, 'nom_client')].filter(Boolean).join(' ')],
  ['Type', (r) => (String(field(r, 'type_quittance') || '').trim() === 'R' ? 'Ristourne' : 'Prime')],
  ['Terme / Comptant', (r) => ({ T: 'Terme', C: 'Comptant' })[receiptTc(r)] || '—'], ['Débitée le', (r) => field(r, 'Periode')],
  ['Date saisie', (r) => formatValue(field(r, 'date_saisie'))], ['Effet', (r) => formatValue(field(r, 'echeance', 'date_emission'))], ['Date mouvement', (r) => formatValue(field(r, 'Date_M'))],
  ['Prime nette', (r) => money3(field(r, 'prime_net'))], ['Coût de contrat', (r) => money3(field(r, 'frais_quit'))], ['Taxe', (r) => money3(field(r, 'Taxe'))],
  ['Prime totale', (r) => money3(field(r, 'prime_total'))], ['FSSR', (r) => money3(field(r, 'cout_attestation'))], ['Timbre', (r) => money3(field(r, 'timbre'))],
  ['Frais de transport', (r) => money3(field(r, 'transport'))], ['Commission', (r) => money3(field(r, 'commission'))], ['Montant quittance', (r) => money3(field(r, 'montant_quittance'))],
  ['Solde', (r) => money3(field(r, 'solde_quittance'))], ['Montant à payer (mémoire)', (r) => (field(r, 'montant_a_payer') == null ? '— (le solde)' : money3(field(r, 'montant_a_payer')))],
  ['Réglée le', (r) => formatValue(field(r, 'Date_Reglement'))], ['Feuille de caisse', (r) => field(r, 'feuille_caisse')], ['Retournée le', (r) => formatValue(field(r, 'Date_Retour'))],
  ['Comptabilisée', (r) => (String(field(r, 'Comptabiliser') || '').trim().toUpperCase() === 'O' ? `Oui${field(r, 'Date_Comptabiliser') ? ` · ${formatValue(field(r, 'Date_Comptabiliser'))}` : ''}` : 'Non')],
  ['N° attestation', (r) => field(r, 'Num_Attestation')], ['Observation', (r) => field(r, 'observation'), 'is-wide'], ['Informations supplémentaires', (r) => field(r, 'infoquittance'), 'is-wide'],
];

export function ReceiptDetailDialog({ receipt, onClose }) {
  const number = String(field(receipt, 'num_quittance') || '').trim();
  return <div className="client-records-backdrop is-nested" role="presentation">
    <section className="client-records-dialog policy-detail-dialog" role="dialog" aria-modal="true" aria-label={`Quittance ${number}`}>
      <header><div><span>MODULE 130 · DÉTAIL DE LA QUITTANCE</span><h2>Quittance {number}</h2></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      <dl className="policy-detail-grid">
        {RECEIPT_DETAILS.map(([label, read, wide]) => { const value = read(receipt); return <div key={label} className={wide}><dt>{label}</dt><dd>{value == null || value === '' ? '—' : String(value)}</dd></div>; })}
      </dl>
      <footer><span /><button className="client-secondary-button" type="button" onClick={onClose}>Fermer</button></footer>
    </section>
  </div>;
}

// The details of one policy, with its actions (Modifier is here, not in the list).
// The durée in the policy's Unité (TPolice.Unite): A = an(s), M = mois, J = jour(s); 1 A is one year, not one month.
export function durationText(policy) {
  const duree = policy.duree;
  if (duree == null || duree === '') return '—';
  const n = Number(duree);
  const unite = String(policy.Unite ?? policy.unite ?? '').trim().toUpperCase();
  const unit = unite === 'A' ? (n > 1 ? 'ans' : 'an') : unite === 'M' ? 'mois' : unite === 'J' ? (n > 1 ? 'jours' : 'jour') : '';
  return unit ? `${duree} ${unit}` : String(duree);
}

export function PolicyDetailDialog({ policy, onClose, actions = null, loading = false }) {
  const value = (key) => {
    if (key === 'etat') return [String(policy.etat || '').trim(), policyStatus(policy)].filter(Boolean).join(' · ') || '—';
    if (key === 'duree') return durationText(policy);
    if (key === 'souscripteur') return [policy.souscripteur_code, policy.souscripteur_nom].filter(Boolean).join(' ') || '—';
    if (['prime_net', 'commission', 'prime_total'].includes(key)) return formatValue(shownPrime(policy, key));
    if (key === 'quittance_aff') return policy.quittance_aff ? `${policy.quittance_aff} · ${policy.tc_aff === 'T' ? 'dernière prime terme' : 'première prime au comptant'}` : '—';
    return formatValue(policy[key]);
  };
  return <div className="client-records-backdrop is-nested" role="presentation">
    <section className="client-records-dialog policy-detail-dialog" role="dialog" aria-modal="true" aria-label={`Police ${policy.num_police || policy.num_int}`}>
      <header><div><span>MODULE 110 · DÉTAIL DE LA POLICE</span><h2>Police {policy.num_police || policy.num_int}</h2>{policyStatus(policy) && <p className="client-records-subtitle">{policyStatus(policy)}</p>}</div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      {loading && <p className="client-records-message">Chargement du détail…</p>}
      <dl className="policy-detail-grid">
        {POLICY_DETAILS.filter(([key]) => policy.flotte_police || !['flotte_police', 'souscripteur'].includes(key)).map(([key, label]) => <div key={key} className={key === 'risque' || key === 'obser' ? 'is-wide' : undefined}><dt>{label}</dt><dd>{value(key)}</dd></div>)}
      </dl>
      <footer><div className="client-row-actions policy-detail-actions">{actions}</div><button className="client-secondary-button" type="button" onClick={onClose}>Fermer</button></footer>
    </section>
  </div>;
}

export function EditRecordDialog({ title, kicker, fields, record, onSave, onClose }) {
  const [values, setValues] = useState(() => Object.fromEntries(fields.map((field) => [field.key, initialValue(record, field)])));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // a computed field (derive) follows the others once one of them was changed
  const shown = (field) => (field.derive && fields.some((other) => !other.readOnly && values[other.key] !== initialValue(record, other)) ? field.derive(values, record) : values[field.key]);

  async function submit(event) {
    event.preventDefault();
    const changes = {};
    fields.forEach((field) => {
      if (field.readOnly || values[field.key] === initialValue(record, field)) return;
      const raw = values[field.key];
      changes[field.key] = raw === '' ? null : field.type === 'number' ? Number(raw) : raw;
    });
    if (Object.keys(changes).length === 0) { onClose(); return; }
    setSaving(true);
    setError('');
    try {
      await onSave(changes);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return <div className="client-records-backdrop is-nested" role="presentation">
    <form className="client-records-dialog" style={{ width: 'min(100%, 640px)' }} onSubmit={submit} role="dialog" aria-modal="true" aria-label={title}>
      <header><div><span>{kicker}</span><h2>{title}</h2></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      <div className="client-edit-form">
        {fields.map((field) => <label key={field.key}><span>{field.label}</span><input type={field.type || 'text'} step={field.type === 'number' ? 'any' : undefined} value={shown(field)} maxLength={field.maxLength} readOnly={field.readOnly} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} /></label>)}
        {error && <p className="client-records-message is-error" role="alert">{error}</p>}
      </div>
      <footer><span /><div className="client-footer-actions"><button className="client-secondary-button" type="button" onClick={onClose}>Annuler</button><button className="client-primary-button" type="submit" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button></div></footer>
    </form>
  </div>;
}

// Lien = the contact (TClient.code_locuteur / nom_locuteur). The legacy software filled these with placeholders
// meaning "none" ('S', '.', 'X', 'SANS', '0'…); TClient.code is not a contact (a leftover 788 on 123 clients).
const NO_VALUE = new Set(['0', 'S', 'SS', 'X', 'XX', 'SANS', 'IND', 'NEANT', 'AUCUN', 'NON', 'RAS']);
const realValue = (value) => {
  const text = String(value ?? '').trim();
  return text && /[\p{L}\p{N}]/u.test(text) && !NO_VALUE.has(text.toUpperCase().replace(/[\s.]/g, '')) ? text : '';
};
const hasLien = (client) => Boolean(realValue(client.relatedCode) || realValue(client.relatedName) || realValue(client.relationship));

// Only the administrator modifies a policy / receipt; another user may only correct a commission already set.
const hasCommission = (record) => Number(record?.commission || 0) !== 0;

export default function ClientPreviewPage() {
  const { client, setClient } = useClient();
  const { accessToken, user } = useAuth();
  // The fiche always shows the client as stored in the database, never a copy kept in the browser (that copy
  // may hold old or unsaved values, e.g. a contact filled in by mistake).
  useEffect(() => {
    const code = String(client.clientCode || '').trim();
    if (!client._persisted || !code || !accessToken) return undefined;
    let active = true;
    getClientByCode(accessToken, code)
      .then((fresh) => { if (active) setClient((current) => (String(current.clientCode).trim() === code ? { ...fresh, _persisted: true } : current)); })
      .catch(() => { /* offline or deleted: keep what is shown */ });
    return () => { active = false; };
  }, [accessToken, client.clientCode, client._persisted, setClient]);
  const canEdit = (record) => Boolean(user?.isAdmin) || hasCommission(record);
  const editFields = (fields) => (user?.isAdmin ? fields : fields.filter((field) => field.key === 'commission'));
  const [policiesOpen, setPoliciesOpen] = useState(false);
  const [policiesState, setPoliciesState] = useState({ loading: false, error: '', records: [] });
  const [receiptsPolicy, setReceiptsPolicy] = useState(null);
  const [receiptsState, setReceiptsState] = useState({ loading: false, error: '', records: [] });
  const [claimsPolicy, setClaimsPolicy] = useState(null);
  const [claimsState, setClaimsState] = useState({ loading: false, error: '', records: [] });
  const [policyFilters, setPolicyFilters] = useState(blankPolicyFilters);
  const [companies, setCompanies] = useState([]);
  const [detailPolicy, setDetailPolicy] = useState(null);
  const [receiptTcFilter, setReceiptTcFilter] = useState(''); // « Terme / Comptant » of the quittances window
  const [detailReceipt, setDetailReceipt] = useState(null);
  const [receiptFilters, setReceiptFilters] = useState({ code_client: '', nom_client: '', num_quittance: '', date_saisie: '' });
  const [receiptsScoped, setReceiptsScoped] = useState(true); // until a filter is edited, only the opened policy's receipts
  const [editing, setEditing] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const fullName = [client.lastName, client.firstName].filter(Boolean).join(' ') || 'Nouveau client';
  const isCompany = client.clientType === 'Societe';
  // a société: its raison sociale (the whole name of the file: the legacy names are split over Nom and Prénom)
  const displayName = [client.lastName, client.firstName].map(shown).filter(Boolean).join(' ') || 'Nouveau client';

  // Policies matching the filters (the client's own code is pre-filled; clear it to search every client).
  async function loadPolicies(filters = policyFilters) {
    setPoliciesState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const records = (await searchRecords(accessToken, 'policies', filters)).map(withFleet).map(withShownPrimes);
      setPoliciesState({ loading: false, error: '', records });
      return records;
    } catch (error) {
      setPoliciesState({ loading: false, error: error.message, records: [] });
      return [];
    }
  }

  async function loadReceipts(policy = receiptsPolicy, filters = receiptFilters, scoped = receiptsScoped) {
    setReceiptsState((current) => ({ ...current, loading: true, error: '' }));
    try {
      const query = scoped ? { num_int: String(policy.num_int).trim() } : filters;
      const receipts = await searchRecords(accessToken, 'receipts', query);
      setReceiptsState({ loading: false, error: '', records: receipts.map((receipt) => ({ ...receipt, reg: receipt.Date_Reglement ? 'O' : 'N' })) });
    } catch (error) {
      setReceiptsState({ loading: false, error: error.message, records: [] });
    }
  }

  // The companies of the "Compagnie" filter, read once the policies window is first opened.
  useEffect(() => {
    if (!policiesOpen || companies.length) return undefined;
    let active = true;
    listCompanies(accessToken)
      .then((result) => { if (active) setCompanies(Array.isArray(result) ? result : result.items || []); })
      .catch(() => {});
    return () => { active = false; };
  }, [policiesOpen, accessToken, companies.length]);

  useEffect(() => {
    if (!policiesOpen) return undefined;
    const timer = setTimeout(() => loadPolicies(policyFilters), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policiesOpen, policyFilters]);

  useEffect(() => {
    if (!receiptsPolicy) return undefined;
    const timer = setTimeout(() => loadReceipts(receiptsPolicy, receiptFilters, receiptsScoped), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptsPolicy, receiptFilters, receiptsScoped]);

  function showPolicies() {
    setPolicyFilters(blankPolicyFilters(client.clientCode || ''));
    setPoliciesState({ loading: true, error: '', records: [] });
    setPoliciesOpen(true);
  }

  async function showClaims(policy) {
    setClaimsPolicy(policy);
    setClaimsState({ loading: true, error: '', records: [] });
    try {
      setClaimsState({ loading: false, error: '', records: await listClientRecords(accessToken, 'claims', client.clientCode, { num_int: policy.num_int }) });
    } catch (error) {
      setClaimsState({ loading: false, error: error.message, records: [] });
    }
  }

  function showReceipts(policy) {
    // a vehicle in a police flotte: the quittances of the contract, in its souscripteur's name
    const owner = policy.vehicules_client && policy.souscripteur_code ? { code: policy.souscripteur_code, nom: policy.souscripteur_nom } : { code: policy.code_client, nom: policy.nom_client };
    setReceiptFilters({ code_client: String(owner.code || client.clientCode || '').trim(), nom_client: String(owner.nom || [client.lastName, client.firstName].filter(Boolean).join(' ')).trim(), num_quittance: '', date_saisie: '' });
    setReceiptsScoped(true);
    setReceiptsState({ loading: true, error: '', records: [] });
    setReceiptsPolicy(policy);
  }

  async function saveEdit(changes) {
    const isPolicy = editing.kind === 'policies';
    await updateClientRecord(accessToken, editing.kind, isPolicy ? editing.record.num_int : editing.record.num_quittance, changes);
    setEditing(null);
    if (isPolicy) {
      const records = await loadPolicies();
      // The detail window shows the policy as saved.
      setDetailPolicy((current) => (current ? records.find((item) => String(item.num_int).trim() === String(current.num_int).trim()) || current : current));
    } else await loadReceipts();
  }

  async function exportExcel() {
    setExporting(true);
    setExportError('');
    try {
      const [policies, receipts] = await Promise.all([
        listClientRecords(accessToken, 'policies', client.clientCode),
        listClientRecords(accessToken, 'receipts', client.clientCode),
      ]);
      await downloadClientExcel({ client, policies, receipts });
    } catch (error) {
      setExportError(error.message || 'Impossible de générer le fichier Excel.');
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="preview-page">
      <div className="preview-navbar preview-print-hide" role="banner">
        <div className="preview-navbar-inner">
          <div className="preview-navbar-top">
            <div className="preview-navbar-brand">
              <a className="preview-navbar-mark" href="/workspace" aria-label="Retour aux modules">A</a>
              <div>
                <strong>Gestion Assurances</strong>
                <ol className="preview-breadcrumb" aria-label="Fil d’Ariane">
                  <li><button type="button" onClick={() => navigate('/workspace')}>Production</button></li>
                  <li><button type="button" onClick={() => navigate('/clients')}>Clients</button></li>
                  <li aria-current="page">Fiche {client.clientCode || 'client'}</li>
                </ol>
              </div>
            </div>
            <div className="preview-navbar-client" title={fullName}>
              <span className="preview-navbar-avatar">{fullName.charAt(0).toUpperCase()}</span>
              <span><strong>{fullName}</strong><small>Code client · {client.clientCode || '—'}</small></span>
            </div>
            <div className="preview-navbar-exports">
              <button className="client-secondary-button client-excel-button" type="button" onClick={exportExcel} disabled={exporting}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0l-4-4m4 4l4-4M5 19h14" /></svg>
                {exporting ? 'Export en cours…' : 'Télécharger Excel'}
              </button>
              <button className="client-primary-button client-pdf-button" type="button" onClick={() => window.print()}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V3h10v6M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v7H7z" /></svg>
                Imprimer / Enregistrer en PDF
              </button>
            </div>
          </div>
          <nav className="preview-navbar-tabs" aria-label="Actions du dossier client">
            <button type="button" onClick={() => navigate('/clients')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m0 0l6-6m-6 6l6 6" /></svg>Retour à la fiche
            </button>
            <button type="button" onClick={showPolicies}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" /></svg>Consulter les polices
            </button>
            <button type="button" onClick={() => navigate('/clients')}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z" /></svg>Modifier le client
            </button>
          </nav>
          {exportError && <p className="client-records-message is-error" role="alert">{exportError}</p>}
        </div>
      </div>
      <article className="preview-paper">
        <header className="preview-document-header">
          <div className="preview-document-brand">GESTION ASSURANCES<small>Assurance Jemmali · Siège</small></div>
          <div className="preview-document-meta"><div>FICHE CLIENT</div><div>Module Production · 100</div><div>Code client : {client.clientCode || '—'}</div></div>
        </header>
        {/* Fiche client: the client (Société: raison sociale, secteur, matricule fiscale; Particulier: nom, prénom, C.I.N.…),
            its coordonnées (Bureau first for a société), its lien and its dossier, on one screen. */}
        <section className="fc-hero">
          <span className="fc-avatar">{displayName.charAt(0).toUpperCase()}</span>
          <div className="fc-hero-main">
            <span className="fc-kicker">FICHE CLIENT · {isCompany ? 'SOCIÉTÉ' : 'PARTICULIER'}</span>
            <h1>{displayName}</h1>
            <p>{shown(client.profession) || (isCompany ? 'Secteur non renseigné' : 'Profession non renseignée')}</p>
          </div>
          <dl className="fc-hero-facts">
            <div><dt>Code client</dt><dd>{client.clientCode || '—'}</dd></div>
            <div><dt>Date de création</dt><dd>{frDate(client.createdAt) || '—'}</dd></div>
            <div><dt>Agence</dt><dd>{agenceLabel(agenceOfClient(client)) || '—'}</dd></div>
          </dl>
        </section>
        <div className="fc-grid">
          <div className="fc-stack fc-main">
          {isCompany
            ? <FicheCard title="Société" className="fc-identity">
              <Field label="Raison sociale" value={displayName} wide />
              <Field label="Secteur" value={client.profession} />
              <Field label="Matricule fiscale" value={client.identityNumber} />
              <Field label="Titre" value={client.title} />
              <Field label="Nationalité" value={nationalityLabel(client)} />
              <Field label="Pays" value={client.country} />
              <Field label="Date de naissance" value={frDate(client.birthDate)} />
              <Field label="Pays de naissance" value={client.birthPlace} />
            </FicheCard>
            : <FicheCard title="Identité" className="fc-identity">
              <Field label="Nom" value={client.lastName} />
              <Field label="Prénom" value={client.firstName} />
              <Field label="Titre" value={client.title} />
              <Field label="Date de naissance" value={frDate(client.birthDate)} />
              <Field label="Pays de naissance" value={client.birthPlace} />
              <Field label="Nationalité" value={nationalityLabel(client)} />
              <Field label="Pays" value={client.country} />
              <Field label="Profession" value={client.profession} />
              <Field label="Situation familiale" value={client.civilStatus} />
              <Field label="N° C.I.N." value={client.identityNumber} />
              <Field label="Date C.I.N." value={frDate(client.identityDate)} />
              <Field label="Lieu C.I.N." value={client.identityPlace} />
              <Field label="N° permis" value={client.licenseNumber} />
              <Field label="Date permis" value={frDate(client.licenseDate)} />
              <Field label="Lieu permis" value={client.licensePlace} />
            </FicheCard>}
            <FicheCard title="Observation" className="fc-notes"><p className={shown(client.notes) ? '' : 'is-empty'}>{shown(client.notes) || 'Aucune observation'}</p></FicheCard>
          </div>
          <FicheCard title="Coordonnées" className="fc-contact">
            {(isCompany ? ['Bureau', 'Domicile'] : ['Domicile', 'Bureau']).map((side) => <AddressBlock key={side} side={side} client={client} correspondence={client.correspondence === side} />)}
            <Field label="Email" value={(client.emailsShown || []).join(' · ') || client.email} wide />
          </FicheCard>
          <div className="fc-stack">
            {/* Shown only when the client has a contact code or a quérabilité: a name alone is legacy filler (CAFETIER, S, X…). */}
            {hasLien(client) && <FicheCard title="Lien"><Field label="Code de contact" value={realValue(client.relatedCode)} /><Field label="Nom du contact" value={realValue(client.relatedName)} /><Field label="Quérabilité" value={realValue(client.relationship)} wide /></FicheCard>}
            <FicheCard title="Dossier">
              <Field label="Type client" value={isCompany ? 'Société' : client.clientType} />
              <Field label="Exonéré" value={client.taxExempt ? 'Oui' : 'Non'} />
              <Field label="Correspondance" value={client.correspondence} />
              <Field label="Type d’envoi" value={({ whatsapp: 'WhatsApp', email: 'Email' })[client.sendType] || ''} />
            </FicheCard>
          </div>
        </div>
      </article>
      {policiesOpen && <RecordsDialog kicker="DOSSIER CLIENT · MODULE 110" title="Polices du client" className="is-policies" columns={POLICY_COLUMNS} {...policiesState} filters={[
        { key: 'num_police', label: 'N° police', value: policyFilters.num_police, placeholder: 'Ex : 0522…' },
        { key: 'nom_client', label: 'Nom client', value: policyFilters.nom_client, placeholder: 'Nom ou prénom' },
        { key: 'code_client', label: 'Code client', value: policyFilters.code_client, placeholder: 'Tous les clients', maxLength: 8 },
        { key: 'code_compagnie', label: 'Compagnie', type: 'select', value: policyFilters.code_compagnie, options: [['', 'Toutes'], ...companies.map((item) => [String(item.code_compagnie), item.nom_compagnie])] },
        { key: 'ordre', label: 'Ordre', type: 'select', value: policyFilters.ordre, options: POLICY_ORDERS },
        { key: 'date_debut', label: 'Effet du', type: 'date', value: policyFilters.date_debut },
        { key: 'date_fin', label: 'au', type: 'date', value: policyFilters.date_fin },
        { key: 'obs', label: 'Obs.', value: policyFilters.obs, placeholder: 'Observation' },
      ]} onFilterChange={(key, value) => setPolicyFilters((current) => ({ ...current, [key]: value }))} statusTabs={{ options: POLICY_STATUSES, value: policyFilters.statut, onChange: (statut) => setPolicyFilters((current) => ({ ...current, statut })) }} onRowClick={setDetailPolicy} onClose={() => { setPoliciesOpen(false); setDetailPolicy(null); }} actions={(policy) => <><button type="button" onClick={() => showReceipts(policy)}>Quittances</button><button type="button" onClick={() => showClaims(policy)}>Sinistres</button></>} />}
      {detailPolicy && <PolicyDetailDialog policy={detailPolicy} onClose={() => setDetailPolicy(null)} />}
      {claimsPolicy && <RecordsDialog nested kicker={`POLICE ${claimsPolicy.num_police_flotte || claimsPolicy.num_police || claimsPolicy.num_int} · SINISTRES`} title="Sinistres de la police" columns={CLAIM_COLUMNS} {...claimsState} onClose={() => setClaimsPolicy(null)} />}
      {receiptsPolicy && <RecordsDialog nested wide kicker="MODULE 130" title="Quittances de la police" subtitle={<>N° police : <b>{receiptsPolicy.num_police_flotte || receiptsPolicy.num_police || receiptsPolicy.num_int}</b></>} columns={RECEIPT_COLUMNS} {...receiptsState} records={receiptsState.records.filter((receipt) => !receiptTcFilter || receiptTc(receipt) === receiptTcFilter)}
        filters={[{ key: 'code_client', label: 'Code client', value: receiptFilters.code_client, placeholder: 'Tous', maxLength: 8 }, { key: 'nom_client', label: 'Nom client', value: receiptFilters.nom_client, placeholder: 'Nom ou prénom' }, { key: 'num_quittance', label: 'N° quittance', value: receiptFilters.num_quittance, placeholder: 'Ex : 2026…' }, { key: 'date_saisie', label: 'Date saisie', value: receiptFilters.date_saisie, type: 'date' }, { key: 'tc', label: 'Terme / Comptant', value: receiptTcFilter, type: 'select', options: RECEIPT_TC }]}
        onFilterChange={(key, value) => { if (key === 'tc') { setReceiptTcFilter(value); return; } setReceiptsScoped(false); setReceiptFilters((current) => ({ ...current, [key]: value })); }} onClose={() => { setReceiptsPolicy(null); setReceiptTcFilter(''); }}
        actions={(receipt) => <><button type="button" onClick={() => setDetailReceipt(receipt)}>Détails</button>{canEdit(receipt) && <button type="button" onClick={() => setEditing({ kind: 'receipts', record: receipt })}>{user?.isAdmin ? 'Modifier' : 'Modifier la commission'}</button>}</>} />}
      {detailReceipt && <ReceiptDetailDialog receipt={detailReceipt} onClose={() => setDetailReceipt(null)} />}
      {editing?.kind === 'receipts' && <EditQuittanceDialog key={editing.record.num_quittance} moduleId="130" record={editing.record} isAdmin={Boolean(user?.isAdmin)} onSave={saveEdit} onClose={() => setEditing(null)} />}
      {editing?.kind === 'policies' && <EditRecordDialog key={editing.record.num_int} kicker="MODULE 110" title={`Modifier la police ${editing.record.num_police || editing.record.num_int}`} fields={editFields(POLICY_FIELDS)} record={editing.record} onSave={saveEdit} onClose={() => setEditing(null)} />}
    </main>
  );
}
