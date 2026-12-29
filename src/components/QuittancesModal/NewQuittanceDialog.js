import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { API_BASE_URL } from '../../services/apiBase';
import { createQuittance, searchRecords } from '../../services/clientRecordsApi';
import { ClientPickDialog } from '../ModuleLinks/ModuleLinks';
import { showToast } from '../../services/toast';
import { COMPUTED_HINTS, LATER_STATES, QUITTANCE_TYPES, quittanceTotals, TOTAL_PARTS, withNow } from '../ModuleModal/quittanceTotals';

const today = () => new Date().toISOString().slice(0, 10);
const num = (value) => (value === '' || value == null ? null : Number(value));
const at = (day) => (!day ? null : day.length > 10 ? `${day.slice(0, 16)}:00` : `${day}T00:00:00`);
// echeance: the « Effet » of the legacy form; cout_attestation: its FSSR; frais_quit: its Coût de contrat
const blankRow = (effet) => ({ num_quittance: '', echeance: withNow(String(effet).slice(0, 10)), date_saisie: today(), tc: 'C', type_quittance: 'P', debitee: false, tne: false, re: false, avenant: false, num_attestation: '', observation: '', infoquittance: '', periode_mois: '', periode_annee: '', prime_net: '', frais_quit: '', taxe: '', prime_total: '', timbre: '', cout_attestation: '', transport: '', montant_quittance: '', solde_quittance: '', commission: '', montant_a_payer: '' });
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
// The years offered for « Débitée le »: around this year and the year of the effet.
const periodYears = (echeance) => {
  const current = new Date().getFullYear();
  const due = Number(String(echeance || '').slice(0, 4));
  return [...new Set([current - 1, current, current + 1, ...(due >= 2000 && due <= 2100 ? [due] : [])])].sort((a, b) => a - b);
};
// A police en vigueur: état AN (affaire nouvelle) or RV (remise en vigueur), and not expired (as in Gestion des polices).
export const inForce = (police) => ['AN', 'RV'].includes(String(police.etat || '').trim().toUpperCase())
  && (!police.expiration || String(police.expiration).slice(0, 10) >= today());

