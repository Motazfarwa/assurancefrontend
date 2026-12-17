import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import "./ClientPolicesModal.css";

// « Gestion des polices »: the quittances of the police clicked in the list of the client's polices (children: their table).
export default function PoliceReceiptsModal({ police, client, count, loading, error, onClose, children }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    // Escape closes this window only, not the module under it.
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      closeRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  return createPortal(
    <div className="client-polices-overlay" role="presentation">
      <section className="client-polices-dialog pf-police-receipts" role="dialog" aria-modal="true" aria-labelledby="pf-police-receipts-title">
        <header className="client-polices-header">
          <div>
            <small>POLICE N° {police.num_police}{police.nom_compagnie ? ` · ${police.nom_compagnie}` : ""}</small>
            <h2 id="pf-police-receipts-title">Visualisation des quittances{!loading && !error ? ` (${count})` : ""}</h2>
            <p>{[client, police.nom_branche || police.risque].filter(Boolean).join(" · ")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer les quittances" autoFocus>×</button>
        </header>
        <div className="pf-police-receipts-body">
          {loading ? <p>Chargement des quittances…</p> : error ? <p role="alert" className="client-polices-error">{error}</p> : children}
        </div>
      </section>
    </div>,
    document.body
  );
}
