import { IMPORT_SPECS, checkEtat, operationsFromRows, rowsFromPdfLines } from './operationsImport';

test('the état is filled with the operations of the file, its totals read from Règlement', () => {
  const rows = [
    ['ETAT FINANCIER DES OPERATIONS JOURNALIERES (Technique)'],
    ['Date', 'Opé', 'C_C', 'Nom Client', 'N° Police', 'Echéance', 'TC', 'Prime', 'Règlement', 'Total', 'N° Chèq', 'Date Chè', 'Compte', 'N° Sin/Rist', 'Bénéficiaire'],
    ['25/11', 'R', '4477', 'MIDANI NEJLA', '6320245109', '01/11/2026', 'T11/2026', '100.000', '100.000', '100.000', 'Prelev112026', '25/11/2026', 'CARTE ATTIJ 21', '', ''],
    ['25/11', 'R', '1464', 'BEN MBAREK ALYA', '011201513572', '24/10/2026', 'T10/2026', '415.291', '218.291', '218.291', 'BT9648003', '25/11/2026', 'GAT ATTIJ 9232', '', ''],
    ['', '', '', '', '', '', '', '', 'Total Recette:', '318.291'],
  ];
  const result = operationsFromRows(rows, { year: 2026 });
  expect(result.items).toHaveLength(2);
  expect(result.items[0]).toMatchObject({ date_op: '2026-11-25', ope: 'R', code_client: '4477', nom_client: 'MIDANI NEJLA', num_police: '6320245109', echeance: '2026-11-01', reglement: 100, compte: 'CARTE ATTIJ 21' });
  expect(result.total_recette).toBe(318.291);
  expect(result.total_depense).toBe(0);
});

test('a file without the état columns is refused', () => {
  expect(() => operationsFromRows([['a', 'b'], ['1', '2']])).toThrow(/Colonnes introuvables/);
});

// A PDF line: pieces of text at x positions (width ~ 5 per letter).
const pdfLine = (y, pieces) => ({ y, height: 8, items: pieces.map(([x, str]) => ({ x, end: x + str.length * 5, str })) });

test('a PDF (text layer) is read by column position, on every page', () => {
  const header = (y) => pdfLine(y, [[20, 'Date'], [70, 'Opé'], [110, 'C_C'], [160, 'Nom'], [181, 'Client'], [260, 'N°'], [273, 'Police'], [340, 'Echéance'], [400, 'TC'], [440, 'Prime'], [500, 'Règlement'], [570, 'Total'], [620, 'N° Chèq'], [690, 'Date Chè'], [760, 'Compte'], [840, 'N° Sin/Rist'], [910, 'Bénéficiaire']]);
  const pages = [
    [
      pdfLine(800, [[300, 'Etat financier des opérations journalières (Technique)']]),
      header(760),
      pdfLine(740, [[15, '25/11'], [72, 'R'], [108, '4477'], [150, 'MIDANI'], [185, 'NEJLA'], [255, '6320245109'], [335, '01/11/2026'], [395, 'T11/2026'], [440, '100,000'], [505, '100,000'], [568, '100,000'], [610, 'Prelev112026'], [688, '25/11/2026'], [750, 'CARTE ATTIJ 21']]),
    ],
    [
      header(760),
      pdfLine(740, [[15, '26/11'], [72, 'D'], [108, '1464'], [150, 'BEN MBAREK ALYA'], [255, '011201513572'], [505, '50,500'], [568, '50,500']]),
      pdfLine(720, [[20, 'Total recette : 100,000']]),
    ],
  ];
  const result = operationsFromRows(rowsFromPdfLines(pages), { year: 2026 });
  expect(result.items).toHaveLength(2);
  expect(result.items[0]).toMatchObject({ date_op: '2026-11-25', ope: 'R', code_client: '4477', nom_client: 'MIDANI NEJLA', num_police: '6320245109', echeance: '2026-11-01', tc: 'T11/2026', reglement: 100, num_cheq: 'Prelev112026', date_cheq: '2026-11-25', compte: 'CARTE ATTIJ 21' });
  expect(result.items[1]).toMatchObject({ ope: 'D', nom_client: 'BEN MBAREK ALYA', reglement: 50.5 });
  expect(result.total_recette).toBe(100);
  expect(result.total_depense).toBe(50.5);
});

test('a scanned PDF (no text) is refused with a clear message', () => {
  expect(() => rowsFromPdfLines([[]])).toThrow(/scanné/);
});

test('the production des polices état is filled from an Excel file', () => {
  const rows = [
    ['Etat des opérations journalières (Production des polices)'],
    ['Date Mvt', 'N° Police', 'C_Cl', 'Nom_Client', 'Echéance', 'Etat', 'Risque', 'Mvt'],
    ['01/12/2026', '011201820263', '1464', 'BEN MBAREK ALYA', '01/11', 'En cours', 'AUTO', 'Modification'],
    ['01/12/2026', '666202400007', '4477', 'MIDANI NEJLA', '24/10', 'En cours', 'AUTO', 'Création'],
    ['2 opération(s)'],
  ];
  const result = operationsFromRows(rows, { year: 2026 }, IMPORT_SPECS.police);
  expect(result.items).toHaveLength(2);
  expect(result.items[0]).toEqual({ date_mvt: '2026-12-01', num_int: '011201820263', code_client: '1464', nom_client: 'BEN MBAREK ALYA', echeance: '01/11', etat: 'En cours', risque: 'AUTO', mvt: 'Modification' });
  expect(result.items[1].mvt).toBe('Création');
});

