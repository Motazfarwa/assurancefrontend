import { AGENCY_INFO } from '../../data/agencyInfo';
import { companyLogo, companyPrint } from '../../data/companyPrint';
import { API_BASE_URL } from '../../services/apiBase';
import { getMySignature } from '../../services/signatureApi';
import { loadJpeg, PdfDocument } from '../../services/pdfWriter';

// One quittance as the companies' printed « QUITTANCE DE PRIME » form, made as a PDF (A4 landscape): the company and
// its logo, the agency and its code, the police and its validity, the client, prime nette / accessoires / taxes /
// prime totale, how it was paid, and the signature under « Pour la Compagnie ». The values come from the database
// (GET /api/records/receipts/{n}/impression); what the database does not have is left blank, never made up.
const amount = (value) => {
  const rounded = Math.round(Number(value || 0) * 1000) / 1000;
  const [whole, decimals] = Math.abs(rounded).toFixed(3).split('.');
  return `${rounded < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`; // 1.428,425 as the form
};
const date = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
const dateParts = (value) => (value ? String(value).slice(0, 10).split('-').reverse() : ['', '', '']);
const meaningful = (value) => (['', '.', '-', '0'].includes(String(value ?? '').trim()) ? '' : String(value).trim());

export async function fetchQuittancePrint(accessToken, numero) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/records/receipts/${encodeURIComponent(String(numero).trim())}/impression`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new Error(`Impossible de joindre l’API (${API_BASE_URL}).`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Impossible de préparer la quittance.');
  return body;
}

// The form is drawn on the measures of the company's quittance: X / Y are its positions (in its own units, the box
// running from 60 to 765 across and 30 to 460 down), placed in the A4 landscape page with 10 mm margins.
const UNIT = 277 / 705;
const X = (value) => 10 + (value - 60) * UNIT;
const Y = (value) => 10 + (value - 30) * UNIT;
const SIZE = (value) => value * UNIT * (72 / 25.4); // a text height of the form, in points

// How the quittance is shown paid: { mode, piece: its N° / référence }, by default from its last règlement, chosen again
// in the print window. The agency enters most règlements as « chèque » and says the real mode in the N° pièce
// (« ESP16.12.2026 », « VIR09.06-2026 », « T20.12.2026 », « PREL… », « RIS… », « CB… »): the mode is read from it.
// A règlement of type R (no N° pièce) is a compensation of a ristourne.
export const PAYMENT_MODES = [['E', 'Espèces'], ['C', 'Chèque'], ['V', 'Virement'], ['T', 'Traite'], ['P', 'Prélèvement'], ['B', 'Carte bancaire'], ['R', 'Compensation ristourne']];
const PRINTED = { E: 'Espèces', C: 'par Chèque', V: 'par Virement', T: 'par Traite', P: 'par Prélèvement', B: 'par Carte bancaire', R: 'Compensation ristourne' };
export function modeOfPiece(mode, piece) {
  const code = String(mode || '').trim().toUpperCase();
  const ref = String(piece || '').trim().toUpperCase();
  if (code === 'C' || code === '') {
    if (/^ESP/.test(ref)) return 'E';
    if (/^VIR/.test(ref)) return 'V';
    if (/^(PREL|PRLV|PRÉL)/.test(ref)) return 'P';
    if (/^RIS/.test(ref)) return 'R';
    if (/^CB/.test(ref)) return 'B';
    if (/^(TRA|TRT|T\d)/.test(ref)) return 'T';
    return code;
  }
  return PAYMENT_MODES.some(([known]) => known === code) ? code : '';
}
// By default: the mode of its last règlement; none, that of the last pièce entered for it (Saisir pièce de règlement,
// en instance: chèque or traite); none either: no mode (none printed). ALL_MODES: every mode printed, to tick by hand.
export const ALL_MODES = '*';
export function paymentOf(data) {
  const pay = data?.reglements?.[data.reglements.length - 1] || data?.pieces?.[data.pieces.length - 1];
  const mode = pay ? modeOfPiece(pay.mode, pay.piece) : '';
  return { mode, piece: mode && mode !== 'E' ? String(pay.piece || '').trim() : '' };
}
// The amounts printed: those of the quittance, or as corrected in the print window ({ prime_nette, accessoires, taxe,
// prime_totale } numbers; a missing one: the quittance's).
export function amountsOf(data, edited = {}) {
  const montants = data.montants;
  const taxes = [...(montants.taxes || []), 0, 0, 0].slice(0, 3);
  const pick = (key, value) => (edited[key] != null && !Number.isNaN(edited[key]) ? edited[key] : value);
  return { prime_nette: pick('prime_nette', montants.prime_nette), accessoires: pick('accessoires', montants.accessoires),
    taxes: [pick('taxe', taxes[0]), taxes[1], taxes[2]], prime_totale: pick('prime_totale', montants.prime_totale) };
}

// images: { logo, signature } already loaded as JPEG (or null).
export function drawQuittance(data, images = {}, payment = paymentOf(data), edited = {}) {
  const pdf = new PdfDocument({ width: 297, height: 210 });
  const { compagnie, police, validite, client, montants } = data;
  const header = companyPrint(compagnie.nom);
  const bold = (text, x, y, size = 11, align = 'left') => pdf.text(text, X(x), Y(y), { size: SIZE(size), bold: true, align });
  const plain = (text, x, y, size = 11, align = 'left') => pdf.text(text, X(x), Y(y), { size: SIZE(size), align });
  const hline = (x1, x2, y) => pdf.line(X(x1), Y(y), X(x2), Y(y));
  const vline = (x, y1, y2) => pdf.line(X(x), Y(y1), X(x), Y(y2));
  const box = (x1, y1, x2, y2, width) => pdf.rect(X(x1), Y(y1), (x2 - x1) * UNIT, (y2 - y1) * UNIT, width);

  box(60, 30, 765, 460, 0.4);

  // the company
  const names = header?.lines || [compagnie.nom];
  const contact = header ? [...[].concat(header.adresse || []), header.contact] : [meaningful(compagnie.adresse), meaningful(compagnie.ville)];
  names.forEach((line, index) => bold(line, 185, 47 + index * 16, 14, 'center'));
  // under the name, at most 3 lines down to the title band (the address of a one-line name starts higher)
  const first = names.length > 1 ? 84 : 68;
  contact.filter(Boolean).forEach((line, index) => bold(line, 185, first + index * (names.length > 1 ? 14 : 16), 11, 'center'));
  if (images.logo) pdf.image(images.logo, X(355), Y(45), 125 * UNIT, 65 * UNIT);
  else if (header?.brand) {
    pdf.text(header.brand.text, X(417), Y(92), { size: SIZE(44), bold: true, align: 'center', color: header.brand.color });
    pdf.text(header.brand.sub, X(417), Y(106), { size: SIZE(8), align: 'center', color: header.brand.subColor });
  } else bold(compagnie.nom, 417, 85, 20, 'center');

  // title and number
  bold('QUITTANCE DE PRIME', 410, 150, 15, 'center');
  bold('N°', 590, 149);
  bold(data.num_quittance, 625, 149);

  // agency, police, validity
  hline(60, 765, 158); hline(60, 765, 175); hline(60, 765, 220);
  [230, 330, 510, 585].forEach((x) => vline(x, 158, 220));
  [['AGENCE', 145], ['CODE AGENCE', 280], ['POLICE N°', 420], ['CATEGORIE', 547], ['VALIDITE', 675]].forEach(([label, x]) => bold(label, x, 171, 11, 'center'));
  const agence = header?.agence || meaningful(compagnie.nom_agence) || AGENCY_INFO.nom;
  bold(agence, 145, 201, 11, 'center');
  bold(compagnie.code_agence, 280, 201, 11, 'center');
  bold(police.num_police, 420, 201, 11, 'center');
  bold(header?.categorie || '', 547, 201, 11, 'center');
  const validity = [['DU', dateParts(validite.du), 175, 189], ['AU', dateParts(validite.au), 204, 218]];
  validity.forEach(([label, [day, month, year], top, bottom]) => {
    box(585, top, 765, bottom);
    [604, 650, 700].forEach((x) => vline(x, top, bottom));
    bold(label, 594, bottom - 3, 9, 'center');
    bold(day, 627, bottom - 3, 11, 'center');
    bold(month, 675, bottom - 3, 11, 'center');
    bold(year, 732, bottom - 3, 11, 'center');
  });

  // the client: a société its raison sociale and adresse; a particulier its nom, prénom and adresse (as on its file;
  // the whole name in Nom when the prénom is not given apart)
  const name = String(client.nom_client || '').replace(/\s+\.$/, '').trim();
  const lines = client.societe
    ? [['Raison sociale', name], ['Adresse', client.adresse || '']]
    : [['Nom', client.nom || name], ['Prénom', client.nom ? client.prenom || '' : ''], ['Adresse', client.adresse || '']];
  // in three columns, each aligned: the labels from the left, their « : » one under the other, then the values
  lines.forEach(([label, value], index) => {
    bold(label, 75, 240 + index * 15, 11);
    bold(':', 160, 240 + index * 15, 11);
    bold(value, 168, 240 + index * 15, 11);
  });
  hline(60, 765, 289);

  // the amounts
  const shown = amountsOf(data, edited);
  const { taxes } = shown;
  hline(60, 585, 293); hline(60, 585, 307); hline(60, 425, 321); hline(60, 425, 335); hline(60, 585, 350);
  [60, 160, 310, 425, 585].forEach((x) => vline(x, 293, 350));
  [['PRIME NETTE', 110], ['ACCESSOIRES', 235], ['TAXES', 367], ['PRIME TOTALE', 505]].forEach(([label, x]) => bold(label, x, 304, 11, 'center'));
  bold('Pour la Compagnie', 670, 304, 11, 'center');
  [[amount(shown.prime_nette), amount(shown.accessoires), amount(taxes[0])], [amount(0), '', amount(taxes[1])], [amount(0), '', amount(taxes[2])]]
    .forEach(([nette, accessoires, taxe], index) => {
      const y = 318 + index * 14;
      plain(nette, 110, y, 11, 'center');
      plain(accessoires, 235, y, 11, 'center');
      plain(taxe, 367, y, 11, 'center');
    });
  bold(amount(shown.prime_totale), 505, 332, 11, 'center');
  // the cachet of the agency (stamp and signature), centred under « Pour la Compagnie », at its own proportions
  if (images.signature) pdf.image(images.signature, X(595), Y(310), 150 * UNIT, 85 * UNIT);

  // how it was paid
  const pay = data.reglements[data.reglements.length - 1];
  const paidOn = montants.solde <= 0.0005 ? (data.date_reglement || pay?.date) : null;
  // the mode chosen (« Payée par ») is the only one printed, ticked « X », with its N° / référence beside it (the bank of
  // the cheque is not printed); no mode: none printed; « Tous les modes »: every mode, in two columns, none ticked (to
  // tick by hand)
  const check = (code, x, top) => { box(x, top, x + 20, top + 16); bold(payment.mode === code ? 'X' : '0', x + 10, top + 12, 11, 'center'); bold(PRINTED[code], x + 26, top + 12); };
  bold(`Quittance payée le : ${date(paidOn)}`, 62, 412);
  if (PRINTED[payment.mode]) {
    check(payment.mode, 245, 400);
    if (payment.mode !== 'E' && String(payment.piece || '').trim()) bold(`N° : ${String(payment.piece).trim()}`, 405, 412);
  } else if (payment.mode === ALL_MODES) {
    ['E', 'C', 'V', 'T'].forEach((code, index) => check(code, 245, 362 + index * 22));
    ['P', 'B', 'R'].forEach((code, index) => check(code, 405, 362 + index * 22));
  }

  return pdf.output({ title: `Quittance ${data.num_quittance}` });
}

// The quittance's data and the signature put on it. signature: the image signed for this quittance (null: unsigned);
// undefined: the user's saved signature.
export async function loadQuittancePrint(accessToken, record, signature) {
  const [data, signed] = await Promise.all([
    fetchQuittancePrint(accessToken, record.num_quittance),
    signature !== undefined ? { image: signature } : getMySignature(accessToken).catch(() => null), // no signature: printed without
  ]);
  return { data, signature: signed?.image || null };
}

// The quittance as a PDF file (Blob), with its logo and signature.
export async function quittancePdfBlob(data, signature, payment = paymentOf(data), edited = {}) {
  const file = companyLogo(data.compagnie.nom);
  const [logo, signed] = await Promise.all([
    file ? loadJpeg(`${process.env.PUBLIC_URL || ''}/logos/compagnies/${file}`) : null,
    signature ? loadJpeg(signature) : null,
  ]);
  return new Blob([drawQuittance(data, { logo, signature: signed }, payment, edited)], { type: 'application/pdf' });
}
