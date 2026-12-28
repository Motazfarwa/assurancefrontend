import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { getMemoireContacts, getMemoireSendings, sendMemoire } from '../../services/unpaidApi';
import { getMessageType } from '../../services/fraisApi';
import { forMemoire } from './memoireRows';
import { DEFAULT_MEMOIRE_MESSAGE, DEFAULT_MEMOIRE_SUBJECT, IT_MEMOIRE_MESSAGE, IT_MEMOIRE_SUBJECT, fillMemoire, langOf } from '../../data/messageTemplates';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const total = (rows) => rows.reduce((sum, row) => sum + Number(row.solde || 0), 0);
const formatDate = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const today = () => new Date().toISOString().slice(0, 10);
// 09/12/2026 14:05
const formatSent = (value) => { const at = value ? new Date(value) : null; return at && !Number.isNaN(at.getTime()) ? `${at.toLocaleDateString('fr-FR')} ${at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''; };
// the total of the mémoire: a quittance with a « Montant à payer » counts that amount (forMemoire)
const valuesOf = (client) => ({ client: (client.nom_client || client.code_client || '').trim(), date: formatDate(today()), nombre: client.rows.length, total: money.format(total(forMemoire(client.rows))) });

// Runs task(item) on every item, a few at a time.
async function eachLimited(items, limit, task) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next; next += 1; await task(items[index], index); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

const STATUS = {
  pending: '', sending: 'Envoi…', sent: '', manual: 'À envoyer dans WhatsApp', failed: 'Échec', none: 'Aucun contact',
};

const CANALS = ['email', 'whatsapp'];
const LABEL = { email: 'Email', whatsapp: 'WhatsApp' };
// The canal of a client is the « Type d'envoi » of its file (given by the server with the contacts).
const canalOf = (body) => (CANALS.includes(body?.canal) ? body.canal
  : (body?.telephones || []).length || !(body?.emails || []).length ? 'whatsapp' : 'email');

// « Envoyer » of the Etat des impayés détaillé: the mémoire de règlement of every client shown, sent by the
// « Type d'envoi » of its client file (email or WhatsApp) to the address / number stored there. Clients without one
// are listed and skipped (nothing is made up). The message is the one of « Messages types » (onglet Mémoire de règlement);
// the clients of Italian nationality get its Italian version.
export default function BulkSendDialog({ clients, criteria, onClose }) {
  const { accessToken } = useAuth();
  // per client: { canal, to, options, selected, status, detail, lien }
  const [lines, setLines] = useState(() => Object.fromEntries(clients.map((client) => [client.code_client, { canal: '', to: '', options: [], selected: false, status: 'loading' }])));
  const [subject, setSubject] = useState(DEFAULT_MEMOIRE_SUBJECT);
  const [message, setMessage] = useState(DEFAULT_MEMOIRE_MESSAGE);
  const [subjectIt, setSubjectIt] = useState(IT_MEMOIRE_SUBJECT);
  const [messageIt, setMessageIt] = useState(IT_MEMOIRE_MESSAGE);
  const [phase, setPhase] = useState('ready'); // ready | confirm | sending | done
  const stopped = useRef(false);
  const [sentAt, setSentAt] = useState({ email: {}, whatsapp: {} }); // per canal: { code_client: date of the last mémoire sent }
  const update = (code, change) => setLines((current) => ({ ...current, [code]: { ...current[code], ...change } }));

  useEffect(() => {
    let active = true;
    getMessageType(accessToken, 'memoire')
      .then((body) => { if (!active) return; if (body?.message) setMessage(body.message); if (body?.sujet) setSubject(body.sujet); })
      .catch(() => {});
    getMessageType(accessToken, 'memoire_it')
      .then((body) => { if (!active) return; if (body?.message) setMessageIt(body.message); if (body?.sujet) setSubjectIt(body.sujet); })
      .catch(() => {});
    CANALS.forEach((canal) => getMemoireSendings(accessToken, canal)
      .then((body) => { if (active) setSentAt((current) => ({ ...current, [canal]: { ...(body?.envois || {}), ...current[canal] } })); })
      .catch(() => {}));
    // the Type d'envoi and the email / phone numbers of each client's file
    eachLimited(clients, 6, async (client) => {
      let options = [];
      let canal = 'whatsapp';
      let type = client.type_client === 'S' ? 'S' : 'P';
      let lang = 'fr';
      try {
        const body = await getMemoireContacts(accessToken, client.code_client);
        canal = canalOf(body);
        lang = langOf(body);
        if (body?.type_client) type = body.type_client;
        options = (canal === 'email' ? body.emails : body.telephones) || [];
      } catch { options = []; }
      if (active) update(client.code_client, { canal, type, lang, options, to: options[0] || '', selected: options.length > 0, status: options.length ? 'pending' : 'none' });
    });
    return () => { active = false; stopped.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const list = clients.map((client) => ({ client, ...lines[client.code_client] }));
  // The table in two parts: the particuliers (sent by WhatsApp) then the sociétés (by email), as the Type client of
  // each file (a Type d'envoi chosen on the file still wins: shown in « Envoi »).
  const typeOf = (line) => line.type || (line.client.type_client === 'S' ? 'S' : 'P');
  const sections = [['P', 'Particuliers · envoi par WhatsApp'], ['S', 'Sociétés · envoi par email']]
    .map(([type, title]) => ({ type, title, lines: list.filter((line) => typeOf(line) === type) }))
    .filter((section) => section.lines.length);
  const loading = list.some((line) => line.status === 'loading');
  const chosen = list.filter((line) => line.selected && line.to.trim());
  // « Tout cocher » / « Tout décocher »: the clients with a contact on their file
  const selectable = list.filter((line) => line.options?.length);
  const allSelected = selectable.length > 0 && selectable.every((line) => line.selected);
  const noneSelected = !selectable.some((line) => line.selected);
  const selectAll = (selected) => setLines((current) => Object.fromEntries(Object.entries(current).map(([code, line]) => [code, line.options?.length ? { ...line, selected } : line])));
  const anyEmail = list.some((line) => line.canal === 'email');
  const italians = list.filter((line) => line.lang === 'it');
  const anyEmailIt = italians.some((line) => line.canal === 'email');
  const counts = list.reduce((sum, line) => ({ ...sum, [line.status]: (sum[line.status] || 0) + 1 }), {});

  async function sendAll() {
    setPhase('sending');
    stopped.current = false;
    for (const line of chosen) {
      if (stopped.current) break;
      const code = line.client.code_client;
      update(code, { status: 'sending', detail: '' });
      const values = valuesOf(line.client);
      const it = line.lang === 'it'; // a client of Italian nationality: the message in Italian
      try {
        const result = await sendMemoire(accessToken, code, { canal: line.canal, destinataire: line.to.trim(),
          sujet: fillMemoire(it ? subjectIt : subject, values, line.lang), message: fillMemoire(it ? messageIt : message, values, line.lang), ...criteria });
        if (result.envoye) setSentAt((current) => ({ ...current, [line.canal]: { ...current[line.canal], [code]: result.date_envoi || new Date().toISOString() } }));
        update(code, result.envoye
          ? { status: 'sent', detail: result.destinataire }
          : { status: 'manual', detail: result.avertissement || 'Robot WhatsApp non connecté : ouvrez la discussion et joignez le PDF.', lien: result.lien });
      } catch (sendError) {
        update(code, { status: 'failed', detail: sendError.message });
      }
    }
    setPhase('done');
  }

  const busy = phase === 'sending';
  return <div className="eti-send-backdrop" role="presentation">
    <section className="eti-send eti-bulk" role="dialog" aria-modal="true" aria-labelledby="eti-bulk-title" data-keep-case>
      <h3 id="eti-bulk-title">Envoyer à tous les clients · {clients.length} mémoire{clients.length > 1 ? 's' : ''}</h3>
      <p className="eti-send-attachment">Chaque client reçoit <b>son</b> mémoire de règlement (PDF) selon le <b>Type d’envoi</b> de sa fiche client (email ou WhatsApp).
        Les clients sans email / numéro sur leur fiche ne reçoivent rien.</p>

      {phase === 'ready' || phase === 'confirm' ? <>
        {anyEmail && <label className="eti-send-field"><span>Objet (email)</span><input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} /></label>}
        <label className="eti-send-field"><span>Message (les codes {'{client}'}, {'{date}'}, {'{quittances}'}, {'{nombre}'}, {'{total}'} sont remplacés pour chaque client)</span>
          <textarea rows={6} value={message} maxLength={1000} onChange={(event) => setMessage(event.target.value)} /></label>
        {italians.length > 0 && <>
          {anyEmailIt && <label className="eti-send-field"><span>Objet en italien (email)</span><input value={subjectIt} maxLength={200} onChange={(event) => setSubjectIt(event.target.value)} /></label>}
          <label className="eti-send-field"><span>Message en italien · {italians.length} client{italians.length > 1 ? 's' : ''} de nationalité italienne (marqués IT)</span>
            <textarea rows={6} value={messageIt} maxLength={1000} onChange={(event) => setMessageIt(event.target.value)} aria-label="Message en italien" /></label>
        </>}
      </> : null}

      <div className="eti-bulk-summary" role="status">
        {loading ? 'Lecture des fiches clients…' : <>
          <b>{chosen.length}</b> client{chosen.length > 1 ? 's' : ''} à qui envoyer · {counts.none || 0} sans contact
          {phase !== 'ready' && phase !== 'confirm' && <> · envoyés : <b>{counts.sent || 0}</b>{counts.manual ? ` · à envoyer dans WhatsApp : ${counts.manual}` : ''}{counts.failed ? ` · échecs : ${counts.failed}` : ''}</>}
        </>}
      </div>

      <div className="eti-bulk-checks">
        <label><input type="checkbox" checked={allSelected} disabled={loading || phase !== 'ready' || !selectable.length} onChange={() => selectAll(true)} /> Tout cocher</label>
        <label><input type="checkbox" checked={!loading && selectable.length > 0 && noneSelected} disabled={loading || phase !== 'ready' || !selectable.length} onChange={() => selectAll(false)} /> Tout décocher</label>
      </div>
      <div className="eti-bulk-scroll">
        <table className="eti-bulk-table">
          <thead><tr><th aria-label="Envoyer" /><th>Client</th><th className="eti-num">Impayé</th><th>Envoi</th><th>Email / numéro</th><th>Date envoi</th></tr></thead>
          {sections.map((section) => <tbody key={section.type} aria-label={section.title}>
            <tr className="eti-bulk-section"><th colSpan={6} scope="rowgroup">{section.title} <small>· {section.lines.length} client{section.lines.length > 1 ? 's' : ''}</small></th></tr>
            {section.lines.map(({ client, canal, to, options, selected, status, detail, lien, lang }) => <tr key={client.code_client} className={`is-${status}`}>
            <td><input type="checkbox" checked={selected} disabled={!options.length || phase !== 'ready'} onChange={(event) => update(client.code_client, { selected: event.target.checked })} aria-label={`Envoyer à ${client.code_client}`} /></td>
            <td><b>{client.code_client}</b> {client.nom_client}{lang === 'it' && <small className="eti-bulk-lang" title="Nationalité italienne : message en italien"> IT</small>}</td>
            <td className="eti-num">{money.format(total(client.rows))}</td>
            <td>{LABEL[canal] || '…'}</td>
            <td>{options.length > 1 && phase === 'ready'
              ? <select value={to} onChange={(event) => update(client.code_client, { to: event.target.value })} aria-label={`Contact de ${client.code_client}`}>{options.map((value) => <option key={value} value={value}>{value}</option>)}</select>
              : to || '—'}</td>
            <td>{formatSent(canal && sentAt[canal][client.code_client]) || '—'}{status === 'loading' ? ' …' : STATUS[status] ? <> · <small>{STATUS[status]}</small></> : null}{detail && status !== 'sent' ? <small> · {detail}</small> : null}
              {lien && <> · <a href={lien} target="_blank" rel="noreferrer">Ouvrir la discussion</a></>}</td>
          </tr>)}
          </tbody>)}
        </table>
      </div>

      {phase === 'confirm' && <p className="expert-error" role="alert">Confirmez : le mémoire de règlement sera envoyé (email ou WhatsApp selon la fiche) à <b>{chosen.length}</b> client{chosen.length > 1 ? 's' : ''}. Cet envoi ne peut pas être annulé.</p>}
      <footer>
        {phase === 'ready' && <>
          <button type="button" className="expert-cancel" onClick={onClose}>Annuler</button>
          <button type="button" className="expert-submit" disabled={loading || !chosen.length} onClick={() => setPhase('confirm')}>Envoyer à {chosen.length} client{chosen.length > 1 ? 's' : ''}</button>
        </>}
        {phase === 'confirm' && <>
          <button type="button" className="expert-cancel" onClick={() => setPhase('ready')}>Retour</button>
          <button type="button" className="expert-submit" onClick={sendAll}>Confirmer l’envoi</button>
        </>}
        {phase === 'sending' && <button type="button" className="expert-cancel" onClick={() => { stopped.current = true; }}>Arrêter</button>}
        {phase === 'done' && <button type="button" className="expert-submit" onClick={onClose}>Fermer</button>}
      </footer>
    </section>
  </div>;
}
