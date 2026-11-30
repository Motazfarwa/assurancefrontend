import { operationsFromRows } from './operationsImport';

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
