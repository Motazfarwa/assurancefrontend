import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getMessageType, saveMessageType, translateMessageType } from '../../services/fraisApi';
import { LANGUES, MESSAGE_KINDS, defaultsOf, templateKey } from '../../data/messageTemplates';
import '../ExpertManagementModal/ExpertManagementModal.css';
import '../CompanyManagementModal/CompanyManagementModal.css';
import './MessageTypeModal.css';


// Module « Messages types »: every message sent to the clients by WhatsApp and by email, one tab each (mémoire de
// règlement, sinistre, quittance, liste des polices). Saved on the server for every user; each sending window starts from
// it (and can still change it). A tab keeps what was typed when another one is opened, until it is saved.
// Each message is written in French and in Italian (« Italiano »: sent to the clients of Italian nationality). The Italian
// one follows the French one: saving the French message has the server translate it into the Italian version (which
// can still be corrected by hand, kept until the French message changes).
export default function MessageTypeModal({ moduleId, onClose }) {
  const { accessToken } = useAuth();
  const [tab, setTab] = useState(MESSAGE_KINDS[0].cle);
  const [lang, setLang] = useState('fr');
  const [values, setValues] = useState({}); // { [key]: { sujet, message } } as typed (key: memoire, memoire_it…)
  const [kept, setKept] = useState({}); // { [key]: { sujet, message, modifie_par, modifie_le } } as saved (or the default)
  const [state, setState] = useState({ busy: false, error: '', notice: '' });
  const kind = MESSAGE_KINDS.find((item) => item.cle === tab);
  const key = templateKey(tab, lang);
  const current = values[key];

  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // each message (tab and language) loads the first time it is opened
  useEffect(() => {
    if (kept[key]) return undefined;
    let active = true;
    const fallback = defaultsOf(MESSAGE_KINDS.find((item) => item.cle === tab), lang);
    getMessageType(accessToken, key)
      .then((body) => {
        if (!active) return;
        const loaded = { sujet: body.sujet || fallback.sujet, message: body.message || fallback.message, modifie_par: body.modifie_par, modifie_le: body.modifie_le, auto: Boolean(body.traduction_auto) };
        setKept((all) => ({ ...all, [key]: loaded }));
        if (body.avertissement) setState({ busy: false, error: body.avertissement, notice: '' });
        setValues((all) => ({ ...all, [key]: all[key] || { sujet: loaded.sujet, message: loaded.message } }));
      })
      .catch((loadError) => {
        if (!active) return;
        setKept((all) => ({ ...all, [key]: fallback }));
        setValues((all) => ({ ...all, [key]: all[key] || fallback }));
        setState({ busy: false, error: loadError.message, notice: '' });
      });
    return () => { active = false; };
  }, [accessToken, tab, lang, key, kept]);

  const changed = (k) => Boolean(values[k] && kept[k]) && (values[k].sujet !== kept[k].sujet || values[k].message !== kept[k].message);
  const modified = (cle) => LANGUES.some(([code]) => changed(templateKey(cle, code)));
  const set = (field, value) => { setValues((all) => ({ ...all, [key]: { ...all[key], [field]: value } })); setState((previous) => ({ ...previous, notice: '' })); };
  const open = (cle) => { setTab(cle); setState({ busy: false, error: '', notice: '' }); };
  const openLang = (code) => { setLang(code); setState({ busy: false, error: '', notice: '' }); };

  async function save(event) {
    event.preventDefault();
    if (!current.message.trim()) { setState({ busy: false, error: 'Le message ne peut pas être vide.', notice: '' }); return; }
    setState({ busy: true, error: '', notice: '' });
    try {
      const body = await saveMessageType(accessToken, key, current);
      const saved = { sujet: body.sujet || defaultsOf(kind, lang).sujet, message: body.message || current.message, modifie_par: body.modifie_par, modifie_le: body.modifie_le };
      setKept((all) => ({ ...all, [key]: saved }));
      setValues((all) => ({ ...all, [key]: { sujet: saved.sujet, message: saved.message } }));
      if (lang === 'fr' && body.traduit) {
        // the Italian version was translated again by the server: it is read again when its button is opened
        const italian = templateKey(tab, 'it');
        setKept((all) => { const next = { ...all }; delete next[italian]; return next; });
        setValues((all) => { const next = { ...all }; delete next[italian]; return next; });
      }
      setState({ busy: false, error: body.avertissement || '', notice: lang === 'it'
        ? `Message « ${kind.onglet} » en italien enregistré : il sera proposé aux clients de nationalité italienne (WhatsApp et email).`
        : `Message « ${kind.onglet} » enregistré : il sera proposé dans la fenêtre d’envoi (WhatsApp et email).${body.traduit ? ' La version en italien a été traduite de ce message.' : ''}` });
    } catch (saveError) {
      setState({ busy: false, error: saveError.message, notice: '' });
    }
  }

  // « Retraduire depuis le français »: the Italian version made again from the French message saved
  async function retranslate() {
    setState({ busy: true, error: '', notice: '' });
    try {
      const body = await translateMessageType(accessToken, key);
      const saved = { sujet: body.sujet, message: body.message, modifie_par: body.modifie_par, modifie_le: body.modifie_le, auto: true };
      setKept((all) => ({ ...all, [key]: saved }));
      setValues((all) => ({ ...all, [key]: { sujet: saved.sujet, message: saved.message } }));
      setState({ busy: false, error: '', notice: `Message « ${kind.onglet} » traduit en italien depuis le message en français.` });
    } catch (translateError) {
      setState({ busy: false, error: translateError.message, notice: '' });
    }
  }

  const saved = kept[key];
  return <div className="expert-modal-backdrop">
    <section className="catalog-modal msg-modal" role="dialog" aria-modal="true" aria-labelledby="msg-title">
      <header className="expert-modal-header"><div className="expert-brand"><span className="expert-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>Assurance Jemmali</small></span></div><div className="expert-title"><span>PARAMÈTRES · MODULE {moduleId}</span><h2 id="msg-title">Messages types</h2></div><button className="expert-close" onClick={onClose} type="button" aria-label="Fermer">×</button></header>
      <div className="msg-tabs" role="tablist" aria-label="Messages">
        {MESSAGE_KINDS.map((item) => <button key={item.cle} type="button" role="tab" aria-selected={tab === item.cle} className={tab === item.cle ? 'is-active' : ''} onClick={() => open(item.cle)}>
          {item.onglet}{modified(item.cle) ? <span className="msg-tab-dot" title="Modifié, pas encore enregistré"> •</span> : null}
        </button>)}
      </div>
      <div className="msg-langs" role="group" aria-label="Langue du message">
        {LANGUES.map(([code, label]) => <button key={code} type="button" aria-pressed={lang === code} className={lang === code ? 'is-active' : ''} onClick={() => openLang(code)}>
          {label}{changed(templateKey(tab, code)) ? <span className="msg-tab-dot" title="Modifié, pas encore enregistré"> •</span> : null}
        </button>)}
      </div>
      {!current ? <p className="msg-hint">Chargement…</p> : <form className="msg-body" onSubmit={save} noValidate data-keep-case>
        {lang === 'it' && <p className="msg-hint"><b>Version italienne</b> : envoyée à la place du message en français aux clients de <b>nationalité italienne</b> (fiche client).
          Elle est traduite automatiquement à chaque enregistrement du message en français{saved?.auto ? ' (texte actuel : traduction automatique)' : ''} ; une correction faite ici est gardée jusqu’au prochain changement du message en français.</p>}
        <p className="msg-hint">{kind.usage} Envoyé par <b>WhatsApp</b> et par <b>email</b> ; le même pour tous les utilisateurs, il reste modifiable dans la fenêtre d’envoi.</p>
        <label className="msg-field"><span>Objet de l’email</span><input value={current.sujet} maxLength={200} onChange={(event) => set('sujet', event.target.value)} /></label>
        <label className="msg-field"><span>Message</span><textarea rows={10} value={current.message} maxLength={4000} onChange={(event) => set('message', event.target.value)} /></label>
        <div className="msg-codes"><b>Remplacés à l’envoi :</b>
          <ul>{kind.codes.map(([code, label]) => <li key={code}><button type="button" onClick={() => set('message', `${current.message}${code}`)} title="Ajouter au message">{code}</button> {label}</li>)}</ul>
        </div>
        <div className="msg-preview" aria-label="Aperçu">
          <b>Aperçu (exemple)</b>
          <p className="msg-preview-subject">{kind.fill(current.sujet, kind.exemple, lang)}</p>
          <pre>{kind.fill(current.message, kind.exemple, lang)}</pre>
        </div>
        {state.error && <p className="expert-error" role="alert">{state.error}</p>}
        {state.notice && <p className="msg-notice" role="status">{state.notice}</p>}
        <footer className="msg-footer">
          <small>{saved?.modifie_le ? `Modifié le ${new Date(saved.modifie_le).toLocaleString('fr-FR')}${saved.modifie_par ? ` par ${saved.modifie_par}` : ''}` : 'Message par défaut (pas encore enregistré)'}</small>
          {lang === 'it' && <button type="button" className="expert-cancel" onClick={retranslate} disabled={state.busy}>Retraduire depuis le français</button>}
          <button type="button" className="expert-cancel" onClick={() => setValues((all) => ({ ...all, [key]: defaultsOf(kind, lang) }))} disabled={state.busy}>Message par défaut</button>
          <button type="submit" className="expert-submit" disabled={state.busy}>{state.busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </footer>
      </form>}
    </section>
  </div>;
}
