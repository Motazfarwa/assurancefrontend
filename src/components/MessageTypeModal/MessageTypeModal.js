import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getMessageType, saveMessageType } from '../../services/fraisApi';
import { MESSAGE_KINDS } from '../../data/messageTemplates';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../CompanyManagementModal/CompanyManagementModal.css';
import './MessageTypeModal.css';

const defaults = (kind) => ({ sujet: kind.sujet, message: kind.message });

// Module « Messages types »: every message sent to the clients by WhatsApp and by email, one tab each (mémoire de
// règlement, sinistre, quittance, liste des polices). Saved on the server for every user; each sending window starts from
// it (and can still change it). A tab keeps what was typed when another one is opened, until it is saved.
export default function MessageTypeModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [tab, setTab] = useState(MESSAGE_KINDS[0].cle);
  const [values, setValues] = useState({}); // { [cle]: { sujet, message } } as typed
  const [kept, setKept] = useState({}); // { [cle]: { sujet, message, modifie_par, modifie_le } } as saved (or the default)
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  const kind = MESSAGE_KINDS.find((item) => item.cle === tab);
  const current = values[tab];

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // each tab loads its message the first time it is opened
  useEffect(() => {
    if (kept[tab]) return undefined;
    let active = true;
    const chosen = MESSAGE_KINDS.find((item) => item.cle === tab);
    getMessageType(accessToken, tab)
      .then((body) => {
        if (!active) return;
        const loaded = { sujet: body.sujet || chosen.sujet, message: body.message || chosen.message, modifie_par: body.modifie_par, modifie_le: body.modifie_le };
        setKept((all) => ({ ...all, [tab]: loaded }));
        setValues((all) => ({ ...all, [tab]: all[tab] || { sujet: loaded.sujet, message: loaded.message } }));
      })
      .catch((loadError) => {
        if (!active) return;
        setKept((all) => ({ ...all, [tab]: defaults(chosen) }));
        setValues((all) => ({ ...all, [tab]: all[tab] || defaults(chosen) }));
        setState({ busy: false, error: loadError.message, notice: '' });
      });
    return () => { active = false; };
  }, [accessToken, tab, kept]);

  const modified = (cle) => Boolean(values[cle] && kept[cle]) && (values[cle].sujet !== kept[cle].sujet || values[cle].message !== kept[cle].message);
  const set = (key, value) => { setValues((all) => ({ ...all, [tab]: { ...all[tab], [key]: value } })); setState((previous) => ({ ...previous, notice: '' })); };
  const open = (cle) => { setTab(cle); setState({ busy: false, error: '', notice: '' }); };

  async function save(event) {
    event.preventDefault();
    if (!current.message.trim()) { setState({ busy: false, error: 'Le message ne peut pas être vide.', notice: '' }); return; }
    setState({ busy: true, error: '', notice: '' });
    try {
      const body = await saveMessageType(accessToken, tab, current);
      const saved = { sujet: body.sujet || kind.sujet, message: body.message || current.message, modifie_par: body.modifie_par, modifie_le: body.modifie_le };
      setKept((all) => ({ ...all, [tab]: saved }));
      setValues((all) => ({ ...all, [tab]: { sujet: saved.sujet, message: saved.message } }));
      setState({ busy: false, error: '', notice: `Message « ${kind.onglet} » enregistré : il sera proposé dans la fenêtre d’envoi (WhatsApp et email).` });
    } catch (saveError) {
      setState({ busy: false, error: saveError.message, notice: '' });
    }
  }

  const saved = kept[tab];
  return <div className="expert-modal-backdrop">
    <section className="catalog-modal msg-modal" role="dialog" aria-modal="true" aria-labelledby="msg-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>PARAMÈTRES · MODULE {moduleId}</span><h2 id="msg-title">Messages types</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="msg-tabs" role="tablist" aria-label="Messages">
        {MESSAGE_KINDS.map((item) => <button key={item.cle} type="button" role="tab" aria-selected={tab === item.cle} className={tab === item.cle ? 'is-active' : ''} onClick={() => open(item.cle)}>
          {item.onglet}{modified(item.cle) ? <span className="msg-tab-dot" title="Modifié, pas encore enregistré"> •</span> : null}
        </button>)}
      </div>
      {!current ? <p className="msg-hint">Chargement…</p> : <form className="msg-body" onSubmit={save} noValidate data-keep-case>
        <p className="msg-hint">{kind.usage} Envoyé par <b>WhatsApp</b> et par <b>email</b> ; le même pour tous les utilisateurs, il reste modifiable dans la fenêtre d’envoi.</p>
        <label className="msg-field"><span>Objet de l’email</span><input value={current.sujet} maxLength={200} onChange={(event) => set('sujet', event.target.value)} /></label>
        <label className="msg-field"><span>Message</span><textarea rows={10} value={current.message} maxLength={4000} onChange={(event) => set('message', event.target.value)} /></label>
        <div className="msg-codes"><b>Remplacés à l’envoi :</b>
          <ul>{kind.codes.map(([code, label]) => <li key={code}><button type="button" onClick={() => set('message', `${current.message}${code}`)} title="Ajouter au message">{code}</button> {label}</li>)}</ul>
        </div>
        <div className="msg-preview" aria-label="Aperçu">
          <b>Aperçu (exemple)</b>
          <p className="msg-preview-subject">{kind.fill(current.sujet, kind.exemple)}</p>
          <pre>{kind.fill(current.message, kind.exemple)}</pre>
        </div>
        {state.error && <p className="expert-error" role="alert">{state.error}</p>}
        {state.notice && <p className="msg-notice" role="status">{state.notice}</p>}
        <footer className="msg-footer">
          <small>{saved?.modifie_le ? `Modifié le ${new Date(saved.modifie_le).toLocaleString('fr-FR')}${saved.modifie_par ? ` par ${saved.modifie_par}` : ''}` : 'Message par défaut (pas encore enregistré)'}</small>
          <button type="button" className="expert-cancel" onClick={() => setValues((all) => ({ ...all, [tab]: defaults(kind) }))} disabled={state.busy}>Message par défaut</button>
          <button type="submit" className="expert-submit" disabled={state.busy}>{state.busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </footer>
      </form>}
    </section>
  </div>;
}
