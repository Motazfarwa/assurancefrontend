import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeclarationImpotModal, { DeclarationSheet, computeDeclaration, defaultMonth, feuilleLabel, formatAmount, parseAmount } from './DeclarationImpotModal';
import { getTaxDeclaration, saveTaxDeclaration } from '../../services/journalApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/journalApi', () => ({ getTaxDeclaration: jest.fn(), saveTaxDeclaration: jest.fn() }));

// The paper return of November 2026.
const CA = [639.062, 741.315, 179.010, 5035.435, 3541.105, 528.712, 361.227, 1944.240, 1122.570, 945.000, 450.000];

test('computes TFP, FOPROLOS, TCL and the total as the paper return', () => {
  const result = computeDeclaration({ salaireBrut: 4954.464, irpp: 445.614, css: 19.247, lignes: CA.map((montant) => ({ montant })) });
  expect(result).toEqual({ ca: 15487.676, tfp: 99.089, foprolos: 49.544, tcl: 30.975, autresRs: 0, irppTotal: 445.614, total: 644.469 });
  // the other retenues à la source are added to the IRPP, and so to the total
  const withRs = computeDeclaration({ salaireBrut: 4954.464, irpp: 445.614, css: 19.247, lignes: CA.map((montant) => ({ montant })), autresRs: 230.5 });
  expect(withRs.irppTotal).toBe(676.114);
  expect(withRs.total).toBe(874.969);
});

test('the loyers Tunis / Hammamet, a service (its montant shown once its objet is typed) and the placements are added to the IRPP', async () => {
  getTaxDeclaration.mockResolvedValue({ declaration: null, declarant: null, feuilles: [] });
  saveTaxDeclaration.mockResolvedValue({ enregistre: true });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  await userEvent.type(await screen.findByLabelText('IRPP'), '445,614');
  await userEvent.type(screen.getByLabelText('Loyer Tunis'), '100');
  await userEvent.type(screen.getByLabelText('Loyer Hammamet'), '50');
  await userEvent.type(screen.getByLabelText('Revenus de placement'), '30,5');
  expect(screen.queryByLabelText('Montant du service')).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Service (objet)'), 'Honoraires');
  await userEvent.type(screen.getByLabelText('Montant du service'), '20');
  expect(screen.getByRole('row', { name: 'IRPP (salaires 445,614 + autres retenues 200,500) 646,114' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveTaxDeclaration).toHaveBeenCalledWith('token', expect.objectContaining({
    irpp: 445.614, rs_loyer_tunis: 100, rs_loyer_hammamet: 50, rs_placement: 30.5, rs_service_objet: 'Honoraires', rs_service: 20 }));
});

test('the printed return lists the other retenues and adds them to the IRPP', () => {
  const salary = { salaire_brut: 1000, salaire_imposable: 900, irpp: 100, css: 10 };
  const rs = { rs_loyer_tunis: 40, rs_loyer_hammamet: 0, rs_service_objet: 'Honoraires', rs_service: 15, rs_placement: 5 };
  const totals = computeDeclaration({ salaireBrut: 1000, irpp: 100, css: 10, lignes: [], autresRs: 60 });
  render(<DeclarationSheet mois="2026-12" header={{}} salary={salary} lignes={[]} totals={totals} rs={rs} onClose={() => {}} />);
  expect(screen.getByRole('row', { name: 'Loyer Tunis 40,000' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'Service : Honoraires 15,000' })).toBeInTheDocument();
  expect(screen.queryByText('Loyer Hammamet')).not.toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'IRPP Retenues à la source (salaires et autres retenues) 160,000' })).toBeInTheDocument();
});

test('formats and reads the amounts as the paper return', () => {
  expect(formatAmount(15487.676)).toBe('15.487,676');
  expect(formatAmount(30.975)).toBe('30,975');
  expect(parseAmount('4.954,464')).toBe(4954.464);
  expect(parseAmount('4954.464')).toBe(4954.464);
  expect(Number.isNaN(parseAmount('abc'))).toBe(true);
  expect(feuilleLabel({ jour: '2026-11-15', compagnie: 'GAT' })).toBe('Feuille de caisse 15-11-2026 "GAT"');
});

test('fills the chiffre d’affaires from the feuilles de caisse and saves the month', async () => {
  getTaxDeclaration.mockResolvedValue({ declaration: null, declarant: null, feuilles: [{ compagnie: 'GAT', jour: '2026-11-15', montant: 5035.435 }, { compagnie: 'BH', jour: '2026-11-30', montant: 450 }] });
  saveTaxDeclaration.mockResolvedValue({ enregistre: true });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('Feuille de caisse 15-11-2026 "GAT"')).toBeInTheDocument();
  expect(screen.getByText('5.485,435')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Salaire brut'), '4954,464');
  await userEvent.type(screen.getByLabelText('IRPP'), '445,614');
  expect(screen.getByText('99,089')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveTaxDeclaration).toHaveBeenCalledWith('token', expect.objectContaining({ salaire_brut: 4954.464, irpp: 445.614, lignes: null }));
  expect(await screen.findByRole('status')).toHaveTextContent('enregistrée');
});

