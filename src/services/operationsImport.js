import { readRows, toIsoDate, toNumber } from './bordereauParser';

// « Importer un fichier » of the états of opérations journalières: an Excel (.xlsx / .xls), CSV or PDF file with the
// état's columns (e.g. the old software's export) fills the état with its lines. Nothing is written to the database;
// only what the file holds is shown. Each état has its spec: its columns, which are amounts / dates, the column a title
// line must have, the lines kept and the totals.
const normalize = (value) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const hasDigit = (value) => /\d/.test(String(value ?? ''));

// Etat financier (Technique). key -> the column titles it is read from (normalized), the most precise first.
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
  ['beneficiaire', ['beneficiaire', 'benficiaire', 'benificiaire', 'benef']],
];

const round3 = (value) => Math.round(value * 1000) / 1000;

export const IMPORT_SPECS = {
  technique: {
    etat: 'Technique',
    columns: OPERATION_COLUMNS,
    numbers: ['prime', 'reglement', 'total'],
    dates: ['date_op', 'echeance', 'date_cheq'],
    required: 'ope',
    // only the operations (R recette, D dépense) with a date, a client or an amount: the totals, blank and title lines of
    // the file are left out (« Opé » written over two lines leaves a lone « r » under the titles)
    keep: (item) => {
      item.ope = item.ope.toUpperCase();
      return (item.ope === 'R' || item.ope === 'D') && Boolean(item.date_op || item.code_client || item.reglement || item.total);
    },
    empty: 'Aucune opération (Opé R ou D) dans le fichier.',
    totals: (items) => {
      const sumOf = (ope) => round3(items.filter((item) => item.ope === ope).reduce((sum, item) => sum + Number(item.reglement ?? item.total ?? 0), 0));
      return { total_recette: sumOf('R'), total_depense: sumOf('D') };
    },
  },
  // Etat financier des opérations journalières (Divers): entrées (R) and sorties / frais (D)
  divers: {
    etat: 'Divers',
    columns: [
      ['date_op', ['date', 'dateop', 'dateoperation']],
      ['ope', ['oper', 'ope', 'operation', 'op']],
      ['numero', ['numero', 'num', 'n']],
      ['reglement', ['reglement', 'regl', 'montant']],
      ['num_cheq', ['ncheq', 'ncheque', 'numcheq', 'cheque', 'cheq']],
      ['date_cheq', ['datecheq', 'datecheque', 'dateche']],
      ['compte', ['compte', 'banque']],
      ['beneficiaire', ['beneficiaire', 'benficiaire', 'benificiaire', 'benef']],
    ],
    numbers: ['reglement'],
    dates: ['date_op', 'date_cheq'],
    required: 'ope',
    keep: (item) => {
      item.ope = item.ope.toUpperCase();
      return (item.ope === 'R' || item.ope === 'D') && Boolean(item.date_op || item.reglement);
    },
    empty: 'Aucune opération (Opér R ou D) dans le fichier.',
    totals: (items) => {
      const sumOf = (ope) => round3(items.filter((item) => item.ope === ope).reduce((sum, item) => sum + Number(item.reglement ?? 0), 0));
      return { total_recette: sumOf('R'), total_depense: sumOf('D') };
    },
  },
  // Etat des opérations journalières (Production des polices)
  police: {
    columns: [
      ['date_mvt', ['datemvt', 'date', 'datemouvement']],
      ['num_int', ['npolice', 'numpolice', 'police', 'numint', 'contrat']],
      ['code_client', ['ccl', 'cc', 'codeclient', 'code']],
      ['nom_client', ['nomclient', 'client', 'nom', 'assure']],
      ['echeance', ['echeance', 'ech']],
      ['etat', ['etat']],
      ['risque', ['risque']],
      ['mvt', ['mvt', 'mouvement']],
    ],
    numbers: [],
    dates: ['date_mvt'], // the échéance of a police is shown as written (e.g. 01/11)
    required: 'num_int',
    keep: (item) => hasDigit(item.num_int),
    empty: 'Aucune police (N° Police) dans le fichier.',
    totals: () => ({}),
  },
  // Etat des opérations journalières (Production des quittances)
  quittance: {
    columns: [
      ['date_mvt', ['datemvt', 'date', 'datemouvement']],
      ['num_quittance', ['nquittance', 'numquittance', 'quittance', 'nquit']],
      ['num_int', ['npolice', 'numpolice', 'police', 'numint', 'contrat']],
      ['code_client', ['ccl', 'cc', 'codeclient', 'code']],
      ['nom_client', ['nomclient', 'client', 'nom', 'assure']],
      ['echeance', ['echeance', 'ech']],
      ['tc', ['tc']],
      ['periode', ['periode']],
      ['prime_total', ['primetotale', 'primetotal', 'prime', 'total']],
      ['mvt', ['mvt', 'mouvement']],
    ],
    numbers: ['prime_total'],
    dates: ['date_mvt', 'echeance'],
    required: 'num_quittance',
    keep: (item) => hasDigit(item.num_quittance),
    empty: 'Aucune quittance (N° Quittance) dans le fichier.',
    totals: () => ({}),
  },
};

