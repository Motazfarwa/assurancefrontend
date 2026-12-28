import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { listQuittanceAttestations } from '../../services/clientRecordsApi';
import { COMPUTED_HINTS, QUITTANCE_TYPES, quittanceTotals, TOTAL_PARTS } from '../ModuleModal/quittanceTotals';
import '../ModuleLinks/ModuleLinks.css';

const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
// a column of the quittance, whatever the case the API gives it (Taxe / taxe, Periode / periode…)
const pick = (record, ...keys) => {
  for (const key of keys) {
    if (record[key] != null) return record[key];
    if (record[key.toLowerCase()] != null) return record[key.toLowerCase()];
  }
  return null;
};
const asText = (value) => (value == null ? '' : String(value).trim());
const asAmount = (value) => (value == null || value === '' ? '' : String(Math.round(Number(value) * 1000) / 1000));
const flag = (value) => asText(value).toUpperCase() === 'O';
const AMOUNTS = ['prime_net', 'frais_quit', 'taxe', 'commission', 'prime_total', 'cout_attestation', 'timbre', 'transport', 'montant_quittance'];

// The form values of a quittance of dbo."TQuittance" (echeance: « Effet », date and hour; Periode: « Débitée le »).
function formOf(record) {
  const periode = asText(pick(record, 'Periode'));
  const [mois, annee] = /^\d{2}\/\d{4}$/.test(periode) ? periode.split('/') : ['', ''];
  const values = {
    echeance: asText(pick(record, 'echeance')).slice(0, 16), date_saisie: asText(pick(record, 'date_saisie')).slice(0, 10),
    type_quittance: asText(pick(record, 'type_quittance')) === 'R' ? 'R' : 'P', tc: asText(pick(record, 'tc')),
    debitee: Boolean(periode), periode_mois: mois, periode_annee: annee,
    tne: flag(pick(record, 'TNE')), re: flag(pick(record, 'RE')), avenant: flag(pick(record, 'AV')),
    num_attestation: asText(pick(record, 'Num_Attestation')), observation: asText(pick(record, 'observation')),
    infoquittance: asText(pick(record, 'infoquittance')),
    montant_a_payer: asAmount(pick(record, 'montant_a_payer')),
  };
  AMOUNTS.forEach((key) => { values[key] = asAmount(pick(record, key === 'taxe' ? 'Taxe' : key)); });
  return values;
}

// What is sent: only the fields changed, in the API's names and types.
function changesOf(form, initial) {
  const changes = {};
  AMOUNTS.forEach((key) => { if (form[key] !== initial[key]) changes[key] = form[key] === '' ? null : Number(form[key]); });
  if (form.echeance !== initial.echeance) changes.echeance = form.echeance ? `${form.echeance.slice(0, 16)}:00` : null;
  if (form.date_saisie !== initial.date_saisie) changes.date_saisie = form.date_saisie ? `${form.date_saisie}T00:00:00` : null;
  if (form.type_quittance !== initial.type_quittance) changes.type_quittance = form.type_quittance;
  if (form.type_quittance === 'P' && form.tc !== initial.tc) changes.tc = form.tc;
  const periode = (values) => (values.debitee ? `${values.periode_mois}/${values.periode_annee}` : '');
  if (periode(form) !== periode(initial)) changes.periode = periode(form);
  ['tne', 're', 'avenant'].forEach((key) => { if (form[key] !== initial[key]) changes[key] = form[key]; });
  ['num_attestation', 'observation', 'infoquittance'].forEach((key) => { if (form[key].trim() !== initial[key]) changes[key] = form[key].trim(); });
  // « Montant à payer » (mémoire de règlement): emptied, the mémoire asks the solde again
  if (form.montant_a_payer !== initial.montant_a_payer) changes.montant_a_payer = form.montant_a_payer === '' ? null : Number(form.montant_a_payer);
  return changes;
}

