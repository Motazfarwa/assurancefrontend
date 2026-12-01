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

// The template with the values of one client.
export function fillMemoire(template, { client = '', date = '', nombre = 0, total = '' }) {
  const values = {
    client,
    date,
    nombre: String(nombre),
    quittances: `${nombre} quittance${nombre > 1 ? 's' : ''} impayée${nombre > 1 ? 's' : ''}`,
    total: `${total} TND`,
  };
  return String(template || '').replace(/\{(client|date|quittances|nombre|total)\}/g, (match, key) => values[key]);
}
