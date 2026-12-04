import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { listExpenseAccounts } from '../../services/fraisApi';
import '../EtatImpayeModal/EtatImpayeModal.css';

const MODES = [['C', 'Chèque'], ['V', 'Virement'], ['E', 'Espèces'], ['T', 'Traite'], ['B', 'Carte bancaire']];
// The natures a dépense (Opé D) of the file can be saved as: Technique -> règlement technique (sinistres, ristournes,
// experts); Divers -> sorties diverses or frais généraux. The entrées (Opé R) of Divers are Entrées diverses.
const NATURES = {
  technique: [['T', 'Règlement technique (sinistre, ristourne, expert)']],
  divers: [['S', 'Sorties diverses'], ['D', 'Frais généraux (W.J)'], ['F', 'Frais (M.J)']],
};

// The kinds the imported lines are saved with, kept on this browser per état: chosen once, then every import saves at once.
const storeKey = (type) => `assurance-import-kinds-${type}`;
export function savedKinds(type) {
  try { return JSON.parse(window.localStorage.getItem(storeKey(type))) || {}; } catch { return {}; }
}
export function needsOf(type, items) {
  return { depense: items.some((item) => item.ope === 'D'), entree: type === 'divers' && items.some((item) => item.ope === 'R') };
}
// The kinds to send, or null when one still has to be chosen.
export function kindsFor(type, items) {
  const needs = needsOf(type, items);
  const kinds = savedKinds(type);
  if ((needs.depense && !kinds.depense?.code_type) || (needs.entree && !kinds.entree?.code_type)) return null;
  return { ...(needs.depense ? { depense: kinds.depense } : {}), ...(needs.entree ? { entree: kinds.entree } : {}) };
}

// Asked once per état on this browser (the file does not say it): the nature and type the dépenses (Opé D) — and the
// entrées of Divers — are saved with. onChoose(kinds) then saves the file.
export default function ImportSaveDialog({ type, items, onChoose, onClose }) {
  const { accessToken } = useAuth();
  const needs = needsOf(type, items);
  const remembered = savedKinds(type);
  const [types, setTypes] = useState([]);
  const [depense, setDepense] = useState(remembered.depense || { typ_dep: NATURES[type][0][0], code_type: '', mod_dep: 'C' });
  const [entree, setEntree] = useState(remembered.entree || { typ_dep: 'E', code_type: '', mod_dep: 'C' });

  useEffect(() => {
    listExpenseAccounts(accessToken).then((list) => setTypes(Array.isArray(list) ? list : [])).catch(() => setTypes([]));
  }, [accessToken]);
  const typesOf = (nature) => types.filter((item) => item.nature === nature);
  const ready = (!needs.depense || depense.code_type) && (!needs.entree || entree.code_type);

  function choose() {
    const kinds = { ...remembered, ...(needs.depense ? { depense } : {}), ...(needs.entree ? { entree } : {}) };
    window.localStorage.setItem(storeKey(type), JSON.stringify(kinds));
    onChoose({ ...(needs.depense ? { depense } : {}), ...(needs.entree ? { entree } : {}) });
  }

  const kindFields = (label, value, setValue, natures) => <fieldset className="jrn-save-kind">
    <legend>{label}</legend>
    <label><span>Nature</span><select value={value.typ_dep} onChange={(event) => setValue({ ...value, typ_dep: event.target.value, code_type: '' })}>
      {natures.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
    <label><span>Type</span><select value={value.code_type} onChange={(event) => setValue({ ...value, code_type: event.target.value })} required>
      <option value="">{typesOf(value.typ_dep).length ? 'Choisir le type…' : 'Aucun type pour cette nature'}</option>
      {typesOf(value.typ_dep).map((item) => <option key={item.code_type} value={item.code_type}>{item.code_type} · {item.libelle}</option>)}</select></label>
    <label><span>Mode</span><select value={value.mod_dep} onChange={(event) => setValue({ ...value, mod_dep: event.target.value })}>
      {MODES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select></label>
  </fieldset>;

  return <div className="eti-send-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="eti-send jrn-save" role="dialog" aria-modal="true" aria-labelledby="jrn-save-title">
      <h3 id="jrn-save-title">Type des opérations importées</h3>
      <p className="eti-send-attachment">Le fichier ne dit pas la nature ni le type de ces opérations. Choisissez-les une fois : ils seront
        repris automatiquement aux prochains imports sur ce navigateur.</p>
      {needs.depense && kindFields(type === 'technique' ? 'Dépenses (Opé D) du fichier' : 'Sorties (Opér D) du fichier', depense, setDepense, NATURES[type])}
      {needs.entree && kindFields('Entrées (Opér R) du fichier', entree, setEntree, [['E', 'Entrées diverses']])}
      <footer>
        <button type="button" className="expert-cancel" onClick={onClose}>Annuler</button>
        <button type="button" className="expert-submit" onClick={choose} disabled={!ready}>Enregistrer l’import</button>
      </footer>
    </section>
  </div>;
}
