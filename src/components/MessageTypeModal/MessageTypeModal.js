import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getMessageType, saveMessageType } from '../../services/fraisApi';
import { DEFAULT_MEMOIRE_MESSAGE, DEFAULT_MEMOIRE_SUBJECT, MEMOIRE_PLACEHOLDERS, fillMemoire } from '../../data/messageTemplates';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../CompanyManagementModal/CompanyManagementModal.css';
import './MessageTypeModal.css';

const EXAMPLE = { client: 'JEMMALI WALID', date: new Date().toLocaleDateString('fr-FR'), nombre: 3, total: '322,371' };

// Module « Message mémoire de règlement »: the one message (and email subject) sent with the mémoire de règlement, by
// WhatsApp and by email. Saved on the server for every user; each sending window starts from it (and can still change it).
export default function MessageTypeModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [values, setValues] = useState(null); // { sujet, message }
  const [saved, setSaved] = useState(null); // { modifie_par, modifie_le } of the last save
  const [state, setState] = useState({ busy: false, error: '', notice: '' });

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => {
    let active = true;
    getMessageType(accessToken, 'memoire')
      .then((body) => {
        if (!active) return;
        setValues({ sujet: body.sujet || DEFAULT_MEMOIRE_SUBJECT, message: body.message || DEFAULT_MEMOIRE_MESSAGE });
        setSaved(body.modifie_le ? body : null);
      })
      .catch((loadError) => { if (active) { setValues({ sujet: DEFAULT_MEMOIRE_SUBJECT, message: DEFAULT_MEMOIRE_MESSAGE }); setState({ busy: false, error: loadError.message, notice: '' }); } });
    return () => { active = false; };
  }, [accessToken]);

  const set = (key, value) => { setValues((current) => ({ ...current, [key]: value })); setState((current) => ({ ...current, notice: '' })); };
  async function save(event) {
    event.preventDefault();
    if (!values.message.trim()) { setState({ busy: false, error: 'Le message ne peut pas être vide.', notice: '' }); return; }
    setState({ busy: true, error: '', notice: '' });
    try {
      const body = await saveMessageType(accessToken, 'memoire', values);
      setSaved(body);
      setState({ busy: false, error: '', notice: 'Message enregistré : il sera proposé dans « Envoyer par WhatsApp » et « Envoyer par email ».' });
    } catch (saveError) {
      setState({ busy: false, error: saveError.message, notice: '' });
    }
  }

  return <div className="expert-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !state.busy) onClose(); }}>
    <section className="catalog-modal msg-modal" role="dialog" aria-modal="true" aria-labelledby="msg-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>PARAMÈTRES · MODULE {moduleId}</span><h2 id="msg-title">Message mémoire de règlement</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      {!values ? <p className="msg-hint">Chargement…</p> : <form className="msg-body" onSubmit={save} noValidate data-keep-case>
        <p className="msg-hint">Ce message accompagne le mémoire de règlement envoyé par <b>WhatsApp</b> et par <b>email</b>. Il est le même pour tous les utilisateurs et reste modifiable dans la fenêtre d’envoi.</p>
        <label className="msg-field"><span>Objet de l’email</span><input value={values.sujet} maxLength={200} onChange={(event) => set('sujet', event.target.value)} /></label>
        <label className="msg-field"><span>Message</span><textarea rows={10} value={values.message} maxLength={4000} onChange={(event) => set('message', event.target.value)} /></label>
        <div className="msg-codes"><b>Remplacés à l’envoi :</b>
          <ul>{MEMOIRE_PLACEHOLDERS.map(([code, label]) => <li key={code}><button type="button" onClick={() => set('message', `${values.message}${code}`)} title="Ajouter au message">{code}</button> {label}</li>)}</ul>
        </div>
        <div className="msg-preview" aria-label="Aperçu">
          <b>Aperçu (exemple)</b>
          <p className="msg-preview-subject">{fillMemoire(values.sujet, EXAMPLE)}</p>
          <pre>{fillMemoire(values.message, EXAMPLE)}</pre>
        </div>
        {state.error && <p className="expert-error" role="alert">{state.error}</p>}
        {state.notice && <p className="msg-notice" role="status">{state.notice}</p>}
        <footer className="msg-footer">
          <small>{saved?.modifie_le ? `Modifié le ${new Date(saved.modifie_le).toLocaleString('fr-FR')}${saved.modifie_par ? ` par ${saved.modifie_par}` : ''}` : 'Message par défaut (pas encore enregistré)'}</small>
          <button type="button" className="expert-cancel" onClick={() => setValues({ sujet: DEFAULT_MEMOIRE_SUBJECT, message: DEFAULT_MEMOIRE_MESSAGE })} disabled={state.busy}>Message par défaut</button>
          <button type="submit" className="expert-submit" disabled={state.busy}>{state.busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </footer>
      </form>}
    </section>
  </div>;
}
