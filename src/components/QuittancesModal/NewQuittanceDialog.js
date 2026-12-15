import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { API_BASE_URL } from '../../services/apiBase';
import { createQuittance, searchRecords } from '../../services/clientRecordsApi';
import { ClientPickDialog } from '../ModuleLinks/ModuleLinks';
import { showToast } from '../../services/toast';
import { COMPUTED_HINTS, quittanceTotals, TOTAL_PARTS } from '../ModuleModal/quittanceTotals';

const today = () => new Date().toISOString().slice(0, 10);
const num = (value) => (value === '' || value == null ? null : Number(value));
const at = (day) => (day ? `${day}T00:00:00` : null);
const blankRow = (echeance) => ({ num_quittance: '', echeance, tc: 'C', periode_mois: '', periode_annee: '', prime_net: '', frais_quit: '', taxe: '', prime_total: '', timbre: '', cout_attestation: '', transport: '', montant_quittance: '', solde_quittance: '', commission: '' });
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
// The years offered for the période: around this year and the year of the échéance.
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
  // the police and the date d'émission are common; several quittances of that police can be entered at once (rows)
  const [values, setValues] = useState({ num_int: '', date_emission: today() });
  // TC: always C (comptant)
  const [rows, setRows] = useState(() => [blankRow(initialPolice?.effet || today())]);
  const [state, setState] = useState({ busy: false, error: '' });
  const set = (key, value) => setValues((current) => ({ ...current, [key]: value }));
  // the commission rate of the police's branch (TBranche taux_comm, 0.09 = 9 %): commission = prime nette × taux, as the
  // quittance step of a new police computes it (it can still be typed)
  const [taux, setTaux] = useState(null);
  const commissionOf = (primeNette) => (primeNette === '' || taux == null ? '' : String(Math.round(Number(primeNette) * taux * 1000) / 1000));
  const setRow = (index, key, value) => setRows((current) => current.map((row, i) => {
    if (i !== index) return row;
    const next = { ...row, [key]: value, ...(key === 'prime_net' && taux != null ? { commission: commissionOf(value) } : {}) };
    return TOTAL_PARTS.has(key) ? { ...next, ...quittanceTotals(next) } : next;
  }));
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
  const label = (police) => `${police.num_police || police.num_int} · ${police.nom_compagnie || ''}${police.risque ? ` · ${police.risque}` : ''}${inForce(police) ? '' : ` · ${String(police.etat || '').trim() || '?'}${police.expiration ? `, expirée le ${String(police.expiration).slice(0, 10).split('-').reverse().join('/')}` : ''}`}`;

  if (!client) return <ClientPickDialog kicker={`MODULE ${moduleId} · NOUVELLE QUITTANCE`} title="Pour quel client ?" onPick={setClient} onClose={onClose} />;

  // The quittances are stored one after the other; the ones stored leave the list, so a refused one can be corrected and
  // the button pressed again without storing the others twice.
  async function submit(event) {
    event.preventDefault();
    if (!values.num_int) { setState({ busy: false, error: 'Choisissez la police de la quittance.' }); return; }
    const missing = rows.findIndex((row) => num(row.prime_net) == null);
    if (missing >= 0) { setState({ busy: false, error: rows.length > 1 ? `La prime nette de la quittance ${missing + 1} est obligatoire.` : 'La prime nette est obligatoire.' }); return; }
    const halfPeriod = rows.findIndex((row) => Boolean(row.periode_mois) !== Boolean(row.periode_annee));
    if (halfPeriod >= 0) { setState({ busy: false, error: `Choisissez le mois et l’année de la période${rows.length > 1 ? ` de la quittance ${halfPeriod + 1}` : ''}, ou laissez les deux vides.` }); return; }
    setState({ busy: true, error: '' });
    const stored = [];
    let pending = rows;
    try {
      for (const row of rows) {
        const totals = quittanceTotals(row);
        const result = await createQuittance(accessToken, {
          num_int: values.num_int, code_client: client.code, num_quittance: row.num_quittance.trim() || null,
          date_saisie: at(today()), date_emission: at(values.date_emission), echeance: at(row.echeance), tc: row.tc,
          // without one, the quittance stays « sans période » until Réception comptant
          ...(row.periode_mois ? { periode: `${row.periode_mois}/${row.periode_annee}` } : {}),
          prime_net: num(row.prime_net), frais_quit: num(row.frais_quit), taxe: num(row.taxe), prime_total: num(totals.prime_total),
          timbre: num(row.timbre), cout_attestation: num(row.cout_attestation), transport: num(row.transport),
          commission: num(row.commission), montant_quittance: num(totals.montant_quittance), solde_quittance: num(totals.solde_quittance),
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
    <form className="module-links-dialog" role="dialog" aria-modal="true" aria-labelledby="new-quittance-title" onSubmit={submit} noValidate>
      <header><div><span>MODULE {moduleId} · NOUVELLE QUITTANCE</span><h3 id="new-quittance-title">Client {client.code} {client.nom}</h3></div><button type="button" onClick={onClose} aria-label="Fermer">×</button></header>
      {polices === null ? <p className="module-links-hint">Chargement des polices du client…</p>
        : !polices.length ? <p className="module-links-error">Ce client n’a aucune police : saisissez d’abord sa police (Gestion des polices · Nouvelle police).</p>
          : <>
            <label className="module-links-field"><span>Police * <small>· {polices.filter(inForce).length} en vigueur sur {polices.length}</small></span>
              <select value={values.num_int} onChange={(event) => set('num_int', event.target.value)}>
                {!values.num_int && <option value="">{shownPolices.length ? 'Choisir une police…' : 'Aucune police en vigueur'}</option>}
                {shownPolices.map((police) => <option key={police.num_int} value={String(police.num_int).trim()}>{label(police)}</option>)}
              </select></label>
            <label className="module-links-field"><span>Date émission</span><input type="date" value={values.date_emission} onChange={(event) => set('date_emission', event.target.value)} /></label>
            {rows.map((row, index) => <fieldset key={index} className="module-links-quittance">
              {rows.length > 1 && <legend>Quittance {index + 1}{!state.busy && <button type="button" className="module-links-remove" onClick={() => removeRow(index)} aria-label={`Retirer la quittance ${index + 1}`}>×</button>}</legend>}
              <div className="module-links-grid">
                <label className="module-links-field"><span>N° quittance</span><input value={row.num_quittance} maxLength={15} onChange={(event) => setRow(index, 'num_quittance', event.target.value)} placeholder="Automatique si vide" /></label>
                <label className="module-links-field"><span>TC</span><select value={row.tc} onChange={(event) => setRow(index, 'tc', event.target.value)}><option value="C">C · comptant</option></select></label>
                <label className="module-links-field"><span>Échéance</span><input type="date" value={row.echeance} onChange={(event) => setRow(index, 'echeance', event.target.value)} /></label>
                <label className="module-links-field"><span>Période · mois</span><select value={row.periode_mois} onChange={(event) => setRow(index, 'periode_mois', event.target.value)}>
                  <option value="">—</option>{MONTHS.map((name, month) => <option key={name} value={String(month + 1).padStart(2, '0')}>{String(month + 1).padStart(2, '0')} · {name}</option>)}</select></label>
                <label className="module-links-field"><span>Période · année</span><select value={row.periode_annee} onChange={(event) => setRow(index, 'periode_annee', event.target.value)}>
                  <option value="">—</option>{[...new Set([...periodYears(row.echeance), ...(row.periode_annee ? [Number(row.periode_annee)] : [])])].map((year) => <option key={year} value={String(year)}>{year}</option>)}</select></label>
                <label className="module-links-field"><span>Prime nette *</span><input type="number" step="0.001" value={row.prime_net} onChange={(event) => setRow(index, 'prime_net', event.target.value)} /></label>
                {[['frais_quit', 'Coût de quittance'], ['taxe', 'Taxes']].map(([key, text]) => <label key={key} className="module-links-field"><span>{text}</span><input type="number" step="0.001" min="0" value={row[key]} onChange={(event) => setRow(index, key, event.target.value)} /></label>)}
                <label className="module-links-field"><span>Prime totale</span><input type="number" value={row.prime_total} readOnly title={COMPUTED_HINTS.prime_total} /></label>
                {[['timbre', 'Timbre'], ['cout_attestation', 'Coût d’attestation'], ['transport', 'Frais de transport']].map(([key, text]) => <label key={key} className="module-links-field"><span>{text}</span><input type="number" step="0.001" min="0" value={row[key]} onChange={(event) => setRow(index, key, event.target.value)} /></label>)}
                <label className="module-links-field"><span>Montant quittance</span><input type="number" value={row.montant_quittance} readOnly title={COMPUTED_HINTS.montant_quittance} /></label>
                <label className="module-links-field"><span>{taux == null ? 'Commission' : `Commission (${Math.round(taux * 10000) / 100} % de la prime nette)`}</span><input type="number" step="0.001" value={row.commission} onChange={(event) => setRow(index, 'commission', event.target.value)} /></label>
              </div>
            </fieldset>)}
          </>}
      {state.error && <p className="module-links-error" role="alert">{state.error}</p>}
      <footer className="module-links-footer">
        <button type="button" className="module-links-action" onClick={() => (initialClient ? onClose() : setClient(null))} disabled={state.busy}>← Retour</button>
        <button type="submit" className="module-links-action is-primary" disabled={state.busy || !polices?.length || !rows.length}>{state.busy ? 'Enregistrement…' : rows.length > 1 ? `Enregistrer les ${rows.length} quittances` : 'Enregistrer la quittance'}</button>
      </footer>
    </form>
  </div>, document.body);
}
