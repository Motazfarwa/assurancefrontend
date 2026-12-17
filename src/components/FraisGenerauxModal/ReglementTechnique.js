import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { createTechnique, findTechniquePolice, getTechniqueOptions } from '../../services/fraisApi';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../CompanyManagementModal/CompanyManagementModal.css';
import '../RistourneModal/RistourneModal.css';
import './FraisGenerauxModal.css';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const fmt = (value) => money.format(Number(value || 0));
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

const blank = (keep = {}) => ({ code_type: '', mode: 'C', montant: '', objet: '', code_banque: '', num_piece: '', date_piece: '', numero: '', ...keep });

// Module "Saisie règlement sinistre / ristourne" (legacy « SAISIE REGLEMENT SINISTRE »): a dépense technique of the
// agency. A ristourne paid settles the ristourne of the police; a sinistre paid is added to the règlement of its file in
// Gestion des sinistres; an expert or a recours needs only its objet. The date is the day's, as in the legacy screen.
export default function ReglementTechniqueModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [options, setOptions] = useState(null);
  const [form, setForm] = useState(() => blank());
  const [policeQuery, setPoliceQuery] = useState('');
  const [polices, setPolices] = useState(null); // the polices of the N° searched
  const [police, setPolice] = useState(null); // the one chosen
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const date = today();

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const loadOptions = () => getTechniqueOptions(accessToken).then(setOptions).catch((loadError) => setError(loadError.message));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadOptions(); }, [accessToken]);

  const type = options?.types.find((item) => item.code_type === form.code_type);
  const nature = type?.nature || ''; // R ristourne, S sinistre, '' expert / recours
  const bank = options?.banques.find((item) => item.code_banque === form.code_banque);
  const ristourne = police?.ristournes.find((item) => item.numero === form.numero);
  const sinistre = police?.sinistres.find((item) => item.numero === form.numero);

  const change = (event) => {
    const { name, value } = event.target;
    setForm((values) => ({ ...values, [name]: value, ...(name === 'code_type' ? { numero: '' } : {}) }));
  };
  // a ristourne chosen: its solde is the amount to pay (it can be paid in part)
  const chooseRistourne = (numero) => {
    const item = police?.ristournes.find((row) => row.numero === numero);
    setForm((values) => ({ ...values, numero, montant: item ? String(Number(item.solde || 0).toFixed(3)) : values.montant }));
  };

  // the police chosen gives the client and the compagnie, whose technique account is proposed
  const choosePolice = (item) => {
    setPolice(item);
    const account = item ? options?.banques.find((row) => String(row.code_compagnie) === String(item.code_compagnie)) : null;
    setForm((values) => ({ ...values, numero: '', ...(account ? { code_banque: account.code_banque } : {}) }));
  };

  async function searchPolice(event) {
    event?.preventDefault();
    const numero = policeQuery.trim();
    if (!numero) return;
    setSearching(true); setError(''); setPolices(null); choosePolice(null);
    try {
      const body = await findTechniquePolice(accessToken, numero);
      setPolices(body.polices);
      if (body.polices.length === 1) choosePolice(body.polices[0]);
    } catch (searchError) { setError(searchError.message); }
    finally { setSearching(false); }
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      const saved = await createTechnique(accessToken, {
        code_type: form.code_type, mode: form.mode, date_dep: date, montant: Math.round(Number(form.montant) * 1000) / 1000,
        objet: form.objet.trim() || null, code_banque: form.code_banque, num_piece: form.num_piece.trim() || null,
        date_piece: form.date_piece || null, numero: form.numero.trim() || null, num_int: police?.num_int || null,
      });
      setNotice(`Dépense technique n° ${saved.num_dep} enregistrée : ${type?.libelle || form.code_type}, ${fmt(form.montant)} DT (${saved.objet}).`);
      setForm((values) => blank({ mode: values.mode, code_banque: values.code_banque }));
      setPolice(null); setPolices(null); setPoliceQuery('');
      loadOptions(); // the next N° dépense
    } catch (saveError) { setError(saveError.message); }
    finally { setBusy(false); }
  }

  const needsPolice = nature === 'R' || nature === 'S';
  return <div className="expert-modal-backdrop">
    <section className="catalog-modal frg-modal" role="dialog" aria-modal="true" aria-labelledby="rgt-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>COMPTABILITÉ · MODULE {moduleId}</span><h2 id="rgt-title">Saisie règlement sinistre / ristourne</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="catalog-body">
        <form className="catalog-section" onSubmit={save}>
          <div className="frg-grid">
            <label className="catalog-field"><span>Date</span><input value={formatDate(date)} readOnly tabIndex={-1} /></label>
            <label className="catalog-field"><span>Mode de dépense</span>
              <select name="mode" value={form.mode} onChange={change} disabled={!options}>{options?.modes.map((mode) => <option key={mode.code} value={mode.code}>{mode.libelle}</option>)}</select>
            </label>
            <label className="catalog-field"><span>Type de dépense</span><input value="Technique" readOnly tabIndex={-1} /></label>
            <label className="catalog-field"><span>N° dépense</span><input value={options?.prochain ?? ''} readOnly tabIndex={-1} title="Numéro attribué à l'enregistrement" /></label>

            <label className="catalog-field frg-span-3"><span>Nature dépense</span>
              <select name="code_type" value={form.code_type} onChange={change} required disabled={!options} autoFocus>
                <option value="">Choisir la nature…</option>
                {options?.types.map((item) => <option key={item.code_type} value={item.code_type}>{item.libelle}</option>)}
              </select>
            </label>
            <label className="catalog-field"><span>Montant</span><input type="number" name="montant" value={form.montant} onChange={change} step="0.001" min="0.001" required /></label>

            <label className="catalog-field frg-obs"><span>Objet dépense{needsPolice ? ' (vide : R / SIN + numéro)' : ''}</span>
              <input name="objet" value={form.objet} onChange={change} maxLength={50} required={!needsPolice && Boolean(form.code_type)} placeholder={nature === 'R' ? 'R + N° ristourne' : nature === 'S' ? 'SIN + N° sinistre' : 'Ex. EXPERT …'} />
            </label>

            <label className="catalog-field"><span>Banque</span>
              <select name="code_banque" value={form.code_banque} onChange={change} required disabled={!options}>
                <option value="">Choisir…</option>
                {options?.banques.map((item) => <option key={item.code_banque} value={item.code_banque}>{item.code_banque}</option>)}
              </select>
            </label>
            <label className="catalog-field"><span>Compte</span><input value={bank?.num_compte || ''} readOnly tabIndex={-1} /></label>
            <label className="catalog-field"><span>N° pièce</span><input name="num_piece" value={form.num_piece} onChange={change} maxLength={20} autoComplete="off" /></label>
            <label className="catalog-field"><span>Date pièce</span><input type="date" name="date_piece" value={form.date_piece} onChange={change} /></label>

            <div className="catalog-field"><span id="rgt-police">N° police{needsPolice ? ' *' : ''}</span>
              <div className="rgt-search">
                <input aria-labelledby="rgt-police" value={policeQuery} onChange={(event) => setPoliceQuery(event.target.value)} maxLength={20} autoComplete="off"
                  onKeyDown={(event) => { if (event.key === 'Enter') searchPolice(event); }} />
                <button type="button" className="expert-secondary" onClick={searchPolice} disabled={searching || !policeQuery.trim()} aria-label="Rechercher la police">{searching ? '…' : 'Rechercher'}</button>
              </div>
            </div>
            {polices && polices.length > 1
              ? <label className="catalog-field frg-span-2"><span>Police du client</span>
                <select value={police?.num_int || ''} onChange={(event) => choosePolice(polices.find((item) => item.num_int === event.target.value) || null)}>
                  <option value="">{polices.length} polices portent ce numéro : choisir…</option>
                  {polices.map((item) => <option key={item.num_int} value={item.num_int}>{[item.code_client, item.nom_client, item.nom_compagnie].filter(Boolean).join(' · ')}</option>)}
                </select>
              </label>
              : <>
                <label className="catalog-field"><span>Code client</span><input value={police?.code_client || ''} readOnly tabIndex={-1} /></label>
                <label className="catalog-field"><span>Nom client</span><input value={police ? [police.nom_client, police.nom_compagnie].filter(Boolean).join(' · ') : ''} readOnly tabIndex={-1} /></label>
              </>}
            {nature === 'R'
              ? <label className="catalog-field"><span>N° ristourne *</span>
                <select value={form.numero} onChange={(event) => chooseRistourne(event.target.value)} required disabled={!police}>
                  <option value="">{!police ? 'Choisir la police' : police.ristournes.length ? 'Choisir…' : 'Aucune ristourne à payer'}</option>
                  {police?.ristournes.map((item) => <option key={item.numero} value={item.numero}>{item.numero} · reste {fmt(item.solde)}</option>)}
                </select>
              </label>
              : <label className="catalog-field"><span>N° sinistre{nature === 'S' ? ' *' : ''}</span>
                <input name="numero" value={form.numero} onChange={change} maxLength={20} list="rgt-sinistres" required={nature === 'S'} disabled={nature !== 'S'} autoComplete="off" />
              </label>}
            {/* the files of the police in Gestion des sinistres, offered in N° sinistre (another number can be typed) */}
            <datalist id="rgt-sinistres">{police?.sinistres.map((item) => <option key={item.numero} value={item.numero}>{`Dossier ${item.dossier} · ${formatDate(item.date_sinistre)}`}</option>)}</datalist>
          </div>
          {ristourne && <p className="rgt-hint">Ristourne {ristourne.numero} du {formatDate(ristourne.date_emission)} : montant {fmt(ristourne.montant)}, reste à payer {fmt(ristourne.solde)}.</p>}
          {sinistre && <p className="rgt-hint">Sinistre {sinistre.numero} (dossier {sinistre.dossier}){Number(sinistre.deja_regle) > 0 ? ` : déjà réglé ${fmt(sinistre.deja_regle)}` : ' : aucun règlement encore'}.</p>}
          {nature === 'S' && police && form.numero && !sinistre && <p className="rgt-hint">Ce N° sinistre n'est pas dans Gestion des sinistres pour cette police : la dépense sera enregistrée sans dossier.</p>}
          <div className="frg-actions"><button type="submit" className="expert-submit" disabled={busy || !options}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button></div>
        </form>

        {error && <div className="expert-error catalog-message rst-message" role="alert">{error}</div>}
        {notice && <div className="catalog-notice" role="status">{notice}</div>}
        <div className="rst-spacer" />
      </div>
    </section>
  </div>;
}
