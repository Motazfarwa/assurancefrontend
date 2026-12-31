import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReconciliationPoliceModal from './ReconciliationPolice';
import { findPolice, renameNumber } from '../../services/reconciliationApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/reconciliationApi', () => ({
  findPolice: jest.fn(() => Promise.resolve({ items: [] })),
  findClient: jest.fn(() => Promise.resolve({})),
  changePoliceClient: jest.fn(),
  renameNumber: jest.fn(() => Promise.resolve({ tables: { TQuittance: 1 } })),
}));

test('one « Mettre à jour » button applies every pair filled in', async () => {
  window.confirm = jest.fn(() => true);
  findPolice.mockResolvedValue({ items: [] });
  renameNumber.mockResolvedValue({ tables: { TQuittance: 1 } });
  render(<ReconciliationPoliceModal moduleId={1} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Mise à jour Police Quittance Attestation' }));
  expect(screen.queryByRole('button', { name: /Mise à jour N°/ })).not.toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Mettre à jour' });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Ancienne Police'), { target: { value: '6320260459' } });
  fireEvent.change(screen.getByLabelText('Nouvelle Police'), { target: { value: '202631001' } });
  fireEvent.change(screen.getByLabelText('Ancienne Quittance'), { target: { value: '344482' } });
  // a pair half filled is refused before anything is changed
  fireEvent.click(button);
  expect(await screen.findByText('Saisissez l’ancien et le nouveau N° quittance.')).toBeInTheDocument();
  expect(renameNumber).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Nouvelle Quittance'), { target: { value: '20261204402066' } });
  fireEvent.click(button);
  await waitFor(() => expect(renameNumber).toHaveBeenCalledTimes(2));
  expect(renameNumber).toHaveBeenNthCalledWith(1, 't', 'police', '6320260459', '202631001');
  expect(renameNumber).toHaveBeenNthCalledWith(2, 't', 'quittance', '344482', '20261204402066');
  expect(await screen.findByText(/N° police 6320260459 remplacé par 202631001.*N° quittance 344482 remplacé par 20261204402066/)).toBeInTheDocument();
});