test('the production des polices état is filled from a PDF', () => {
  const pages = [[
    pdfLine(760, [[40, 'Date Mvt'], [140, 'N° Police'], [230, 'C_Cl'], [300, 'Nom_Client'], [400, 'Echéance'], [470, 'Etat'], [530, 'Risque'], [600, 'Mvt']]),
    pdfLine(740, [[20, '01/12/2026'], [120, '011201820263'], [230, '1464'], [280, 'BEN MBAREK ALYA'], [400, '01/11'], [600, 'Modification']]),
    pdfLine(720, [[20, '2 opération(s)']]),
  ]];
  const result = operationsFromRows(rowsFromPdfLines(pages, IMPORT_SPECS.police), { year: 2026 }, IMPORT_SPECS.police);
  expect(result.items).toEqual([{ date_mvt: '2026-12-01', num_int: '011201820263', code_client: '1464', nom_client: 'BEN MBAREK ALYA', echeance: '01/11', etat: '', risque: '', mvt: 'Modification' }]);
});

test('the Crystal Reports état: titles written close together, « Opé » wrapped, Total and N° Chèque in one piece', () => {
  const { groupLines } = require('./pdfText');
  const piece = (x, y, str, height = 9) => ({ x, y, height, end: x + str.length * 4.5, str });
  const lines = groupLines([
    piece(24, 410.7, 'Date'), piece(47.6, 411.5, 'Opé'), piece(65.6, 410.7, 'C_C'), piece(116, 410.7, 'Nom Client'),
    piece(196, 410.7, 'N° Police'), piece(247, 410, 'Echéance'), piece(300, 410.7, 'TC'), piece(338, 410.7, 'Prime'),
    piece(381, 412, 'Reglement'), piece(439, 410, 'Total'), piece(484, 410, 'N° Chéq'), piece(529, 410.7, 'Date Che'),
    piece(587, 410.7, 'Compte'), piece(643, 411.5, 'N° Sin/Rist'), piece(698, 411.5, 'Benificiaire'),
    piece(47.6, 400.1, 'r'),
    piece(22, 397.1, '01/12', 8), piece(52, 397.1, 'R', 8), piece(65.6, 397.1, '1000', 8), piece(86, 396.5, 'CLIENT TEST', 8),
    piece(191, 397.1, '011200000001', 8), piece(399, 396.9, '100.000', 8), piece(445, 397.1, '100.000 ESP01122026', 8),
    piece(530, 396.6, '01/12/2026', 8), piece(570, 396.8, 'GAT ATTIJ 9232', 8),
    piece(365, 272, 'Total Recette:', 10), piece(432, 272, '100.000', 10),
  ]);
  expect(lines.map((line) => line.items[0].str)).toEqual(['Date', 'r', '01/12', 'Total Recette:']);
  const result = operationsFromRows(rowsFromPdfLines([lines]), { year: 2026 });
  expect(result.items).toEqual([expect.objectContaining({
    date_op: '2026-12-01', ope: 'R', code_client: '1000', nom_client: 'CLIENT TEST', num_police: '011200000001',
    reglement: 100, total: 100, num_cheq: 'ESP01122026', date_cheq: '2026-12-01', compte: 'GAT ATTIJ 9232',
  })]);
  expect(result.total_recette).toBe(100);
});

test('the Divers état is read from its file', () => {
  const rows = [
    ['Date', 'Opér', 'Numéro', 'Règlement', 'N° Chèq', 'Date Chèq', 'Compte', 'Bénéficiaire'],
    ['04/12/2026', 'D', '12', '150,500', 'CHQ1', '04/12/2026', 'ATTIJARI GAT', 'STEG'],
    ['04/12/2026', 'R', '3', '20,000', '', '', 'CAISSE', 'REMBOURSEMENT'],
    ['', '', '', '', '', '', '', ''],
  ];
  const result = operationsFromRows(rows, { year: 2026 }, IMPORT_SPECS.divers);
  expect(result.items).toEqual([
    expect.objectContaining({ date_op: '2026-12-04', ope: 'D', numero: '12', reglement: 150.5, num_cheq: 'CHQ1', compte: 'ATTIJARI GAT', beneficiaire: 'STEG' }),
    expect.objectContaining({ ope: 'R', reglement: 20, beneficiaire: 'REMBOURSEMENT' }),
  ]);
  expect(result.total_depense).toBe(150.5);
  expect(result.total_recette).toBe(20);
});

test('a file of the other état financier is refused with a clear message', () => {
  const texts = ['Cabinet', 'ETAT FINANCIER DES OPERATIONS JOURNALIERES (Technique)', 'Période du 01/12/2026 au 01/12/2026'];
  expect(() => checkEtat(texts, IMPORT_SPECS.divers)).toThrow('Ce fichier est l’état financier « Technique » : ouvrez Opérations journalières (Technique) pour l’importer, pas (Divers).');
  expect(() => checkEtat(texts, IMPORT_SPECS.technique)).not.toThrow();
  expect(() => checkEtat(['Etat financier des opérations journalières (Divers)'], IMPORT_SPECS.technique)).toThrow(/« Divers »/);
  expect(() => checkEtat(['Production des polices'], IMPORT_SPECS.divers)).not.toThrow();
});
