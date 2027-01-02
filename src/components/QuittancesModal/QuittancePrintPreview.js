import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { getMemoireContacts, sendQuittance } from '../../services/unpaidApi';
import { getMessageType } from '../../services/fraisApi';
import { DEFAULT_QUITTANCE_MESSAGE, defaultsOf, fillTemplate, langOf, messageKind, templateKey } from '../../data/messageTemplates';
import { formatAmount, parseAmount } from '../DeclarationImpotModal/DeclarationImpotModal';
import { ALL_MODES, PAYMENT_MODES, amountsOf, loadQuittancePrint, paymentOf, quittancePdfBlob } from './quittancePdf';
import './QuittancePrintPreview.css';

const AMOUNTS = [['prime_nette', 'Prime nette'], ['accessoires', 'Accessoires'], ['taxe', 'Taxe'], ['prime_totale', 'Prime totale']];
const round3 = (value) => Math.round(value * 1000) / 1000;
const dateText = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const todayText = () => dateText(new Date().toISOString());

// The default message sent with the quittance (modifiable in « Messages types »): the montant, the référence and the
// date are those of the window.
export function quittanceMessage(values) {
  return fillTemplate(DEFAULT_QUITTANCE_MESSAGE, values);
}

// The amounts typed read back: numbers (a field left empty: the quittance's); the prime totale follows the others
// until it is typed itself.
export function readAmounts(texts) {
  const edited = {};
  const invalid = [];
  AMOUNTS.forEach(([key, label]) => {
    if (!String(texts[key] ?? '').trim()) return;
    const value = parseAmount(texts[key]);
    if (Number.isNaN(value) || value < 0) invalid.push(label); else edited[key] = round3(value);
  });
  return { edited, invalid };
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Lecture du PDF impossible.'));
    reader.readAsDataURL(blob);
  });
}

