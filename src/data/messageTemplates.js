import { AGENCY } from './agencyInfo';

// The message sent with the mémoire de règlement (WhatsApp and email). It is written once in the module « Message
// mémoire de règlement » (saved on the server); until then this default applies. Placeholders, replaced when a sending
// window opens: {client}, {date}, {quittances} (« 3 quittances impayées »), {nombre}, {total} (« 322,371 TND »).
export const MEMOIRE_PLACEHOLDERS = [
  ['{client}', 'Nom du client'],
  ['{date}', 'Date du jour'],
  ['{quittances}', 'Nombre de quittances impayées, en toutes lettres (« 3 quittances impayées »)'],
  ['{nombre}', 'Nombre de quittances (3)'],
  ['{total}', 'Total impayé (« 322,371 TND »)'],
];

export const DEFAULT_MEMOIRE_SUBJECT = 'Mémoire de règlement – {client}';
export const DEFAULT_MEMOIRE_MESSAGE = [
  'Bonjour {client},',
  '',
  'Veuillez trouver ci-joint votre mémoire de règlement au {date} : {quittances}, total {total}.',
  '',
  'Cordialement,',
  ...AGENCY.filter((line, index) => index === 0 || /^(Tél|Cell)/.test(line)),
].join('\n');

// The template with the values of one client. The codes are read in any case and with spaces inside the braces
// ({CLIENT}, { Client }: a message saved in capitals still works); {quittance} is {quittances}.
// lang 'it': {quittances} in Italian (« 3 quietanze non pagate »).
export function fillMemoire(template, { client = '', date = '', nombre = 0, total = '' }, lang = 'fr') {
  const values = {
    client,
    date,
    nombre: String(nombre),
    quittances: lang === 'it'
      ? `${nombre} quietanz${nombre > 1 ? 'e' : 'a'} non pagat${nombre > 1 ? 'e' : 'a'}`
      : `${nombre} quittance${nombre > 1 ? 's' : ''} impayée${nombre > 1 ? 's' : ''}`,
    total: `${total} TND`,
  };
  return String(template || '').replace(/\{\s*(client|date|quittances?|nombre|total)\s*\}/gi, (match, key) => {
    const name = key.toLowerCase();
    return values[name === 'quittance' ? 'quittances' : name];
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The other messages sent to the clients, written in the same module (« Messages types », one tab each) and saved on the
// server under their key; until then these defaults apply. Each sending window replaces the codes with its values.
// ---------------------------------------------------------------------------------------------------------------------
const SIGNATURE = ['Cordialement,', 'Cabinet d’Assurance Jemmali'];

// A template with its values: {code} replaced in any case and with spaces inside the braces; a code it does not know is
// left as typed; a bracket left empty (« () », no police nor vehicle) is taken out.
export function fillTemplate(template, values = {}) {
  return String(template || '')
    .replace(/\{\s*([a-z_]+)\s*\}/gi, (match, key) => { const name = key.toLowerCase(); return name in values ? String(values[name] ?? '') : match; })
    .replace(/ \(\s*\)/g, '');
}

export const DEFAULT_SINISTRE_SUBJECT = 'Votre déclaration de sinistre N° {numero}';
export const DEFAULT_SINISTRE_MESSAGE = ['Cher client,', '',
  'Nous vous confirmons l’enregistrement de votre déclaration de sinistre N° {numero} survenu le {date_sinistre} ({police_vehicule}).',
  '', 'Nous assurons le suivi de votre dossier auprès de {compagnie} et vous tiendrons informé de son évolution. Vous trouverez ci-joint le récapitulatif de votre déclaration.',
  '', 'Merci de nous transmettre toute pièce utile (constat, photos, factures, devis) en rappelant le N° de dossier.',
  '', ...SIGNATURE].join('\n');

export const DEFAULT_QUITTANCE_SUBJECT = 'Quittance de règlement n° {numero}';
export const DEFAULT_QUITTANCE_MESSAGE = ['Cher client,', '',
  'Nous avons le plaisir de vous communiquer ci-joint votre/vos quittance(s) de règlement d’un montant de {montant} DT.',
  'Référence : {reference}', 'En date du : {date}', '', ...SIGNATURE].join('\n');

export const DEFAULT_POLICES_SUBJECT = 'Vos polices d’assurance – {client}';
export const DEFAULT_POLICES_MESSAGE = ['Cher client,', '',
  'Nous avons le plaisir de vous communiquer ci-joint la liste de vos polices d’assurance ({liste} : {nombre} police(s)) au {date}.',
  '', 'Nous restons à votre disposition pour tout renseignement complémentaire.', '', ...SIGNATURE].join('\n');

export const DEFAULT_FLOTTE_SUBJECT = 'Vos polices flotte – {client}';
export const DEFAULT_FLOTTE_MESSAGE = ['Cher client,', '',
  'Nous avons le plaisir de vous communiquer ci-joint vos polices flotte ({polices}) au {date} : {nombre} police(s), {vehicules} véhicule(s), avec pour chaque police les véhicules de la flotte et leur police.',
  '', 'Nous restons à votre disposition pour tout renseignement complémentaire.', '', ...SIGNATURE].join('\n');

// ---------------------------------------------------------------------------------------------------------------------
// The same messages in Italian, sent to the clients of Italian nationality (Nationalité ITALIENNE on the client file: the
// server gives langue 'it' with the contacts). Saved under the key of the message followed by « _it » (memoire_it…).
// ---------------------------------------------------------------------------------------------------------------------
const FIRMA = ['Cordiali saluti,', 'Cabinet d’Assurance Jemmali'];
export const IT_MEMOIRE_SUBJECT = 'Estratto dei premi da pagare – {client}';
export const IT_MEMOIRE_MESSAGE = [
  'Gentile {client},',
  '',
  'in allegato trova il suo estratto dei premi da pagare al {date}: {quittances}, totale {total}.',
  '',
  'Cordiali saluti,',
  ...AGENCY.filter((line, index) => index === 0 || /^(Tél|Cell)/.test(line)),
].join('\n');
export const IT_SINISTRE_SUBJECT = 'La sua denuncia di sinistro N° {numero}';
export const IT_SINISTRE_MESSAGE = ['Gentile cliente,', '',
  'Le confermiamo la registrazione della sua denuncia di sinistro N° {numero} avvenuto il {date_sinistre} ({police_vehicule}).',
  '', 'Seguiamo la sua pratica presso {compagnie} e la terremo informato sui suoi sviluppi. In allegato trova il riepilogo della sua denuncia.',
  '', 'La preghiamo di inviarci ogni documento utile (constatazione amichevole, foto, fatture, preventivi) indicando il N° della pratica.',
  '', ...FIRMA].join('\n');
export const IT_QUITTANCE_SUBJECT = 'Quietanza di pagamento n° {numero}';
export const IT_QUITTANCE_MESSAGE = ['Gentile cliente,', '',
  'Abbiamo il piacere di inviarle in allegato la sua quietanza di pagamento per un importo di {montant} DT.',
  'Riferimento: {reference}', 'In data: {date}', '', ...FIRMA].join('\n');
export const IT_POLICES_SUBJECT = 'Le sue polizze assicurative – {client}';
export const IT_POLICES_MESSAGE = ['Gentile cliente,', '',
  'Abbiamo il piacere di inviarle in allegato l’elenco delle sue polizze assicurative ({liste}: {nombre} polizza/e) al {date}.',
  '', 'Restiamo a sua disposizione per qualsiasi ulteriore informazione.', '', ...FIRMA].join('\n');
export const IT_FLOTTE_SUBJECT = 'Le sue polizze flotta – {client}';
export const IT_FLOTTE_MESSAGE = ['Gentile cliente,', '',
  'Abbiamo il piacere di inviarle in allegato le sue polizze flotta ({polices}) al {date}: {nombre} polizza/e, {vehicules} veicolo/i, con per ogni polizza i veicoli della flotta e la loro polizza.',
  '', 'Restiamo a sua disposizione per qualsiasi ulteriore informazione.', '', ...FIRMA].join('\n');

export const LANGUES = [['fr', 'Français'], ['it', 'Italiano']];
// The language of a client from the contacts given by the server: 'it' for a client of Italian nationality, else 'fr'.
export const langOf = (contacts) => (contacts?.langue === 'it' ? 'it' : 'fr');
// The key saved on the server for a message in a language: memoire, memoire_it…
export const templateKey = (cle, lang = 'fr') => (lang === 'it' ? `${cle}_it` : cle);
// The default subject and message of a kind in a language.
export const defaultsOf = (kind, lang = 'fr') => (lang === 'it' ? { sujet: kind.it.sujet, message: kind.it.message } : { sujet: kind.sujet, message: kind.message });

// The tabs of the module: key saved on the server, the defaults, the codes offered, an example for the aperçu, and how a
// template is filled with the example.
export const MESSAGE_KINDS = [
  { cle: 'memoire', onglet: 'Mémoire de règlement', usage: 'Accompagne le mémoire de règlement (État des impayés : envoi par client et envoi groupé).',
    sujet: DEFAULT_MEMOIRE_SUBJECT, message: DEFAULT_MEMOIRE_MESSAGE, it: { sujet: IT_MEMOIRE_SUBJECT, message: IT_MEMOIRE_MESSAGE }, codes: MEMOIRE_PLACEHOLDERS,
    exemple: { client: 'JEMMALI WALID', date: new Date().toLocaleDateString('fr-FR'), nombre: 3, total: '322,371' }, fill: fillMemoire },
  { cle: 'sinistre', onglet: 'Sinistre', usage: 'Proposé à la création d’un sinistre (Gestion des sinistres), avec le récapitulatif de la déclaration en PDF.',
    sujet: DEFAULT_SINISTRE_SUBJECT, message: DEFAULT_SINISTRE_MESSAGE, it: { sujet: IT_SINISTRE_SUBJECT, message: IT_SINISTRE_MESSAGE },
    codes: [['{client}', 'Nom du client'], ['{numero}', 'N° du sinistre (dossier agence)'], ['{date_sinistre}', 'Date et heure du sinistre (« 24/12/2026 à 14:30 »)'],
      ['{police}', 'N° de police'], ['{immatriculation}', 'Immatriculation du véhicule'], ['{police_vehicule}', 'Police et véhicule (« votre police N° …, véhicule … »)'], ['{compagnie}', 'Compagnie de l’assuré']],
    exemple: { client: 'JEMMALI WALID', numero: '202612010', date_sinistre: '24/12/2026 à 14:30', police: '011202324153', immatriculation: '209 TU 2222',
      police_vehicule: 'votre police N° 011202324153, véhicule 209 TU 2222', compagnie: 'GAT' }, fill: fillTemplate },
  { cle: 'quittance', onglet: 'Quittance', usage: 'Envoi d’une quittance imprimée (Imprimer quittance → Envoyer), avec la quittance en PDF.',
    sujet: DEFAULT_QUITTANCE_SUBJECT, message: DEFAULT_QUITTANCE_MESSAGE, it: { sujet: IT_QUITTANCE_SUBJECT, message: IT_QUITTANCE_MESSAGE },
    codes: [['{client}', 'Nom du client'], ['{numero}', 'N° de la quittance'], ['{montant}', 'Montant (« 1.157,554 »)'], ['{reference}', 'Référence du règlement (N° chèque, virement…)'], ['{date}', 'Date du règlement']],
    exemple: { client: 'JEMMALI WALID', numero: '20261201055351', montant: '1.157,554', reference: '006063', date: new Date().toLocaleDateString('fr-FR') }, fill: fillTemplate },
  { cle: 'polices', onglet: 'Liste des polices', usage: 'Envoi de la liste des polices d’un client (Polices du client → Envoyer), avec la liste en PDF.',
    sujet: DEFAULT_POLICES_SUBJECT, message: DEFAULT_POLICES_MESSAGE, it: { sujet: IT_POLICES_SUBJECT, message: IT_POLICES_MESSAGE },
    codes: [['{client}', 'Nom du client'], ['{liste}', 'Polices listées (« polices en vigueur », « toutes vos polices »…)'], ['{nombre}', 'Nombre de polices'], ['{date}', 'Date du jour']],
    exemple: { client: 'JEMMALI WALID', liste: 'polices en vigueur', nombre: 9, date: new Date().toLocaleDateString('fr-FR') }, fill: fillTemplate },
  { cle: 'flotte', onglet: 'Police flotte', usage: 'Envoi des polices flotte en vigueur d’un client (Polices du client → Polices flotte, ou Véhicules de la flotte → Envoyer au client), avec en PDF chaque police et les véhicules de sa flotte.',
    sujet: DEFAULT_FLOTTE_SUBJECT, message: DEFAULT_FLOTTE_MESSAGE, it: { sujet: IT_FLOTTE_SUBJECT, message: IT_FLOTTE_MESSAGE },
    codes: [['{client}', 'Nom du client'], ['{polices}', 'N° des polices flotte envoyées (« 012201038280, 012201135220 »)'], ['{nombre}', 'Nombre de polices flotte'],
      ['{vehicules}', 'Nombre de véhicules dans les flottes'], ['{date}', 'Date du jour']],
    exemple: { client: 'AMICALE PNT', polices: '012201038280, 012201135220', nombre: 2, vehicules: 237, date: new Date().toLocaleDateString('fr-FR') }, fill: fillTemplate },
];
export const messageKind = (cle) => MESSAGE_KINDS.find((kind) => kind.cle === cle);
