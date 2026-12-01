import { operationsFromRows, rowsFromPdfLines } from './operationsImport';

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
