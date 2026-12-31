import { useEffect, useRef, useState } from "react";
import "./PolicyForm.css";
import ClientPolicesModal from "./ClientPolicesModal";
import PoliceReceiptsModal from "./PoliceReceiptsModal";
import { useAuth } from "../../auth/AuthContext";
import { API_BASE_URL as API_URL } from "../../services/apiBase";
import { isOfferedCompany } from "../../services/companyApi";
import { listClients, normalizeClientRecord, rankClients } from "../../services/clientApi";
import FlotteDialog from "../FlotteDialog/FlotteDialog";
import { setFleet } from "../../services/flotteApi";
import PoliceFictiveWizard, { storeDraft } from "../FlotteDialog/PoliceFictiveWizard";
import FleetPicker from "../FlotteDialog/FleetPicker";
import { policeErrors, quittanceErrors, REQUIRED_POLICY_FIELDS } from "./policyValidation";
import CarteVerteDialog, { CarteVerteSummary } from "../CarteVerteDialog/CarteVerteDialog";
import NewQuittanceDialog from "../QuittancesModal/NewQuittanceDialog";
import { COMPUTED_HINTS, LATER_STATES, QUITTANCE_TYPES, quittanceTotals, TOTAL_PARTS } from "./quittanceTotals";
import { setPoliceSignature } from "../../services/policeSignatureApi";

// Prefixes of a police flotte (the legacy numbering: prefix + year + 5-digit counter), with the GAT branch they name.
const FLOTTE_PREFIXES = [["555", "555 · P/C Expats de Tunisie"], ["666", "666 · PNC flotte auto"], ["777", "777 · BFPME flotte auto"], ["888", "888 · CTFCI flotte auto"], ["999", "999 · PNT flotte auto"]];

// A new policy: entered today (date de saisie), renouvelable for one year, taking effect the day after today, due date
// (day and month only, "dd/mm" as the policy table stores it) on that same day; a renouvelable police has no
// expiration. The dates are taken when the form opens (not when the page was loaded).
const localIso = (offset = 0) => {
    const day = new Date();
    day.setDate(day.getDate() + offset);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};
const newPoliceDates = () => {
    const tomorrow = localIso(1);
    return { date_creation: localIso(), effet: tomorrow, echeance: `${tomorrow.slice(8, 10)}/${tomorrow.slice(5, 7)}`, expiration: "" };
};
// The choice of the N° police list that switches to typing a new number.
const NEW_POLICE = "__nouvelle__";

// "Dommages cumulés" cover: each guarantee is ticked, then given an amount.
const DC_GUARANTEES = [
    ["collision", "Dommages collision"],
    ["acc_conducteur", "Accident corporel conducteur"],
    ["securite_passager", "Sécurité passager"],
    ["incendie_emeutes", "Incendie émeutes / mouvements populaires"],
    ["force_nature", "Force de la nature"],
    ["autre", "Autre"]
];

const blankValues = {
    // Police
    num_police: "",
    code_compagnie: "",
    code_client: "",
    code_branche: "",
    date_creation: "",
    renouvelable: true,
    terme: true, // « Terme » oui / non (dbo."TPoliceTerme"): oui by default on a new police
    duree: "1A",
    effet: "",
    heure_effet: "00:00",
    echeance: "",
    expiration: "",
    etat: "AN",
    date_mvt: "",
    risque: "",
    hors_taxe: false,
    tous_risque: false,
    participation: false,
    flotte: false, // fleet contract: its vehicles are entered after saving (Véhicules de la flotte)
    // Signature (own table, through /api/polices-signature): "O" signée, "N" non signée with its date de rappel
    signee: "O",
    date_rappel: "",

    // Revalorisation and "Dommages cumulés" (screen + their own payload: no policy table columns)
    revalorisation: false,
    date_revalorisation: "",
    date_envoi: "",
    dommages_cumules: false,
    ...Object.fromEntries(DC_GUARANTEES.flatMap(([key]) => [[`dc_${key}`, false], [`dc_${key}_montant`, ""]])),
    num_imat: "",
    obser: "",
    franchise: "0",
    neuf: "",
    venale: "",

    // Vehicle guarantees (screen only: the policy table has no matching columns)
    g_vol: "",
    g_incendie: "",
    g_bdg: "2000",
    g_personnes: "",
    g_ind_cond: "",
    g_remarquage: true, // "Remarquage": yes by default

    // Quittance
    date_saisie: new Date().toISOString().slice(0, 10),
    date_emission: new Date().toISOString().slice(0, 10),
    num_quittance: "", // automatic when empty
    q_effet: "", // Effet of the quittance: the one of the police until it is changed
    type_quittance: "P",
    tne: false,
    re: false,
    avenant: false,
    with_periode: false, // « Débitée le »: the month is entered only once this box is ticked
    periode: "",
    prime_net: "",
    commission: "",
    prime_total: "",
    frais_quit: "", // coût de quittance
    taxe: "",
    timbre: "",
    cout_attestation: "",
    transport: "", // frais de transport
    montant_quittance: "",
    solde_quittance: "",
    num_attestation: "",
    carte_verte: false,
    cv_du: "",
    cv_au: "",
    cv_periode: "",
    cv_solde: "",
    cv_observations: "",
    observation: ""
};
// a fresh form: the blank values with today's dates
const freshValues = () => ({ ...blankValues, ...newPoliceDates() });

// Companies not offered in the list (STAR, SALIM, EUROP ASSISTANCE, MAE, EL AMANA TAKAFUL), by company code.
const HIDDEN_COMPANIES = new Set([1, 7, 8, 11, 13]);


const POLICE_FIELDS = [
    "num_police", "code_compagnie", "code_client",
    "code_branche", "date_creation", "renouvelable",
    "duree", "effet", "heure_effet", "echeance",
    "expiration", "etat", "date_mvt", "risque",
    "hors_taxe", "tous_risque", "participation",
    "num_imat", "obser", "franchise", "neuf", "venale", "flotte", "terme"
];

const GARANTIES = [
    ["g_vol", "Vol"], ["g_incendie", "Incendie"], ["g_bdg", "BDG"],
    ["g_personnes", "Personnes transportées"], ["g_remarquage", "Remorquage"]
];
// The durée is a number and a unit, as in the legacy software (TPolice.duree + Unite: A années, M mois, J jours): kept in
// the form as one code ("1A" = 1 année, "6M" = 6 mois, "8J" = 8 jours). A police of the app saved without unit: its durée
// is in months (12 = 1 année).
// État of a police (TPolice.etat), as the legacy list: AN affaire nouvelle, RV remise en vigueur, RE résiliée, SS suspendue.
const ETATS = ["AN", "RV", "RE", "SS"];
const TERMS = [{ value: "1M", label: "1 mois" }, { value: "3M", label: "3 mois" }, { value: "6M", label: "6 mois" }, { value: "1A", label: "1 année" }];
export function dureeCode(duree, unite) {
    const n = Number(duree);
    if (duree == null || duree === "" || !Number.isFinite(n) || n <= 0) return "";
    const unit = String(unite || "").trim().toUpperCase();
    if (["A", "M", "J"].includes(unit)) return `${n}${unit}`;
    return n % 12 === 0 ? `${n / 12}A` : `${n}M`;
}
export function dureeParts(code) {
    const found = /^(\d+)([AMJ])$/.exec(String(code || ""));
    return found ? { duree: Number(found[1]), unite: found[2] } : { duree: null, unite: null };
}
export function dureeLabel(code) {
    const { duree, unite } = dureeParts(code);
    if (!duree) return "";
    if (unite === "A") return duree > 1 ? `${duree} années` : "1 année";
    if (unite === "J") return duree > 1 ? `${duree} jours` : "1 jour";
    return `${duree} mois`;
}
function addDays(iso, days) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// effet + months, keeping the day when the target month is shorter (31 Aug + 6 months -> 28/29 Feb).
function addMonths(iso, months) {
    const [y, m, d] = iso.split("-").map(Number);
    const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

// The policy table stores the due date as "dd/mm" (day and month only), which is what the form shows.
const dateToEcheance = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");
const echeanceText = (echeance) => (/^\d{4}-\d{2}-\d{2}/.test(echeance || "") ? dateToEcheance(echeance) : echeance || "");
// Typing "2810" gives "28/10".
const maskEcheance = (text) => {
    const digits = text.replace(/\D/g, "").slice(0, 4);
    return digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits;
};
const termDates = (effet, code, noExpiration = false) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effet || "")) return {};
    const { duree, unite } = dureeParts(code);
    if (unite === "J") {
        const end = addDays(effet, duree);
        return { expiration: noExpiration ? "" : end, echeance: dateToEcheance(end) };
    }
    const months = duree ? (unite === "A" ? duree * 12 : duree) : 12;
    return { expiration: noExpiration ? "" : addMonths(effet, months), echeance: dateToEcheance(addMonths(effet, Math.min(months, 12))) };
};

const MONEY_FIELDS = [
    "prime_net", "commission", "prime_total", "neuf", "venale",
    "taxe", "timbre", "cout_attestation", "frais_quit", "transport",
    "montant_quittance", "solde_quittance"
];

const DATE_FIELDS = [
    "date_creation", "effet", "expiration",
    "date_mvt", "date_saisie", "date_emission"
];

// A policy in force, as in "Liste des polices" (same rule as the API): état AN (affaire nouvelle) or RV (remise en
// vigueur), not expired.
export const isInForce = (item) => ["AN", "RV"].includes(String(item?.etat || "").trim().toUpperCase())
    && (!item.expiration || String(item.expiration).slice(0, 10) >= new Date().toLocaleDateString("sv-SE"));

const toTimestamp = (value) =>
    !value ? null : value.length === 10 ? `${value}T00:00:00` : value;

const asDate = (value) =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value ?? "";
const asText = (value) => (value == null ? "" : String(value));
const asFlag = (value) => value === "O" || value === true;
const asTime = (value) => {
    const match = typeof value === "string" ? value.match(/(\d{2}):(\d{2})/) : null;
    return match ? `${match[1]}:${match[2]}` : "00:00";
};

// Same columns as the legacy receipts grid. Effet = receipt start (emission) date; Reg = settled (has a settlement date).
const RECEIPT_COLUMNS = [
    ["num_quittance", "N° quittance"], ["date_saisie", "Date Saisie", "date"], ["date_emission", "Effet", "date"],
    ["tc", "TC"], ["prime_net", "P. Net", "money"], ["reg", "Reg"], ["date_reglement", "Date Reg", "date"],
    ["commission", "MM. Comp", "money"], ["date_m", "Date Mvt", "date"], ["montant_quittance", "Mont. Quit.", "money"],
    ["solde_quittance", "Solde", "money"]
];

// « Visualisation des polices »: every police of the client typed (code or nom client), the latest first.
const POLICE_COLUMNS = [
    ["num_police", "N° Police"], ["nom_compagnie", "Compagnie"], ["nom_branche", "Branche"], ["risque", "Risque"],
    ["num_imat", "Immatriculation"], ["effet", "Effet", "date"], ["expiration", "Expiration", "date"], ["etat", "État"],
    ["prime_total", "Prime totale", "money"]
];

