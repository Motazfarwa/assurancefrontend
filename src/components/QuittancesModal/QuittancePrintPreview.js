import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { loadQuittancePrint, quittancePdfBlob } from './quittancePdf';
import './QuittancePrintPreview.css';

// The signed quittance shown directly as its PDF (the browser's PDF viewer), with « Imprimer » and « Télécharger ».
export default function QuittancePrintPreview({ record, signature, onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', url: '' });
  const frameRef = useRef(null);
  const number = String(record.num_quittance || '').trim();

  useEffect(() => {
    let active = true;
    let url = '';
    loadQuittancePrint(accessToken, record, signature)
      .then(({ data, signature: signed }) => quittancePdfBlob(data, signed))
      .then((blob) => {
        url = URL.createObjectURL(blob);
        if (active) setState({ loading: false, error: '', url });
        else URL.revokeObjectURL(url);
      })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, url: '' }); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [accessToken, record, signature]);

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
