import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { importDailyFinancial } from '../../services/journalApi';
import { listExpenseAccounts } from '../../services/fraisApi';
import '../EtatImpayeModal/EtatImpayeModal.css';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const MODES = [['C', 'Chèque'], ['V', 'Virement'], ['E', 'Espèces'], ['T', 'Traite'], ['B', 'Carte bancaire']];
// The natures a dépense (Opé D) of the file can be saved as: Technique -> règlement technique (sinistres, ristournes,
// experts); Divers -> sorties diverses or frais généraux. The entrées (Opé R) of Divers are Entrées diverses.
const NATURES = {
  technique: [['T', 'Règlement technique (sinistre, ristourne, expert)']],
  divers: [['S', 'Sorties diverses'], ['D', 'Frais généraux (W.J)'], ['F', 'Frais (M.J)']],
};
const STATUS = { nouveau: 'À enregistrer', existe: 'Déjà dans la base', ignore: 'Non enregistré' };

// « Enregistrer dans la base » of an imported état financier (Technique / Divers): first what would be saved (nothing
// written), then, once confirmed, the new lines saved: Technique R -> TRegCli + RDetRegCli (quittance found by its police
// and échéance), D and Divers -> TDepense with the nature and type chosen here. Lines already there are not saved twice.
export default function ImportSaveDialog({ type, items, onClose, onSaved }) {
  const { accessToken } = useAuth();
  const expenses = items.some((item) => item.ope === 'D');
  const receipts = type === 'divers' && items.some((item) => item.ope === 'R');
  const [types, setTypes] = useState([]);
  const [depense, setDepense] = useState({ typ_dep: NATURES[type][0][0], code_type: '', mod_dep: 'C' });
  const [entree, setEntree] = useState({ typ_dep: 'E', code_type: '', mod_dep: 'C' });
  const [check, setCheck] = useState(null); // the answer of the check (apply false)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    listExpenseAccounts(accessToken).then((list) => setTypes(Array.isArray(list) ? list : [])).catch(() => setTypes([]));
  }, [accessToken]);
  const typesOf = (nature) => types.filter((item) => item.nature === nature);
  const ready = (!expenses || depense.code_type) && (!receipts || entree.code_type);

  async function send(apply) {
    setBusy(true);
    setError('');
    try {
      const result = await importDailyFinancial(accessToken, {
        type, items, apply, ...(expenses ? { depense } : {}), ...(receipts ? { entree } : {}),
      });
      if (apply) onSaved(result);
      else setCheck(result);
    } catch (sendError) {
      setError(sendError.message);
    } finally {
      setBusy(false);
    }
  }

  const kindFields = (label, value, setValue, natures) => <fieldset className="jrn-save-kind" disabled={Boolean(check)}>
    <legend>{label}</legend>
    <label><span>Nature</span><select value={value.typ_dep} onChange={(event) => setValue({ ...value, typ_dep: event.target.value, code_type: '' })}>
      {natures.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
    <label><span>Type</span><select value={value.code_type} onChange={(event) => setValue({ ...value, code_type: event.target.value })} required>
      <option value="">{typesOf(value.typ_dep).length ? 'Choisir le type…' : 'Aucun type pour cette nature'}</option>
      {typesOf(value.typ_dep).map((item) => <option key={item.code_type} value={item.code_type}>{item.code_type} · {item.libelle}</option>)}</select></label>
    <label><span>Mode</span><select value={value.mod_dep} onChange={(event) => setValue({ ...value, mod_dep: event.target.value })}>
      {MODES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
  </fieldset>;

  return <div className="eti-send-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="eti-send jrn-save" role="dialog" aria-modal="true" aria-labelledby="jrn-save-title">
      <h3 id="jrn-save-title">Enregistrer les lignes importées dans la base</h3>
      <p className="eti-send-attachment">
        {type === 'technique'
          ? 'Règlements des clients (R) : enregistrés comme règlements (TRegCli, RDetRegCli) sur la quittance trouvée par son N° police et son échéance ; le solde de la quittance baisse. '
          : 'Entrées (R) et sorties (D) : enregistrées dans les dépenses / recettes diverses (TDepense). '}
        Les lignes déjà dans la base ou dont la quittance n’est pas trouvée avec certitude ne sont pas enregistrées.
      </p>
      {expenses && kindFields(type === 'technique' ? 'Dépenses (Opé D) du fichier' : 'Sorties (Opér D) du fichier', depense, setDepense, NATURES[type])}
      {receipts && kindFields('Entrées (Opér R) du fichier', entree, setEntree, [['E', 'Entrées diverses']])}

      {check && <>
        <p className="jrn-save-summary" role="status"><b>{check.nouveau}</b> ligne(s) à enregistrer · {check.existe} déjà dans la base · {check.ignore} non enregistrée(s)</p>
        <div className="eti-bulk-scroll">
          <table className="eti-bulk-table">
            <thead><tr><th>Opé</th><th>Client</th><th>Pièce</th><th className="eti-num">Montant</th><th>Résultat</th></tr></thead>
            <tbody>{check.lignes.map((line) => <tr key={line.index} className={`is-${line.statut}`}>
              <td>{line.ope}</td><td>{line.code_client} {line.nom_client}</td><td>{line.num_cheq}</td>
              <td className="eti-num">{money.format(line.montant)}</td>
              <td><b>{STATUS[line.statut]}</b>{line.detail ? <small> · {line.detail}</small> : null}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </>}
      {error && <p className="expert-error" role="alert">{error}</p>}
      <footer>
        <button type="button" className="expert-cancel" onClick={check ? () => setCheck(null) : onClose} disabled={busy}>{check ? 'Retour' : 'Annuler'}</button>
        {check
          ? <button type="button" className="expert-submit" onClick={() => send(true)} disabled={busy || !check.nouveau}>{busy ? 'Enregistrement…' : `Enregistrer ${check.nouveau} ligne(s)`}</button>
          : <button type="button" className="expert-submit" onClick={() => send(false)} disabled={busy || !ready}>{busy ? 'Vérification…' : 'Vérifier'}</button>}
      </footer>
    </section>
  </div>;
}
