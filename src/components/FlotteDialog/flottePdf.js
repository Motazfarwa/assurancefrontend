import { AGENCY_INFO } from '../../data/agencyInfo';
import { PdfDocument } from '../../services/pdfWriter';
import { amount } from '../ModuleModal/clientPolicesPdf';

// The polices flotte of a client, as sent to the client (A4 landscape): the agency and the client, then each police flotte
// on a page of its own (N°, compagnie, effet, risque) with the vehicles in its fleet: immatriculation, marque, assuré,
// police fictive, garanties, entrée and prime totale, and the total of the police. The commission and the observations
// are never printed.
const MARGIN = 10;
const ROW = 6.2;
const COLUMNS = [
  ['ordre', 'N°', 12], ['num_imat', 'Immatriculation', 28], ['marque', 'Marque', 30], ['assure', 'Assuré', 90],
  ['police_fictive', 'Police fictive', 30], ['garanties', 'Garanties', 40], ['effet', 'Entrée', 20], ['prime_total', 'Prime totale', 27],
];
const date = (value) => (value ? String(value).slice(0, 10).split('-').reverse().join('/') : '');

// The garanties of a vehicle as shown in the fleet window: Tous risques, Dommages cumulés.
export const garantiesOf = (vehicle) => [vehicle.tous_risque && 'Tous risques', vehicle.dommages_cumules && 'Dommages cumulés'].filter(Boolean).join(', ');
// The vehicles printed for a police: those in the fleet today, in their order.
export const vehiclesInFleet = (fleet) => (fleet.vehicules || []).filter((vehicle) => vehicle.actif)
  .sort((a, b) => String(a.ordre || '').localeCompare(String(b.ordre || ''), 'fr', { numeric: true }));
const totalOf = (vehicles) => vehicles.reduce((sum, vehicle) => sum + Number(vehicle.prime_total || 0), 0);

const cell = (vehicle, key) => {
  if (key === 'assure') return [vehicle.code_client, vehicle.nom_client].filter(Boolean).join(' ');
  if (key === 'garanties') return garantiesOf(vehicle);
  if (key === 'effet') return date(vehicle.effet);
  if (key === 'prime_total') return amount(vehicle.prime_total);
  return String(vehicle[key] ?? '').trim();
};