// « Envoyer (WhatsApp / mail) » of a PDF made in the browser (a quittance, the list of the polices of a client) to its
// client: the contacts of its file, the message built from the fields shown (modifiable), the PDF attached.
// fields: [[key, label, value]] put in the message by messageOf(values); none: the message only.
// template: the key of the message written in « Messages types » (sinistre, quittance, polices): the message and the
// subject are that one (its default until saved), filled with vars(values, lang) — the fields and the values of this sending.
// A client of Italian nationality (langue 'it' given with its contacts) gets the Italian version of the message.
// intro: a line above the form (a question: « Envoyer … ? »); closeLabel: the button that closes without sending; sent: what
// the notice says was sent (« Quittance envoyée »).
export function SendDialog({ code, title, intro, fichier, subject: initialSubject = '', fields = [], messageOf, template, reference = '', vars = (values) => values, makePdf, onClose, closeLabel = 'Fermer', sent = 'Quittance envoyée' }) {
  const { accessToken } = useAuth();
  const kind = template ? messageKind(template) : null;
  const [contacts, setContacts] = useState(null); // { emails, telephones, canal }
  const [canal, setCanal] = useState('whatsapp');
  const [to, setTo] = useState('');
  const [values, setValues] = useState(() => Object.fromEntries(fields.map(([key, , value]) => [key, value])));
  const [lang, setLang] = useState('fr'); // the language of the client (its nationality)
  const [model, setModel] = useState(() => (kind ? defaultsOf(kind) : null)); // the message type
  const messageFrom = (current, chosen = model, language = lang) => (chosen ? fillTemplate(chosen.message, vars(current, language)) : messageOf(current));
  const subjectFrom = (current, chosen = model, language = lang) => (chosen ? fillTemplate(chosen.sujet, vars(current, language)) : initialSubject);
  const [message, setMessage] = useState(() => messageFrom(values));
  const [edited, setEdited] = useState(false); // the message typed: no longer rebuilt from the fields
  const [subject, setSubject] = useState(() => subjectFrom(values));
  const typed = useRef({ message: false, subject: false }); // typed by hand: the message type loaded does not replace it
  const [state, setState] = useState({ sending: false, error: '', notice: '' });
  const [done, setDone] = useState(false); // sent: the close button says « Fermer »

  useEffect(() => {
    let active = true;
    if (!code) { setContacts({ emails: [], telephones: [] }); return undefined; }
    getMemoireContacts(accessToken, code)
      .then((body) => {
        if (!active) return;
        setContacts(body);
        setLang(langOf(body));
        const chosen = body.canal === 'email' ? 'email' : 'whatsapp';
        setCanal(chosen);
        setTo(((chosen === 'email' ? body.emails : body.telephones) || [])[0] || '');
      })
      .catch(() => { if (active) setContacts({ emails: [], telephones: [] }); });
    return () => { active = false; };
  }, [accessToken, code]);

  // the message type saved on the server (in the language of the client) replaces the default, unless the message was
  // already typed here
  useEffect(() => {
    if (!kind) return undefined;
    let active = true;
    const apply = (chosen) => {
      setModel(chosen);
      if (!typed.current.message) { setMessage(messageFrom(values, chosen, lang)); setEdited(false); }
      if (!typed.current.subject) setSubject(subjectFrom(values, chosen, lang));
    };
    const fallback = defaultsOf(kind, lang);
    if (lang !== 'fr') apply(fallback);
    getMessageType(accessToken, templateKey(kind.cle, lang))
      .then((body) => { if (active && body?.message) apply({ sujet: body.sujet || fallback.sujet, message: body.message }); })
      .catch(() => {}); // the default stays
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, kind?.cle, lang]);

  const options = contacts ? (canal === 'email' ? contacts.emails : contacts.telephones) || [] : [];
  const setField = (key) => (event) => {
    const next = { ...values, [key]: event.target.value };
    setValues(next);
    if (!edited) setMessage(messageFrom(next));
    if (!typed.current.subject) setSubject(subjectFrom(next));
  };
  const chooseCanal = (value) => { setCanal(value); setTo(((value === 'email' ? contacts?.emails : contacts?.telephones) || [])[0] || ''); };

  async function send() {
    setState({ sending: true, error: '', notice: '' });
    try {
      const blob = await makePdf();
      const result = await sendQuittance(accessToken, code, { canal, destinataire: to.trim(), sujet: subject.trim(), message, fichier, pdf: await blobToBase64(blob), ...(template ? { objet: template } : {}), ...(reference ? { reference } : {}) });
      if (result.envoye) { setState({ sending: false, error: '', notice: `${sent} à ${result.destinataire}.` }); setDone(true); return; }
      // no direct WhatsApp sending: WhatsApp opens with the message, the PDF is downloaded to attach there
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = fichier; document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      if (result.lien) window.open(result.lien, '_blank', 'noopener');
      setDone(true);
      setState({ sending: false, error: '', notice: `${result.avertissement ? `${result.avertissement}. ` : ''}WhatsApp s’ouvre avec le message ; joignez-y le PDF téléchargé (${fichier}).` });
    } catch (error) {
      setState({ sending: false, error: error.message, notice: '' });
    }
  }

  return <div className="qprint-send-backdrop">
    <section className="qprint-send" role="dialog" aria-modal="true" aria-label={title}>
      <header><strong>{title}</strong><button type="button" className="qprint-secondary" onClick={onClose} aria-label="Fermer l’envoi">×</button></header>
      {intro && <p className="qprint-send-intro">{intro}</p>}
      {kind && lang === 'it' && <p className="qprint-send-intro" role="note">Client de nationalité italienne : message en italien.</p>}
      <div className="qprint-send-grid">
        <label><span>Envoyer par</span><select value={canal} onChange={(event) => chooseCanal(event.target.value)}><option value="whatsapp">WhatsApp</option><option value="email">Email</option></select></label>
        <label className="qprint-wide"><span>{canal === 'email' ? 'Adresse email' : 'N° WhatsApp'}</span>
          <input value={to} list="qprint-contacts" onChange={(event) => setTo(event.target.value)} placeholder={contacts === null ? 'Chargement…' : options.length ? '' : 'Aucun contact sur la fiche : saisissez-le'} aria-label="Destinataire" />
          <datalist id="qprint-contacts">{options.map((value) => <option key={value} value={value} />)}</datalist></label>
        {canal === 'email' && <label className="qprint-wide"><span>Objet</span><input value={subject} maxLength={200} onChange={(event) => { typed.current.subject = true; setSubject(event.target.value); }} aria-label="Objet" /></label>}
        {fields.map(([key, label]) => <label key={key}><span>{label}</span><input value={values[key]} onChange={setField(key)} aria-label={`${label} du message`} /></label>)}
        <label className="qprint-full"><span>Message</span><textarea rows={8} value={message} maxLength={4000} onChange={(event) => { typed.current.message = true; setMessage(event.target.value); setEdited(true); }} aria-label="Message" /></label>
      </div>
      {state.error && <p className="qprint-message is-error" role="alert">{state.error}</p>}
      {state.notice && <p className="qprint-send-notice" role="status">{state.notice}</p>}
      <footer>
        <button type="button" className="qprint-secondary" onClick={onClose}>{done ? 'Fermer' : closeLabel}</button>
        <button type="button" className="qprint-primary" onClick={send} disabled={state.sending || to.trim().length < 3 || !message.trim()}>{state.sending ? 'Envoi…' : 'Envoyer'}</button>
      </footer>
    </section>
  </div>;
}

