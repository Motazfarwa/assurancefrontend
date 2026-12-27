/* global BigInt */
// The amounts and the accounts as they are written on an ordre de virement.

const UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix sept', 'dix huit', 'dix neuf'];
const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre vingt', 'quatre vingt'];

function underHundred(value, last) {
  if (value < 20) return UNITS[value];
  const ten = Math.floor(value / 10);
  const rest = ten === 7 || ten === 9 ? value - (ten - 1) * 10 : value % 10;
  if (!rest) return ten === 8 && last ? 'quatre vingts' : TENS[ten];
  return `${TENS[ten]}${(rest === 1 || rest === 11) && ten < 8 ? ' et' : ''} ${UNITS[rest]}`;
}

// last: nothing follows (cent and vingt then take their s: deux cents, but deux cent mille)
function underThousand(value, last) {
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const words = [];
  if (hundreds === 1) words.push('cent');
  if (hundreds > 1) words.push(`${UNITS[hundreds]} cent${!rest && last ? 's' : ''}`);
  if (rest || !hundreds) words.push(underHundred(rest, last));
  return words.join(' ');
}

// A whole number in French words, without hyphens, each word capitalised as on the agency's letters: « Vingt Sept Mille ».
export function inWords(value) {
  const millions = Math.floor(value / 1e6);
  const thousands = Math.floor((value % 1e6) / 1000);
  const rest = value % 1000;
  const words = [];
  if (millions) words.push(`${underThousand(millions, true)} million${millions > 1 ? 's' : ''}`);
  if (thousands) words.push(thousands === 1 ? 'mille' : `${underThousand(thousands, false)} mille`);
  if (rest || !words.length) words.push(underThousand(rest, true));
  return words.join(' ').split(' ').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

const millimesOf = (amount) => Math.round(Number(amount) * 1000);

// 27200.528 -> « 27 200,528 »
export function plainAmount(amount) {
  const total = millimesOf(amount);
  return `${String(Math.floor(total / 1000)).replace(/\B(?=(\d{3})+$)/g, ' ')},${String(total % 1000).padStart(3, '0')}`;
}

// 27200.528 -> « Vingt Sept Mille Deux Cents Dinars ,528 Millimes (27 200,528) DT »
export function amountSentence(amount) {
  const total = millimesOf(amount);
  return `${inWords(Math.floor(total / 1000))} Dinars ,${String(total % 1000).padStart(3, '0')} Millimes (${plainAmount(amount)}) DT`;
}

export const digitsOf = (value) => String(value || '').replace(/\D/g, '');
// The key of a Tunisian RIB (its last 2 digits), from its 18 first digits.
const ribKey = (first) => String(97 - Number((BigInt(first) * BigInt(100)) % BigInt(97))).padStart(2, '0');
export const ribOk = (value) => {
  const rib = String(value || '').replace(/\s/g, '');
  return /^\d{20}$/.test(rib) && ribKey(rib.slice(0, 18)) === rib.slice(18);
};
export const ibanOk = (value) => {
  const iban = String(value || '').replace(/\s/g, '').toUpperCase();
  return iban.startsWith('TN59') && ribOk(iban.slice(4));
};

// The whole RIB of an agency account from its N° in « Gestion des banques », where the accounts Attijari are written
// without the code of the bank (04) and sometimes without the key: 076 161 00942492 32 -> 04 076 161 0094249232 37.
// '' when it cannot be completed for sure (another bank, another way of writing it).
export function completeRib(number, isAttijari) {
  const digits = digitsOf(number);
  if (ribOk(digits)) return digits;
  if (!isAttijari) return '';
  if (digits.length === 16 && digits.startsWith('076161')) return `04${digits}${ribKey(`04${digits}`)}`;
  return ['04', '040', '04076'].map((start) => start + digits).find(ribOk) || '';
}

export const showRib = (value) => digitsOf(value).replace(/^(\d{2})(\d{3})(\d{3})(\d{10})(\d{2})$/, '$1 $2 $3 $4 $5');
// A RIB written by 4 digits, as on the mémoire de règlement and in Gestion des banques: 0407 6161 0094 9922 1163.
export const ribBy4 = (value) => (digitsOf(value).match(/.{1,4}/g) || []).join(' ');
// The RIB of an account kept as its IBAN (TN59 + the 20 digits of the RIB); a RIB typed is kept as that IBAN.
export const ribOfIban = (value) => {
  const text = String(value || '').replace(/\s/g, '').toUpperCase();
  return digitsOf(text.startsWith('TN59') ? text.slice(4) : text);
};
export const ibanOfRib = (value) => (digitsOf(value) ? `TN59${digitsOf(value).slice(0, 20)}` : '');
// MAGHREBIA (3) and BH (14): the RS on the commission is kept from the solde and transferred apart (to the agency, then by
// the agency to the compagnie): the montant à verser to the compagnie is its solde less that RS.
export const RS_APART = ['3', '14'];
export const rsApartOf = (codeCompagnie) => RS_APART.includes(String(codeCompagnie ?? '').trim());

// The payee's account as the agency's Word letters write it: « TN59 040761610095194965 88 » (the key apart).
export const letterIban = (value) => { const rib = ribOfIban(value); return rib.length === 20 ? `TN59 ${rib.slice(0, 18)} ${rib.slice(18)}` : rib; };
export const showIban = (value) => String(value || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
