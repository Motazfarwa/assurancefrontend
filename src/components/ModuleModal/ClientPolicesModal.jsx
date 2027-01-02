import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../../auth/AuthContext";
import { searchClients } from "../../services/clientApi";
import { listClientRecords } from "../../services/clientRecordsApi";
import { PolicyDetailDialog } from "../../pages/ClientPreview/ClientPreviewPage";
import { SendDialog } from "../QuittancesModal/QuittancePrintPreview";
import "../QuittancesModal/QuittancePrintPreview.css";
import { drawClientPolices } from "./clientPolicesPdf";
import { DEFAULT_POLICES_MESSAGE, fillTemplate } from "../../data/messageTemplates";
import FlottePrint, { clientFleets } from "../FlotteDialog/FlottePrint";
import "./ClientPolicesModal.css";

import { API_BASE_URL as API_URL } from "../../services/apiBase";

// Same filters as the legacy "Liste des polices" window; "En vigueur" is the default.
const STATUTS = [
  { value: "tous", label: "Tous", title: "Toutes les polices" },
  { value: "vigueur", label: "En vigueur", title: "Les polices en vigueur" },
  { value: "susp", label: "Susp. / Rés.", title: "Les polices suspendues ou résiliées" },
  { value: "expirees", label: "Expirées", title: "Les polices expirées" }
];
// Revalorisation filter, combined with the status filter.
const REVALORISATIONS = [
  { value: "", label: "Toutes" },
  { value: "oui", label: "Revalorisées" },
  { value: "non", label: "Non revalorisées" }
];

function formatDate(value) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR");
}

function formatMoney(value) {
  if (value === null || value === undefined || value === "") return "";
  return Number(value).toLocaleString("fr-TN", {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3
  });
}

const PAGE_SIZE = 50;
const todayText = () => new Date().toLocaleDateString("fr-FR");

// The list named in Italian (« polizze in vigore »…), for the clients of Italian nationality.
const LISTE_IT = { "Toutes les polices": "tutte le sue polizze", "Les polices en vigueur": "polizze in vigore",
  "Les polices suspendues ou résiliées": "polizze sospese o disdette", "Les polices expirées": "polizze scadute" };

// The values of the codes of the message « Liste des polices » (module « Messages types »); lang 'it': in Italian.
export function policesVars({ titre, nombre, jour, client = "" }, lang = "fr") {
  const liste = lang === "it" && LISTE_IT[titre] ? LISTE_IT[titre]
    : String(titre).replace(/^Les polices/i, "polices").replace(/^Toutes les polices/i, "toutes vos polices");
  return { client, nombre, date: jour, liste };
}
// The default message sent with the list of the polices, filled.
export function policesMessage(values) {
  return fillTemplate(DEFAULT_POLICES_MESSAGE, policesVars(values));
}

