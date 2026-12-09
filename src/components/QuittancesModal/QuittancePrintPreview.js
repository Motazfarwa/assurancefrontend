import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { PAYMENT_MODES, loadQuittancePrint, paymentOf, quittancePdfBlob } from './quittancePdf';
import './QuittancePrintPreview.css';

// The signed quittance shown directly as its PDF (the browser's PDF viewer), with « Imprimer » and « Télécharger ».
// The payment printed is chosen here (espèces, chèque with its N°, carte bancaire), its last règlement by default.
export default function QuittancePrintPreview({ record, signature, onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', url: '' });
  const [loaded, setLoaded] = useState(null); // { data, signature }
  const [payment, setPayment] = useState(null); // { mode, piece }
  const [shown, setShown] = useState(null); // the payment of the PDF shown (the N° du chèque applied once typing pauses)
  const frameRef = useRef(null);
  const number = String(record.num_quittance || '').trim();

  useEffect(() => {
    let active = true;
    loadQuittancePrint(accessToken, record, signature)
      .then((result) => { if (!active) return; const initial = paymentOf(result.data); setLoaded(result); setPayment(initial); setShown(initial); })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, url: '' }); });
    return () => { active = false; };
  }, [accessToken, record, signature]);

  useEffect(() => {
    if (!payment) return undefined;
    const timer = setTimeout(() => setShown(payment), 400);
    return () => clearTimeout(timer);
  }, [payment]);

  useEffect(() => {
    if (!loaded || !shown) return undefined;
    let active = true;
    let url = '';
    quittancePdfBlob(loaded.data, loaded.signature, shown)
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (active) setState({ loading: false, error: '', url });
        else URL.revokeObjectURL(url);
      })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, url: '' }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [loaded, shown]);

  // Printing the PDF from its viewer; where the viewer cannot be printed from the page (iPad), the PDF opens in a tab.
  function print() {
    try {
      frameRef.current.contentWindow.focus();
      frameRef.current.contentWindow.print();
    } catch {
      window.open(state.url, '_blank', 'noopener');
    }
  }

  return createPortal(<div className="qprint-overlay" role="dialog" aria-modal="true" aria-label={`Quittance ${number}`}>
    <header className="qprint-toolbar">
      <button type="button" className="qprint-secondary" onClick={onClose}>← Retour</button>
      <strong>Quittance {number}</strong>
      {payment && <span className="qprint-payment">
        <label><span>Payée par</span>
          <select value={payment.mode} onChange={(event) => setPayment((current) => ({ ...current, mode: event.target.value }))}>
            <option value="">—</option>
            {PAYMENT_MODES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
          </select></label>
        {payment.mode === 'C' && <label><span>N° chèque</span>
          <input value={payment.piece} maxLength={20} onChange={(event) => setPayment((current) => ({ ...current, piece: event.target.value }))} /></label>}
      </span>}
      <span className="qprint-actions">
        {state.url && <a className="qprint-secondary" href={state.url} download={`Quittance ${number}.pdf`}>Télécharger</a>}
        <button type="button" className="qprint-primary" onClick={print} disabled={!state.url}>Imprimer</button>
      </span>
    </header>
    <div className="qprint-sheet">
      {state.loading && <p className="qprint-message">Préparation de la quittance…</p>}
      {state.error && <p className="qprint-message is-error" role="alert">{state.error}</p>}
      {state.url && <iframe ref={frameRef} className="qprint-pdf" src={state.url} title={`Quittance ${number} (PDF)`} />}
    </div>
  </div>, document.body);
}