// "Nouvelle quittance" (Gestion des quittances): the client, one of its polices, then the quittance. Prime totale, montant
// and solde are computed from their parts (quittanceTotals); the number is given by the server when left empty.
// initialClient / initialPolice: opened right after « Créer la police » (Gestion des polices): that client, that police
// chosen (even before its effet), its échéance the police's date d'effet.
export default function NewQuittanceDialog({ moduleId, onSaved, onClose, initialClient = null, initialPolice = null }) {
  const { accessToken } = useAuth();
  const [client, setClient] = useState(initialClient);
  const [polices, setPolices] = useState(null);
  // the police is common to the rows
  const [values, setValues] = useState({ num_int: '' });
  // TC: always C (comptant)
  const [rows, setRows] = useState(() => [blankRow(initialPolice?.effet || today())]);
  const [state, setState] = useState({ busy: false, error: '' });
  const set = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  // the commission rate of the police's branch (TBranche taux_comm, 0.09 = 9 %): commission = prime nette × taux, as the
  // quittance step of a new police computes it (it can still be typed)
  const [taux, setTaux] = useState(null);
  const [branche, setBranche] = useState('');
  const commissionOf = (primeNette) => (primeNette === '' || taux == null ? '' : String(Math.round(Number(primeNette) * taux * 1000) / 1000));
  const setRow = (index, key, value) => setRows((current) => current.map((row, i) => {
    if (i !== index) return row;
    const next = { ...row, [key]: value, ...(key === 'prime_net' && taux != null ? { commission: commissionOf(value) } : {}) };
    return TOTAL_PARTS.has(key) ? { ...next, ...quittanceTotals(next) } : next;
  }));
  // « Débitée le » ticked: this month by default, as the legacy form; unticked: no période
  const setDebitee = (index, debitee) => setRows((current) => current.map((row, i) => (i !== index ? row
    : { ...row, debitee, periode_mois: debitee ? today().slice(5, 7) : '', periode_annee: debitee ? today().slice(0, 4) : '' })));
  const removeRow = (index) => setRows((current) => current.filter((_, i) => i !== index));

  useEffect(() => {
    if (!client) return undefined;
    let active = true;
    setPolices(null);
    fetch(`${API_BASE_URL}/api/polices/client/${encodeURIComponent(client.code)}`, { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } })
      .then((response) => response.json().then((body) => (response.ok && Array.isArray(body) ? body : [])))
      .catch(() => [])
      .then((rows) => {
        if (!active) return;
        setPolices(rows);
        // the police just created, otherwise the first police en vigueur
        const first = (initialPolice && rows.find((police) => String(police.num_int).trim() === String(initialPolice.num_int).trim())) || rows.find(inForce);
        setValues((current) => ({ ...current, num_int: first ? String(first.num_int).trim() : '' }));
      });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, client]);

  // the branch of the police chosen, read from its number (as Gestion des polices does): its commission rate
  useEffect(() => {
    setTaux(null);
    setBranche('');
    const police = (polices || []).find((item) => String(item.num_int).trim() === values.num_int);
    const number = String(police?.num_police || police?.num_int || '').trim();
    if (!number) return undefined;
    let active = true;
    const query = new URLSearchParams({ num_police: number, ...(police.code_compagnie ? { code_compagnie: police.code_compagnie } : {}) });
    fetch(`${API_BASE_URL}/api/polices/numero-branche?${query}`, { headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` } })
      .then((response) => (response.ok ? response.json() : { candidates: [] }))
      .catch(() => ({ candidates: [] }))
      .then((body) => {
        if (!active) return;
        const candidates = (body?.candidates || []).filter((item) => !police.code_compagnie || Number(item.code_compagnie) === Number(police.code_compagnie));
        const branch = candidates.find((item) => item.forme === 'annee') || candidates[0];
        setTaux(branch?.taux_comm == null ? null : Number(branch.taux_comm));
        setBranche(branch?.nom_branche || '');
      });
    return () => { active = false; };
  }, [accessToken, polices, values.num_int]);

  // the taux known after a prime nette was typed: the commissions still empty are computed
  useEffect(() => {
    if (taux == null) return;
    setRows((current) => current.map((row) => (row.prime_net !== '' && row.commission === '' ? { ...row, commission: commissionOf(row.prime_net) } : row)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taux]);

  // The quittance is for a police en vigueur (or the police it was opened for).
  const shownPolices = (polices || []).filter((police) => inForce(police) || String(police.num_int).trim() === values.num_int);
  const chosen = (polices || []).find((police) => String(police.num_int).trim() === values.num_int);
  const label = (police) => `${police.num_police || police.num_int} · ${police.nom_compagnie || ''}${police.risque ? ` · ${police.risque}` : ''}${inForce(police) ? '' : ` · ${String(police.etat || '').trim() || '?'}${police.expiration ? `, expirée le ${String(police.expiration).slice(0, 10).split('-').reverse().join('/')}` : ''}`}`;

  if (!client) return <ClientPickDialog kicker={`MODULE ${moduleId} · NOUVELLE QUITTANCE`} title="Pour quel client ?" onPick={setClient} onClose={onClose} />;

  // The quittances are stored one after the other; the ones stored leave the list, so a refused one can be corrected and
  // the button pressed again without storing the others twice.
  async function submit(event) {
    event.preventDefault();
    if (!values.num_int) { setState({ busy: false, error: 'Choisissez la police de la quittance.' }); return; }
    const missing = rows.findIndex((row) => num(row.prime_net) == null);
    if (missing >= 0) { setState({ busy: false, error: rows.length > 1 ? `Le Prime Net de la quittance ${missing + 1} est obligatoire.` : 'Le Prime Net est obligatoire.' }); return; }
    const halfPeriod = rows.findIndex((row) => row.debitee && !(row.periode_mois && row.periode_annee));
    if (halfPeriod >= 0) { setState({ busy: false, error: `Choisissez le mois et l’année de « Débitée le »${rows.length > 1 ? ` de la quittance ${halfPeriod + 1}` : ''}, ou décochez la case.` }); return; }
    // « Montant à payer »: positive and not more than the solde of the quittance
    const tooMuch = rows.findIndex((row) => num(row.montant_a_payer) != null && (num(row.montant_a_payer) < 0 || num(row.montant_a_payer) > (num(quittanceTotals(row).solde_quittance) ?? 0) + 0.0005));
    if (tooMuch >= 0) { setState({ busy: false, error: `Le montant à payer${rows.length > 1 ? ` de la quittance ${tooMuch + 1}` : ''} doit être positif et ne peut pas dépasser le solde (${Number(quittanceTotals(rows[tooMuch]).solde_quittance || 0).toFixed(3)}).` }); return; }
    setState({ busy: true, error: '' });
    const stored = [];
    let pending = rows;
    try {
      for (const row of rows) {
        const totals = quittanceTotals(row);
        const result = await createQuittance(accessToken, {
          num_int: values.num_int, code_client: client.code, num_quittance: row.num_quittance.trim() || null,
          // one date on the form besides the effet: the date d'émission is the one of the saisie
          date_saisie: at(row.date_saisie || today()), date_emission: at(row.date_saisie || today()), echeance: at(row.echeance), tc: row.tc,
          type_quittance: row.type_quittance, num_attestation: row.num_attestation.trim() || null, observation: row.observation.trim() || null,
          infoquittance: row.infoquittance.trim() || null, tne: row.tne, re: row.re, avenant: row.avenant,
          // without one, the quittance stays « sans période » until Réception comptant
          ...(row.debitee ? { periode: `${row.periode_mois}/${row.periode_annee}` } : {}),
          prime_net: num(row.prime_net), frais_quit: num(row.frais_quit), taxe: num(row.taxe), prime_total: num(totals.prime_total),
          timbre: num(row.timbre), cout_attestation: num(row.cout_attestation), transport: num(row.transport),
          commission: num(row.commission), montant_quittance: num(totals.montant_quittance), solde_quittance: num(totals.solde_quittance),
          ...(num(row.montant_a_payer) ? { montant_a_payer: num(row.montant_a_payer) } : {}),
        });
        stored.push(result.num_quittance);
        pending = pending.slice(1);
      }
      // read back from the server: the quittances just stored must be among those of the police (what « Quittances de
      // la police » lists). When one is not, the window stays open and says it, with what the server answered.
      let found = null;
      try {
        found = (await searchRecords(accessToken, 'receipts', { num_int: values.num_int })).map((item) => String(item.num_quittance || '').trim());
      } catch { found = null; } // the list could not be read: nothing is concluded
      const missing = found ? stored.filter((number) => !found.includes(String(number).trim())) : [];
      if (missing.length) {
        setRows([]);
        setState({ busy: false, error: `Le serveur a accepté la quittance ${missing.join(', ')} mais elle n’apparaît pas sur la police ${values.num_int} (${found.length} quittance(s) trouvée(s)). Notez ce message et transmettez-le.` });
        return;
      }
      showToast(`Quittance ${stored.join(', ')} créée avec succès sur la police ${values.num_int}.`);
      onSaved(stored.join(', '), client, stored);
    } catch (error) {
      setRows(pending);
      setState({ busy: false, error: stored.length ? `Enregistrée(s) : ${stored.join(', ')}. Refusée : ${error.message}` : error.message });
    }
  }

  // In document.body: opened from Gestion des polices it would otherwise be a form inside the police's form
  return createPortal(<div className="module-links-backdrop" role="presentation" onSubmit={(event) => event.stopPropagation()}>
    <form className="module-links-dialog is-wide" role="dialog" aria-modal="true" aria-labelledby="new-quittance-title" onSubmit={submit} noValidate>
      <header><div><span>MODULE {moduleId} · NOUVELLE QUITTANCE</span><h3 id="new-quittance-title">Client {client.code} {client.nom}</h3></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      {polices === null ? <p className="module-links-hint">Chargement des polices du client…</p>
        : !polices.length ? <p className="module-links-error">Ce client n’a aucune police : saisissez d’abord sa police (Gestion des polices · Nouvelle police).</p>
          : <>
            <div className="module-links-grid is-identity">
              <label className="module-links-field"><span>N° Police * <small>· {polices.filter(inForce).length} en vigueur sur {polices.length}</small></span>
                <select value={values.num_int} onChange={(event) => set('num_int', event.target.value)}>
                  {!values.num_int && <option value="">{shownPolices.length ? 'Choisir une police…' : 'Aucune police en vigueur'}</option>}
                  {shownPolices.map((police) => <option key={police.num_int} value={String(police.num_int).trim()}>{label(police)}</option>)}
                </select></label>
              <label className="module-links-field"><span>Compagnie</span><input value={chosen?.nom_compagnie || ''} readOnly /></label>
              <label className="module-links-field"><span>Branche</span><input value={branche || chosen?.nom_branche || ''} readOnly /></label>
              <label className="module-links-field"><span>Client</span><input value={`${client.code} ${client.nom || ''}`.trim()} readOnly /></label>
            </div>
            {rows.map((row, index) => {
              const text = (key, title, props = {}) => <label className="module-links-field"><span>{title}</span><input value={row[key]} onChange={(event) => setRow(index, key, event.target.value)} {...props} /></label>;
              const amount = (key, title, props = {}) => text(key, title, { type: 'number', step: '0.001', min: '0', ...props });
              const total = (key, title) => <label className="module-links-field"><span>{title}</span><input type="number" value={row[key]} readOnly title={COMPUTED_HINTS[key]} /></label>;
              const tick = (key, title) => <label className="module-links-check"><input type="checkbox" checked={row[key]} onChange={(event) => setRow(index, key, event.target.checked)} />{title}</label>;
              return <fieldset key={index} className="module-links-quittance">
                {rows.length > 1 && <legend>Quittance {index + 1}{!state.busy && <button type="button" className="module-links-remove" onClick={() => removeRow(index)} aria-label={`Retirer la quittance ${index + 1}`}>×</button>}</legend>}
                {/* the fields of the legacy entry form, in its order */}
                <div className="module-links-grid is-legacy">
                  {text('num_quittance', 'N° Quittance', { maxLength: 15, placeholder: 'Automatique si vide' })}
                  {text('echeance', 'Effet', { type: 'datetime-local' })}
                  {text('date_saisie', 'Saisie', { type: 'date' })}
                  {amount('prime_net', 'Prime Net *', { min: undefined })}
                  {amount('frais_quit', 'Coût de contrat')}
                  {amount('taxe', 'Taxe')}
                  {amount('commission', taux == null ? 'Commission' : `Commission (${Math.round(taux * 10000) / 100} %)`, { min: undefined })}
                  {total('prime_total', 'Prime Total')}
                  {amount('cout_attestation', 'FSSR')}
                  {amount('timbre', 'Timbre')}
                  {total('montant_quittance', 'Mont. Quittance')}
                  {total('solde_quittance', 'Solde')}
                  <label className="module-links-field"><span>Type Quittance</span><select value={row.type_quittance} onChange={(event) => setRow(index, 'type_quittance', event.target.value)}>
                    {QUITTANCE_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}</select></label>
                  {/* ticked: the quittance is débitée on that month; otherwise it waits in Réception comptant */}
                  <div className="module-links-field is-debit">
                    <label className="module-links-check"><input type="checkbox" checked={row.debitee} onChange={(event) => setDebitee(index, event.target.checked)} />Débitée le</label>
                    <div className="module-links-period">
                      <select aria-label="Débitée · mois" value={row.periode_mois} disabled={!row.debitee} onChange={(event) => setRow(index, 'periode_mois', event.target.value)}>
                        <option value="">Mois</option>{MONTHS.map((name, month) => <option key={name} value={String(month + 1).padStart(2, '0')}>{String(month + 1).padStart(2, '0')} · {name}</option>)}</select>
                      <select aria-label="Débitée · année" value={row.periode_annee} disabled={!row.debitee} onChange={(event) => setRow(index, 'periode_annee', event.target.value)}>
                        <option value="">Année</option>{periodYears(row.echeance).map((year) => <option key={year} value={String(year)}>{year}</option>)}</select>
                    </div>
                  </div>
                  <div className="module-links-checks">{tick('tne', 'T.N.E.')}{tick('re', 'RE')}</div>
                  {amount('transport', 'Frais de transport')}
                  {/* filled: the mémoire de règlement asks this amount for the quittance instead of its solde (only the mémoire) */}
                  {amount('montant_a_payer', 'Montant à payer', { placeholder: 'Solde', title: 'Rempli : montant demandé au client sur le mémoire de règlement à la place du solde' })}
                  {text('num_attestation', 'N° Attestation', { maxLength: 50 })}
                  <div className="module-links-checks is-states">{tick('avenant', 'AVENANT')}
                    {LATER_STATES.map((title) => <label key={title} className="module-links-check is-off" title="Renseigné ensuite par l’application"><input type="checkbox" checked={false} disabled readOnly />{title}</label>)}</div>
                  <label className="module-links-field is-full"><span>Observation Quittance</span><input value={row.observation} maxLength={50} onChange={(event) => setRow(index, 'observation', event.target.value)} /></label>
                  <label className="module-links-field is-full"><span>Informations supplémentaires</span><textarea rows={2} value={row.infoquittance} maxLength={200} onChange={(event) => setRow(index, 'infoquittance', event.target.value)} /></label>
                </div>
              </fieldset>;
            })}
          </>}
      {state.error && <p className="module-links-error" role="alert">{state.error}</p>}
      <footer className="module-links-footer">
        <button type="button" className="module-links-action" onClick={() => (initialClient ? onClose() : setClient(null))} disabled={state.busy}>← Retour</button>
        <button type="submit" className="module-links-action is-primary" disabled={state.busy || !polices?.length || !rows.length}>{state.busy ? 'Enregistrement…' : rows.length > 1 ? `Enregistrer les ${rows.length} quittances` : 'Enregistrer la quittance'}</button>
      </footer>
    </form>
  </div>, document.body);
}
