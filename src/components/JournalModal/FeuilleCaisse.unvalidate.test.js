import { render, screen, fireEvent } from '@testing-library/react';
import { CashValidation } from './FeuilleCaisse';
import { getCashValidation, unvalidateCashSheet } from '../../services/journalApi';

let mockUser = { name: 'Admin', isAdmin: true };
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: mockUser }) }));
jest.mock('../../services/journalApi', () => ({
  getCashAdjustment: jest.fn(), getCashPeriods: jest.fn(), getCashSheet: jest.fn(), saveCashAdjustment: jest.fn(), listJournalCompanies: jest.fn(),
  getCompanyAccounts: jest.fn(), getReceiptsJournal: jest.fn(), getExpensesJournal: jest.fn(), getCashValidation: jest.fn(), validateCashSheet: jest.fn(), unvalidateCashSheet: jest.fn(),
}));

const company = { code_compagnie: 4, nom_compagnie: 'GAT' };
const validated = { jour: '2026-12-31', quittances: 17, encaissements: 6051.901, depenses: 4, montant_depenses: 13520.138, utilisateur: 'admin', date_saisie: '2026-12-23T10:00', code_banque: 'B12', virement: true };

beforeEach(() => { getCashValidation.mockResolvedValue({ validation: validated }); unvalidateCashSheet.mockResolvedValue({ validation: null }); });

test('the administrator cancels the validation of a feuille, after a confirmation: it can be validated again', async () => {
  mockUser = { name: 'Admin', isAdmin: true };
  const onState = jest.fn(); const onValidated = jest.fn();
  render(<CashValidation company={company} jour="2026-12-31" onState={onState} onValidated={onValidated} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Annuler la validation' }));
  expect(screen.getByRole('alertdialog', { name: 'Annuler la validation ?' })).toHaveTextContent('restent déclarés');
  fireEvent.click(screen.getByRole('button', { name: 'Oui, annuler la validation' }));
  expect(await screen.findByRole('button', { name: 'Valider' })).toBeInTheDocument();
  expect(unvalidateCashSheet).toHaveBeenCalledWith('t', { compagnie: 4, jour: '2026-12-31' });
  expect(onState).toHaveBeenLastCalledWith(null);
  expect(onValidated).toHaveBeenCalledWith(null);
});

test('another user does not get « Annuler la validation »', async () => {
  mockUser = { name: 'Sami', isAdmin: false };
  render(<CashValidation company={company} jour="2026-12-31" />);
  expect(await screen.findByRole('status')).toHaveTextContent('Feuille validée');
  expect(screen.queryByRole('button', { name: 'Annuler la validation' })).not.toBeInTheDocument();
});
