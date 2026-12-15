import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import SuppressionDepenseModal from './SuppressionDepense';
import { deleteExpense, listDeletableExpenses } from '../../services/fraisApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: () => null, openReportWindow: jest.fn() }));
jest.mock('../../services/fraisApi', () => ({ deleteExpense: jest.fn(), listDeletableExpenses: jest.fn() }));

const expense = { num_dep: 10108, date_dep: '2026-12-05', mode: 'C', montant: 80, libelle: 'W. Service Intérieurs', objet: 'FRAIS DE NETTOYAGE', code_banque: 'ATTIJARI FGX', comptabilise: false };
beforeEach(() => {
  listDeletableExpenses.mockResolvedValue({ items: [expense, { ...expense, num_dep: 10107, objet: 'STEG', comptabilise: true }] });
  deleteExpense.mockResolvedValue(null);
});

test('a dépense is chosen, its fields shown, and deleted only once confirmed', async () => {
  expect(INSURANCE_MODULES.find((module) => module.form === 'suppression-depense')).toMatchObject({ id: '403' });
  render(<SuppressionDepenseModal moduleId="403" onClose={() => {}} />);
  expect(screen.getByRole('button', { name: 'Supprimer' })).toBeDisabled();
  fireEvent.click(await screen.findByRole('button', { name: '10108' }));
  expect(screen.getByLabelText('Objet')).toHaveValue('FRAIS DE NETTOYAGE');
  expect(screen.getByLabelText('Mode')).toHaveValue('Chèque');
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
  expect(deleteExpense).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Oui, supprimer' }));
  await waitFor(() => expect(deleteExpense).toHaveBeenCalledWith('t', 'D', 10108));
  await waitFor(() => expect(screen.queryByLabelText('Objet')).not.toBeInTheDocument());
  await waitFor(() => expect(listDeletableExpenses).toHaveBeenCalledTimes(2)); // the list is read again
});

test('a dépense comptabilisée cannot be deleted; another type forgets the one chosen', async () => {
  render(<SuppressionDepenseModal moduleId="403" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: '10107' }));
  expect(screen.getByRole('button', { name: 'Supprimer' })).toBeDisabled();
  expect(screen.getByText(/ne peut pas être supprimée/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Type de Dépense/Recette'), { target: { value: 'T' } });
  expect(screen.queryByLabelText('Objet')).not.toBeInTheDocument();
  await waitFor(() => expect(listDeletableExpenses).toHaveBeenLastCalledWith('t', { nature: 'T', q: '' }));
});