// The signed quittance shown directly as its PDF (the browser's PDF viewer), with « Envoyer », « Imprimer » and
// « Télécharger ». What is printed may be corrected here: the mode of payment (its last règlement by default) and its
// N° / référence, the prime nette, the accessoires, the taxe and the prime totale.
export default function QuittancePrintPreview({ record, signature, onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', url: '' });
  const [loaded, setLoaded] = useState(null); // { data, signature }
  const [payment, setPayment] = useState(null); // { mode, piece }
  const [texts, setTexts] = useState({}); // the amounts as typed
  const [shown, setShown] = useState(null); // { payment, edited } of the PDF shown (applied once typing pauses)
  const [sending, setSending] = useState(false);
  const frameRef = useRef(null);
  const number = String(record.num_quittance || '').trim();

  useEffect(() => {
    let active = true;
    loadQuittancePrint(accessToken, record, signature)
      .then((result) => {
        if (!active) return;
        const initial = paymentOf(result.data);
        const amounts = amountsOf(result.data);
        setLoaded(result); setPayment(initial);
        setTexts({ prime_nette: formatAmount(amounts.prime_nette), accessoires: formatAmount(amounts.accessoires), taxe: formatAmount(amounts.taxes[0]), prime_totale: formatAmount(amounts.prime_totale) });
        setShown({ payment: initial, edited: {} });
      })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, url: '' }); });
    return () => { active = false; };
  }, [accessToken, record, signature]);

  const { edited, invalid } = useMemo(() => readAmounts(texts), [texts]);

  useEffect(() => {
    if (!payment || invalid.length) return undefined;
    const timer = setTimeout(() => setShown({ payment, edited }), 400);
    return () => clearTimeout(timer);
  }, [payment, edited, invalid.length]);

  useEffect(() => {
    if (!loaded || !shown) return undefined;
    let active = true;
    let url = '';
    quittancePdfBlob(loaded.data, loaded.signature, shown.payment, shown.edited)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (active) setState({ loading: false, error: '', url });
        else URL.revokeObjectURL(url);
      })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, url: '' }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [loaded, shown]);

  // prime nette, accessoires or taxe changed: the prime totale follows (the other taxes of the quittance kept); still modifiable
  function setAmount(key, value) {
    setTexts((current) => {
      const next = { ...current, [key]: value };
      if (key !== 'prime_totale' && loaded) {
        const { edited: values } = readAmounts(next);
        const base = amountsOf(loaded.data, values);
        next.prime_totale = formatAmount(round3(base.prime_nette + base.accessoires + base.taxes.reduce((total, item) => total + Number(item || 0), 0)));
      }
      return next;
    });
  }
  const tidy = (key) => setTexts((current) => { const value = parseAmount(current[key]); return String(current[key] ?? '').trim() && !Number.isNaN(value) ? { ...current, [key]: formatAmount(value) } : current; });

  // Printing the PDF from its viewer; where the viewer cannot be printed from the page (iPad), the PDF opens in a tab.
  function print() {
    try {
      frameRef.current.contentWindow.focus();
      frameRef.current.contentWindow.print();
    } catch {
      window.open(state.url, '_blank', 'noopener');
    }
  }

  const data = loaded?.data;
  const lastPay = data?.reglements?.[data.reglements.length - 1];
  return createPortal(<div className="qprint-overlay" role="dialog" aria-modal="true" aria-label={`Quittance ${number}`}>
    <header className="qprint-toolbar">
      <button type="button" className="qprint-secondary" onClick={onClose}>← Retour</button>
      <strong>Quittance {number}</strong>
      <span className="qprint-actions">
        <button type="button" className="qprint-secondary" onClick={() => setSending(true)} disabled={!state.url || invalid.length > 0}>Envoyer (WhatsApp / mail)</button>
        {state.url && <a className="qprint-secondary" href={state.url} download={`Quittance ${number}.pdf`}>Télécharger</a>}
        <button type="button" className="qprint-primary" onClick={print} disabled={!state.url}>Imprimer</button>
      </span>
    </header>
    {payment && <div className="qprint-edits">
      <label><span>Payée par</span>
        <select value={payment.mode} onChange={(event) => setPayment((current) => ({ ...current, mode: event.target.value }))}>
          <option value="">—</option>
          {PAYMENT_MODES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          <option value={ALL_MODES}>Tous les modes (à cocher)</option>
        </select></label>
      {payment.mode && payment.mode !== 'E' && payment.mode !== ALL_MODES && <label><span>{payment.mode === 'C' ? 'N° chèque' : 'N° / Réf.'}</span>
        <input value={payment.piece} maxLength={30} onChange={(event) => setPayment((current) => ({ ...current, piece: event.target.value }))} aria-label="N° de la pièce" /></label>}
      {AMOUNTS.map(([key, label]) => <label key={key}><span>{label}</span>
        <input className="qprint-amount" value={texts[key] ?? ''} inputMode="decimal" aria-label={label} onChange={(event) => setAmount(key, event.target.value)} onBlur={() => tidy(key)} /></label>)}
      {invalid.length > 0 && <small className="qprint-invalid" role="alert">Montant invalide : {invalid.join(', ')}</small>}
    </div>}
    <div className="qprint-sheet">
      {state.loading && <p className="qprint-message">Préparation de la quittance…</p>}
      {state.error && <p className="qprint-message is-error" role="alert">{state.error}</p>}
      {state.url && <iframe ref={frameRef} className="qprint-pdf" src={state.url} title={`Quittance ${number} (PDF)`} />}
    </div>
    {sending && data && <SendDialog code={data.client?.code_client} title={`Envoyer la quittance ${number}`} fichier={`Quittance ${number}.pdf`}
      template="quittance" vars={(values) => ({ ...values, numero: number, client: String(data.client?.nom_client || '').replace(/\s+\.$/, '').trim() })}
      fields={[['montant', 'Montant (DT)', formatAmount(edited.prime_totale ?? data.montants.prime_totale)],
        ['reference', 'Référence', String(payment?.piece || '').trim() || number],
        ['date', 'En date du', dateText(data.date_reglement || lastPay?.date) || todayText()]]}
      makePdf={() => quittancePdfBlob(data, loaded.signature, payment, edited)} onClose={() => setSending(false)} />}
  </div>, document.body);
}
