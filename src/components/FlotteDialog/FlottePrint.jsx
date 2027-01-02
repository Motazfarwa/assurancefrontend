import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getFleet, listFleets } from '../../services/flotteApi';
import { SendDialog } from '../QuittancesModal/QuittancePrintPreview';
import '../QuittancesModal/QuittancePrintPreview.css';
import { drawClientFleets, vehiclesInFleet } from './flottePdf';

const todayText = () => new Date().toLocaleDateString('fr-FR');
const todayIso = () => new Date().toISOString().slice(0, 10);

// A police flotte en vigueur, as the other lists: état AN or RV, not expired.
export const fleetInForce = (item) => ['AN', 'RV'].includes(String(item.etat || '').trim().toUpperCase())
  && (!item.expiration || String(item.expiration).slice(0, 10) >= todayIso());

// The polices flotte en vigueur of a client, each with its vehicles (getFleet), the oldest police first.
export async function clientFleets(token, codeClient) {
  const { items = [] } = await listFleets(token, codeClient);
  const polices = items.filter(fleetInForce).sort((a, b) => String(a.effet || '').localeCompare(String(b.effet || '')));
  return Promise.all(polices.map((item) => getFleet(token, item.num_int)));
}

// The values of the codes of the message « Polices flotte » (module « Messages types »).
export function flotteVars({ client = '', fleets = [], jour }) {
  const vehicules = fleets.reduce((sum, fleet) => sum + vehiclesInFleet(fleet).length, 0);
  return {
    client,
    nombre: fleets.length,
    vehicules,
    polices: fleets.map((fleet) => fleet.contrat?.num_police).filter(Boolean).join(', '),
    date: jour,
  };
}

// The polices flotte of a client (each with the vehicles of its fleet) as a PDF: « Imprimer », « Télécharger »,
// « Envoyer » (WhatsApp / mail, with the message « Polices flotte »).
export default function FlottePrint({ client, fleets, sendFirst = false, onClose }) {
  const [url, setUrl] = useState('');
  const [sending, setSending] = useState(sendFirst);
  const frameRef = useRef(null);
  const jour = useMemo(todayText, []);
  const titre = fleets.length === 1 ? 'Police flotte' : 'Polices flotte';
  const fichier = `Polices flotte ${client.code}.pdf`;
  const makePdf = () => Promise.resolve(new Blob([drawClientFleets({ client, fleets, jour, titre })], { type: 'application/pdf' }));
  useEffect(() => {
    const link = URL.createObjectURL(new Blob([drawClientFleets({ client, fleets, jour, titre })], { type: 'application/pdf' }));
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [client, fleets, jour, titre]);
  function print() {
    try { frameRef.current.contentWindow.focus(); frameRef.current.contentWindow.print(); } catch { window.open(url, '_blank', 'noopener'); }
  }
  return createPortal(<div className="qprint-overlay qprint-over-modal" role="dialog" aria-modal="true" aria-label={`Polices flotte du client ${client.code}`}>
    <header className="qprint-toolbar">
      <button type="button" className="qprint-secondary" onClick={onClose}>← Retour</button>
      <strong>{titre} · {client.code} {client.nom}</strong>
      <span className="qprint-actions">
        <button type="button" className="qprint-secondary" onClick={() => setSending(true)} disabled={!url}>Envoyer (WhatsApp / mail)</button>
        {url && <a className="qprint-secondary" href={url} download={fichier}>Télécharger</a>}
        <button type="button" className="qprint-primary" onClick={print} disabled={!url}>Imprimer</button>
      </span>
    </header>
    <div className="qprint-sheet">{url && <iframe ref={frameRef} className="qprint-pdf" src={url} title={`${titre} (PDF)`} />}</div>
    {sending && <SendDialog code={client.code} title={`Envoyer ${fleets.length === 1 ? 'la police flotte' : 'les polices flotte'} · ${client.nom}`} fichier={fichier}
      template="flotte" sent="Polices flotte envoyées" vars={() => flotteVars({ client: client.nom, fleets, jour })}
      makePdf={makePdf} onClose={() => setSending(false)} />}
  </div>, document.body);
}