// Receipt rows come with mixed-case column names depending on the endpoint: use lower case and derive "Reg".
const normalizeReceipt = (row) => {
    const lower = Object.fromEntries(Object.entries(row || {}).map(([key, value]) => [key.toLowerCase(), value]));
    return { ...lower, reg: lower.date_reglement ? "O" : "N" };
};

function formatCell(value, kind) {
    if (value == null || value === "") return "—";
    if (kind === "date") return String(value).slice(0, 10).split("-").reverse().join("/");
    if (kind === "money") return Number(value).toLocaleString("fr-TN", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    return String(value);
}

// Backend policy + receipt record -> form values.
function fromDetail({ police: p = {}, quittance: q = {} }) {
    q = q || {};
    return {
        num_police: asText(p.num_police).trim(),
        code_compagnie: asText(p.code_compagnie),
        code_client: asText(p.code_client).trim(),
        code_branche: asText(p.code_branche).trim(),
        date_creation: asDate(p.date_creation),
        renouvelable: asFlag(p.renouv_an),
        terme: p.terme == null ? null : Boolean(p.terme), // not recorded yet: neither oui nor non
        duree: dureeCode(p.duree, p.unite),
        effet: asDate(p.effet),
        heure_effet: asTime(p.heure_effet),
        echeance: asDate(p.echeance),
        expiration: asDate(p.expiration),
        etat: asText(p.etat),
        date_mvt: asDate(p.date_mvt),
        risque: asText(p.risque),
        hors_taxe: asFlag(p.horstaxe ?? p.hors_taxe),
        tous_risque: asFlag(p.tousrisque ?? p.tous_risque),
        participation: asFlag(p.participation),
        num_imat: asText(p.num_imat),
        franchise: asText(p.franchise ?? 0),
        neuf: asText(p.neuf),
        venale: asText(p.venale),
        observation: asText(p.obser ?? q.observation)
    };
}

// A registration plate compared as the backend does: spaces left out, upper case (9464 tu 207 = 9464TU207).
const plateKey = (value) => String(value || "").replace(/\s/g, "").toUpperCase();

// embedded: used as steps 3 and 4 of the "new client" flow. "Suivant" on the receipt calls onReceiptReady without storing
// anything; the last step stores everything through saveRef. beforeSave runs first (it creates the client). saveRef.current()
// resolves to the stored result, with `fleet` when a fleet window opened, or to null with the error shown on the receipt.

// today as yyyy-mm-dd, in the local time
const todayIso = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`; };

const AUTO_BRANCH = /AUTO|MOTO|VEHICULE|DEUX ROUES/i;

// onSaveHere(result, withQuittance): embedded only, « Enregistrer » of a step stores the client and the police (with its
// quittance on the quittance step) without going on to the next step.
export default function PolicyForm({ clientCode = "", prefill = null, onStepChange, onClose, initialClient = "", embedded = false, beforeSave, onReceiptReady, saveRef, fleetRetryRef, finalLabel = "Soumettre", clientName = "", onSaveHere }) {
    const { accessToken } = useAuth();
    // Opened from a client file: a new policy (then its receipt) is entered for that client.
    const isCreate = Boolean(clientCode);
    const [step, setStep] = useState(1);
    const [saving, setSaving] = useState(false);
    const [saved, setSaved] = useState(false);
    const [fleetNumInt, setFleetNumInt] = useState(""); // fleet contract saved
    const [fleetOpen, setFleetOpen] = useState(false); // its "Véhicules de la flotte" window
    const [fleetPicking, setFleetPicking] = useState(false); // « Consulter police flotte » with no police flotte shown: the list
    const [fleetFromList, setFleetFromList] = useState(false);
    const [pickerClient, setPickerClient] = useState(null); // the code client typed in that list, kept when coming back to it // the vehicles opened from that list: Retour / Fermer goes back to it
    const [fleetDrafts, setFleetDrafts] = useState([]); // polices fictives entered with the police flotte, stored just after it
    const storedNumInt = useRef(""); // the police flotte once stored
    const [fleetEditor, setFleetEditor] = useState(null); // their window: { index } (-1: a new one)
    const [triedSteps, setTriedSteps] = useState({}); // a step whose "Suivant" was clicked shows its input errors
    const [cvOpen, setCvOpen] = useState(false); // the "Carte verte" popup
    const [quittanceFor, setQuittanceFor] = useState(null); // the quittance window of the police just created (opened when asked)
    const [createdPolice, setCreatedPolice] = useState(null); // the police just created alone, still without quittance
    // "Police flotte" ticked on a new police: its number is the next one of the flotte prefix (flotteAuto, until retyped).
    const [flottePrefix, setFlottePrefix] = useState("555");
    const [flotteAuto, setFlotteAuto] = useState(false);
    const formRef = useRef(null);

    useEffect(() => {
        if (onStepChange) onStepChange(step);
    }, [step, onStepChange]);
    const loadedRef = useRef({ num: "", client: "" });
    const [quittances, setQuittances] = useState([]);
    const [nomClient, setNomClient] = useState("");
    const [nameQuery, setNameQuery] = useState(null); // text typed in "Nom client", null while it shows the client of the code
    const [allClients, setAllClients] = useState(null); // loaded the first time a name is typed
    const [values, setValues] = useState(
        () => (clientCode ? { ...freshValues(), ...(prefill || {}), code_client: clientCode } : initialClient ? { ...freshValues(), code_client: initialClient } : freshValues())
    );
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [compagnies, setCompagnies] = useState([]);
    const [compagniesError, setCompagniesError] = useState("");
    const [nomBranche, setNomBranche] = useState(""); // the branch name the database gives with a loaded police
    const [branchCandidates, setBranchCandidates] = useState(null); // companies / branches the N° police can belong to
    const [clientPolices, setClientPolices] = useState(null); // the client's polices, the latest first
    const [policeSearch, setPoliceSearch] = useState(""); // « Visualisation des polices »: only the N° police containing it
    const [policesVersion, setPolicesVersion] = useState(0); // the client's polices are read again once one is modified
    const [receiptsFor, setReceiptsFor] = useState(null); // the police clicked: its quittances are shown in a window
    const rowLookup = useRef(null); // "Gestion des polices": the request of the police clicked, dropped when the client changes
    const [editing, setEditing] = useState(null); // "Modifier": the values before the change (null: the police is only shown)
    const [newPolice, setNewPolice] = useState(false); // a client with polices: a new number is being typed instead
    const [showClientPolices, setShowClientPolices] = useState(false);
    const update = (key, value) => {
        setValues(prev => ({ ...prev, [key]: value }));
    };
    // A code branche has the company's Nbr_Chiffre_Code characters (GAT 3, BIAT 4, MAGHREBIA 2).
    const branchLength = Number(compagnies.find(item => String(item.code_compagnie) === String(values.code_compagnie))?.nbr_chiffre_code) || 3;
    const commissionOf = (primeNette) => (primeNette === "" || tauxComm == null ? "" : String(Math.round(Number(primeNette) * tauxComm * 1000) / 1000));
    // Prime totale, montant and solde follow their parts (quittanceTotals); commission = prime nette × taux de la branche.
    const quittanceEffet = values.q_effet || (values.effet ? `${values.effet}T${values.heure_effet || "00:00"}` : "");
    const updateLinked = (key, value) => setValues(prev => {
        let next = { ...prev, [key]: value };
        if (isCreate && TOTAL_PARTS.has(key)) next = { ...next, ...quittanceTotals(next) };
        if (key === "prime_net" && tauxComm != null) next.commission = commissionOf(value);
        return next;
    });


    useEffect(() => {
        const controller = new AbortController();

        const loadCompagnies = async () => {
            try {

                const response = await fetch(
                    `${API_URL}/api/polices/compagnies`,
                    {
                        credentials: "include",
                        signal: controller.signal
                    }
                );

                if (!response.ok) {
                    throw new Error(
                        `Erreur chargement compagnies (${response.status})`
                    );
                }

                const data = await response.json();

                if (!controller.signal.aborted) {
                    setCompagnies(data);
                }
            } catch (error) {
                if (error.name !== "AbortError") {
                    setCompagniesError(error.message);
                }
            }
        };

        loadCompagnies();

        return () => controller.abort();
    }, []);

    // N° police typed: the polices whose number contains it (of the compagnie chosen), proposed under the field.
    const [suggestions, setSuggestions] = useState({ open: false, items: [], active: -1 });
    const typingNumber = useRef(false);
    useEffect(() => {
        const typed = values.num_police.replace(/\s/g, "");
        if (!typingNumber.current || typed.length < 3 || typed === loadedRef.current.num) {
            setSuggestions(current => (current.open ? { open: false, items: [], active: -1 } : current));
            return undefined;
        }
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const query = { q: typed, ...(values.code_compagnie ? { code_compagnie: values.code_compagnie } : {}) };
                const response = await fetch(`${API_URL}/api/polices/suggestions?${new URLSearchParams(query)}`, { credentials: "include", signal: controller.signal });
                const data = await response.json().catch(() => ({}));
                if (controller.signal.aborted) return;
                const items = response.ok && Array.isArray(data.items) ? data.items.filter(item => item.num_police) : [];
                // the number typed is exactly the only one proposed: nothing to choose
                const only = items.length === 1 && items[0].num_police === typed;
                setSuggestions({ open: items.length > 0 && !only, items, active: -1 });
            } catch (err) {
                if (err.name !== "AbortError") setSuggestions({ open: false, items: [], active: -1 });
            }
        }, 300);
        return () => { controller.abort(); clearTimeout(timer); };
    }, [values.num_police, values.code_compagnie]);

    function pickSuggestion(item) {
        typingNumber.current = false;
        setSuggestions({ open: false, items: [], active: -1 });
        handleNumberChange(item.num_police);
    }

    function suggestionKeys(event) {
        if (!suggestions.open) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setSuggestions(current => ({ ...current, active: (current.active + step + current.items.length) % current.items.length }));
        } else if (event.key === "Enter" && suggestions.active >= 0) {
            event.preventDefault();
            pickSuggestion(suggestions.items[suggestions.active]);
        } else if (event.key === "Escape") {
            setSuggestions(current => ({ ...current, open: false }));
        }
    }

    // N° police -> the companies and branches it can belong to: read from the number (year + code branche + digits, or the
    // older code branche + year + digits) and checked against the branches of each company. Nothing is typed for it.
    useEffect(() => {
        const number = values.num_police;
        setBranchCandidates(null);
        if (number.length < 6) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const response = await fetch(`${API_URL}/api/polices/numero-branche?${new URLSearchParams({ num_police: number })}`, { credentials: "include", signal: controller.signal });
                const data = await response.json().catch(() => ({}));
                if (!controller.signal.aborted) setBranchCandidates(response.ok && Array.isArray(data.candidates) ? data.candidates : []);
            } catch (err) {
                if (err.name !== "AbortError") setBranchCandidates([]);
            }
        }, 350);
        return () => { controller.abort(); clearTimeout(timer); };
    }, [values.num_police]);

    const err = (name) => (triedSteps[step] && stepErrors[name] ? <small className="pf-field-error" role="alert">{stepErrors[name]}</small> : null);

    // Shows the messages of the step and goes to its first wrong field.
    function showStepErrors() {
        setTriedSteps(prev => ({ ...prev, [step]: true }));
        requestAnimationFrame(() => formRef.current?.querySelector(".pf-field-error")?.parentElement?.querySelector("input, select, textarea")?.focus());
    }

    const field = (
        label, name, type = "text", options = null
    ) => (
        <label className="pf-field" key={name}>
            <span>{label}{isCreate && REQUIRED_POLICY_FIELDS.has(name) ? " *" : ""}</span>
            {options ? (
                <select
                    value={values[name]}
                    disabled={locked}
                    onChange={e => update(name, e.target.value)}
                >
                    <option value="">Sélectionner</option>
                    {options.map(o => (
                        <option key={o.value} value={o.value}>
                            {o.label}
                        </option>
                    ))}
                </select>
            ) : (
                <input
                    type={type}
                    step={type === "number" ? "any" : undefined}
                    value={values[name]}
                    readOnly={(name === "code_client" && Boolean(clientCode)) || (isCreate && name in COMPUTED_HINTS) || locked}
                    title={isCreate ? COMPUTED_HINTS[name] : undefined}
                    onChange={e => updateLinked(name, e.target.value)}
                />
            )}
            {err(name)}
        </label>
    );

    const check = (label, name, frozen = false) => (
        <label className="pf-check">
            <input
                type="checkbox"
                checked={values[name]}
                disabled={locked || frozen}
                onChange={e => update(name, e.target.checked)}
            />
            {label}
        </label>
    );

    // N° police: the year, the code branche, then any number of digits (15 characters in all). The company and the branch
    // are read from it (see branchCandidates).
    const handleNumberChange = (value) => {
        const clean = value.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15);
        setFlotteAuto(false); // a number typed or chosen is no longer the automatic flotte number
        setValues(prev => ({ ...prev, num_police: clean }));
    };

    const loadedExisting = loadedRef.current.num !== "" && loadedRef.current.num === values.num_police;
    // "Gestion des polices": the police is shown locked; "Modifier" (administrator) opens its fields, "Enregistrer" stores them.
    const locked = !isCreate && !editing;
    const fixed = !isCreate; // parts stored elsewhere (garanties véhicule, revalorisation, flotte): not changed here
    // every user of « Gestion des polices » may modify a police (not only the administrator)
    const canModify = !isCreate && loadedExisting && Boolean(loadedRef.current.numInt);
    const numberOrNull = (value) => (value === "" || value == null ? null : Number(value));
    // The guarantees ticked under Tous risques / Dommages cumulés with their amounts; null: neither cover.
    const dommagesOf = (form) => (form.tous_risque || form.dommages_cumules
        ? Object.fromEntries(DC_GUARANTEES.filter(([key]) => form[`dc_${key}`]).map(([key]) => [key, numberOrNull(form[`dc_${key}_montant`])]))
        : null);
    const policeChanges = (form) => ({
        ...(isAuto ? { dommages_cumules: dommagesOf(form) } : {}),
        date_creation: toTimestamp(form.date_creation),
        num_imat: form.num_imat || null,
        renouvelable: Boolean(form.renouvelable),
        terme: form.terme == null ? null : Boolean(form.terme),
        ...dureeParts(form.duree),
        echeance: form.echeance || null,
        effet: toTimestamp(form.effet),
        expiration: toTimestamp(form.expiration),
        hors_taxe: Boolean(form.hors_taxe),
        participation: Boolean(form.participation),
        heure_effet: form.effet ? `${form.effet}T${form.heure_effet || "00:00"}:00` : null,
        etat: form.etat ? form.etat.trim().toUpperCase() : null,
        date_mvt: toTimestamp(form.date_mvt),
        risque: form.risque || null,
        obser: form.observation || null,
        tous_risque: Boolean(form.tous_risque),
        franchise: form.franchise === "" ? null : Math.round(Number(form.franchise)) || 0,
        neuf: numberOrNull(form.neuf),
        venale: numberOrNull(form.venale)
    });
    const startEditing = () => { setMessage(""); setError(""); setEditing(values); };
    // While modifying, a click on another police of the list opens it in « Modifier » at once (its own values in the form);
    // changes not saved on the police shown are only dropped once confirmed.
    const editNext = useRef(false);
    const unsaved = () => Boolean(editing) && JSON.stringify(policeChanges(editing)) !== JSON.stringify(policeChanges(values));
    const cancelEditing = () => { setValues(editing); setEditing(null); setError(""); };
    async function saveChanges() {
        const before = policeChanges(editing);
        const after = policeChanges(values);
        const changed = Object.fromEntries(Object.entries(after).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before[key])));
        // « Police flotte »: not a field of the police update, saved apart (refused while vehicles are still in the fleet)
        const flotteChanged = Boolean(values.flotte) !== Boolean(editing.flotte);
        if (!Object.keys(changed).length && !flotteChanged) { setEditing(null); setMessage("Aucune modification."); return; }
        if (changed.etat !== undefined && changed.etat !== null && changed.etat.length !== 2) { setError("L’état est un code de 2 lettres (AN, RE, SS, RV)."); return; }
        setSaving(true);
        setError("");
        try {
            if (Object.keys(changed).length) {
                const response = await fetch(`${API_URL}/api/polices/${encodeURIComponent(loadedRef.current.numInt)}`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
                    credentials: "include",
                    body: JSON.stringify(changed)
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(typeof result.detail === "string" ? result.detail : "Impossible d’enregistrer les modifications.");
            }
            if (flotteChanged) await setFleet(accessToken, loadedRef.current.numInt, Boolean(values.flotte));
            setEditing(null);
            await lookup({ num_int: loadedRef.current.numInt }, new AbortController().signal);
            setPolicesVersion(version => version + 1);
            setMessage(`Police ${values.num_police} modifiée.`);
        } catch (err) {
            setError(err.message);
        } finally {
            setSaving(false);
        }
    }

    // The branch of the chosen company written in the number. A new number is the year then the code branche; a police
    // already stored keeps its own code when it has one (older numbers start with the code branche).
    const offeredCompany = (code) => {
        const company = compagnies.find(item => String(item.code_compagnie) === String(code));
        return Boolean(company) && isOfferedCompany(company) && !HIDDEN_COMPANIES.has(Number(company.code_compagnie));
    };
    const storedBranch = loadedExisting ? String(values.code_branche || "").trim() : "";
    const companyCandidates = (branchCandidates || []).filter(item => String(item.code_compagnie) === String(values.code_compagnie));
    const branch = companyCandidates.find(item => storedBranch && item.code_branche === storedBranch)
        || companyCandidates.find(item => item.forme === "annee")
        || (loadedExisting ? companyCandidates[0] : null)
        || (flotteAuto || values.flotte ? companyCandidates.find(item => item.code_branche === flottePrefix) || null : null)
        || null;
    const tauxComm = branch?.taux_comm == null ? null : Number(branch.taux_comm); // commission rate (0.1 = 10 %)
    const nomBrancheShown = branch?.nom_branche || (loadedExisting ? nomBranche : "");
    // The branch's rate known after the prime nette was typed: the commission still empty is computed.
    useEffect(() => {
        if (tauxComm == null) return;
        setValues(prev => (prev.prime_net !== "" && prev.commission === "" ? { ...prev, commission: String(Math.round(Number(prev.prime_net) * tauxComm * 1000) / 1000) } : prev));
    }, [tauxComm]);
    // An automobile police (its branch named AUTO…, MOTO…, VEHICULE…, DEUX ROUES, as the état des impayés reads it; a
    // stored police without branch name but with an immatriculation too): only it has an immatriculation, Tous risques /
    // Dommages cumulés, the garanties véhicule and a carte verte. A police flotte has no vehicle of its own.
    const isAuto = !values.flotte && (AUTO_BRANCH.test(nomBrancheShown) || (loadedExisting && !nomBrancheShown && Boolean(String(values.num_imat || "").trim())));

    // "Police flotte" ticked on a new police: the N° police is the next one of the chosen prefix (prefix + year + counter),
    // as the legacy software numbers them; unticked, an automatic number is taken away.
    useEffect(() => {
        if (!isCreate) return undefined;
        if (!values.flotte) {
            if (flotteAuto) { setFlotteAuto(false); setValues(prev => ({ ...prev, num_police: "" })); }
            return undefined;
        }
        if (loadedExisting && !flotteAuto) return undefined; // an existing police of the client is shown: left as it is
        // a N° typed before ticking « Police flotte » is kept as it is (a police flotte takes any N°)
        if (!flotteAuto && String(values.num_police || "").trim()) return undefined;
        const controller = new AbortController();
        fetch(`${API_URL}/api/polices/numero-flotte?${new URLSearchParams({ prefixe: flottePrefix })}`, { credentials: "include", signal: controller.signal })
            .then(response => response.json().then(body => (response.ok ? body : null)))
            .then(body => {
                if (!body?.num_police || controller.signal.aborted) return;
                setNewPolice(true);
                setValues(prev => ({ ...prev, num_police: body.num_police }));
                setFlotteAuto(true);
            })
            .catch(() => {});
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [values.flotte, flottePrefix, isCreate]);

    // No company chosen yet: the number names only one of the offered companies -> that company.
    useEffect(() => {
        if (values.code_compagnie || !branchCandidates?.length) return;
        const companies = [...new Set(branchCandidates
            .filter(item => offeredCompany(item.code_compagnie) && (item.forme === "annee" || loadedExisting))
            .map(item => String(item.code_compagnie)))];
        if (companies.length === 1) update("code_compagnie", companies[0]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [branchCandidates, compagnies]);

    // The client's polices: one goes straight into N° police (which loads it), several are offered in a list.
    useEffect(() => {
        const code = values.code_client.trim();
        setClientPolices(null);
        setNewPolice(false);
        if (!code) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const response = await fetch(`${API_URL}/api/polices/client/${encodeURIComponent(code)}`, { credentials: "include", signal: controller.signal });
                const rows = await response.json().catch(() => []);
                if (controller.signal.aborted) return;
                const list = response.ok && Array.isArray(rows)
                    ? rows.map(row => ({ ...row, num_police: String(row.num_police || "").trim() })).filter(row => row.num_police)
                    : [];
                setClientPolices(list);
                // "Nouvelle police": a new police is entered (its number typed); the client's polices stay reachable
                // through « Polices du client », they are not loaded in the form.
                if (isCreate) {
                    if (list.length) setNewPolice(true);
                    return;
                }
                // "Gestion des polices": the polices are listed; the one clicked is then shown with its quittances.
            } catch (err) {
                if (err.name !== "AbortError") setClientPolices([]);
            }
        }, 300);
        return () => { controller.abort(); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [values.code_client, policesVersion]);

    // A client with polices, in the "Saisir police" step: leave them for a new number, or come back to them.
    const startNewPolice = () => {
        setNewPolice(true);
        loadedRef.current = { num: "", client: "" };
        setValues({ ...freshValues(), ...(prefill || {}), code_client: clientCode, num_police: "" });
        setQuittances([]);
        setNomBranche("");
        setMessage("");
        setError("");
    };
    const backToClientPolices = () => {
        setNewPolice(false);
        if (clientPolices?.length) handleNumberChange(clientPolices[0].num_police);
    };
    // "Gestion des polices": a client typed shows the list of its polices, without N° police until one is clicked (or its
    // number was typed): that police is then shown in the form; the « Quittances » button of its row also opens its
    // quittances in a window over the list.
    // the polices listed: only those en vigueur (AN / RV, not expired), whose N° police contains what is typed (spaces ignored)
    const policeKey = (value) => String(value || "").replace(/\s/g, "").toUpperCase();
    const inForcePolices = (clientPolices || []).filter(isInForce);
    const shownPolices = inForcePolices.filter(item => policeKey(item.num_police).includes(policeKey(policeSearch)));
    const choosingPolice = !isCreate && Boolean(values.code_client.trim()) && !loadedExisting;
    const showPolice = (item) => {
        const same = loadedExisting && String(item.num_int || "").trim() === loadedRef.current.numInt;
        if (editing && !same) {
            if (unsaved() && !window.confirm(`Les modifications de la police ${values.num_police} ne sont pas enregistrées. Les abandonner et modifier la police ${String(item.num_police || "").trim()} ?`)) return false;
            editNext.current = true; // the police loaded opens in « Modifier »
        }
        if (same) return true; // already shown
        rowLookup.current?.abort();
        rowLookup.current = new AbortController();
        lookup({ num_int: String(item.num_int || "").trim() }, rowLookup.current.signal);
        return true;
    };
    // Another client: nothing of the police shown before is kept.
    const showPolicesOf = (code) => {
        rowLookup.current?.abort();
        loadedRef.current = { num: "", client: "", numInt: "" };
        setValues({ ...freshValues(), code_client: code });
        setPoliceSearch("");
        setQuittances([]);
        setNomBranche("");
        setLoading(false);
        setMessage("");
        setError("");
    };
    const policeLabel = (item) => [
        item.num_police,
        item.nom_compagnie,
        item.nom_branche || item.risque,
        item.etat && `état ${String(item.etat).trim()}`,
        item.effet && `effet ${String(item.effet).slice(0, 10).split("-").reverse().join("/")}`
    ].filter(Boolean).join(" · ");

    // The input errors of the step (shown once its "Suivant" was clicked); the code branche is the one read from the number.
    const stepErrors = !isCreate ? {} : step === 1
        ? policeErrors({ ...values, flotte_auto: flotteAuto || Boolean(values.flotte), code_branche: branch?.code_branche || "", echeance: echeanceText(values.echeance) }, DC_GUARANTEES.map(([key]) => key), branchLength)
        : quittanceErrors(values);
    const errorCount = triedSteps[step] ? Object.keys(stepErrors).length : 0;

    // Renouvelable: no expiration on a new police; Ferme: the expiration from the effet and the durée.
    function setRenouvelable(checked) {
        setValues(prev => ({ ...prev, renouvelable: checked, ...(isCreate ? { expiration: checked ? "" : (termDates(prev.effet, prev.duree).expiration || prev.expiration) } : {}) }));
    }

    function goToReceipt() {
        setError("");
        if (Object.keys(stepErrors).length) { showStepErrors(); return; }
        // "Nouvelle police" of Gestion des polices: « Créer la police » stores the police alone (its quittance is entered
        // in Gestion des quittances); the new-client flow (embedded) keeps its quittance step.
        if (!embedded && !values.flotte) { save(); return; }
        // A flotte has no quittance of its own: each police fictive has its own, paid by its client.
        if (values.flotte) {
            if (!fleetDrafts.length) { setError("Ajoutez au moins une police fictive à cette police flotte."); return; }
            if (onReceiptReady) onReceiptReady();
            else save();
            return;
        }
        setStep(2);
    }

    // « Enregistrer » of the new-client flow: the police alone (step 1) or with its quittance (step 2), then the flow ends.
    async function saveHere(withQuittance) {
        setError("");
        if (Object.keys(stepErrors).length) { showStepErrors(); return; }
        const result = await save(undefined, !withQuittance);
        if (result && onSaveHere) onSaveHere(result, withQuittance);
    }

    async function save(e, forcePoliceOnly = false) {
        e?.preventDefault();
        const policeOnly = !values.flotte && step === 1 && (forcePoliceOnly || !embedded);
        if (!isCreate || (step !== 2 && !values.flotte && !policeOnly) || saved) return null;
        setError("");
        setMessage("");

        const police = {};
        const quittance = {};

        for (const [key, value] of Object.entries(values)) {
            if (key === "heure_effet" || key === "signee" || key === "date_rappel" || key === "carte_verte" || key.startsWith("g_") || key.startsWith("cv_") || key.startsWith("dc_")) continue;
            if (["revalorisation", "date_revalorisation", "date_envoi", "dommages_cumules", "with_periode", "q_effet"].includes(key)) continue;

            let converted = value === "" ? null : value;
            if (DATE_FIELDS.includes(key)) converted = toTimestamp(value);
            if (MONEY_FIELDS.includes(key) && value !== "") converted = Number(value);
            if (key === "code_compagnie" && value !== "") converted = Number(value);
            if (key === "duree") { const parts = dureeParts(value); police.unite = parts.unite; converted = parts.duree; }
            if (key === "franchise") converted = (values.tous_risque || values.dommages_cumules) && value !== "" ? Math.round(Number(value)) || 0 : null;

            if (POLICE_FIELDS.includes(key)) police[key] = converted;
            else quittance[key] = converted;
        }
        // the observation typed on the police's page is the police's own (TPolice.obser), with or without quittance
        if (!police.obser && values.observation) police.obser = values.observation;

        const amount = (value) => (value === "" ? null : Number(value));
        const garanties = {
            vol: amount(values.g_vol),
            incendie: amount(values.g_incendie),
            bdg: amount(values.g_bdg),
            personnes_transportees: amount(values.g_personnes),
            ind_conducteur: amount(values.g_ind_cond),
            remarquage: values.g_remarquage ? 1 : 0
        };
        const carte_verte = values.carte_verte ? {
            du: values.cv_du || null, au: values.cv_au || null,
            periode_consommee: values.cv_periode || null, solde_echeance: values.cv_solde || null, observations: values.cv_observations || null,
        } : null;
        // Ticked guarantees with their amounts (shown under Tous risques and Dommages cumulés).
        const dommages_cumules = dommagesOf(values);
        const revalorisation = values.revalorisation
            ? { date_revalorisation: values.date_revalorisation || null, date_envoi: values.date_envoi || null }
            : null;
        // a police flotte keeps its prefix as code branche (as the legacy ones), whatever its typed number
        police.code_branche = branch?.code_branche || (values.flotte ? flottePrefix : null);
        if (values.effet) police.heure_effet = `${values.effet}T${values.heure_effet}:00`;
        quittance.observation = values.observation || "";
        if (!values.with_periode) quittance.periode = null;
        quittance.num_quittance = values.num_quittance.trim() || null;
        quittance.echeance = quittanceEffet ? `${quittanceEffet.slice(0, 16)}:00` : null;
        quittance.date_emission = quittance.date_saisie; // the form has one date besides the effet

        setSaving(true);
        try {
            if (beforeSave) await beforeSave();
            const response = await fetch(`${API_URL}/api/polices`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                body: JSON.stringify({ police, quittance: values.flotte || policeOnly ? null : quittance, garanties: isAuto ? garanties : null, carte_verte: isAuto ? carte_verte : null, dommages_cumules: isAuto ? dommages_cumules : null, revalorisation })
            });
            const result = await response.json().catch(() => ({}));
            if (!response.ok) {
                throw new Error(
                    typeof result.detail === "string" ? result.detail : JSON.stringify(result.detail || result)
                );
            }
            setSaved(true);
            setMessage(result.num_quittance ? `Police ${result.num_police} enregistrée. Quittance : ${result.num_quittance}` : values.flotte ? `Police flotte ${result.num_police} enregistrée.` : `Police ${result.num_police} créée.`);
            // Signée or not (with its date de rappel): kept apart; a failure never undoes the police, it is said.
            if (result.num_int) {
                try {
                    await setPoliceSignature(accessToken, String(result.num_int), { signee: values.signee !== "N", date_rappel: values.date_rappel || null });
                } catch (signError) {
                    setError(`Police enregistrée, mais sa signature n’a pas été enregistrée : ${signError.message}`);
                }
            }
            // « Créer la police »: straight to the quittance window of that police; closed without a quittance, the police
            // stays created and « Saisir sa quittance » opens the window again
            if (policeOnly && !embedded && result.num_int) {
                const created = { client: { code: values.code_client.trim(), nom: clientName || nomClient }, police: { num_int: String(result.num_int), effet: values.effet, terme: values.terme } };
                setQuittanceFor(created);
                setCreatedPolice(created);
            }
            // The polices fictives follow their police. A refused one never undoes it: it stays in the list, to try again.
            if (!values.flotte || !result.num_int) return result;
            setFleetNumInt(String(result.num_int));
            storedNumInt.current = String(result.num_int);
            const { refused, pieces, stored } = await storeFleet(String(result.num_int), fleetDrafts);
            return { ...result, fleetRefused: refused, fleetPieces: pieces, fleetCount: stored };
        } catch (err) {
            setError(
                err instanceof TypeError
                    ? "Le serveur n'a pas répondu. Vérifiez la connexion puis réessayez."
                    : err.message
            );
            return null;
        } finally {
            setSaving(false);
        }
    }
    if (saveRef) saveRef.current = save;

    if (fleetRetryRef) fleetRetryRef.current = () => storeFleet(storedNumInt.current, fleetDrafts);

    // One after the other: a new client takes the next code. Those refused stay in the list, ready to try again.
    async function storeFleet(numInt, drafts) {
        const refused = [];
        const remaining = [];
        const pieces = []; // the règlement entered after the save (step 5 of the police fictive): on each vehicle's own client
        for (const draft of drafts) {
            try {
                // each police fictive's quittance is charged to its own client (a new client gets its code here)
                const code = await storeDraft(accessToken, numInt, draft);
                if (draft.form.withPiece) pieces.push({ num_imat: draft.num_imat, code_client: code, nom_client: draft.nom_client });
            } catch (fleetError) {
                refused.push({ num_imat: draft.num_imat, message: fleetError.message });
                remaining.push(fleetError.draft || draft);
            }
        }
        setFleetDrafts(remaining);
        if (refused.length) setMessage(current => `${current} · Polices fictives refusées : ${refused.map(item => `${item.num_imat} (${item.message})`).join(", ")}`);
        return { refused, pieces, stored: drafts.length - refused.length };
    }

    async function retryFleet() {
        setSaving(true);
        await storeFleet(storedNumInt.current, fleetDrafts);
        setSaving(false);
    }

    function storeFleetDraft(draft) {
        const { index } = fleetEditor;
        setFleetDrafts(current => (index < 0 ? [...current, draft] : current.map((item, position) => (position === index ? draft : item))));
        setFleetEditor(null);
    }

    function submitForm(e) {
        e.preventDefault();
        if (!isCreate || step !== 2 || saved) return;
        setError("");
        if (Object.keys(stepErrors).length) { showStepErrors(); return; }
        if (onReceiptReady) onReceiptReady();
        else save();
    }

    // Fallback built on /client/{code} or /search and the client's receipts (needs a signed-in token).
    const legacyLookup = async (params, signal) => {
        const url = params.code_client
            ? `${API_URL}/api/polices/client/${encodeURIComponent(params.code_client)}`
            : `${API_URL}/api/polices/search?numero=${encodeURIComponent(params.num_police)}`;
        const response = await fetch(url, { credentials: 'include', signal });
        const rows = await response.json().catch(() => []);
        if (!response.ok || !Array.isArray(rows)) {
            throw new Error(typeof rows.detail === 'string' ? rows.detail : 'Recherche impossible');
        }
        if (rows.length === 0) throw new Error('Aucune police trouvée');

        const police = rows[0];
        let receipts = [];
        if (accessToken && police.code_client) {
            try {
                const receiptsResponse = await fetch(
                    `${API_URL}/api/clients/${encodeURIComponent(String(police.code_client).trim())}/receipts?limit=1000`,
                    { headers: { Authorization: `Bearer ${accessToken}` }, signal }
                );
                const body = await receiptsResponse.json().catch(() => ({}));
                const items = receiptsResponse.ok && Array.isArray(body.items) ? body.items : [];
                receipts = items.filter(item => String(item.num_int).trim() === String(police.num_int).trim());
            } catch (err) {
                if (err.name === 'AbortError') throw err;
            }
        }
        return {
            police,
            quittance: receipts[0] || null,
            quittances: receipts,
            nom_branche: police.nom_branche,
            matches: rows.length
        };
    };

    // The police clicked while modifying, once loaded: « Modifier » on its own values (not loaded: modifying ends).
    useEffect(() => {
        if (!editNext.current || loading) return;
        editNext.current = false;
        setEditing(loadedExisting ? values : null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loading, values]);

    // Fetches a policy (with its receipts) by number or by client code and fills the form.
    const lookup = async (params, signal) => {
        setLoading(true);
        setError('');
        setMessage('');
        try {
            const response = await fetch(`${API_URL}/api/polices/detail?${new URLSearchParams(params)}`, {
                credentials: 'include',
                signal
            });
            let data = await response.json().catch(() => ({}));
            // Older backend without /detail: rebuild what we can from the existing endpoints.
            if (response.status === 405 || (response.status === 404 && data.detail === 'Not Found')) {
                data = await legacyLookup(params, signal);
            } else if (!response.ok) {
                throw new Error(typeof data.detail === 'string' ? data.detail : 'Recherche impossible');
            }
            const loaded = fromDetail(data);
            loadedRef.current = { num: loaded.num_police, client: loaded.code_client, numInt: String(data.police?.num_int || "").trim(), plate: plateKey(loaded.num_imat) };
            const g = data.garanties || {};
            const guarantees = {
                g_vol: asText(g.vol), g_incendie: asText(g.incendie), g_bdg: asText(g.bdg),
                g_personnes: asText(g.personnes_transportees), g_ind_cond: asText(g.ind_conducteur), g_remarquage: g.remarquage != null && Number(g.remarquage) !== 0
            };
            const dc = data.dommages_cumules || null;
            const reval = data.revalorisation || null;
            const extras = {
                // A Tous risques policy also stores its guarantees here: keep the two boxes exclusive.
                dommages_cumules: Boolean(dc) && !loaded.tous_risque,
                dc_recorded: Boolean(dc),
                ...Object.fromEntries(DC_GUARANTEES.flatMap(([key]) => [[`dc_${key}`, Boolean(dc && key in dc)], [`dc_${key}_montant`, asText(dc?.[key])]])),
                revalorisation: Boolean(reval),
                date_revalorisation: asDate(reval?.date_revalorisation),
                date_envoi: asDate(reval?.date_envoi),
                // "" : nothing recorded (a police older than this field)
                signee: data.signature ? (data.signature.signee ? "O" : "N") : "",
                date_rappel: asDate(data.signature?.date_rappel)
            };
            // Within a client's file the client never changes: an existing police is only shown, and refused.
            setValues(prev => ({ ...prev, ...loaded, ...guarantees, ...extras, ...(isCreate ? { code_client: clientCode } : {}) }));
            setNomBranche(data.nom_branche || '');
            if (data.nom_client) setNomClient(data.nom_client);
            setQuittances(Array.isArray(data.quittances) ? data.quittances.map(normalizeReceipt) : []);
            if (params.code_client && data.matches > 1) {
                setMessage(`${data.matches} polices pour ce client — la plus récente est affichée.`);
            }
            if (!isCreate && !isInForce({ etat: loaded.etat, expiration: loaded.expiration })) {
                setMessage("Cette police n’est pas en vigueur (expirée, suspendue ou résiliée).");
            }
        } catch (err) {
            if (err.name !== 'AbortError') {
                setQuittances([]);
                // A new police: its number is not found yet, which is expected.
                if (!(isCreate && (params.num_police || params.num_imat))) setError(err.message);
            }
        } finally {
            if (!signal.aborted) setLoading(false);
        }
    };

    // Client name for the typed client code.
    useEffect(() => {
        const code = values.code_client.trim();
        if (!code) { setNomClient(""); return undefined; }
        let active = true;
        const timer = setTimeout(async () => {
            try {
                const response = await fetch(`${API_URL}/api/clients/${encodeURIComponent(code)}`, {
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
        }, 350);
        return () => { active = false; clearTimeout(timer); };
    }, [values.code_client, accessToken]);

    // Policy number (year + code branche + at least one digit) -> that policy and its receipts, once typing pauses.
    useEffect(() => {
        const number = values.num_police;
        if (number.length < 4 + branchLength + 1 || number === loadedRef.current.num) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(() => lookup({ num_police: number }, controller.signal), 600);
        return () => { controller.abort(); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [values.num_police]);

    // Client code -> its polices (above): the latest police in force is shown, with its receipts.

    // Immatriculation typed (spaces and case ignored) -> the police of that vehicle (the one in force first), its client
    // and its receipts, once typing pauses. Not while a new police number of its own is being typed.
    useEffect(() => {
        const plate = plateKey(values.num_imat);
        if (plate.length < 6 || plate === loadedRef.current.plate) return undefined;
        if (editing) return undefined; // « Modifier »: the immatriculation of the police being changed, not a search
        if (values.num_police && values.num_police !== loadedRef.current.num) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(() => lookup({ num_imat: plate }, controller.signal), 600);
        return () => { controller.abort(); clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [values.num_imat]);


    // "Nom client": a typed name proposes the matching clients; picking one fills the code, which loads its policy.
    const typeName = (value) => {
        setNameQuery(value);
        if (allClients) return;
        setAllClients([]);
        listClients(accessToken)
            .then(rows => setAllClients(rows.map(normalizeClientRecord)))
            .catch(() => setAllClients(null));
    };
    const pickClient = (record) => {
        setNameQuery(null);
        showPolicesOf(String(record.clientCode));
    };
    const nameMatches = nameQuery?.trim() && allClients
        ? rankClients(allClients.filter(record => record.clientCode), nameQuery).slice(0, 12)
        : [];

    const numPoliceField = (
        <div className="pf-field pf-field-wide pf-num-police">
            <span>N° Police *{isCreate && <button type="button" className="pf-num-add" onClick={startNewPolice} title="Ajouter une nouvelle police (saisir son numéro)" aria-label="Nouvelle police">＋</button>}{isCreate && clientPolices?.length > 0 && <small className="pf-num-count"> · {clientPolices.length} police{clientPolices.length > 1 ? "s" : ""} pour ce client</small>}</span>
            {isCreate && clientPolices?.length > 1 && !newPolice ? (
                <select
                    aria-label="N° Police"
                    value={clientPolices.some(item => item.num_police === values.num_police) ? values.num_police : ""}
                    onChange={e => (e.target.value === NEW_POLICE ? startNewPolice() : handleNumberChange(e.target.value))}
                >
                    <option value="" disabled>Choisir une police du client…</option>
                    {clientPolices.map(item => <option key={item.num_int || item.num_police} value={item.num_police}>{policeLabel(item)}</option>)}
                    <option value={NEW_POLICE}>＋ Nouvelle police (saisir le numéro)</option>
                </select>
            ) : (
                <input
                    aria-label="N° Police"
                    readOnly={Boolean(editing) || (!isCreate && loadedExisting && Boolean(values.code_client.trim()))}
                    value={values.num_police}
                    maxLength={15}
                    onChange={e => { typingNumber.current = true; handleNumberChange(e.target.value); }}
                    onKeyDown={suggestionKeys}
                    onBlur={() => setTimeout(() => setSuggestions(current => ({ ...current, open: false })), 150)}
                    autoComplete="off"
                    placeholder="Saisir le N° police"
                />
            )}
            {suggestions.open && !editing && (
                <ul className="pf-num-suggestions" id="pf-num-suggestions" role="listbox" aria-label="Polices correspondantes">
                    {suggestions.items.map((item, index) => (
                        <li key={`${item.num_police}-${item.num_int}`} role="option" aria-selected={index === suggestions.active}
                            className={index === suggestions.active ? "is-active" : undefined}
                            onMouseDown={e => { e.preventDefault(); pickSuggestion(item); }}>
                            <b>{item.num_police}</b>
                            <span>{[item.code_client, item.nom_client].filter(Boolean).join(" ")}</span>
                            <small>{[item.nom_compagnie, item.num_imat, item.etat === "AN" || item.etat === "RV" ? "en vigueur" : item.etat].filter(Boolean).join(" · ")}</small>
                        </li>
                    ))}
                </ul>
            )}
            {isCreate && values.flotte && <label className="pf-flotte-prefix">
                <span>Préfixe flotte</span>
                <select value={flottePrefix} onChange={e => setFlottePrefix(e.target.value)}>
                    {FLOTTE_PREFIXES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <small>{flotteAuto ? "N° automatique : préfixe + année + compteur" : "Numéro saisi"}</small>
            </label>}
            {isCreate && clientPolices?.length > 0 && (newPolice
                ? <button type="button" className="pf-link-button pf-num-switch" onClick={backToClientPolices}>← Polices du client</button>
                : clientPolices.length === 1 && <button type="button" className="pf-link-button pf-num-switch" onClick={startNewPolice}>＋ Nouvelle police</button>)}
            {err("num_police")}
        </div>
    );

    const receiptsTable = (
        <table className="pf-receipts">
            <thead>
                <tr>
                    {RECEIPT_COLUMNS.map(([, label]) => <th key={label}>{label}</th>)}
                </tr>
            </thead>
            <tbody>
                {quittances.length === 0 ? (
                    <tr><td colSpan={RECEIPT_COLUMNS.length} className="pf-receipts-empty">Aucune quittance à afficher</td></tr>
                ) : quittances.map((row, index) => (
                    <tr key={`${row.num_quittance}-${index}`}>
                        {RECEIPT_COLUMNS.map(([key, , kind]) => (
                            <td key={key} className={kind === "money" ? "is-number" : undefined}>{formatCell(row[key], kind)}</td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );

    return (
         <>
        <form ref={formRef} noValidate className={`policy-legacy-form ${isCreate ? "is-create" : "is-view"}`} onSubmit={submitForm}>
            <div className="pf-toolbar">
                {/* the title only on the new police (its 2 steps); the consultation shows its buttons alone, on the right */}
                {isCreate && <strong>{step === 2 ? "GESTION DES QUITTANCES" : "GESTION DES POLICES"}</strong>}
                <div className="pf-toolbar-actions">
                    <button type="button" className="pf-view-client-button pf-tool-button" disabled={Boolean(editing)}
                        title="Toutes les polices de ce client" onClick={() => setShowClientPolices(true)}>
                        <span className="pf-tool-icon" aria-hidden="true">☰</span>Polices du client
                    </button>
                    {/* always shown: a police flotte saved and shown opens its polices fictives (vehicles, each with its own
                        client, charged to this client); otherwise the list of the polices flotte (of the client typed) */}
                    <button type="button" className="pf-view-client-button pf-tool-button" disabled={Boolean(editing)}
                        title="Les polices fictives (véhicules) d’une police flotte, chacune avec son client"
                        onClick={() => {
                            const shownFleet = values.flotte && (loadedExisting && loadedRef.current.numInt ? loadedRef.current.numInt : fleetNumInt);
                            if (shownFleet) { setFleetNumInt(shownFleet); setFleetFromList(false); setFleetOpen(true); } else setFleetPicking(true);
                        }}>
                        <span className="pf-tool-icon" aria-hidden="true">🚗</span>Consulter police flotte
                    </button>
                    {canModify && !editing && <button type="button" className="pf-view-client-button pf-modify-button pf-tool-button" title="Modifier cette police" onClick={startEditing}>
                        <span className="pf-tool-icon" aria-hidden="true">✎</span>Modifier
                    </button>}
                    {editing && <>
                        <button type="button" className="pf-view-client-button pf-tool-button pf-tool-cancel" onClick={cancelEditing} disabled={saving}>
                            <span className="pf-tool-icon" aria-hidden="true">✕</span>Annuler
                        </button>
                        <button type="button" className="pf-view-client-button pf-modify-button pf-tool-button" onClick={saveChanges} disabled={saving}>
                            <span className="pf-tool-icon" aria-hidden="true">✓</span>{saving ? "Enregistrement..." : "Enregistrer"}
                        </button>
                    </>}
                </div>
            </div>

            {!(isCreate && step === 2) && (
            <section className="pf-section pf-identification">
                <h3>Identification de la police</h3>
                <div className="pf-grid pf-grid-identification">
                    {/* « Gestion des polices »: the compagnie, the branche and the date de création only come with the police
                        chosen (they are its own); a new police asks for them at once */}
                    {(isCreate || loadedExisting) && <>
                    <label className="pf-field pf-field-wide">
                        <span>Compagnie *</span>

                        <select
                            name="code_compagnie"
                            value={values.code_compagnie}
                            onChange={(e) => update("code_compagnie", e.target.value)}
                        >
                            <option value="">Sélectionner une compagnie</option>

                            {compagnies
                                // a hidden company stays visible when the loaded policy belongs to it
                                .filter((compagnie) => (isOfferedCompany(compagnie) && !HIDDEN_COMPANIES.has(Number(compagnie.code_compagnie))) || String(compagnie.code_compagnie) === String(values.code_compagnie))
                                .map((compagnie) => (
                                <option
                                    key={compagnie.code_compagnie}
                                    value={compagnie.code_compagnie}
                                >
                                    {compagnie.nom_compagnie}
                                </option>
                            ))}
                        </select>
                        {err("code_compagnie")}
                        {compagniesError && (
                            <small className="pf-error">{compagniesError}</small>
                        )}
                    </label>

                    {isCreate && numPoliceField}

                    <label className="pf-field pf-field-branche-nom">
                        <span>Nom branche</span>
                        <input
                            type="text"
                            value={nomBrancheShown || (values.num_police.length >= 6 && branchCandidates === null ? "Recherche..." : "")}
                            placeholder="Déduit du N° police"
                            readOnly
                        />
                    </label>

                    <label className="pf-field pf-field-narrow">
                        <span>Date création{isCreate ? " *" : ""}</span>
                        <input
                            type="date"
                            readOnly={locked}
                            value={values.date_creation}
                            onChange={e => update("date_creation", e.target.value)}
                        />
                        {err("date_creation")}
                    </label>
                    </>}

                    {!isCreate && (
                    <label className="pf-field pf-field-narrow">
                        <span>Code client</span>
                        <input
                            value={values.code_client}
                            readOnly={Boolean(clientCode) || Boolean(editing)}
                            onChange={e => { setNameQuery(null); showPolicesOf(e.target.value); }}
                        />
                    </label>
                    )}

                    {!isCreate && (
                    <div className="pf-field pf-field-wide pf-client-name">
                        <span>Nom client</span>
                        <input
                            value={nameQuery ?? nomClient}
                            readOnly={Boolean(clientCode) || Boolean(editing)}
                            onChange={e => typeName(e.target.value)}
                            onBlur={() => setTimeout(() => setNameQuery(null), 150)}
                            placeholder="Saisir un nom ou un prénom"
                            autoComplete="off"
                        />
                        {nameQuery?.trim() && (
                            <ul className="pf-suggest" role="listbox">
                                {!allClients?.length ? <li><small>Chargement…</small></li>
                                    : nameMatches.length === 0 ? <li><small>Aucun client trouvé.</small></li>
                                    : nameMatches.map(record => (
                                        <li key={record.clientCode}>
                                            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pickClient(record)}>
                                                <span>{[record.lastName, record.firstName].filter(Boolean).join(" ") || record.relatedName || "Client sans nom"}</span>
                                                <small>Code {record.clientCode}</small>
                                            </button>
                                        </li>
                                    ))}
                            </ul>
                        )}
                    </div>
                    )}

                    {/* a client's polices are listed below: the N° police only comes with the police chosen */}
                    {!isCreate && !choosingPolice && numPoliceField}
                    {/* Gestion des polices: the immatriculation of the police shown, and a search (typed: the police of that
                        vehicle, the one in force first, with its client); while « Modifier », only an auto police's own field */}
                    {!isCreate ? (
                    <label className="pf-field pf-field-narrow pf-imat-search">
                        <span>Immatriculation</span>
                        <input
                            value={values.num_imat}
                            readOnly={Boolean(editing) && !isAuto}
                            onChange={e => update("num_imat", e.target.value.toUpperCase())}
                            placeholder="Ex. 6691 TU 123"
                            maxLength={12}
                            autoComplete="off"
                        />
                    </label>
                    ) : isAuto && field("Immatriculation", "num_imat")}
                </div>
            </section>
            )}

            {!(isCreate && step === 2) && (
            <fieldset className="pf-info-row pf-lockable" disabled={locked}>
            <section className={`pf-section pf-policy-info${isCreate ? " pf-span-full" : ""}`}>
                <h3>Information Police</h3>

                <div className="pf-term-row">
                    <label className="pf-check">
                        <input
                            type="checkbox"
                            checked={values.renouvelable}
                            onChange={e => setRenouvelable(e.target.checked)}
                        />
                        Renouvelable
                    </label>
                    <label className="pf-check">
                        <input
                            type="checkbox"
                            checked={!values.renouvelable}
                            onChange={e => setRenouvelable(!e.target.checked)}
                        />
                        Ferme
                    </label>
                    <label className="pf-field">
                        <span>Durée</span>
                        <select
                            value={values.duree}
                            onChange={e => setValues(prev => {
                                // the échéance stays as it is (« Échéance ne doit pas changer » with the durée): only the expiration follows
                                const { expiration } = termDates(prev.effet, e.target.value, isCreate && prev.renouvelable);
                                return { ...prev, duree: e.target.value, ...(expiration !== undefined ? { expiration } : {}) };
                            })}
                        >
                            {!TERMS.some(t => t.value === String(values.duree)) && values.duree !== "" && (
                                <option value={values.duree}>{dureeLabel(values.duree)}</option>
                            )}
                            {TERMS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                    </label>
                    <label className="pf-field">
                        <span>Échéance{isCreate ? " *" : ""}</span>
                        <input
                            type="text"
                            inputMode="numeric"
                            placeholder="jj/mm"
                            maxLength={5}
                            value={echeanceText(values.echeance)}
                            onChange={e => update("echeance", maskEcheance(e.target.value))}
                        />
                        {err("echeance")}
                    </label>
                    <label className="pf-field">
                        <span>Date effet{isCreate ? " *" : ""}</span>
                        <input
                            type="date"
                            value={values.effet}
                            onChange={e => setValues(prev => ({ ...prev, effet: e.target.value, ...termDates(e.target.value, prev.duree, isCreate && prev.renouvelable) }))}
                        />
                        {err("effet")}
                    </label>
                    <label className="pf-field">
                        <span>Expiration{isCreate && !values.renouvelable ? " *" : ""}</span>
                        <input
                            type="date"
                            value={values.expiration}
                            disabled={isCreate && values.renouvelable}
                            title={isCreate && values.renouvelable ? "Police renouvelable : pas de date d’expiration" : undefined}
                            onChange={e => update("expiration", e.target.value)}
                        />
                        {err("expiration")}
                    </label>
                </div>

                <div className="pf-check-row">
                    {check("Hors taxe", "hors_taxe")}
                    {check("Bonification", "participation")}
                    {/* a police stored becomes a police flotte (or back) in « Modifier »: saved by the flotte route */}
                    {check("Police flotte", "flotte", fixed && !editing)}
                    {/* ticked: its date is today by default (still changeable) */}
                    <label className="pf-check">
                        <input type="checkbox" checked={values.revalorisation} disabled={locked || fixed}
                            onChange={e => { const on = e.target.checked; setValues(prev => ({ ...prev, revalorisation: on, ...(on && !prev.date_revalorisation ? { date_revalorisation: todayIso() } : {}) })); }} />
                        Revalorisation
                    </label>
                    {values.revalorisation && (
                        <>
                            <label className="pf-franchise pf-inline-date">
                                <span>Date de revalorisation</span>
                                <input type="date" disabled={fixed} value={values.date_revalorisation} onChange={e => update("date_revalorisation", e.target.value)} />
                                {err("date_revalorisation")}
                            </label>
                            <label className="pf-franchise pf-inline-date">
                                <span>Date d'envoi de décharge</span>
                                <input type="date" disabled={fixed} value={values.date_envoi} onChange={e => update("date_envoi", e.target.value)} />
                            </label>
                        </>
                    )}
                </div>

                {isCreate && step === 1 && values.flotte && (
                <div className="pf-flotte-section">
                    <h4>Police flotte</h4>
                    <div className="pf-flotte-head">
                        {fleetDrafts.length > 0 && <p>{`${fleetDrafts.length} police${fleetDrafts.length > 1 ? "s" : ""} fictive${fleetDrafts.length > 1 ? "s" : ""} · prime totale ${fleetDrafts.reduce((sum, item) => sum + Number(item.prime_total || 0), 0).toFixed(3)}`}</p>}
                        <button type="button" className="pf-view-client-button" onClick={() => setFleetEditor({ index: -1 })}>+ Ajouter une police fictive</button>
                    </div>
                    {fleetDrafts.length > 0 && (
                    <div className="pf-receipts-wrap">
                        <table className="pf-receipts">
                            <thead><tr><th>N°</th><th>Immatriculation</th><th>Marque</th><th>Client</th><th>Entrée</th><th className="is-number">Prime totale</th><th>Règlement</th><th /></tr></thead>
                            <tbody>
                                {fleetDrafts.map((item, index) => (
                                    <tr key={item.num_imat}>
                                        <td>{index + 1}</td>
                                        <td><b>{item.num_imat}</b></td>
                                        <td>{item.marque || "—"}</td>
                                        <td>{item.code_client || "Nouveau"} {item.nom_client}</td>
                                        <td>{item.effet ? item.effet.split("-").reverse().join("/") : "—"}</td>
                                        <td className="is-number">{item.prime_total != null ? Number(item.prime_total).toFixed(3) : "—"}</td>
                                    <td>{item.form.withPiece ? "À saisir" : "—"}</td>
                                        <td className="pf-flotte-actions">
                                            <button type="button" className="pf-link-button" onClick={() => setFleetEditor({ index })}>Modifier</button>
                                            <button type="button" className="pf-link-button" onClick={() => setFleetDrafts(current => current.filter((_, position) => position !== index))}>Supprimer</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    )}
                </div>
                )}

                <div className="pf-grid">
                    {/* TPolice.etat holds a 2-letter code (AN, RE, SS, RV) */}
                    <label className="pf-field" key="etat">
                        <span>État{isCreate ? " *" : ""}</span>
                        <select value={String(values.etat || "").trim().toUpperCase()} onChange={e => update("etat", e.target.value)}>
                            <option value="">—</option>
                            {ETATS.map(code => <option key={code} value={code}>{code}</option>)}
                            {values.etat && !ETATS.includes(String(values.etat).trim().toUpperCase()) && <option value={String(values.etat).trim().toUpperCase()}>{String(values.etat).trim().toUpperCase()}</option>}
                        </select>
                        {err("etat")}
                    </label>
                    {field("Date mouvement", "date_mvt", "date")}
                    <label className="pf-field pf-risque">
                        <span>Risque{isCreate ? " *" : ""}</span>
                        <textarea rows={3} maxLength={isCreate ? undefined : 50} value={values.risque} onChange={e => update("risque", e.target.value)} />
                        {err("risque")}
                    </label>
                    {/* consultation: the observation of the police beside the risque, in this box (more room for the polices below) */}
                    {!isCreate && <label className="pf-field pf-risque pf-observation-field">
                        <span>Observation</span>
                        <textarea rows={3} maxLength={500} value={values.observation} onChange={e => update("observation", e.target.value)} />
                        {err("observation")}
                    </label>}
                    {/* Non signée: a date de rappel, the day this employee is reminded of the police (bell of the workspace) */}
                    {isCreate && <div className="pf-field pf-signature">
                        <span>Signature *</span>
                        <div className="pf-check-row">
                            <label className="pf-check"><input type="radio" name="pf-signee" checked={values.signee !== "N"} onChange={() => setValues(prev => ({ ...prev, signee: "O", date_rappel: "" }))} />Signée</label>
                            <label className="pf-check"><input type="radio" name="pf-signee" checked={values.signee === "N"} onChange={() => update("signee", "N")} />Non signée</label>
                        </div>
                    </div>}
                    {!isCreate && values.signee && <div className="pf-field pf-signature">
                        <span>Signature</span>
                        <p className="pf-signature-state">{values.signee === "O" ? "Signée" : `Non signée${values.date_rappel ? ` · rappel le ${values.date_rappel.split("-").reverse().join("/")}` : ""}`}</p>
                    </div>}
                    {isCreate && values.signee === "N" && <label className="pf-field">
                        <span>Date de rappel *</span>
                        <input type="date" value={values.date_rappel} min={todayIso()} onChange={e => update("date_rappel", e.target.value)} />
                        {err("date_rappel")}
                    </label>}
                </div>
            </section>
            {/* the observation of the police (TPolice.obser); the quittance step of a new police has its own below */}
            {isCreate && step !== 2 && (
            <section className="pf-section pf-observation-section pf-observation-side">
                <h3>Observation</h3>
                <textarea
                    className="pf-observation"
                    value={values.observation}
                    onChange={e => update("observation", e.target.value)}
                    maxLength={500}
                />
                {err("observation")}
            </section>
            )}
            </fieldset>
            )}

            {!(isCreate && step === 2) && (
            isAuto && <fieldset className="pf-right-column pf-lockable" disabled={locked}>
            <div className="pf-tousrisque">
                {/* Tous risques and Dommages cumulés are two kinds of cover: one or the other. Ticking one ticks Revalorisation. */}
                <label className="pf-check">
                    <input type="checkbox" checked={values.tous_risque} onChange={e => { const on = e.target.checked; setValues(prev => ({ ...prev, tous_risque: on, dommages_cumules: on ? false : prev.dommages_cumules, revalorisation: on && !fixed ? true : prev.revalorisation, ...(on && !fixed && !prev.date_revalorisation ? { date_revalorisation: todayIso() } : {}) })); }} />
                    Tous risques
                </label>
                <label className="pf-check">
                    <input type="checkbox" checked={values.dommages_cumules} onChange={e => { const on = e.target.checked; setValues(prev => ({ ...prev, dommages_cumules: on, tous_risque: on ? false : prev.tous_risque, revalorisation: on && !fixed ? true : prev.revalorisation, ...(on && !fixed && !prev.date_revalorisation ? { date_revalorisation: todayIso() } : {}) })); }} />
                    Dommages cumulés
                </label>
                {(values.tous_risque || values.dommages_cumules) && (
                    <>
                        <label className="pf-franchise">
                            <span>Franchise</span>
                            <input type="number" min="0" step="any" value={values.franchise} onChange={e => update("franchise", e.target.value)} />
                            {err("franchise")}
                            <b>%</b>
                        </label>
                        <label className="pf-franchise">
                            <span>Valeur à neuf</span>
                            <input type="number" min="0" step="any" value={values.neuf} onChange={e => update("neuf", e.target.value)} />
                            {err("neuf")}
                        </label>
                        <label className="pf-franchise">
                            <span>Valeur vénale</span>
                            <input type="number" min="0" step="any" value={values.venale} onChange={e => { const value = e.target.value; setValues(prev => ({ ...prev, venale: value, g_vol: value, g_incendie: value })); }} />
                            {err("venale")}
                        </label>
                    </>
                )}
                {(values.tous_risque || values.dommages_cumules) && (
                    <div className="pf-dc-list">
                        {/* a police older than the saving of these boxes: not the same as « nothing ticked » */}
                        {!isCreate && loadedExisting && !values.dc_recorded && (
                            <p className="pf-dc-missing">Garanties jamais enregistrées pour cette police{canModify ? " : cliquez sur « Modifier », cochez-les avec leurs montants, puis « Enregistrer »." : "."}</p>
                        )}
                        {DC_GUARANTEES.map(([key, label]) => (
                            <div className="pf-dc-item" key={key}>
                                {check(label, `dc_${key}`)}
                                {values[`dc_${key}`] && (
                                    <label className="pf-franchise">
                                        <span>Montant</span>
                                        <input type="number" min="0" step="any" value={values[`dc_${key}_montant`]} onChange={e => update(`dc_${key}_montant`, e.target.value)} />
                                        {err(`dc_${key}_montant`)}
                                    </label>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <section className="pf-section pf-garanties pf-span-full">
                <h3>Garanties véhicule</h3>
                <fieldset className="pf-lockable pf-lock-contents" disabled={fixed}>
                <div className="pf-grid pf-grid-garanties">
                    {GARANTIES.map(([key, label]) => key === "g_remarquage" ? (
                        <div className="pf-field" key={key}>
                            <span>{label}</span>
                            <div className="pf-check-row pf-check-yesno-row">
                                <label className="pf-check pf-check-yesno">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(values.g_remarquage)}
                                        onChange={() => update("g_remarquage", true)}
                                    />
                                    Oui
                                </label>
                                <label className="pf-check pf-check-yesno">
                                    <input
                                        type="checkbox"
                                        checked={!values.g_remarquage}
                                        onChange={() => update("g_remarquage", false)}
                                    />
                                    Non
                                </label>
                            </div>
                        </div>
                    ) : (
                        <label className="pf-field" key={key}>
                            <span>{label}</span>
                            <input
                                type="number"
                                min="0"
                                step="any"
                                value={values[key]}
                                onChange={e => {
                                    const value = e.target.value;
                                    // Vol and Incendie share the same value.
                                    setValues(prev => (key === "g_vol"
                                        ? { ...prev, g_vol: value, g_incendie: value }
                                        : { ...prev, [key]: value }));
                                }}
                            />
                            {err(key)}
                        </label>
                    ))}
                </div>
                </fieldset>
            </section>
            </fieldset>
            )}

            {isCreate && step === 2 && (
            <section className="pf-section pf-quittance-info pf-span-full">
                <h3>Informations Quittance</h3>

                <div className="pf-grid">
                    {/* the fields of the legacy entry form, in its order */}
                    {[["N° Police", values.num_police], ["Compagnie", compagnies.find(item => String(item.code_compagnie) === String(values.code_compagnie))?.nom_compagnie],
                        ["Branche", nomBrancheShown], ["Client", `${values.code_client} ${clientName || nomClient || ""}`.trim()]].map(([label, value]) => (
                        <label className="pf-field" key={label}>
                            <span>{label}</span>
                            <input value={value || ""} readOnly />
                        </label>
                    ))}
                    <label className="pf-field">
                        <span>N° Quittance</span>
                        <input value={values.num_quittance} maxLength={15} placeholder="Automatique si vide" readOnly={locked} onChange={e => update("num_quittance", e.target.value)} />
                    </label>
                    <label className="pf-field">
                        <span>Effet</span>
                        <input type="datetime-local" value={quittanceEffet} readOnly={locked} onChange={e => update("q_effet", e.target.value)} />
                    </label>
                    {field("Saisie", "date_saisie", "date")}
                    {field("Prime Net", "prime_net", "number")}
                    {field("Coût de contrat", "frais_quit", "number")}
                    {field("Taxe", "taxe", "number")}
                    {field(tauxComm == null ? "Commission" : `Commission (${Math.round(tauxComm * 10000) / 100} %)`, "commission", "number")}
                    {field("Prime Total", "prime_total", "number")}
                    {field("FSSR", "cout_attestation", "number")}
                    {field("Timbre", "timbre", "number")}
                    {field("Mont. Quittance", "montant_quittance", "number")}
                    {field("Solde", "solde_quittance", "number")}
                    <label className="pf-field">
                        <span>Type Quittance</span>
                        <select value={values.type_quittance} disabled={locked} onChange={e => update("type_quittance", e.target.value)}>
                            {QUITTANCE_TYPES.map(type => <option key={type.value} value={type.value}>{type.label}</option>)}
                        </select>
                    </label>
                    {/* Débitée le: the box opens the month beside it, this month by default */}
                    <div className="pf-field pf-periode-field">
                        <span>Débitée le{values.with_periode ? " *" : ""}</span>
                        <div className="pf-periode-row">
                            <input type="checkbox" aria-label="Débitée" checked={values.with_periode} disabled={locked}
                                onChange={e => { const on = e.target.checked; setValues(prev => ({ ...prev, with_periode: on, periode: on ? `${todayIso().slice(5, 7)}/${todayIso().slice(0, 4)}` : "" })); }} />
                            {values.with_periode
                                ? <input aria-label="Débitée le" value={values.periode} placeholder="mm/aaaa" readOnly={locked} onChange={e => update("periode", e.target.value)} />
                                : <small>Cochez pour saisir</small>}
                        </div>
                        {err("periode")}
                    </div>
                    {field("Frais de transport", "transport", "number")}
                    {field("N° Attestation", "num_attestation")}
                    <div className="pf-check-row pf-quittance-checks">
                        {check("T.N.E.", "tne")}
                        {check("RE", "re")}
                        {check("AVENANT", "avenant")}
                        {LATER_STATES.map(title => (
                            <label className="pf-check is-off" key={title} title="Renseigné ensuite par l’application">
                                <input type="checkbox" checked={false} disabled readOnly />
                                {title}
                            </label>
                        ))}
                    </div>
                    {isAuto && <div className="pf-field">
                        <span>&nbsp;</span>
                        <div className="pf-check-row pf-check-yesno-row">
                            {/* ticked: the popup asks the dates, the période consommée, the solde and the observations */}
                            <label className="pf-check">
                                <input type="checkbox" checked={values.carte_verte} disabled={locked}
                                    onChange={e => { if (e.target.checked) setCvOpen(true); else setValues(prev => ({ ...prev, carte_verte: false, cv_du: "", cv_au: "", cv_periode: "", cv_solde: "", cv_observations: "" })); }} />
                                Carte verte
                            </label>
                        </div>
                        {err("cv_du") || err("cv_au")}
                    </div>}
                    {isAuto && values.carte_verte && <CarteVerteSummary values={values} onEdit={() => setCvOpen(true)} />}
                    {cvOpen && <CarteVerteDialog value={values} echeance={values.expiration}
                        onCancel={() => setCvOpen(false)}
                        onSave={(carte) => { setValues(prev => ({ ...prev, ...carte, carte_verte: true })); setCvOpen(false); }} />}
                </div>
            </section>
            )}

            {!isCreate && values.code_client.trim() && (
            <section className="pf-section pf-quittance-info pf-span-full" aria-label="Visualisation des polices">
                <h3>Visualisation des polices en vigueur{clientPolices?.length ? ` (${inForcePolices.length} sur ${clientPolices.length})` : ""}</h3>
                {inForcePolices.length > 0 && <div className="pf-police-search">
                    <input type="search" value={policeSearch} placeholder="Rechercher un N° police…" aria-label="Rechercher un N° police" onChange={e => setPoliceSearch(e.target.value)} />
                    {policeSearch.trim() && <small>{shownPolices.length} / {inForcePolices.length}</small>}
                </div>}
                <div className="pf-receipts-wrap">
                    <table className="pf-receipts pf-client-polices">
                        <thead><tr>{POLICE_COLUMNS.map(([, label]) => <th key={label}>{label}</th>)}<th aria-label="Quittances" /></tr></thead>
                        <tbody>
                            {clientPolices === null ? (
                                <tr><td colSpan={POLICE_COLUMNS.length + 1} className="pf-receipts-empty">Chargement des polices…</td></tr>
                            ) : inForcePolices.length > 0 && shownPolices.length === 0 ? (
                                <tr><td colSpan={POLICE_COLUMNS.length + 1} className="pf-receipts-empty">Aucune police ne correspond à « {policeSearch.trim()} »</td></tr>
                            ) : clientPolices.length === 0 ? (
                                <tr><td colSpan={POLICE_COLUMNS.length + 1} className="pf-receipts-empty">Aucune police pour ce client</td></tr>
                            ) : inForcePolices.length === 0 ? (
                                <tr><td colSpan={POLICE_COLUMNS.length + 1} className="pf-receipts-empty">Aucune police en vigueur pour ce client</td></tr>
                            ) : shownPolices.map(item => {
                                const current = loadedExisting && String(item.num_int || "").trim() === loadedRef.current.numInt;
                                // a police flotte: shown in the form and its polices fictives (véhicules) in their window
                                const openFleet = () => { setFleetNumInt(String(item.num_int || "").trim()); setFleetFromList(false); setFleetOpen(true); };
                                const open = () => { if (showPolice(item) !== false && item.est_flotte && item.num_int) openFleet(); }; // while modifying: that police opens in « Modifier »
                                return (
                                    // a click shows that police and its quittances (by its internal number: two clients may share a N° police)
                                    <tr key={item.num_int || item.num_police} tabIndex={0} title={item.est_flotte ? "Police flotte : afficher ses polices fictives" : "Afficher les quittances de cette police"} className={current ? "is-current" : undefined} aria-selected={current}
                                        onClick={open} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); open(); } }}>
                                        {POLICE_COLUMNS.map(([key, , kind]) => (
                                            <td key={key} className={kind === "money" ? "is-number" : undefined}>{formatCell(typeof item[key] === "string" ? item[key].trim() : item[key], kind)}</td>
                                        ))}
                                        {/* its quittances in a window (the police is shown in the form too) */}
                                        <td className="pf-row-action">{item.est_flotte && <><button type="button" className="pf-link-button"
                                            aria-label={`Polices fictives de la police ${String(item.num_police || "").trim()}`}
                                            onClick={e => { e.stopPropagation(); openFleet(); }} onKeyDown={e => e.stopPropagation()}>Polices fictives</button>{" · "}</>}<button type="button" className="pf-link-button"
                                            aria-label={`Quittances de la police ${String(item.num_police || "").trim()}`}
                                            onClick={e => { e.stopPropagation(); if (showPolice(item)) setReceiptsFor(item); }} onKeyDown={e => e.stopPropagation()}>Quittances</button></td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </section>
            )}

            {!isCreate && !values.code_client.trim() && (
            <section className="pf-section pf-quittance-info pf-span-full" aria-label="Visualisation des quittances">
                <h3>Visualisation des quittances</h3>

                <div className="pf-receipts-wrap">
                    {receiptsTable}
                </div>
            </section>
            )}

            {isCreate && step === 2 && (
            <section className="pf-section pf-observation-section">
                <h3>Observation Quittance</h3>
                <textarea
                    className="pf-observation"
                    value={values.observation}
                    onChange={e => update("observation", e.target.value)}
                />
                {err("observation")}
            </section>
            )}

            {errorCount > 0 && <div className="pf-error" role="alert">Corrigez {errorCount > 1 ? `les ${errorCount} champs signalés` : "le champ signalé"} pour continuer.</div>}
            {error && <div className="pf-error" role="alert" ref={node => node?.scrollIntoView?.({ block: "nearest" })}>{error}</div>}
            {saved && !embedded && fleetDrafts.length > 0 && <div className="pf-error"><button type="button" className="pf-link-button" disabled={saving} onClick={retryFleet}>Réessayer les polices fictives refusées</button></div>}
            {(message || (createdPolice && !quittanceFor)) && <div className="pf-success">{message || `Police ${createdPolice.police.num_int} créée.`}{saved && values.flotte && fleetNumInt && <> · <button type="button" className="pf-link-button" onClick={() => setFleetOpen(true)}>Véhicules de la flotte</button></>}{createdPolice && !quittanceFor && <> · <button type="button" className="pf-link-button" onClick={() => setQuittanceFor(createdPolice)}>Saisir sa quittance</button></>}</div>}
            {quittanceFor && <NewQuittanceDialog moduleId="120" initialClient={quittanceFor.client} initialPolice={quittanceFor.police}
                onClose={() => setQuittanceFor(null)}
                onSaved={(number, client, numbers = [number]) => { setQuittanceFor(null); setCreatedPolice(null); setMessage(current => `${current} ${numbers.length > 1 ? `Quittances ${number} enregistrées` : `Quittance ${number} enregistrée`}.`); }} />}
            {fleetNumInt && fleetOpen && <FlotteDialog key={fleetNumInt} numInt={fleetNumInt}
                onClose={() => { setFleetOpen(false); if (fleetFromList) { setFleetFromList(false); setFleetPicking(true); } }} />}
            {fleetPicking && <FleetPicker codeClient={pickerClient ?? values.code_client} onClose={() => { setFleetPicking(false); setPickerClient(null); }}
                onClientChange={setPickerClient}
                onPick={item => { setFleetPicking(false); setFleetNumInt(item.num_int); setFleetFromList(true); setFleetOpen(true); }} />}

            {loading && <div className="pf-success">Recherche en cours…</div>}
            {isCreate && !saved && loadedExisting && step === 1 && (
                <div className="pf-error">Police existante du client : ses informations sont affichées, elle ne peut pas être modifiée ici. Pour en saisir une autre, choisissez « Nouvelle police ».</div>
            )}

            {isCreate && (
                <footer className="pf-footer">
                    {step === 1 && onClose && (
                        <button type="button" onClick={onClose}>← Précédent</button>
                    )}
                    {step === 2 && !saved && (
                        <button type="button" onClick={() => setStep(1)}>← Précédent</button>
                    )}
                    {embedded && onSaveHere && !values.flotte && (
                        <button type="button" onClick={() => saveHere(step === 2)} disabled={loadedExisting || saving || saved}>
                            {saving ? "Enregistrement..." : step === 1 ? "Enregistrer client et police" : "Enregistrer client, police et quittance"}
                        </button>
                    )}
                    {/* Distinct keys: React must not turn the clicked "Suivant" into the step-2 submit button (that submitted the
                        quittance at once, its fields shown in red before anything was typed). */}
                    {step === 1 ? (
                        <button key="next-step" type="button" className="pf-primary" onClick={goToReceipt} disabled={loadedExisting || saving || saved}>
                            {!values.flotte ? (embedded ? "Suivant : quittance →" : saving ? "Enregistrement..." : saved ? "Police créée" : "Créer la police") : onReceiptReady ? "Suivant : sinistre →" : saving ? "Enregistrement..." : finalLabel}
                        </button>
                    ) : (
                        <button
                            key="submit-quittance"
                            type="submit"
                            className="pf-primary"
                            disabled={saving || saved}
                        >
                            {saving ? "Enregistrement..." : saved ? "Enregistré" : finalLabel}
                        </button>
                    )}
                </footer>
            )}
    </form>

    {fleetEditor && (
      <PoliceFictiveWizard
        contract={{ code_client: values.code_client, nom_client: clientName || nomClient, num_police: values.num_police, effet: values.effet, expiration: values.expiration,
          // shown on « Saisir police » of the police fictive, as the identification of the police mère
          nom_compagnie: compagnies.find(item => String(item.code_compagnie) === String(values.code_compagnie))?.nom_compagnie || "",
          nom_branche: nomBrancheShown, duree: TERMS.find(item => item.value === values.duree)?.label || values.duree, echeance: values.echeance, etat: values.etat }}
        draft={fleetEditor.index < 0 ? null : fleetDrafts[fleetEditor.index]}
        otherPlates={fleetDrafts.filter((_, position) => position !== fleetEditor.index).map(item => item.num_imat)}
        onSubmit={storeFleetDraft}
        onClose={() => setFleetEditor(null)}
      />
    )}

    {receiptsFor && (
      <PoliceReceiptsModal police={receiptsFor} client={[values.code_client.trim(), nomClient].filter(Boolean).join(" ")} count={quittances.length}
        loading={loading} error={error} onClose={() => setReceiptsFor(null)}>{receiptsTable}</PoliceReceiptsModal>
    )}

    {showClientPolices && (
      <ClientPolicesModal
        codeClient={values.code_client.trim()}
        onClose={() => setShowClientPolices(false)}
        onSelect={(police) => {
          // Selecting a policy shows its details (the lookup effect loads them).
          if (isCreate) update("num_police", String(police.num_police || "").trim());
          else showPolice(police);
          setShowClientPolices(false);
        }}
      />
    )}
  </>
);

}
