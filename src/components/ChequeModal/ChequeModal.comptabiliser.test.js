import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import ChequeModal from './ChequeModal';
import { journalDay } from '../JournalModal/FeuilleCaisse';
import { createPiece, getClientOverview } from '../../services/chequeApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Sami' } }) }));
jest.mock('../../services/chequeApi', () => ({
  listBanks: jest.fn(), listAccounts: jest.fn(), getClientOverview: jest.fn(), getPiece: jest.fn(), listPieces: jest.fn(),
  createPiece: jest.fn(), updatePiece: jest.fn(), deletePiece: jest.fn(),
}));
jest.mock('../../services/clientApi', () => ({ listClients: () => Promise.resolve([]), normalizeClientRecord: (r) => r, rankClients: (r) => r }));
jest.mock('../../services/paymentScan', () => ({ scanPayment: jest.fn() }));

const { listBanks, listAccounts } = jest.requireMock('../../services/chequeApi');
const shortDate = (value) => value.split('-').reverse().join('/');

beforeEach(() => {
  listBanks.mockResolvedValue([]);
  listAccounts.mockResolvedValue([{ code_banque: 'ATB1', nom_banque: 'ATTIJARI BH' }]);
  getClientOverview.mockResolvedValue({
    client: { code_client: '2973', nom_client: 'BEN SALAH ALI' },
    quittances: [{ num_quittance: '20261001136712', num_police: '074202648171', echeance: '2026-11-14', solde: 120, instance: 0 }],
    pieces: [],
  });
  createPiece.mockResolvedValue({ nump: 'ESP1', num_reg_cli: 41804, date_comptabilise: '2026-11-12' });
});

test('"À verser": the quittances paid can be comptabilisées in the feuille de caisse of the journal day', async () => {
  render(<ChequeModal onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('Ex : 2973'), { target: { value: '2973' } });
  await waitFor(() => expect(screen.getByPlaceholderText('Saisir un nom ou un prénom')).toHaveValue('BEN SALAH ALI'), { timeout: 2000 });
  const label = `Comptabiliser dans la feuille de caisse du ${shortDate(journalDay())}`;
  // only offered for a piece "à verser"
  expect(screen.queryByLabelText(label)).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('À verser'));
  // FC ticked by default
  expect(screen.getByLabelText(label)).toBeChecked();
  fireEvent.change(screen.getByPlaceholderText('Nouveau n° de pièce'), { target: { value: 'ESP1' } });
  fireEvent.change(screen.getByLabelText('Compte de versement *'), { target: { value: 'ATB1' } });
  // nothing split over a quittance: nothing to comptabilise
  fireEvent.change(document.querySelector('input.chq-amount'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
  expect(await screen.findByText('Pour comptabiliser dans la feuille de caisse, répartissez le montant sur au moins une quittance.')).toBeInTheDocument();
  expect(createPiece).not.toHaveBeenCalled();

  // the montant typed is spread over the quittance: nothing left, no trop perçu
  fireEvent.change(document.querySelector('input.chq-amount'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Répartir automatiquement' }));
  fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '120' } });
  fireEvent.click(screen.getByRole('button', { name: 'Répartir automatiquement' }));
  expect(document.querySelector('input.chq-amount')).toHaveValue(120);
  expect(screen.getByLabelText('Solde')).toHaveValue('0');
  expect(screen.queryByText('Trop perçu enregistré')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
  await waitFor(() => expect(createPiece).toHaveBeenCalledWith('t', expect.objectContaining({ a_verser: true, comptabiliser: true, allocations: [{ num_quittance: '20261001136712', montant: 120 }] })));
  // Date_Comptabiliser: the date saisie
  expect(await screen.findByText(/comptabilisées le 12\/11\/2026/)).toBeInTheDocument();
});

test('the montant typed is spread over the unpaid quittances at once: a montant covering them leaves a solde of 0', async () => {
  render(<ChequeModal onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('Ex : 2973'), { target: { value: '2973' } });
  await waitFor(() => expect(screen.getByPlaceholderText('Saisir un nom ou un prénom')).toHaveValue('BEN SALAH ALI'), { timeout: 2000 });
  fireEvent.click(screen.getByLabelText('À verser'));
  fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '120' } });
  expect(document.querySelector('input.chq-amount')).toHaveValue(120);
  expect(screen.getByLabelText('Solde')).toHaveValue('0');
  expect(screen.queryByText('Trop perçu enregistré')).not.toBeInTheDocument();
});

test('opened from Gestion des quittances for one quittance: its rest to pay is put on it and in the montant', async () => {
  getClientOverview.mockResolvedValue({
    client: { code_client: '4623', nom_client: 'BELKHIRIA AMIRA' },
    quittances: [
      { num_quittance: '25672423', num_police: '00A59157', echeance: '2025-12-01', solde: 50, instance: 0 },
      { num_quittance: '4623.2026', num_police: '00A59157', echeance: '2026-12-01', solde: 1370.52, instance: 0 },
    ],
    pieces: [],
  });
  render(<ChequeModal initialClientCode="4623" initialQuittance="4623.2026" onClose={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('Montant')).toHaveValue(1370.52), { timeout: 2000 });
  expect(within(screen.getByRole('row', { name: /4623\.2026/ })).getByRole('spinbutton')).toHaveValue(1370.52);
  expect(within(screen.getByRole('row', { name: /25672423/ })).getByRole('spinbutton')).toHaveValue(null);
});

test('opened for several quittances: the rest of each put on it, their sum in the montant', async () => {
  getClientOverview.mockResolvedValue({
    client: { code_client: '4623', nom_client: 'BELKHIRIA AMIRA' },
    quittances: [
      { num_quittance: 'A1', num_police: 'P', echeance: '2025-12-01', solde: 50, instance: 0 },
      { num_quittance: 'A2', num_police: 'P', echeance: '2026-12-01', solde: 100, instance: 30 },
      { num_quittance: 'A3', num_police: 'P', echeance: '2026-12-02', solde: 10, instance: 0 },
    ],
    pieces: [],
  });
  render(<ChequeModal initialClientCode="4623" initialQuittance={['A1', 'A2']} onClose={() => {}} />);
  await waitFor(() => expect(screen.getByLabelText('Montant')).toHaveValue(120), { timeout: 2000 });
  expect(within(screen.getByRole('row', { name: /A1/ })).getByRole('spinbutton')).toHaveValue(50);
  expect(within(screen.getByRole('row', { name: /A2/ })).getByRole('spinbutton')).toHaveValue(70);
  expect(within(screen.getByRole('row', { name: /A3/ })).getByRole('spinbutton')).toHaveValue(null);
});