// The list of the polices shown (the filter chosen, every page) as a PDF: « Imprimer », « Télécharger », « Envoyer ».
function PolicesPrint({ client, titre, polices, sendFirst, onClose }) {
  const [url, setUrl] = useState("");
  const [sending, setSending] = useState(sendFirst);
  const frameRef = useRef(null);
  const jour = todayText();
  const fichier = `Polices ${client.code}.pdf`;
  const makePdf = () => Promise.resolve(new Blob([drawClientPolices({ client, polices, titre, jour })], { type: "application/pdf" }));
  useEffect(() => {
    const link = URL.createObjectURL(new Blob([drawClientPolices({ client, polices, titre, jour })], { type: "application/pdf" }));
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [client, polices, titre, jour]);
  function print() {
    try { frameRef.current.contentWindow.focus(); frameRef.current.contentWindow.print(); } catch { window.open(url, "_blank", "noopener"); }
  }
  return createPortal(<div className="qprint-overlay qprint-over-modal" role="dialog" aria-modal="true" aria-label={`Polices du client ${client.code}`}>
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
    {sending && <SendDialog code={client.code} title={`Envoyer la liste des polices · ${client.nom}`} fichier={fichier}
      template="polices" vars={(values, lang) => policesVars({ titre, nombre: polices.length, jour, client: client.nom }, lang)}
      makePdf={makePdf} onClose={() => setSending(false)} />}
  </div>, document.body);
}

export default function ClientPolicesModal({ codeClient, onClose, onSelect }) {
  const { accessToken } = useAuth();
  const [code, setCode] = useState(codeClient || "");
  const [statut, setStatut] = useState("vigueur");
  const [revalorisation, setRevalorisation] = useState("");
  const [nomClient, setNomClient] = useState("");
  const [polices, setPolices] = useState([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null); // { policy, loading } the « Détail de la police » of the row clicked
  const detailOpen = useRef(false);
  detailOpen.current = Boolean(detail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const [printing, setPrinting] = useState(null); // { polices, send } the list printed / sent
  const [fleets, setFleets] = useState(null); // { client, fleets } the polices flotte en vigueur printed / sent
  const [gatheringFleets, setGatheringFleets] = useState(false);
  const overlayOpen = useRef(false); // a PDF shown over this window: Escape closes it first
  overlayOpen.current = Boolean(printing || fleets);
  const [gathering, setGathering] = useState(false);
  const codeRef = useRef(null);
  // The client found by its name (as by its code): the clients whose name holds the typed text, one picked fills the code.
  const [matches, setMatches] = useState({ open: false, items: [], active: -1 });
  const nameTimer = useRef(null);
  useEffect(() => () => clearTimeout(nameTimer.current), []);

  function typeName(value) {
    setNomClient(value);
    if (code) { setCode(""); setPage(1); }
    clearTimeout(nameTimer.current);
    const typed = value.trim();
    if (typed.length < 3) { setMatches({ open: false, items: [], active: -1 }); return; }
    nameTimer.current = setTimeout(async () => {
      try {
        const items = await searchClients(accessToken, typed, 12);
        setMatches({ open: items.length > 0, items, active: -1 });
      } catch {
        setMatches({ open: false, items: [], active: -1 });
      }
    }, 300);
  }
  function chooseClient(client) {
    setMatches({ open: false, items: [], active: -1 });
    setNomClient(client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(" "));
    setCode(String(client.clientCode || "").trim());
    setPage(1);
  }
  function nameKeys(event) {
    if (!matches.open) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const last = matches.items.length - 1;
      setMatches((current) => ({ ...current, active: event.key === "ArrowDown" ? Math.min(last, current.active + 1) : Math.max(0, current.active - 1) }));
    } else if (event.key === "Enter" && matches.active >= 0) {
      event.preventDefault();
      chooseClient(matches.items[matches.active]);
    } else if (event.key === "Escape") {
      event.stopPropagation();
      setMatches((current) => ({ ...current, open: false }));
    }
  }

  useEffect(() => {
    codeRef.current?.focus();
  }, []);

  // Close popup with Escape
  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === "Escape") {
        event.stopImmediatePropagation();
        if (document.querySelector(".qprint-send-backdrop")) return; // the sending window open: left to it
        if (overlayOpen.current) { setPrinting(null); setFleets(null); } // the PDF shown first
        else if (detailOpen.current) setDetail(null); // the « Détail de la police » first, then this window
        else onClose();
      }
    };
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, [onClose]);

  // Client name for the typed code
  useEffect(() => {
    const value = code.trim();
    if (!value) return undefined; // a name being typed stays
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${API_URL}/api/clients/${encodeURIComponent(value)}`, {
          headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
        });
        const data = await response.json().catch(() => ({}));
        const name = response.ok
          ? data.nom_client || [data.Nom, data.Prenom].filter(Boolean).join(" ")
          : "";
        if (active) setNomClient(name || "");
      } catch {
        if (active) setNomClient("");
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [code, accessToken]);

  // Policies of the client, filtered by status (re-run whenever the code or the filter changes)
  useEffect(() => {
    const value = code.trim();
    setSelected(null);
    setError("");
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        // Without a client code the filter applies to every client's policies.
        const params = new URLSearchParams({ statut, page: String(page), page_size: String(PAGE_SIZE) });
        if (value) params.set("code_client", value);
        if (revalorisation) params.set("revalorisation", revalorisation);
        const response = await fetch(`${API_URL}/api/polices/search?${params}`, {
          credentials: "include",
          signal: controller.signal
        });
        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            typeof data?.detail === "string" ? data.detail : `Erreur de recherche (${response.status})`
          );
        }
        // A backend without paging still answers with a plain list (first 100 policies).
        const items = Array.isArray(data) ? data : data?.items;
        if (!Array.isArray(items)) throw new Error("Format de réponse invalide du serveur.");
        setPolices(items);
        setTotal(Array.isArray(data) ? items.length : Number(data.total) || 0);
        setSearched(true);
      } catch (err) {
        if (err.name !== "AbortError") {
          setPolices([]);
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [code, statut, revalorisation, page]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // the polices flotte en vigueur of the client, each with the vehicles of its fleet, to print or send
  async function openFleets() {
    setGatheringFleets(true);
    setError("");
    try {
      const found = await clientFleets(accessToken, code.trim());
      if (!found.length) setError(`Aucune police flotte en vigueur pour le client ${code.trim()}.`);
      else setFleets({ client: { code: code.trim(), nom: nomClient.trim() || found[0].contrat?.nom_client || "" }, fleets: found });
    } catch (err) {
      setError(err.message);
    } finally {
      setGatheringFleets(false);
    }
  }

  // every police of the client for the filter chosen (all the pages), to print or send
  async function openPrint(send) {
    setGathering(true);
    setError("");
    try {
      const all = [];
      for (let at = 1; at <= 50; at += 1) {
        const params = new URLSearchParams({ statut, page: String(at), page_size: "200", code_client: code.trim() });
        if (revalorisation) params.set("revalorisation", revalorisation);
        const response = await fetch(`${API_URL}/api/polices/search?${params}`, { credentials: "include" });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.detail === "string" ? data.detail : `Erreur de recherche (${response.status})`);
        const items = Array.isArray(data) ? data : data?.items || [];
        all.push(...items);
        if (Array.isArray(data) || items.length < 200 || all.length >= Number(data.total || 0)) break;
      }
      setPrinting({ polices: all, send, client: { code: code.trim(), nom: nomClient.trim() }, titre: current.title });
    } catch (err) {
      setError(err.message);
    } finally {
      setGathering(false);
    }
  }

  const current = STATUTS.find((item) => item.value === statut);

  // A click on a police: its details, as in the fiche client (compagnie, primes, last quittance…, read from the
  // client's polices); the row's own data is shown meanwhile, and kept if that reading fails.
  async function openDetail(police) {
    setSelected(police);
    const numInt = String(police.num_int || "").trim();
    const client = String(police.code_client || code || "").trim();
    const base = { ...police, obser: police.observation, nom_client: police.nom_client || (client === code.trim() ? nomClient : "") };
    setDetail({ policy: base, loading: Boolean(client) });
    if (!client) return;
    try {
      const items = await listClientRecords(accessToken, "policies", client);
      const found = items.find((item) => String(item.num_int || "").trim() === numInt);
      setDetail((shown) => (shown && String(shown.policy.num_int || "").trim() === numInt
        ? { policy: found ? { ...base, ...found } : base, loading: false } : shown));
    } catch {
      setDetail((shown) => (shown && String(shown.policy.num_int || "").trim() === numInt ? { ...shown, loading: false } : shown));
    }
  }

  return createPortal(
    <div
      className="client-polices-overlay"
    >
      <section
        className="client-polices-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Liste des polices du client"
      >
        <header className="client-polices-header">
          <div>
            <small>GESTION DES POLICES</small>
            <h2>{current.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer">×</button>
        </header>

        <div className="client-polices-content">
          <div className="client-polices-client">
            <label>
              <span>Code client</span>
              <input
                ref={codeRef}
                value={code}
                onChange={(event) => { setCode(event.target.value); setPage(1); if (!event.target.value.trim()) setNomClient(""); }}
                maxLength={8}
                placeholder="Ex : 4909"
              />
            </label>
            <label className="client-polices-client-name">
              <span>Nom client</span>
              <input
                value={nomClient}
                onChange={(event) => typeName(event.target.value)}
                onKeyDown={nameKeys}
                onBlur={() => setTimeout(() => setMatches((current) => ({ ...current, open: false })), 150)}
                placeholder="Nom ou prénom (3 lettres min.)"
                autoComplete="off"
                aria-label="Nom client"
              />
              {matches.open && (
                <ul className="client-polices-matches" role="listbox">
                  {matches.items.map((client, index) => (
                    <li
                      key={client.clientCode}
                      role="option"
                      aria-selected={index === matches.active}
                      className={index === matches.active ? "is-active" : undefined}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => chooseClient(client)}
                    >
                      <b>{client.clientCode}</b> {client.nom_client || [client.lastName, client.firstName].filter(Boolean).join(" ")}
                    </li>
                  ))}
                </ul>
              )}
            </label>
          </div>

          {error && <p role="alert" className="client-polices-error">{error}</p>}

          <div className="client-polices-list">
            <div className="client-polices-list-title">Liste des polices client</div>
            <div className="client-polices-table-wrap">
              <table className="client-polices-table">
                <thead>
                  <tr>
                    <th>N° Police</th>
                    <th>Effet</th>
                    <th>Échéance</th>
                    <th>Expiration</th>
                    <th className="is-number">Comm.</th>
                    <th className="is-number">P. Total</th>
                    <th>Observation</th>
                    <th>Risque</th>
                    <th>Revalorisation</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr><td colSpan={9} className="empty-row">Recherche en cours...</td></tr>
                  ) : searched && polices.length === 0 ? (
                    <tr><td colSpan={9} className="empty-row">Aucune police pour ce filtre.</td></tr>
                  ) : (
                    polices.map((police) => (
                      <tr
                        key={police.num_int}
                        className={selected?.num_int === police.num_int ? "is-selected" : undefined}
                        onClick={() => openDetail(police)}
                        title="Voir le détail de la police"
                      >
                        <td><strong>{police.num_police || ""}</strong></td>
                        <td>{formatDate(police.effet)}</td>
                        <td>{police.echeance || ""}</td>
                        <td>{formatDate(police.expiration)}</td>
                        <td className="is-number">{formatMoney(police.commission)}</td>
                        <td className="is-number">{formatMoney(police.prime_total)}</td>
                        <td>{police.observation || ""}</td>
                        <td>{police.risque || ""}</td>
                        <td title={police.date_envoi ? `Envoyée le ${formatDate(police.date_envoi)}` : undefined}>{formatDate(police.date_revalorisation)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="client-polices-statuts" role="group" aria-label="Filtre des polices">
            {STATUTS.map((item) => (
              <button
                type="button"
                key={item.value}
                className={statut === item.value ? "is-active" : undefined}
                onClick={() => { setStatut(item.value); setPage(1); }}
              >
                {item.label}
              </button>
            ))}
            <span className="client-polices-filter-separator" aria-hidden="true" />
            <span className="client-polices-filter-label">Revalorisation</span>
            {REVALORISATIONS.map((item) => (
              <button
                type="button"
                key={item.value || "toutes"}
                className={revalorisation === item.value ? "is-active" : undefined}
                onClick={() => { setRevalorisation(item.value); setPage(1); }}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <footer className="client-polices-footer">
          <div className="client-polices-pager">
            <span>{searched && !loading ? `${total.toLocaleString("fr-FR")} police(s)` : ""}</span>
            <button type="button" onClick={() => setPage(1)} disabled={page <= 1 || loading} aria-label="Première page">«</button>
            <button type="button" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page <= 1 || loading} aria-label="Page précédente">‹</button>
            <strong>Page {page} / {pageCount}</strong>
            <button type="button" onClick={() => setPage((current) => Math.min(pageCount, current + 1))} disabled={page >= pageCount || loading} aria-label="Page suivante">›</button>
            <button type="button" onClick={() => setPage(pageCount)} disabled={page >= pageCount || loading} aria-label="Dernière page">»</button>
          </div>
          <div>
            {/* the list shown, to the client (a client chosen: its code) */}
            <button type="button" onClick={() => openPrint(false)} disabled={!code.trim() || !polices.length || loading || gathering}
              title={code.trim() ? "Imprimer la liste des polices affichées" : "Choisissez un client"}>{gathering ? "Préparation…" : "Imprimer"}</button>
            <button type="button" onClick={() => openPrint(true)} disabled={!code.trim() || !polices.length || loading || gathering}
              title={code.trim() ? "Envoyer la liste au client (WhatsApp / mail)" : "Choisissez un client"}>Envoyer</button>
            <button type="button" onClick={openFleets} disabled={!code.trim() || loading || gatheringFleets}
              title={code.trim() ? "Imprimer ou envoyer les polices flotte en vigueur du client, avec les véhicules de chaque flotte" : "Choisissez un client"}>{gatheringFleets ? "Préparation…" : "Polices flotte"}</button>
            <button
              type="button"
              className="client-polices-primary"
              disabled={!selected}
              onClick={() => selected && onSelect?.(selected)}
            >
              Sélectionner
            </button>
            <button type="button" onClick={onClose}>Fermer</button>
          </div>
        </footer>
      </section>
      {detail && <PolicyDetailDialog policy={detail.policy} loading={detail.loading} onClose={() => setDetail(null)}
        actions={onSelect && <button type="button" className="client-primary-button" onClick={() => { const chosen = selected; setDetail(null); if (chosen) onSelect(chosen); }}>Sélectionner</button>} />}
      {printing && <PolicesPrint client={printing.client} titre={printing.titre} polices={printing.polices}
        sendFirst={printing.send} onClose={() => setPrinting(null)} />}
      {fleets && <FlottePrint client={fleets.client} fleets={fleets.fleets} onClose={() => setFleets(null)} />}
    </div>,
    document.body
  );
}
