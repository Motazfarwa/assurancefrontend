import { AGENCY_INFO } from '../../data/agencyInfo';
import { PdfDocument } from '../../services/pdfWriter';
import { DEFAULT_SINISTRE_MESSAGE, fillTemplate } from '../../data/messageTemplates';

// The accusé of a claim declared, as sent to the client (A4 portrait): the agency, the dossier, the insured and its
// police, the nature of the claim and the adverse party. Never printed: the montants, the expert, the responsabilité
// (not decided yet when the claim is declared) and the observation (internal notes).
const MARGIN = 14;
const WIDTH = 210;
const date = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');
// « 2026-12-25T14:30 » → « 25/12/2026 à 14:30 » (no hour typed: the date only)
export const dateHeure = (value) => {
  const text = String(value || '');
  const hour = text.slice(11, 16);
  return text ? `${date(text)}${hour && hour !== '00:00' ? ` à ${hour}` : ''}` : '';
};

// The lines of a text cut to a width (words kept whole; a word longer than the width is cut).
function wrap(pdf, value, width, size) {
  const lines = [];
  String(value || '').split(/\r?\n/).forEach((paragraph) => {
    let line = '';
    paragraph.split(/\s+/).filter(Boolean).forEach((word) => {
      const next = line ? `${line} ${word}` : word;
      if (pdf.textWidth(next, size) <= width) { line = next; return; }
      if (line) lines.push(line);
      line = word;
      while (pdf.textWidth(line, size) > width) {
        let cut = line.length - 1;
        while (cut > 1 && pdf.textWidth(line.slice(0, cut), size) > width) cut -= 1;
        lines.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    });
    if (line) lines.push(line);
  });
  return lines;
}

// sinistre: { numero, numeroCompagnie, dateSinistre, dateSaisie, lieu, client: { code, nom }, police, immatriculation,
// compagnie, branche, type, garantie, typeDegats, degats, tiers, compagnieAdverse, numeroAdverse }; jour: dd/mm/yyyy.
export function drawSinistre(sinistre, jour) {
  const pdf = new PdfDocument({ width: WIDTH, height: 297 });
  const right = WIDTH - MARGIN;
  let y = MARGIN + 4;

  pdf.text(AGENCY_INFO.nom, MARGIN, y, { size: 13, bold: true });
  [AGENCY_INFO.adresse, AGENCY_INFO.ville, [AGENCY_INFO.telephone, AGENCY_INFO.telephone2].filter(Boolean).join(' · ')].filter(Boolean)
    .forEach((line, index) => pdf.text(line, MARGIN, y + 5.5 + index * 4.6, { size: 9.5 }));
  pdf.text(`Le ${jour}`, right, y, { size: 10, align: 'right' });
  y += 26;
  pdf.text('DÉCLARATION DE SINISTRE', WIDTH / 2, y, { size: 16, bold: true, align: 'center' });
  pdf.text(`Dossier N° ${sinistre.numero}`, WIDTH / 2, y + 7, { size: 11.5, bold: true, align: 'center' });
  y += 16;

  // a box of label / value pairs, two per row; a long value (dégâts) takes the full width
  const section = (title, pairs) => {
    const shown = pairs.filter(([, value]) => String(value ?? '').trim());
    if (!shown.length) return;
    const half = (right - MARGIN) / 2;
    const rows = [];
    let pending = null;
    shown.forEach((pair) => {
      if (pair[2] === 'full') { if (pending) { rows.push([pending]); pending = null; } rows.push([pair]); return; }
      if (pending) { rows.push([pending, pair]); pending = null; } else pending = pair;
    });
    if (pending) rows.push([pending]);
    const heights = rows.map((row) => (row[0][2] === 'full' ? 5 + wrap(pdf, row[0][1], right - MARGIN - 6, 10).length * 4.6 : 10));
    const height = 8 + heights.reduce((sum, value) => sum + value, 0) + 2;
    pdf.rect(MARGIN, y, right - MARGIN, height, 0.3);
    pdf.text(title, MARGIN + 3, y + 5.5, { size: 10.5, bold: true, color: [0.12, 0.43, 0.39] });
    let at = y + 8;
    rows.forEach((row, index) => {
      row.forEach(([label, value, kind], column) => {
        const x = MARGIN + 3 + column * half;
        pdf.text(label, x, at + 3.6, { size: 8, color: [0.35, 0.42, 0.47] });
        if (kind === 'full') wrap(pdf, value, right - MARGIN - 6, 10).forEach((line, n) => pdf.text(line, x, at + 8 + n * 4.6, { size: 10 }));
        else pdf.text(String(value), x, at + 8, { size: 10, bold: kind === 'bold' });
      });
      at += heights[index];
    });
    y += height + 5;
  };

  section('Dossier', [
    ['N° sinistre agence', sinistre.numero, 'bold'], ['N° sinistre compagnie', sinistre.numeroCompagnie],
    ['Date et heure du sinistre', dateHeure(sinistre.dateSinistre)], ['Date de déclaration', date(sinistre.dateSaisie)],
    ['Lieu du sinistre', sinistre.lieu, 'full'],
  ]);
  section('Assuré et police', [
    ['Assuré', [sinistre.client?.code, sinistre.client?.nom].filter(Boolean).join(' · '), 'bold'], ['N° police', sinistre.police],
    ['Compagnie', sinistre.compagnie], ['Branche', sinistre.branche], ['Immatriculation', sinistre.immatriculation],
  ]);
  section('Nature du sinistre', [
    ['Type de sinistre', sinistre.type], ['Garantie', sinistre.garantie], ['Type de dégâts', sinistre.typeDegats],
    ['Dégâts', sinistre.degats, 'full'],
  ]);
  section('Partie adverse', [
    ['Tiers', sinistre.tiers], ['Compagnie adverse', sinistre.compagnieAdverse], ['N° sinistre adverse', sinistre.numeroAdverse],
  ]);

  wrap(pdf, 'Votre déclaration de sinistre a bien été enregistrée par notre cabinet. Nous assurons le suivi de votre dossier auprès de la compagnie et vous tiendrons informé de son évolution. Merci de nous transmettre toute pièce utile (constat, photos, factures, devis) en rappelant le N° de dossier.', right - MARGIN, 9.5)
    .forEach((line, index) => pdf.text(line, MARGIN, y + 4 + index * 4.6, { size: 9.5 }));
  pdf.text(`Dossier N° ${sinistre.numero} · ${AGENCY_INFO.nom}`, WIDTH / 2, 297 - MARGIN + 4, { size: 8, align: 'center', color: [0.35, 0.42, 0.47] });
  return pdf.output({ title: `Déclaration de sinistre ${sinistre.numero}` });
}

// The values of the codes of the message « Sinistre » (module « Messages types »); lang 'it': the words in Italian.
export function sinistreVars({ numero, dateSinistre, police, immatriculation, compagnie, client }, lang = 'fr') {
  const it = lang === 'it';
  return {
    client: client?.nom || '', numero, date_sinistre: it ? dateHeure(dateSinistre).replace(' à ', ' alle ') : dateHeure(dateSinistre),
    police: police || '', immatriculation: immatriculation || '', compagnie: compagnie || '',
    police_vehicule: [police && (it ? `la sua polizza N° ${police}` : `votre police N° ${police}`), immatriculation && (it ? `veicolo ${immatriculation}` : `véhicule ${immatriculation}`)].filter(Boolean).join(', '),
  };
}
// The default message of a claim, filled.
export function sinistreMessage(sinistre) {
  return fillTemplate(DEFAULT_SINISTRE_MESSAGE, sinistreVars(sinistre));
}