// The columns of a title line: key -> its position.
function mapHeader(row, spec) {
  const titles = row.map(normalize);
  const mapping = {};
  const used = new Set();
  spec.columns.forEach(([key, names]) => {
    for (const name of names) {
      const index = titles.findIndex((title, position) => !used.has(position) && title === name);
      if (index >= 0) { mapping[key] = index; used.add(index); return; }
    }
  });
  return mapping;
}
// A title line: at least four of the état's columns, among them the one the spec requires.
const isHeader = (mapping, spec) => Object.keys(mapping).length >= 4 && mapping[spec.required] !== undefined;

// A date of the file: 25/11/2026, 25/11 (the year of the état's end), or an Excel date.
function readDate(value, year) {
  const text = String(value ?? '').trim();
  const short = text.match(/^(\d{1,2})[/.-](\d{1,2})$/);
  if (short) return `${year}-${short[2].padStart(2, '0')}-${short[1].padStart(2, '0')}`;
  return toIsoDate(value) || '';
}

// rows: the file's rows (arrays of cells). Returns { items, ...totals } as the état reads them.
export function operationsFromRows(rows, { year = new Date().getFullYear() } = {}, spec = IMPORT_SPECS.technique) {
  let headerIndex = -1;
  let mapping = {};
  for (let index = 0; index < Math.min(rows.length, 40); index += 1) {
    const candidate = mapHeader(rows[index] || [], spec);
    if (isHeader(candidate, spec)) { headerIndex = index; mapping = candidate; break; }
  }
  const titles = spec.columns.map(([, names]) => names[0]).join(', ');
  if (headerIndex < 0) throw new Error(`Colonnes introuvables : le fichier doit avoir une ligne de titres (${titles}…).`);
  const numbers = new Set(spec.numbers);
  const dates = new Set(spec.dates);
  const items = [];
  rows.slice(headerIndex + 1).forEach((row) => {
    const item = {};
    spec.columns.forEach(([key]) => {
      const value = mapping[key] === undefined ? '' : row[mapping[key]];
      if (numbers.has(key)) item[key] = toNumber(value);
      else if (dates.has(key)) item[key] = readDate(value, year);
      else item[key] = String(value ?? '').trim();
    });
    if (spec.keep(item)) items.push(item);
  });
  if (!items.length) throw new Error(spec.empty);
  return { items, ...spec.totals(items) };
}

// Every column title of the états (whatever the état imported), to tell titles written close together apart.
const ALL_TITLES = () => new Set(Object.values(IMPORT_SPECS).flatMap((spec) => spec.columns.flatMap(([, names]) => names)));

