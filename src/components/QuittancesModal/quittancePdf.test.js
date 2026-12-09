import { drawQuittance, paymentOf } from './quittancePdf';

const DATA = {
  num_quittance: '20261001134371',
  compagnie: { nom: 'GAT', adresse: '', ville: '', code_agence: '144', nom_agence: '' },
  police: { num_police: '202501239811' },
  validite: { du: '2026-10-01', au: '2027-03-31' },
  client: { nom_client: 'HYDRITEC SYSTEMS', societe: false, adresse: 'SAINT GOBAIN ZONE INDUSTRIELLE MEGRINE' },
  montants: { prime_nette: 1428.425, accessoires: 40, taxes: [178.791, 3, 0.8], prime_totale: 1651.016, solde: 0 },
  reglements: [{ date: '2026-10-05', mode: 'C', piece: '006063', banque: 'BIAT', montant: 1651.016 }],
  date_reglement: '2026-10-05',
};
const text = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

test('the quittance is a one-page PDF with the form of the company', () => {
  const pdf = text(drawQuittance(DATA));
  expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  expect(pdf.trim().endsWith('%%EOF')).toBe(true);
  ['QUITTANCE DE PRIME', 'GROUPE DES ASSURANCES DE', 'TUNISIE', '92-94 Avenue H\xe9di Cheker-TUNIS', 'JEMMALI WALID', '(144)', '(202501239811)',
    '(HYDRITEC SYSTEMS)', '(1.428,425)', '(40,000)', '(178,791)', '(3,000)', '(0,800)', '(1.651,016)', '(006063)', 'Pour la Compagnie',
    'Quittance pay\xe9e le : 05/10/2026', '(01)', '(10)', '(2026)', '(31)', '(03)', '(2027)'].forEach((piece) => expect(pdf).toContain(piece));
  // the xref points at each object
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  expect(pdf.slice(xref, xref + 4)).toBe('xref');
  const offsets = pdf.slice(xref).match(/^\d{10} 00000 n/gm).map((line) => Number(line.slice(0, 10)));
  offsets.forEach((offset, index) => expect(pdf.slice(offset).startsWith(`${index + 1} 0 obj
`)).toBe(true));
});

test('a company without its printed header prints its name from the database', () => {
  const pdf = text(drawQuittance({ ...DATA, compagnie: { ...DATA.compagnie, nom: 'STAR', adresse: 'Square Avenue de Paris', ville: 'Tunis' } }));
  expect(pdf).toContain('(STAR)');
  expect(pdf).toContain('(Square Avenue de Paris)');
  expect(pdf).not.toContain('JEMMALI WALID');
});

test('each company prints its own logo, a file of public/logos/compagnies', () => {
  // eslint-disable-next-line global-require
  const { COMPANY_LOGOS, companyLogo } = require('../../data/companyPrint');
  // eslint-disable-next-line global-require
  const fs = require('fs');
  expect(Object.keys(COMPANY_LOGOS).sort()).toEqual(['ASTREE', 'BH ASSURANCES', 'CARTE', 'GAT', 'LLOYD', 'MAGHREBIA']);
  Object.values(COMPANY_LOGOS).forEach((file) => expect(fs.existsSync(`public/logos/compagnies/${file}`)).toBe(true));
  expect(companyLogo(' bh assurances ')).toBe('bh.jpg');
  expect(companyLogo('STAR')).toBeNull();
});

test('the payment printed: chèque with its N° (no bank), carte bancaire, or the one chosen', () => {
  expect(paymentOf(DATA)).toEqual({ mode: 'C', piece: '006063' });
  expect(text(drawQuittance(DATA))).not.toContain('(BIAT)');
  const card = text(drawQuittance(DATA, {}, { mode: 'B', piece: '' }));
  expect(card).toContain('par Carte bancaire');
  expect(card).not.toContain('(006063)');
  expect(text(drawQuittance(DATA, {}, { mode: 'C', piece: '778899' }))).toContain('(778899)');
  expect(paymentOf({ ...DATA, reglements: [{ mode: 'V', piece: '1' }] })).toEqual({ mode: '', piece: '' });
});
