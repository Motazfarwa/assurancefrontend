import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import SinistreModal from './SinistreModal';
import { deleteSinistre, getSinistre, getSinistreLookups, listSinistres } from '../../services/sinistreApi';
import { getLastSending } from '../../services/unpaidApi';

let mockAdmin = true;
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'x', isAdmin: mockAdmin } }) }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: () => Promise.resolve({ nom_client: 'JEMMALI WALID' }), searchClients: () => Promise.resolve([]) }));
jest.mock('../../services/chequeApi', () => ({ listAccounts: () => Promise.resolve([]) }));
jest.mock('../../services/toast', () => ({ showToast: () => {} }));
jest.mock('../../services/unpaidApi', () => ({ getLastSending: jest.fn(), getMemoireContacts: () => Promise.resolve({ emails: [], telephones: [] }), sendQuittance: () => Promise.resolve({}) }));
jest.mock('../../services/fraisApi', () => ({ getMessageType: () => Promise.resolve({}) }));
jest.mock('./SinistreSuivi', () => () => null);
jest.mock('../DocumentImportDialog/DocumentImportDialog', () => () => null);
jest.mock('../../services/sinistreApi', () => ({
  createSinistre: jest.fn(), deleteSinistre: jest.fn(), extractSinistre: jest.fn(), findClaimPolicy: () => Promise.resolve({}),
  getSinistre: jest.fn(), listClientPolicies: () => Promise.resolve([]), listSinistres: jest.fn(),
  nextSinistreNumber: () => Promise.resolve({ numero: '202611001' }), updateSinistre: jest.fn(), getSinistreLookups: jest.fn(),
}));

const LOOKUPS = { responsabilites: [], types_sinistre: [], branches: [], compagnies: [], compagnies_adverses: [], experts: [], garanties: [], types_degats: [], etapes: [], urgences: [] };
const record = { Num_Sinistre_Agence: '202411012', Date_Sinistre: '2024-11-20T10:00:00', Date_Saisie: '2026-10-09', Lieu_Sinistre: 'Hammamet', Num_Int: '011202324153', Code_Client: '2973', nom_client: 'JEMMALI WALID' };

beforeEach(() => {
  mockAdmin = true;
  window.confirm = () => true;
  getSinistreLookups.mockResolvedValue(LOOKUPS);
  listSinistres.mockResolvedValue({ items: [record], total: 1 });
  getSinistre.mockResolvedValue(record);
  getLastSending.mockResolvedValue({ dernier: null });
  deleteSinistre.mockResolvedValue(null);
});

async function openClaim() {
  render(<SinistreModal onClose={() => {}} clientCode="2973" />);
  fireEvent.click(await screen.findByText('202411012'));
  await screen.findByDisplayValue('Hammamet');
}

test('a sinistre never sent shows « Envoyer », asked by its N°', async () => {
  await openClaim();
  expect(await screen.findByRole('button', { name: 'Envoyer' })).toBeInTheDocument();
  expect(getLastSending).toHaveBeenCalledWith('t', '2973', 'sinistre', '202411012');
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  expect(await screen.findByText(/Sinistre N° 202411012 non encore envoyé\. Voulez-vous l’envoyer au client 2973/)).toBeInTheDocument();
});

test('a sinistre already sent: no « Envoyer »', async () => {
  getLastSending.mockResolvedValue({ dernier: { date: '2026-12-27T10:43:00', canal: 'whatsapp', destinataire: '216' } });
  await openClaim();
  await waitFor(() => expect(getLastSending).toHaveBeenCalledWith('t', '2973', 'sinistre', '202411012'));
  expect(screen.queryByRole('button', { name: 'Envoyer' })).toBeNull();
});

test('the administrator deletes the sinistre; an employee has no « Supprimer »', async () => {
  await openClaim();
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }));
  await waitFor(() => expect(deleteSinistre).toHaveBeenCalledWith('t', '202411012'));
  expect(await screen.findByText('Sinistre N° 202411012 supprimé.')).toBeInTheDocument();
});

test('an employee has no « Supprimer »', async () => {
  mockAdmin = false;
  await openClaim();
  expect(screen.queryByRole('button', { name: 'Supprimer' })).toBeNull();
});
