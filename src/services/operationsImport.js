import { readRows, toIsoDate, toNumber } from './bordereauParser';

// « Importer un fichier » of the Etat financier des opérations journalières (Technique): an Excel (.xlsx / .xls) or CSV
// file with the état's columns (Date, Opé, C_C, Nom Client, N° Police, Echéance, TC, Prime, Règlement, Total, N° Chèq,
// Date Chè, Compte, N° Sin/Rist, Bénéficiaire), e.g. the old software's export, fills the état with its lines. Nothing is
// written to the database; only what the file holds is shown.
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

// key -> the column titles it is read from (normalized), the most precise first
export const OPERATION_COLUMNS = [
  ['date_op', ['date', 'dateop', 'dateoperation']],
  ['ope', ['ope', 'oper', 'operation', 'op']],
  ['code_client', ['cc', 'ccl', 'codeclient', 'code']],
  ['nom_client', ['nomclient', 'client', 'nom', 'assure']],
  ['num_police', ['npolice', 'numpolice', 'police', 'contrat']],
  ['echeance', ['echeance', 'ech']],
  ['tc', ['tc']],
  ['prime', ['prime']],
  ['reglement', ['reglement', 'regl', 'montant']],
  ['total', ['total']],
  ['num_cheq', ['ncheq', 'ncheque', 'numcheq', 'cheque', 'cheq']],
  ['date_cheq', ['datecheq', 'datecheque', 'dateche']],
  ['compte', ['compte', 'banque']],
  ['sin_rist', ['nsinrist', 'sinrist', 'sinistre', 'ristourne']],
  ['beneficiaire', ['beneficiaire', 'benficiaire', 'benef']],
];
const NUMBERS = new Set(['prime', 'reglement', 'total']);
const DATES = new Set(['date_op', 'echeance', 'date_cheq']);

// The header row: the first row naming at least four of the état's columns.
function mapHeader(row) {
  const titles = row.map(normalize);
  const mapping = {};
  const used = new Set();
  OPERATION_COLUMNS.forEach(([key, names]) => {
    for (const name of names) {
      const index = titles.findIndex((title, position) => !used.has(position) && title === name);
      if (index >= 0) { mapping[key] = index; used.add(index); return; }
    }
  });
  return mapping;
}

// A date of the file: 25/11/2026, 25/11 (the year of the état's end), or an Excel date.
function readDate(value, year) {
  const text = String(value ?? '').trim();
  const short = text.match(/^(\d{1,2})[/.-](\d{1,2})$/);
  if (short) return `${year}-${short[2].padStart(2, '0')}-${short[1].padStart(2, '0')}`;
  return toIsoDate(value) || '';
}

// rows: the file's rows (arrays of cells). Returns { items, total_recette, total_depense } as the état reads them.
export function operationsFromRows(rows, { year = new Date().getFullYear() } = {}) {
  let headerIndex = -1;
  let mapping = {};
  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const candidate = mapHeader(rows[index] || []);
    if (Object.keys(candidate).length >= 4 && candidate.ope !== undefined) { headerIndex = index; mapping = candidate; break; }
  }
  if (headerIndex < 0) throw new Error('Colonnes introuvables : le fichier doit avoir une ligne de titres (Date, Opé, C_C, Nom Client, N° Police, Règlement…).');
  const items = [];
  rows.slice(headerIndex + 1).forEach((row) => {
    const item = {};
    OPERATION_COLUMNS.forEach(([key]) => {
      const value = mapping[key] === undefined ? '' : row[mapping[key]];
      if (NUMBERS.has(key)) item[key] = toNumber(value);
      else if (DATES.has(key)) item[key] = readDate(value, year);
      else item[key] = String(value ?? '').trim();
    });
    item.ope = item.ope.toUpperCase();
    // only the operations (R recette, D dépense): the totals, blank and title lines of the file are left out
    if (item.ope === 'R' || item.ope === 'D') items.push(item);
  });
  if (!items.length) throw new Error('Aucune opération (Opé R ou D) dans le fichier.');
  const sumOf = (ope) => Math.round(items.filter((item) => item.ope === ope).reduce((sum, item) => sum + Number(item.reglement ?? item.total ?? 0), 0) * 1000) / 1000;
  return { items, total_recette: sumOf('R'), total_depense: sumOf('D') };
}

export async function readOperationsFile(file, options) {
  return operationsFromRows(await readRows(file), options);
}
