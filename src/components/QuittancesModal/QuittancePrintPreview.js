import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../../auth/AuthContext';
import { loadQuittancePrint, QUITTANCE_CSS, quittanceBody } from './quittancePdf';
import './QuittancePrintPreview.css';

// The signed quittance shown on the page, with « Imprimer / PDF »: the browser's print window opens right on the tap
// (an iPad / Safari prints only from a tap, never from a hidden frame), and only the quittance is printed
// (« Enregistrer au format PDF » saves it).
export default function QuittancePrintPreview({ record, signature, onClose }) {
  const { accessToken } = useAuth();
  const [state, setState] = useState({ loading: true, error: '', html: '' });

  useEffect(() => {
    let active = true;
    loadQuittancePrint(accessToken, record, signature)
      .then(({ data, signature: signed }) => { if (active) setState({ loading: false, error: '', html: quittanceBody(data, signed) }); })
      .catch((error) => { if (active) setState({ loading: false, error: error.message, html: '' }); });
    return () => { active = false; };
  }, [accessToken, record, signature]);

  // While the preview is open, printing the page prints only the quittance.
  useEffect(() => {
    document.body.classList.add('qprint-open');
    return () => document.body.classList.remove('qprint-open');
  }, []);

  const number = String(record.num_quittance || '').trim();
  return createPortal(<div className="qprint-overlay" role="dialog" aria-modal="true" aria-label={`Quittance ${number}`}>
    <style>{QUITTANCE_CSS}</style>
    <header className="qprint-toolbar">
      <button type="button" className="qprint-secondary" onClick={onClose}>← Retour</button>
      <strong>Quittance {number}</strong>
      <button type="button" className="qprint-primary" onClick={() => window.print()} disabled={!state.html}>Imprimer / PDF</button>
    </header>
    <div className="qprint-sheet">
      {state.loading && <p className="qprint-message">Préparation de la quittance…</p>}
      {state.error && <p className="qprint-message is-error" role="alert">{state.error}</p>}
      {/* the markup is built from escaped database values (quittancePdf.js) */}
      {state.html && <div className="qprint-page" dangerouslySetInnerHTML={{ __html: state.html }} />}
    </div>
  </div>, document.body);
}