test('a month not saved yet keeps the déclarant and the salaires of the last month saved', async () => {
  getTaxDeclaration.mockResolvedValue({ declaration: null, feuilles: [],
    declarant: { declarant: 'M. DÉCLARANT', matricule_fiscal: '123', adresse: 'RUE', salaire_brut: 4954.464, salaire_imposable: 4474.872, irpp: 445.614, css: 19.247 } });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('M. DÉCLARANT')).toBeInTheDocument();
  expect(screen.getByLabelText('Salaire brut')).toHaveValue('4.954,464');
  expect(screen.getByLabelText('Contribution Sociale de Solidarité')).toHaveValue('19,247');
  expect(screen.getByText(/repris du dernier mois enregistré/)).toBeInTheDocument();
});

test('the chiffre d’affaires lines are shown by company, with a total for each', async () => {
  getTaxDeclaration.mockResolvedValue({ declaration: null, declarant: null, feuilles: [
    { compagnie: 'LLOYD', jour: '2026-11-14', montant: 639.062 }, { compagnie: 'GAT', jour: '2026-11-15', montant: 5035.435 },
    { compagnie: 'LLOYD', jour: '2026-11-15', montant: 741.315 }, { compagnie: 'GAT', jour: '2026-11-30', montant: 3541.105 }] });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  expect(await screen.findByText('Total GAT')).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'Total GAT 8.576,540' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'Total LLOYD 1.380,377' })).toBeInTheDocument();
  const labels = screen.getAllByRole('textbox', { name: /Libellé ligne/ }).map((input) => input.value);
  expect(labels).toEqual(['Feuille de caisse 15-11-2026 "GAT"', 'Feuille de caisse 30-11-2026 "GAT"', 'Feuille de caisse 14-11-2026 "LLOYD"', 'Feuille de caisse 15-11-2026 "LLOYD"']);
});

test('the printed return: numbered sections, the feuilles by company and the total to pay', () => {
  const lignes = [{ libelle: 'Feuille de caisse 15-12-2026 "GAT"', montant: 1675.999 }, { libelle: 'Feuille de caisse 31-12-2026 "GAT"', montant: 4.737 },
    { libelle: 'Feuille de caisse 15-12-2026 "ASTREE"', montant: 1286.311 }];
  const salary = { salaire_brut: 4954.464, salaire_imposable: 4474.872, irpp: 445.614, css: 19.247 };
  const totals = computeDeclaration({ salaireBrut: salary.salaire_brut, irpp: salary.irpp, css: salary.css, lignes });
  render(<DeclarationSheet mois="2026-12" header={{ declarant: 'M. DÉCLARANT', matricule_fiscal: '123', adresse: 'RUE' }} salary={salary} lignes={lignes} totals={totals} onClose={() => {}} />);
  expect(screen.getByRole('heading', { name: /Retenue à la source sur salaires/ })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'GAT 15/12/2026 1.675,999' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'Sous-total 1.680,736' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: `TOTAL À PAYER ${formatAmount(totals.total)} DT` })).toBeInTheDocument();
});


test('the month opened: the previous one until the 15th, the current one after', () => {
  expect(defaultMonth(new Date(2026, 11, 26))).toBe('2026-12');
  expect(defaultMonth(new Date(2026, 11, 15))).toBe('2026-11');
  expect(defaultMonth(new Date(2026, 11, 16))).toBe('2026-12');
  expect(defaultMonth(new Date(2027, 0, 10))).toBe('2026-12');
  expect(defaultMonth(new Date(2027, 0, 16))).toBe('2027-01');
});

test('each autre retenue has a case à cocher, checked by default: unchecked, its montant is kept but not added to the IRPP nor printed', async () => {
  getTaxDeclaration.mockResolvedValue({ declaration: null, declarant: null, feuilles: [] });
  saveTaxDeclaration.mockResolvedValue({ enregistre: true });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  await userEvent.type(await screen.findByLabelText('IRPP'), '100');
  ['Inclure Loyer Tunis', 'Inclure Loyer Hammamet', 'Inclure Revenus de placement', 'Inclure Service'].forEach((name) => expect(screen.getByRole('checkbox', { name })).toBeChecked());
  await userEvent.type(screen.getByLabelText('Loyer Tunis'), '100');
  await userEvent.type(screen.getByLabelText('Loyer Hammamet'), '50');
  expect(screen.getByRole('row', { name: 'IRPP (salaires 100,000 + autres retenues 150,000) 250,000' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('checkbox', { name: 'Inclure Loyer Hammamet' }));
  expect(screen.getByLabelText('Loyer Hammamet')).toBeDisabled();
  expect(screen.getByRole('row', { name: 'IRPP (salaires 100,000 + autres retenues 100,000) 200,000' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveTaxDeclaration).toHaveBeenCalledWith('token', expect.objectContaining({ rs_loyer_tunis: 100, rs_loyer_hammamet: 50, rs_exclus: ['rs_loyer_hammamet'] }));
});

test('a month saved keeps its cases unchecked', async () => {
  getTaxDeclaration.mockResolvedValue({ declarant: null, feuilles: [], declaration: { mois: '2026-12', irpp: 100, salaire_brut: 0, salaire_imposable: 0, css: 0,
    rs_loyer_tunis: 100, rs_loyer_hammamet: 50, rs_placement: 0, rs_service: 0, rs_exclus: ['rs_loyer_tunis'] } });
  render(<DeclarationImpotModal moduleId="405" onClose={() => {}} />);
  expect(await screen.findByRole('checkbox', { name: 'Inclure Loyer Tunis' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Inclure Loyer Hammamet' })).toBeChecked();
  expect(screen.getByRole('row', { name: 'IRPP (salaires 100,000 + autres retenues 50,000) 150,000' })).toBeInTheDocument();
});