// « Modifier la quittance »: the fields of the legacy form « GESTION DES QUITTANCES », in its order. The administrator
// changes all of them; another user only the commission and the observation (the server checks it too). A part of the
// prime changed recomputes the Prime Total and the Montant (they can still be typed); the Solde follows the Montant,
// what is already paid staying paid. Retournée, Réglée and Comptabilisée are set by the other modules.
// « Montant à payer »: when filled, the mémoire de règlement asks that amount for the quittance instead of its solde
// (nothing else changes: solde, état des impayés, règlements); every user may set it.
export default function EditQuittanceDialog({ moduleId, record, isAdmin, onSave, onClose }) {
  const { accessToken } = useAuth();
  const initial = useMemo(() => formOf(record), [record]);
  const [form, setForm] = useState(initial);
  const [attestations, setAttestations] = useState(null);
  const [state, setState] = useState({ busy: false, error: '' });
  const number = asText(pick(record, 'num_quittance'));

  useEffect(() => {
    let active = true;
    listQuittanceAttestations(accessToken, number).then((rows) => { if (active) setAttestations(rows); }).catch(() => { if (active) setAttestations([]); });
    return () => { active = false; };
  }, [accessToken, number]);

  const locked = (key) => !isAdmin && !['commission', 'observation', 'montant_a_payer'].includes(key);
  const set = (key, value) => setForm((current) => {
    const next = { ...current, [key]: value };
    if (key === 'type_quittance' && value === 'P' && !next.tc) next.tc = 'C';
    if (!TOTAL_PARTS.has(key) || next.prime_net === '') return next;
    const totals = quittanceTotals(next);
    return { ...next, prime_total: totals.prime_total, montant_quittance: totals.montant_quittance };
  });
  const paid = Number(pick(record, 'montant_quittance') || 0) - Number(pick(record, 'solde_quittance') || 0);
  const solde = form.montant_quittance === '' ? '' : asAmount(Number(form.montant_quittance) - paid);
  const changes = changesOf(form, initial);

  async function submit(event) {
    event.preventDefault();
    if (form.debitee && (!form.periode_mois || !form.periode_annee)) { setState({ busy: false, error: 'Choisissez le mois et l’année de « Débitée le », ou décochez la case.' }); return; }
    if (form.montant_a_payer !== '' && (Number.isNaN(Number(form.montant_a_payer)) || Number(form.montant_a_payer) < 0)) { setState({ busy: false, error: 'Le montant à payer doit être un montant positif.' }); return; }
    if (form.montant_a_payer !== '' && solde !== '' && Number(form.montant_a_payer) > Number(solde) + 0.0005) { setState({ busy: false, error: `Le montant à payer ne peut pas dépasser le solde de la quittance (${Number(solde).toFixed(3)}).` }); return; }
    if (form.montant_quittance !== '' && Number(solde) < -0.0005) { setState({ busy: false, error: `${paid.toFixed(3)} DT sont déjà réglés sur cette quittance : le montant ne peut pas être inférieur.` }); return; }
    if (!Object.keys(changes).length) { onClose(); return; }
    setState({ busy: true, error: '' });
    try {
      await onSave(changes);
    } catch (error) {
      setState({ busy: false, error: error.message });
    }
  }

  const amount = (key, title, props = {}) => <label className="module-links-field"><span>{title}</span>
    <input type="number" step="0.001" value={form[key]} disabled={locked(key)} onChange={(event) => set(key, event.target.value)} title={COMPUTED_HINTS[key]} {...props} /></label>;
  const tick = (key, title) => <label className="module-links-check"><input type="checkbox" checked={form[key]} disabled={locked(key)} onChange={(event) => set(key, event.target.checked)} />{title}</label>;
  const state3 = (title, done, when) => <label className="module-links-check is-off" title={when ? `${title} le ${formatDate(when)}` : undefined}><input type="checkbox" checked={done} disabled readOnly />{title}{when ? ` · ${formatDate(when)}` : ''}</label>;
  const years = [...new Set([new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1, Number(form.periode_annee) || null, Number(form.echeance.slice(0, 4)) || null].filter(Boolean))].sort();

  return createPortal(<div className="module-links-backdrop" role="presentation">
    <form className="module-links-dialog is-wide" role="dialog" aria-modal="true" aria-labelledby="edit-quittance-title" onSubmit={submit} noValidate>
      <header><div><span>MODULE {moduleId} · GESTION DES QUITTANCES</span><h3 id="edit-quittance-title">Modifier la quittance {number}</h3></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      {!isAdmin && <p className="module-links-hint">Seul l’administrateur modifie la quittance : vous pouvez corriger la commission et l’observation.</p>}
      <div className="module-links-grid is-identity">
        <label className="module-links-field"><span>N° Police</span><input value={asText(pick(record, 'num_police', 'num_int'))} readOnly /></label>
        <label className="module-links-field"><span>Compagnie</span><input value={asText(pick(record, 'nom_compagnie'))} readOnly /></label>
        <label className="module-links-field"><span>Branche</span><input value={asText(pick(record, 'branche', 'code_branche'))} readOnly /></label>
        <label className="module-links-field"><span>Client</span><input value={`${asText(pick(record, 'code_client'))} ${asText(pick(record, 'nom_client'))}`.trim()} readOnly /></label>
      </div>
      <fieldset className="module-links-quittance">
        <div className="module-links-grid is-legacy">
          <label className="module-links-field"><span>N° Quittance</span><input value={number} readOnly title="Le numéro ne change pas ici (Recodification de client)" /></label>
          <label className="module-links-field"><span>Effet</span><input type="datetime-local" value={form.echeance} disabled={locked('echeance')} onChange={(event) => set('echeance', event.target.value)} /></label>
          <label className="module-links-field"><span>Saisie</span><input type="date" value={form.date_saisie} disabled={locked('date_saisie')} onChange={(event) => set('date_saisie', event.target.value)} /></label>
          {amount('prime_net', 'Prime Net')}
          {amount('frais_quit', 'Coût de contrat', { min: 0 })}
          {amount('taxe', 'Taxe', { min: 0 })}
          {amount('commission', 'Commission')}
          {amount('prime_total', 'Prime Total', { min: 0 })}
          {amount('cout_attestation', 'FSSR', { min: 0 })}
          {amount('timbre', 'Timbre', { min: 0 })}
          {amount('montant_quittance', 'Mont. Quittance', { min: 0 })}
          <label className="module-links-field"><span>Solde</span><input type="number" value={solde} readOnly title={`Montant moins ce qui est déjà réglé (${paid.toFixed(3)})`} /></label>
          {amount('montant_a_payer', 'Montant à payer', { min: 0, placeholder: 'Solde', title: 'Rempli : montant demandé au client sur le mémoire de règlement à la place du solde' })}
          <label className="module-links-field"><span>Type Quittance</span><select value={form.type_quittance} disabled={locked('type_quittance')} onChange={(event) => set('type_quittance', event.target.value)}>
            {QUITTANCE_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
          <label className="module-links-field"><span>TC</span><select value={form.type_quittance === 'R' ? '' : form.tc} disabled={locked('tc') || form.type_quittance === 'R'} onChange={(event) => set('tc', event.target.value)} title={form.type_quittance === 'R' ? 'Une ristourne n’a pas de TC' : undefined}>
            {form.type_quittance === 'R' || !form.tc ? <option value="">—</option> : null}<option value="C">C · comptant</option><option value="T">T · terme</option></select></label>
          {/* ticked: the quittance is débitée on that month; unticked: it waits in Réception comptant */}
          <div className="module-links-field is-debit">
            <label className="module-links-check"><input type="checkbox" checked={form.debitee} disabled={locked('periode')}
              onChange={(event) => setForm((current) => ({ ...current, debitee: event.target.checked, periode_mois: event.target.checked ? current.periode_mois || new Date().toISOString().slice(5, 7) : '', periode_annee: event.target.checked ? current.periode_annee || new Date().toISOString().slice(0, 4) : '' }))} />Débitée le</label>
            <div className="module-links-period">
              <select aria-label="Débitée · mois" value={form.periode_mois} disabled={locked('periode') || !form.debitee} onChange={(event) => set('periode_mois', event.target.value)}>
                <option value="">Mois</option>{MONTHS.map((name, month) => <option key={name} value={String(month + 1).padStart(2, '0')}>{String(month + 1).padStart(2, '0')} · {name}</option>)}</select>
              <select aria-label="Débitée · année" value={form.periode_annee} disabled={locked('periode') || !form.debitee} onChange={(event) => set('periode_annee', event.target.value)}>
                <option value="">Année</option>{years.map((year) => <option key={year} value={String(year)}>{year}</option>)}</select>
            </div>
          </div>
          <div className="module-links-checks">{tick('tne', 'T.N.E.')}{tick('re', 'RE')}</div>
          {amount('transport', 'Frais de transport', { min: 0 })}
          <label className="module-links-field"><span>N° Attestation</span><input value={form.num_attestation} maxLength={50} disabled={locked('num_attestation')} onChange={(event) => set('num_attestation', event.target.value)} /></label>
          <div className="module-links-checks is-states">{tick('avenant', 'AVENANT')}
            {state3('Retournée', Boolean(pick(record, 'Date_Retour')), pick(record, 'Date_Retour'))}
            {state3('Réglée', Boolean(pick(record, 'Date_Reglement')), pick(record, 'Date_Reglement'))}
            {state3('Comptabilisée', flag(pick(record, 'Comptabiliser')), pick(record, 'Date_Comptabiliser'))}</div>
          <label className="module-links-field is-full"><span>Observation Quittance</span><input value={form.observation} maxLength={50} disabled={locked('observation')} onChange={(event) => set('observation', event.target.value)} /></label>
        </div>
      </fieldset>
      <fieldset className="module-links-quittance" aria-label="Attestation">
        <legend>Attestation</legend>
        {attestations === null ? <p className="module-links-hint">Chargement…</p> : !attestations.length ? <p className="module-links-hint">Aucune attestation pour cette quittance.</p>
          : <table className="module-links-table"><thead><tr><th>N° Attestation</th><th>Observation</th><th>Date</th></tr></thead>
            <tbody>{attestations.map((item, index) => <tr key={`${item.num_attestation}-${index}`}><td>{item.num_attestation || '—'}</td><td>{item.observation || ''}</td><td>{formatDate(item.date_attestation)}</td></tr>)}</tbody></table>}
      </fieldset>
      <label className="module-links-field is-full"><span>Informations supplémentaires</span><textarea rows={2} value={form.infoquittance} maxLength={200} disabled={locked('infoquittance')} onChange={(event) => set('infoquittance', event.target.value)} /></label>
      {state.error && <p className="module-links-error" role="alert">{state.error}</p>}
      <footer className="module-links-footer">
        <button type="button" className="module-links-action" onClick={onClose} disabled={state.busy}>Annuler</button>
        <button type="submit" className="module-links-action is-primary" disabled={state.busy}>{state.busy ? 'Enregistrement…' : 'Enregistrer'}</button>
      </footer>
    </form>
  </div>, document.body);
}