// client: { code, nom }; fleets: the fleet of each police ({ contrat, vehicules }, as the API gives it); jour: dd/mm/yyyy.
export function drawClientFleets({ client, fleets, jour, titre = 'Polices flotte' }) {
  const pdf = new PdfDocument({ width: 297, height: 210 });
  const right = 297 - MARGIN;
  const fit = (value, width, size, bold) => {
    let text = String(value || '');
    if (pdf.textWidth(text, size, bold) <= width) return text;
    while (text && pdf.textWidth(`${text}…`, size, bold) > width) text = text.slice(0, -1);
    return `${text}…`;
  };

  // the pages first (to print « Page i / n »): the rows of each police cut to the room of each page
  const layout = [];
  fleets.forEach((fleet, index) => {
    const vehicles = vehiclesInFleet(fleet);
    let start = 0;
    let first = true;
    do {
      const room = first ? (index === 0 ? 18 : 22) : 25;
      layout.push({ fleet, vehicles, rows: vehicles.slice(start, start + room), first, last: start + room >= vehicles.length, index });
      start += room;
      first = false;
    } while (start < vehicles.length);
  });
  if (!layout.length) layout.push({ fleet: null, vehicles: [], rows: [], first: true, last: true, index: 0 });

  const tableHead = (y) => {
    pdf.line(MARGIN, y, right, y, 0.3);
    let x = MARGIN;
    COLUMNS.forEach(([key, label, width]) => {
      const number = key === 'prime_total';
      pdf.text(label, number ? x + width - 1.5 : x + 1.5, y + 4.4, { size: 9, bold: true, align: number ? 'right' : 'left' });
      x += width;
    });
    pdf.line(MARGIN, y + ROW, right, y + ROW, 0.3);
    return y + ROW;
  };

  layout.forEach((page, pageIndex) => {
    if (pageIndex > 0) pdf.addPage();
    let y = MARGIN + 4;
    if (pageIndex === 0) {
      pdf.text(AGENCY_INFO.nom, MARGIN, y, { size: 13, bold: true });
      [AGENCY_INFO.adresse, AGENCY_INFO.ville, [AGENCY_INFO.telephone, AGENCY_INFO.telephone2].filter(Boolean).join(' · ')].filter(Boolean)
        .forEach((line, index) => pdf.text(line, MARGIN, y + 5.5 + index * 4.6, { size: 9.5 }));
      pdf.text(titre, right, y, { size: 15, bold: true, align: 'right' });
      pdf.text(`Au ${jour}`, right, y + 6, { size: 10, align: 'right' });
      pdf.text(`Client : ${client.code} ${client.nom}`.trim(), right, y + 12, { size: 11, bold: true, align: 'right' });
      y += 27;
    }
    const contract = page.fleet?.contrat;
    if (!contract) { pdf.text('Aucune police flotte en vigueur.', MARGIN + 1.5, y + 5, { size: 10 }); }
    else {
      if (page.first) {
        pdf.text(`Police flotte N° ${contract.num_police}`, MARGIN, y + 4, { size: 12, bold: true });
        const details = [contract.nom_compagnie, contract.effet && `Effet ${date(contract.effet)}`, contract.expiration && `Expiration ${date(contract.expiration)}`, contract.risque].filter(Boolean).join(' · ');
        pdf.text(fit(details, 150, 9.5, false), MARGIN + 75, y + 4, { size: 9.5 });
        pdf.text(`${page.vehicles.length} véhicule(s) · Prime totale ${amount(totalOf(page.vehicles))}`, right, y + 4, { size: 9.5, bold: true, align: 'right' });
        y += 9;
      } else {
        pdf.text(`${titre} · ${client.nom} · Police flotte N° ${contract.num_police} (suite)`, MARGIN, y, { size: 10, bold: true });
        y += 5;
      }
      y = tableHead(y);
      page.rows.forEach((vehicle) => {
        let x = MARGIN;
        COLUMNS.forEach(([key, , width]) => {
          const number = key === 'prime_total';
          pdf.text(fit(cell(vehicle, key), width - 3, 9, key === 'num_imat'), number ? x + width - 1.5 : x + 1.5, y + 4.4, { size: 9, bold: key === 'num_imat', align: number ? 'right' : 'left' });
          x += width;
        });
        y += ROW;
        pdf.line(MARGIN, y, right, y, 0.1);
      });
      if (!page.vehicles.length) { pdf.text('Aucun véhicule dans la flotte.', MARGIN + 1.5, y + 5, { size: 10 }); y += ROW; }
      if (page.last) {
        pdf.text(`${page.vehicles.length} véhicule(s)`, MARGIN + 1.5, y + 5, { size: 9.5, bold: true });
        pdf.text(`Total police ${contract.num_police} : ${amount(totalOf(page.vehicles))}`, right - 1.5, y + 5, { size: 9.5, bold: true, align: 'right' });
        y += ROW;
        // after the last police, the total of all when there are several
        if (fleets.length > 1 && page.index === fleets.length - 1) {
          const all = fleets.reduce((sum, fleet) => sum + totalOf(vehiclesInFleet(fleet)), 0);
          const count = fleets.reduce((sum, fleet) => sum + vehiclesInFleet(fleet).length, 0);
          pdf.text(`${fleets.length} polices flotte, ${count} véhicule(s)`, MARGIN + 1.5, y + 5, { size: 10, bold: true });
          pdf.text(`Total général : ${amount(all)}`, right - 1.5, y + 5, { size: 10, bold: true, align: 'right' });
        }
      }
    }
    pdf.text(`Page ${pageIndex + 1} / ${layout.length}`, right, 210 - MARGIN + 3, { size: 8.5, align: 'right' });
  });
  return pdf.output({ title: `${titre} – ${client.nom}` });
}
