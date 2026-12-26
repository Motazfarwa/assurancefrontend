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
  expect(result).toEqual({ ca: 15487.676, tfp: 99.089, foprolos: 49.544, tcl: 30.975, total: 644.469 });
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