// The état financier a file is (« … OPERATIONS JOURNALIERES (Technique) »): imported in the other one, it is refused with
// a clear message instead of « Colonnes introuvables ».
export function checkEtat(texts, spec) {
  if (!spec.etat) return;
  const found = texts.join(' ').normalize('NFD').replace(/[̀-ͯ]/g, '').match(/journalieres?\s*\(\s*(technique|divers)\s*\)/i);
  if (found && found[1].toLowerCase() !== spec.etat.toLowerCase()) {
    const other = found[1][0].toUpperCase() + found[1].slice(1).toLowerCase();
    throw new Error(`Ce fichier est l’état financier « ${other} » : ouvrez Opérations journalières (${other}) pour l’importer, pas (${spec.etat}).`);
  }
}

// A line of a PDF -> its cells: pieces closer than about a letter height are one cell (« N° » + « Police »), unless
// each is a title of its own and together they are not (« Date » « Opé » « C_C » written close together).
function lineCells(line) {
  const titles = ALL_TITLES();
  const cells = [];
  line.items.forEach((item) => {
    const last = cells[cells.length - 1];
    const apart = last && titles.has(normalize(last.str)) && titles.has(normalize(item.str)) && !titles.has(normalize(`${last.str}${item.str}`));
    if (last && !apart && item.x - last.end < (line.height || 10)) { last.str += ` ${item.str}`; last.end = Math.max(last.end, item.end); }
    else cells.push({ ...item });
  });
  return cells;
}

// The lines of a PDF (pdfTextLines) -> rows as operationsFromRows reads them. Each page's title line gives the columns;
// every piece of text below it goes to the column it stands under. Rows come in the order of the spec's columns,
// under one header row, whatever the page.
export function rowsFromPdfLines(pages, spec = IMPORT_SPECS.technique) {
  const rows = [spec.columns.map(([, names]) => names[0])];
  let columns = null; // [{ start, key }] of the last title line: a column runs from its start to the next one's
  pages.forEach((lines) => {
    lines.forEach((line) => {
      const cells = lineCells(line);
      const header = mapHeader(cells.map((cell) => cell.str), spec);
      if (isHeader(header, spec)) {
        const keyOf = Object.fromEntries(Object.entries(header).map(([key, index]) => [index, key]));
        // each column starts halfway between the previous title's end and its own title's start
        columns = cells.map((cell, index) => ({ start: index ? (cells[index - 1].end + cell.x) / 2 : -Infinity, key: keyOf[index] || null }));
        return;
      }
      if (!columns) return;
      const values = {};
      const columnAt = (x) => columns.filter((candidate) => candidate.start <= x).pop();
      const put = (column, str) => { if (column.key) values[column.key] = values[column.key] ? `${values[column.key]} ${str}` : str; };
      line.items.forEach((item) => {
        const column = columnAt((item.x + item.end) / 2);
        // two cells written as one piece (« 235.516 ESP0112.2026 »: the Total, then the N° Chèque): the amount it starts
        // with goes to the column it starts in
        const first = columnAt(item.x);
        const split = first !== column && item.str.match(/^(-?\d{1,3}(?:[ .]\d{3})*[.,]\d{1,3})\s+(\S.*)$/);
        if (split) { put(first, split[1]); put(column, split[2]); } else put(column, item.str);
      });
      rows.push(spec.columns.map(([key]) => values[key] ?? ''));
    });
  });
  if (!columns) throw new Error(pages.some((lines) => lines.length)
    ? 'Colonnes introuvables : le PDF doit avoir la ligne de titres de l’état.'
    : 'Ce PDF ne contient pas de texte (document scanné) : importez le PDF exporté par le logiciel ou un fichier Excel.');
  return rows;
}

// An Excel (.xlsx / .xls), CSV or PDF file -> the état's lines.
export async function readOperationsFile(file, options, spec = IMPORT_SPECS.technique) {
  if (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf') {
    const { pdfTextLines } = await import('./pdfText');
    const pages = await pdfTextLines(file);
    checkEtat(pages.flat().slice(0, 40).map((line) => line.items.map((item) => item.str).join(' ')), spec);
    return operationsFromRows(rowsFromPdfLines(pages, spec), options, spec);
  }
  const rows = await readRows(file);
  checkEtat(rows.slice(0, 15).map((row) => (row || []).join(' ')), spec);
  return operationsFromRows(rows, options, spec);
}
