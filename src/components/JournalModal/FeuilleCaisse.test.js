import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FeuilleCaisseModal, { journalDay } from './FeuilleCaisse';
import { getCashSheet, getCashValidation, getCompanyAccounts, getExpensesJournal, getReceiptsJournal, listJournalCompanies, validateCashSheet } from '../../services/journalApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Sami' } }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: () => null, openReportWindow: jest.fn() }));
jest.mock('../../services/journalApi', () => ({
  getCashAdjustment: jest.fn(), getCashSheet: jest.fn(() => new Promise(() => {})), saveCashAdjustment: jest.fn(), listJournalCompanies: jest.fn(),
  getCompanyAccounts: jest.fn(), getReceiptsJournal: jest.fn(), getExpensesJournal: jest.fn(), getCashValidation: jest.fn(), validateCashSheet: jest.fn(),
}));

const receipt = (number, extra) => ({ num_quittance: number, echeance: '2026-10-01', num_police: 'P1', assure: 'CLIENT', a_s: 'S', montant: 100, regle: 100, comptabilise: false, paye: true, ...extra });

beforeEach(() => {
  listJournalCompanies.mockResolvedValue([{ code_compagnie: 4, nom_compagnie: 'CARTE', code_agent: '123' }]);
  getCashValidation.mockResolvedValue({ validation: null });
  getReceiptsJournal.mockResolvedValue({ items: [receipt('Q1'), receipt('Q2', { paye: false, a_s: 'S' }), receipt('Q3', { comptabilise: true, date_comptabilise: '2026-11-11' })] });
  getExpensesJournal.mockResolvedValue({ items: [{ num_dep: 5, numero: 'S5', nature: 'S', montant: 40, comptabilise: false }] });
  getCompanyAccounts.mockResolvedValue({ items: [{ code_banque: 'B12', nom_banque: 'BIAT CARTE', num_compte: '0800' }] });
  validateCashSheet.mockResolvedValue({ validation: { jour: journalDay(), quittances: 1, encaissements: 100, depenses: 1, montant_depenses: 40, utilisateur: 'Sami', date_saisie: '2026-11-11T16:00' } });
});

test('the feuille de caisse: "Lister" shows its lines; there is no "Valider" in the module itself', async () => {
  render(<FeuilleCaisseModal moduleId="590" onClose={() => {}} />);
  expect(screen.getByLabelText('Date')).toHaveValue(journalDay());
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });

  fireEvent.click(screen.getByRole('button', { name: 'Lister' }));
  expect(await screen.findByText('Q1')).toBeInTheDocument();
  expect(getReceiptsJournal).toHaveBeenCalledWith('t', expect.objectContaining({ compagnie: '4', date: journalDay(), regles: true, periode: true, comptabilises: true }));
  expect(screen.getByRole('row', { name: /Q2/ })).toHaveTextContent('Reste dû (non déclaré)');
  expect(screen.getByText('S5')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument();
});

test('the Aperçu of the feuille de caisse has "Valider": after a confirmation the feuille of the day is validated', async () => {
  getCashSheet.mockResolvedValue({ journaux: [{ jour: journalDay(), quittances: 1, primes: 100, tq: 0, commission: 10, frais: 0 }], depenses: [{ num_dep: 5, nature: 'S', jour: journalDay(), montant: 40, numero: 'S5', d_com: 0 }] });
  render(<FeuilleCaisseModal moduleId="590" onClose={() => {}} />);
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Valider' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Valider la feuille de caisse ?' });
  expect(dialog).toHaveTextContent(/Encaissements de la feuille1 · 100,000 TND/);
  expect(dialog).toHaveTextContent(/Dépenses de la feuille1 · 40,000 TND/);
  // the company's account and the N° of the cheque are asked before it can be validated
  expect(await within(dialog).findByRole('option', { name: 'B12 — BIAT CARTE · 0800' })).toBeInTheDocument();
  expect(getCompanyAccounts).toHaveBeenCalledWith('t', 4);
  expect(within(dialog).getByRole('button', { name: 'Oui, valider' })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('N° du chèque'), { target: { value: '5544332' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oui, valider' }));
  await waitFor(() => expect(validateCashSheet).toHaveBeenCalledWith('t', { compagnie: 4, jour: journalDay(), code_banque: 'B12', num_cheque: '5544332' }));
  expect(await screen.findByText(/Feuille validée le/)).toBeInTheDocument();
});
