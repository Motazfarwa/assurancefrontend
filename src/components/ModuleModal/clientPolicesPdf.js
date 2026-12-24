import { AGENCY_INFO } from '../../data/agencyInfo';
import { PdfDocument } from '../../services/pdfWriter';

// The list of the polices of a client, as sent to the client (A4 landscape, as many pages as needed): the agency, the
// client, then N° police, compagnie, branche, risque, immatriculation, effet, échéance, expiration and prime totale.
// The commission and the observation (internal notes, codes…) are never printed.
const MARGIN = 10;
const COLUMNS = [
  ['num_police', 'N° Police', 32], ['nom_compagnie', 'Compagnie', 34], ['nom_branche', 'Branche', 40], ['risque', 'Risque', 61],
  ['num_imat', 'Immatriculation', 26], ['effet', 'Effet', 20], ['echeance', 'Échéance', 18], ['expiration', 'Expiration', 21], ['prime_total', 'Prime totale', 25],
];
const ROW = 6.2;
const date = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
export const amount = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const rounded = Math.round(Number(value) * 1000) / 1000;
  const [whole, decimals] = Math.abs(rounded).toFixed(3).split('.');
  return `${rounded < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`;
};
const cell = (police, key) => {
  const value = police[key];
  if (key === 'effet' || key === 'expiration') return date(value);
  if (key === 'prime_total') return amount(value);
  return String(value ?? '').trim();
};

// client: { code, nom }; titre: « Les polices en vigueur »…; jour: the date printed (dd/mm/yyyy).
export function drawClientPolices({ client, polices, titre, jour }) {
  const pdf = new PdfDocument({ width: 297, height: 210 });
  const right = 297 - MARGIN;
  // a text cut to the width of its column
  const fit = (value, width, size, bold) => {
    let text = String(value || '');
    if (pdf.textWidth(text, size, bold) <= width) return text;
    while (text && pdf.textWidth(`${text}…`, size, bold) > width) text = text.slice(0, -1);
    return `${text}…`;
  };
  const perFirst = 22;
  const perNext = 26;
  const pages = polices.length <= perFirst ? 1 : 1 + Math.ceil((polices.length - perFirst) / perNext);
  let y = 0;

  const head = (page) => {
    if (page > 1) pdf.addPage();
    y = MARGIN + 4;
    if (page === 1) {
      pdf.text(AGENCY_INFO.nom, MARGIN, y, { size: 13, bold: true });
      [AGENCY_INFO.adresse, AGENCY_INFO.ville, [AGENCY_INFO.telephone, AGENCY_INFO.telephone2].filter(Boolean).join(' · ')].filter(Boolean)
        .forEach((line, index) => pdf.text(line, MARGIN, y + 5.5 + index * 4.6, { size: 9.5 }));
      pdf.text(titre, right, y, { size: 15, bold: true, align: 'right' });
      pdf.text(`Au ${jour}`, right, y + 6, { size: 10, align: 'right' });
      pdf.text(`Client : ${client.code} ${client.nom}`.trim(), right, y + 12, { size: 11, bold: true, align: 'right' });
      y += 27;
    } else {
      pdf.text(`${titre} · ${client.nom}`, MARGIN, y, { size: 10, bold: true });
      y += 5;
    }
    // the header of the table
    pdf.line(MARGIN, y, right, y, 0.3);
    let x = MARGIN;
    COLUMNS.forEach(([key, label, width]) => {
      pdf.text(label, key === 'prime_total' ? x + width - 1.5 : x + 1.5, y + 4.4, { size: 9, bold: true, align: key === 'prime_total' ? 'right' : 'left' });
      x += width;
    });
    y += ROW;
    pdf.line(MARGIN, y, right, y, 0.3);
  };
  const foot = (page) => pdf.text(`Page ${page} / ${pages}`, right, 210 - MARGIN + 3, { size: 8.5, align: 'right' });

  let page = 1;
  head(page);
  let onPage = 0;
  polices.forEach((police) => {
    if (onPage === (page === 1 ? perFirst : perNext)) {
      foot(page);
      page += 1;
      head(page);
      onPage = 0;
    }
    let x = MARGIN;
    COLUMNS.forEach(([key, , width]) => {
      const number = key === 'prime_total';
      pdf.text(fit(cell(police, key), width - 3, 9, key === 'num_police'), number ? x + width - 1.5 : x + 1.5, y + 4.4, { size: 9, bold: key === 'num_police', align: number ? 'right' : 'left' });
      x += width;
    });
    y += ROW;
    pdf.line(MARGIN, y, right, y, 0.1);
    onPage += 1;
  });
  if (!polices.length) { pdf.text('Aucune police.', MARGIN + 1.5, y + 5, { size: 10 }); y += ROW; }
  // the total of the primes, after the last line
  const total = polices.reduce((sum, police) => sum + Number(police.prime_total || 0), 0);
  pdf.text(`${polices.length} police(s)`, MARGIN + 1.5, y + 5, { size: 9.5, bold: true });
  pdf.text(`Total : ${amount(total)}`, right - 1.5, y + 5, { size: 9.5, bold: true, align: 'right' });
  foot(page);
  return pdf.output({ title: `${titre} – ${client.nom}` });
}
