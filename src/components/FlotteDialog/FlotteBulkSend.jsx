import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { getLastSending, getMemoireContacts, sendQuittance } from '../../services/unpaidApi';
import { getMessageType } from '../../services/fraisApi';
import { blobToBase64 } from '../QuittancesModal/QuittancePrintPreview';
import { DEFAULT_FLOTTE_MESSAGE, DEFAULT_FLOTTE_SUBJECT, IT_FLOTTE_MESSAGE, IT_FLOTTE_SUBJECT, fillTemplate, langOf } from '../../data/messageTemplates';
import { drawClientFleets, vehiclesInFleet } from './flottePdf';
import { flotteVars } from './FlottePrint';
import '../EtatImpayeModal/EtatImpayeModal.css';

const money = new Intl.NumberFormat('fr-TN', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const formatSent = (value) => { const at = value ? new Date(value) : null; return at && !Number.isNaN(at.getTime()) ? `${at.toLocaleDateString('fr-FR')} ${at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''; };
const STATUS = { pending: '', sending: 'Envoi…', sent: '', manual: 'À envoyer dans WhatsApp', failed: 'Échec', none: 'Aucun contact' };
const CANALS = ['email', 'whatsapp'];
const LABEL = { email: 'Email', whatsapp: 'WhatsApp' };
// The canal of a client is the « Type d'envoi » of its file (given by the server with the contacts), as for the mémoire.
const canalOf = (body) => (CANALS.includes(body?.canal) ? body.canal
  : (body?.telephones || []).length || !(body?.emails || []).length ? 'whatsapp' : 'email');

async function eachLimited(items, limit, task) {
  let next = 0;
  const worker = async () => { while (next < items.length) { const index = next; next += 1; await task(items[index], index); } };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

// The assurés of a fleet: each client of the vehicles in the fleet, with its vehicles (the souscripteur too when vehicles
// are in its name). A vehicle without a client is left out (nothing is made up).
export function fleetMembers(fleet) {
  const byCode = new Map();
  vehiclesInFleet(fleet).forEach((vehicle) => {
    const code = String(vehicle.code_client || '').trim();
    if (!code) return;
    const member = byCode.get(code) || { code_client: code, nom_client: String(vehicle.nom_client || '').trim(), vehicules: [] };
    member.vehicules.push(vehicle);
    byCode.set(code, member);
  });
  return [...byCode.values()].sort((a, b) => a.nom_client.localeCompare(b.nom_client, 'fr'));
}

// « Envoyer aux assurés » of a police flotte: each assuré (client of a vehicle in the fleet) receives the police flotte with
// its own vehicles (PDF), by the « Type d'envoi » of its client file (email or WhatsApp) to the address / number stored
// there; the ones without are listed and skipped. Tout cocher / Tout décocher, or one by one, as the mémoire de règlement.
// The message is the one of « Messages types » (onglet Police flotte), in Italian for the clients of Italian nationality.
export default function FlotteBulkSend({ fleet, onClose }) {
  const { accessToken } = useAuth();
  const contract = fleet.contrat || {};
  const [members] = useState(() => fleetMembers(fleet));
  const [lines, setLines] = useState(() => Object.fromEntries(members.map((member) => [member.code_client, { canal: '', to: '', options: [], selected: false, status: 'loading' }])));
  const [subject, setSubject] = useState(DEFAULT_FLOTTE_SUBJECT);
  const [message, setMessage] = useState(DEFAULT_FLOTTE_MESSAGE);
  const [subjectIt, setSubjectIt] = useState(IT_FLOTTE_SUBJECT);
  const [messageIt, setMessageIt] = useState(IT_FLOTTE_MESSAGE);
  const [phase, setPhase] = useState('ready'); // ready | confirm | sending | done
  const stopped = useRef(false);
  const jour = new Date().toLocaleDateString('fr-FR');
  const update = (code, change) => setLines((current) => ({ ...current, [code]: { ...current[code], ...change } }));

  useEffect(() => {
    let active = true;
    getMessageType(accessToken, 'flotte')
      .then((body) => { if (!active) return; if (body?.message) setMessage(body.message); if (body?.sujet) setSubject(body.sujet); }).catch(() => {});
    getMessageType(accessToken, 'flotte_it')
      .then((body) => { if (!active) return; if (body?.message) setMessageIt(body.message); if (body?.sujet) setSubjectIt(body.sujet); }).catch(() => {});
    eachLimited(members, 6, async (member) => {
      let options = [];
      let canal = 'whatsapp';
      let type = 'P';
      let lang = 'fr';
      let dernier = null;
      try {
        const body = await getMemoireContacts(accessToken, member.code_client);
        canal = canalOf(body);
        lang = langOf(body);
        if (body?.type_client) type = body.type_client;
        options = (canal === 'email' ? body.emails : body.telephones) || [];
      } catch { options = []; }
      try { dernier = (await getLastSending(accessToken, member.code_client, 'flotte', contract.num_police))?.dernier?.date || null; } catch { dernier = null; }
      if (active) update(member.code_client, { canal, type, lang, options, dernier, to: options[0] || '', selected: options.length > 0, status: options.length ? 'pending' : 'none' });
    });
    return () => { active = false; stopped.current = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const list = members.map((member) => ({ member, ...lines[member.code_client] }));
  const sections = [['P', 'Particuliers'], ['S', 'Sociétés']]
    .map(([type, title]) => ({ type, title, lines: list.filter((line) => (line.type === 'S' ? 'S' : 'P') === type) }))
    .filter((section) => section.lines.length);
  const loading = list.some((line) => line.status === 'loading');
  const chosen = list.filter((line) => line.selected && line.to?.trim());
  const selectable = list.filter((line) => line.options?.length);
  const allSelected = selectable.length > 0 && selectable.every((line) => line.selected);
  const noneSelected = !selectable.some((line) => line.selected);
  const selectAll = (selected) => setLines((current) => Object.fromEntries(Object.entries(current).map(([code, line]) => [code, line.options?.length ? { ...line, selected } : line])));
  const anyEmail = list.some((line) => line.canal === 'email');
  const italians = list.filter((line) => line.lang === 'it');
  const counts = list.reduce((sum, line) => ({ ...sum, [line.status]: (sum[line.status] || 0) + 1 }), {});

  async function sendAll() {
    setPhase('sending');
    stopped.current = false;
    for (const line of chosen) {
      if (stopped.current) break;
      const { member } = line;
      const code = member.code_client;
      update(code, { status: 'sending', detail: '' });
      const client = { code, nom: member.nom_client };
      const own = [{ ...fleet, vehicules: member.vehicules }]; // the police flotte with the vehicles of this assuré only
      const values = flotteVars({ client: member.nom_client, fleets: own, jour });
      const it = line.lang === 'it';
      try {
        const pdf = new Blob([drawClientFleets({ client, fleets: own, jour, titre: 'Police flotte' })], { type: 'application/pdf' });
        const result = await sendQuittance(accessToken, code, { canal: line.canal, destinataire: line.to.trim(),
          sujet: fillTemplate(it ? subjectIt : subject, values), message: fillTemplate(it ? messageIt : message, values),
          fichier: `Police flotte ${contract.num_police} ${code}.pdf`, pdf: await blobToBase64(pdf), objet: 'flotte', reference: contract.num_police || '' });
        update(code, result.envoye
          ? { status: 'sent', detail: result.destinataire, dernier: result.date_envoi || new Date().toISOString() }
          : { status: 'manual', detail: result.avertissement || 'Robot WhatsApp non connecté : ouvrez la discussion et joignez le PDF.', lien: result.lien });
      } catch (sendError) {
        update(code, { status: 'failed', detail: sendError.message });
      }
    }
    setPhase('done');
  }

  return createPortal(<div className="eti-send-backdrop flt-bulk-backdrop" role="presentation">
    <section className="eti-send eti-bulk" role="dialog" aria-modal="true" aria-labelledby="flt-bulk-title" data-keep-case>
      <h3 id="flt-bulk-title">Envoyer aux assurés · Police flotte {contract.num_police} · {members.length} client{members.length > 1 ? 's' : ''}</h3>
      <p className="eti-send-attachment">Chaque assuré reçoit la police flotte avec <b>ses</b> véhicules (PDF) selon le <b>Type d’envoi</b> de sa fiche client (email ou WhatsApp).
        Les clients sans email / numéro sur leur fiche ne reçoivent rien.</p>

      {(phase === 'ready' || phase === 'confirm') && <>
        {anyEmail && <label className="eti-send-field"><span>Objet (email)</span><input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} /></label>}
        <label className="eti-send-field"><span>Message (les codes {'{client}'}, {'{polices}'}, {'{nombre}'}, {'{vehicules}'}, {'{date}'} sont remplacés pour chaque client)</span>
          <textarea rows={6} value={message} maxLength={4000} onChange={(event) => setMessage(event.target.value)} /></label>
        {italians.length > 0 && <>
          {italians.some((line) => line.canal === 'email') && <label className="eti-send-field"><span>Objet en italien (email)</span><input value={subjectIt} maxLength={200} onChange={(event) => setSubjectIt(event.target.value)} /></label>}
          <label className="eti-send-field"><span>Message en italien · {italians.length} client{italians.length > 1 ? 's' : ''} de nationalité italienne (marqués IT)</span>
            <textarea rows={6} value={messageIt} maxLength={4000} onChange={(event) => setMessageIt(event.target.value)} aria-label="Message en italien" /></label>
        </>}
      </>}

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
          <thead><tr><th aria-label="Envoyer" /><th>Client</th><th>Véhicules</th><th className="eti-num">Prime totale</th><th>Envoi</th><th>Email / numéro</th><th>Date envoi</th></tr></thead>
          {sections.map((section) => <tbody key={section.type} aria-label={section.title}>
            <tr className="eti-bulk-section"><th colSpan={7} scope="rowgroup">{section.title} <small>· {section.lines.length} client{section.lines.length > 1 ? 's' : ''}</small></th></tr>
            {section.lines.map(({ member, canal, to, options, selected, status, detail, lien, lang, dernier }) => <tr key={member.code_client} className={`is-${status}`}>
              <td><input type="checkbox" checked={selected} disabled={!options.length || phase !== 'ready'} onChange={(event) => update(member.code_client, { selected: event.target.checked })} aria-label={`Envoyer à ${member.code_client}`} /></td>
              <td><b>{member.code_client}</b> {member.nom_client}{lang === 'it' && <small className="eti-bulk-lang" title="Nationalité italienne : message en italien"> IT</small>}</td>
              <td>{member.vehicules.map((vehicle) => vehicle.num_imat).join(', ')}</td>
              <td className="eti-num">{money.format(member.vehicules.reduce((sum, vehicle) => sum + Number(vehicle.prime_total || 0), 0))}</td>
              <td>{LABEL[canal] || '…'}</td>
              <td>{options.length > 1 && phase === 'ready'
                ? <select value={to} onChange={(event) => update(member.code_client, { to: event.target.value })} aria-label={`Contact de ${member.code_client}`}>{options.map((value) => <option key={value} value={value}>{value}</option>)}</select>
                : to || '—'}</td>
              <td>{formatSent(dernier) || '—'}{status === 'loading' ? ' …' : STATUS[status] ? <> · <small>{STATUS[status]}</small></> : null}{detail && status !== 'sent' ? <small> · {detail}</small> : null}
                {lien && <> · <a href={lien} target="_blank" rel="noreferrer">Ouvrir la discussion</a></>}</td>
            </tr>)}
          </tbody>)}
        </table>
        {!members.length && <p className="eti-send-attachment">Aucun véhicule de la flotte n’a de client.</p>}
      </div>

      {phase === 'confirm' && <p className="expert-error" role="alert">Confirmez : la police flotte sera envoyée (email ou WhatsApp selon la fiche) à <b>{chosen.length}</b> client{chosen.length > 1 ? 's' : ''}, chacun avec ses véhicules. Cet envoi ne peut pas être annulé.</p>}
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
  </div>, document.body);
}
