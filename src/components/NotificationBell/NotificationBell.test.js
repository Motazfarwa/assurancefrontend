import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import NotificationBell from './NotificationBell';
import { listIncompleteClients } from '../../services/notificationApi';
import { listSignatureReminders, setPoliceSignature } from '../../services/policeSignatureApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: { name: 'Admin', isAdmin: true }, accessToken: 'token' }) }));
jest.mock('../../contexts/ClientContext', () => ({ useClient: () => ({ setClient: () => {} }) }));
jest.mock('../../navigation', () => ({ navigate: () => {} }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: () => Promise.resolve({}) }));
jest.mock('../HistoriqueModal/HistoryDetailDialog', () => () => null);
jest.mock('../../services/notificationApi', () => ({
  listNotifications: () => Promise.resolve({ unread: 0, items: [] }),
  markNotificationsRead: () => Promise.resolve({}),
  listIncompleteClients: jest.fn(),
}));
jest.mock('../../services/policeSignatureApi', () => ({ listSignatureReminders: jest.fn(() => Promise.resolve({ items: [] })), setPoliceSignature: jest.fn(() => Promise.resolve({})) }));

const client = (code, name) => ({ code_client: code, nom_client: name, manques: ['email (domicile)'] });
const counters = { total: 2, coordonnees: 2, sans_police: 0 };

async function openList() {
  render(<NotificationBell />);
  fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
  fireEvent.click(await screen.findByText(/à compléter$/));
}

beforeEach(() => {
  listSignatureReminders.mockResolvedValue({ items: [] });
  setPoliceSignature.mockResolvedValue({});
  listIncompleteClients.mockImplementation((token, search) => {
    if (search === 'nadia') return Promise.resolve({ ...counters, found: 1, items: [client('12', 'JABNOUNI NADIA')] });
    if (search) return Promise.resolve({ ...counters, found: 0, items: [] });
    return Promise.resolve({ ...counters, found: 2, items: [client('5064', 'CAMBONI IGNAZIO')] });
  });
});

test('searches the whole list on the server and keeps the counters', async () => {
  await openList();
  expect(screen.getByText(/CAMBONI/)).toBeInTheDocument();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' nadia ' } });
  expect(await screen.findByText(/JABNOUNI NADIA/)).toBeInTheDocument();
  expect(listIncompleteClients).toHaveBeenLastCalledWith('token', 'nadia');
  expect(screen.queryByText(/CAMBONI/)).not.toBeInTheDocument();
  expect(screen.getByRole('status')).toHaveTextContent('1 client trouvé');
  expect(screen.getByText('2 clients à compléter')).toBeInTheDocument();
});

test('says when nothing matches, and clearing brings the list back', async () => {
  await openList();
  const input = screen.getByRole('searchbox');
  fireEvent.change(input, { target: { value: 'zzz' } });
  expect(await screen.findByText(/Aucun client à compléter/)).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '' } });
  await waitFor(() => expect(screen.getByText(/CAMBONI/)).toBeInTheDocument());
});

test('the polices non signées whose date de rappel has come are shown; « Signée » removes one', async () => {
  listSignatureReminders.mockResolvedValue({ items: [{ num_int: '2026011000123', num_police: '2026011000123', code_client: '2973', nom_client: 'JEMMALI WALID', nom_compagnie: 'GAT', date_rappel: '2026-12-13', utilisateur: 'sami' }] });
  render(<NotificationBell />);
  fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
  const box = await screen.findByLabelText('Polices non signées à rappeler');
  expect(box).toHaveTextContent('1 police non signée à rappeler');
  expect(box).toHaveTextContent('2973 JEMMALI WALID · rappel du 13/12/2026 · sami');
  fireEvent.click(screen.getByRole('button', { name: 'Signée' }));
  await waitFor(() => expect(screen.queryByLabelText('Polices non signées à rappeler')).not.toBeInTheDocument());
  expect(setPoliceSignature).toHaveBeenCalledWith('token', '2026011000123', { signee: true });
});
