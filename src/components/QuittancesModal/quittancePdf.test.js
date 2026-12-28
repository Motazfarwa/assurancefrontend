import { ALL_MODES, amountsOf, drawQuittance, paymentOf } from './quittancePdf';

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
  ['QUITTANCE DE PRIME', 'GROUPE DES ASSURANCES DE', 'TUNISIE', '92-94 avenue H\xe9di Chaker,', '1002 Tunis \\(Belv\xe9d\xe8re\\)', 'JEMMALI WALID', '(144)', '(202501239811)',
    '(HYDRITEC SYSTEMS)', '(1.428,425)', '(40,000)', '(178,791)', '(3,000)', '(0,800)', '(1.651,016)', '(N\xb0 : 006063)', 'Pour la Compagnie',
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

test('each company prints the address the agency gave, inside the header', () => {
  // eslint-disable-next-line global-require
  const { PdfDocument } = require('../../services/pdfWriter');
  const width = new PdfDocument();
  const addresses = {
    MAGHREBIA: ['64, rue de Palestine,', '1002 Tunis'],
    ASTREE: ['45, avenue Kheireddine Pacha,', '1002 Tunis (Montplaisir)'],
    'BH ASSURANCES': ['Lotissement AFH/BC5,', 'Centre Urbain Nord, 1003 Tunis'],
    CARTE: ['Immeuble CARTE - Lot BC4,', 'Centre Urbain Nord, 1082 Tunis'],
    LLOYD: ['Immeuble Lloyd Assurances,', 'Avenue de la Monnaie,', 'Les Berges du Lac 2, 1053 Tunis'],
    GAT: ['92-94 avenue H\xe9di Chaker,', '1002 Tunis (Belv\xe9d\xe8re)'],
  };
  Object.entries(addresses).forEach(([nom, lines]) => {
    const pdf = text(drawQuittance({ ...DATA, compagnie: { ...DATA.compagnie, nom, adresse: `Adresse ${nom}`, ville: 'Tunis' } }));
    lines.forEach((line) => {
      expect(pdf).toContain(`(${line.replace(/[()]/g, (c) => `\\${c}`)})`); // ( ) are escaped in the PDF
      expect(width.textWidth(line, 11 * (277 / 705) * (72 / 25.4), true)).toBeLessThan(250 * (277 / 705)); // within the header (mm)
    });
    expect(pdf).not.toContain(`(Adresse ${nom})`);
  });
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

test('the payment printed: the mode of the règlement read from its N° pièce, its N° (no bank), or the one chosen', () => {
  expect(paymentOf(DATA)).toEqual({ mode: 'C', piece: '006063' });
  expect(text(drawQuittance(DATA))).not.toContain('(BIAT)');
  const LABELS = ['Esp\xe8ces', 'par Ch\xe8que', 'par Virement', 'par Traite', 'par Pr\xe9l\xe8vement', 'par Carte bancaire', 'Compensation ristourne'];
  // a mode chosen: only that one is printed, ticked
  const card = text(drawQuittance(DATA, {}, { mode: 'B', piece: '' }));
  expect(card).toContain('(par Carte bancaire)');
  LABELS.filter((label) => label !== 'par Carte bancaire').forEach((label) => expect(card).not.toContain(`(${label})`));
  expect(card).not.toContain('006063');
  // no mode (« — »): none printed, not the whole list
  const none = text(drawQuittance(DATA, {}, { mode: '', piece: '' }));
  LABELS.forEach((label) => expect(none).not.toContain(`(${label})`));
  expect(none).toContain('Quittance pay');
  // « Tous les modes (à cocher) »: every mode, none ticked, to tick by hand
  const all = text(drawQuittance(DATA, {}, { mode: ALL_MODES, piece: '' }));
  LABELS.forEach((label) => expect(all).toContain(`(${label})`));
  expect(all).not.toContain('(X)');
  // no règlement: the pièce entered for it (en instance) gives the mode and its N°; nothing at all: no mode
  expect(paymentOf({ ...DATA, reglements: [], pieces: [{ mode: 'C', piece: 'AB8569902' }] })).toEqual({ mode: 'C', piece: 'AB8569902' });
  expect(paymentOf({ ...DATA, reglements: [], pieces: [{ mode: 'C', piece: 'ESP STB 1012' }] })).toEqual({ mode: 'E', piece: '' });
  expect(paymentOf({ ...DATA, reglements: [], pieces: [{ mode: 'T', piece: 'T001' }] })).toEqual({ mode: 'T', piece: 'T001' });
  expect(paymentOf({ ...DATA, reglements: [], pieces: [] })).toEqual({ mode: '', piece: '' });
  expect(paymentOf({ ...DATA, pieces: [{ mode: 'T', piece: 'T001' }] })).toEqual({ mode: 'C', piece: '006063' });
  expect(text(drawQuittance(DATA, {}, { mode: 'C', piece: '778899' }))).toContain('(N\xb0 : 778899)');
  // entered as « chèque » with the real mode in the N° pièce (as the agency does)
  const of = (mode, piece) => paymentOf({ ...DATA, reglements: [{ mode, piece }] });
  expect(of('C', 'VIR09.06-2026')).toEqual({ mode: 'V', piece: 'VIR09.06-2026' });
  expect(of('C', 'ESP16.12.2026')).toEqual({ mode: 'E', piece: '' });
  expect(of('C', 'T20.12.2026')).toEqual({ mode: 'T', piece: 'T20.12.2026' });
  expect(of('C', 'PREL 12/2026')).toEqual({ mode: 'P', piece: 'PREL 12/2026' });
  expect(of('C', 'RIST 2026')).toEqual({ mode: 'R', piece: 'RIST 2026' });
  expect(of('R', '')).toEqual({ mode: 'R', piece: '' });
  expect(of('V', '1')).toEqual({ mode: 'V', piece: '1' });
  expect(of('C', 'R22026120254')).toEqual({ mode: 'C', piece: 'R22026120254' });
});

test('the amounts printed may be corrected: prime nette, taxe, prime totale', () => {
  expect(amountsOf(DATA)).toEqual({ prime_nette: 1428.425, accessoires: 40, taxes: [178.791, 3, 0.8], prime_totale: 1651.016 });
  const pdf = text(drawQuittance(DATA, {}, { mode: 'V', piece: 'VIR1' }, { prime_nette: 1000, taxe: 100, prime_totale: 1143.8 }));
  expect(pdf).toContain('(1.000,000)');
  expect(pdf).toContain('(100,000)');
  expect(pdf).toContain('(1.143,800)');
  expect(pdf).not.toContain('(1.651,016)');
});

test('the client: a société its raison sociale and adresse, a particulier its nom, prénom and adresse', () => {
  const societe = text(drawQuittance({ ...DATA, client: { nom_client: 'CORIS TUNISIE .', societe: true, nom: 'CORIS TUNISIE', prenom: '', adresse: 'RUE DU LAC' } }));
  expect(societe).toContain('(Raison sociale)');
  expect(societe).toContain('(CORIS TUNISIE)');
  expect(societe).not.toContain('(Nom)');
  expect(societe).not.toContain('(Pr\xe9nom)');
  const particulier = text(drawQuittance({ ...DATA, client: { nom_client: 'JEMMALI WALID', societe: false, nom: 'JEMMALI', prenom: 'WALID', adresse: '4 RUE OHOD' } }));
  ['(Nom)', '(JEMMALI)', '(Pr\xe9nom)', '(WALID)', '(Adresse)', '(4 RUE OHOD)'].forEach((piece) => expect(particulier).toContain(piece));
  expect(particulier).not.toContain('(Raison sociale)');
});
