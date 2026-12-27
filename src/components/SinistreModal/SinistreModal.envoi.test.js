import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SinistreModal from './SinistreModal';
import { drawSinistre, sinistreMessage, dateHeure } from './sinistrePdf';
import { createSinistre, getSinistreLookups, nextSinistreNumber, updateSinistre } from '../../services/sinistreApi';
import { getMemoireContacts, sendQuittance } from '../../services/unpaidApi';
import { getClientByCode, searchClients } from '../../services/clientApi';
import { listAccounts } from '../../services/chequeApi';
import { findClaimPolicy, listClientPolicies } from '../../services/sinistreApi';
import { getMessageType } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Mami G.', isAdmin: false } }) }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: jest.fn(() => Promise.resolve({ nom_client: 'JEMMALI WALID' })), searchClients: jest.fn(() => Promise.resolve([])) }));
jest.mock('../../services/chequeApi', () => ({ listAccounts: jest.fn(() => Promise.resolve([])) }));
jest.mock('../../services/toast', () => ({ showToast: jest.fn() }));
jest.mock('../../services/unpaidApi', () => ({ getMemoireContacts: jest.fn(), sendQuittance: jest.fn(), getLastSending: () => Promise.resolve({ dernier: null }) }));
jest.mock('../../services/fraisApi', () => ({ getMessageType: jest.fn() }));
jest.mock('./SinistreSuivi', () => () => null);
jest.mock('../DocumentImportDialog/DocumentImportDialog', () => () => null);
jest.mock('../../services/sinistreApi', () => ({
  createSinistre: jest.fn(), extractSinistre: jest.fn(), findClaimPolicy: jest.fn(() => Promise.resolve({})),
  getSinistre: jest.fn(), listClientPolicies: jest.fn(() => Promise.resolve([])), listSinistres: jest.fn(),
  nextSinistreNumber: jest.fn(), updateSinistre: jest.fn(), getSinistreLookups: jest.fn(),
}));

const LOOKUPS = { responsabilites: [], types_sinistre: [{ id: 'M', label: 'MATÉRIEL' }], branches: [{ id: '1', label: 'AUTOMOBILE', famille: 'AUTO' }], compagnies: [{ id: '9', label: 'GAT' }],
  compagnies_adverses: [{ id: '3', label: 'STAR' }], experts: [], garanties: [], types_degats: [], etapes: [], urgences: [] };
const SINISTRE = { numero: '202612010', numeroCompagnie: '20260125954V', dateSinistre: '2026-12-24T14:30', dateSaisie: '2026-12-25', lieu: 'Avenue Habib Bourguiba, Tunis',
  client: { code: '2973', nom: 'JEMMALI WALID' }, police: '011202324153', immatriculation: '209 TU 2222', compagnie: 'GAT', branche: 'AUTOMOBILE', type: 'MATÉRIEL',
  garantie: 'DOMMAGES', typeDegats: 'CARROSSERIE', degats: 'Pare-choc arrière et feu gauche', tiers: 'BEN SALAH', compagnieAdverse: 'STAR', numeroAdverse: '' };
const latin1 = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');

beforeEach(() => {
  window.confirm = () => true;
  getClientByCode.mockResolvedValue({ nom_client: 'JEMMALI WALID' });
  searchClients.mockResolvedValue([]);
  listAccounts.mockResolvedValue([]);
  findClaimPolicy.mockResolvedValue({});
  listClientPolicies.mockResolvedValue([]);
  getSinistreLookups.mockResolvedValue(LOOKUPS);
  nextSinistreNumber.mockResolvedValue({ numero: '202612010' });
  createSinistre.mockResolvedValue({ numero: '202612010' });
  updateSinistre.mockResolvedValue({ numero: '202612010' });
  getMessageType.mockResolvedValue({ cle: 'sinistre', sujet: null, message: null }); // none saved: the default
  getMemoireContacts.mockResolvedValue({ emails: ['client@example.com'], telephones: ['21698000000'], canal: 'whatsapp' });
  sendQuittance.mockResolvedValue({ envoye: true, destinataire: '21698000000' });
});

test('the PDF sent: the dossier, the insured, the nature and the adverse party; never the montants, expert or observation', () => {
  const text = latin1(drawSinistre(SINISTRE, '25/12/2026'));
  expect(text.startsWith('%PDF')).toBe(true);
  ['D\xc9CLARATION DE SINISTRE', 'Dossier N\xb0 202612010', '24/12/2026 \xe0 14:30', '2973 \xb7 JEMMALI WALID', '209 TU 2222', 'GAT', 'BEN SALAH', 'STAR'].forEach((part) => expect(text).toContain(part));
  ['Montant', 'Expert', 'Observation', 'Responsabilit'].forEach((part) => expect(text).not.toContain(part));
  expect(dateHeure('2026-12-24T00:00')).toBe('24/12/2026');
});

test('the message names the claim, its date, the police and the company', () => {
  const message = sinistreMessage(SINISTRE);
  expect(message).toContain('déclaration de sinistre N° 202612010 survenu le 24/12/2026 à 14:30 (votre police N° 011202324153, véhicule 209 TU 2222)');
  expect(message).toContain('auprès de GAT');
});

async function createClaim() {
  render(<SinistreModal onClose={() => {}} />);
  await waitFor(() => expect(getSinistreLookups).toHaveBeenCalled());
  fireEvent.change(await screen.findByLabelText(/Date et heure du sinistre/), { target: { value: '2026-12-24T14:30' } });
  fireEvent.change(screen.getByLabelText('Code client'), { target: { value: '2973' } });
  fireEvent.click(screen.getByRole('button', { name: 'Soumettre' }));
  await waitFor(() => expect(createSinistre).toHaveBeenCalled());
}

test('a claim created asks to send it to its client; « Ne pas envoyer » sends nothing', async () => {
  await createClaim();
  expect(await screen.findByText(/Sinistre N° 202612010 créé\. Voulez-vous l’envoyer au client 2973/)).toBeInTheDocument();
  expect(await screen.findByDisplayValue('21698000000')).toBeInTheDocument(); // the client's WhatsApp number from its file
  fireEvent.click(screen.getByRole('button', { name: 'Ne pas envoyer' }));
  expect(screen.queryByText(/Voulez-vous l’envoyer/)).toBeNull();
  expect(sendQuittance).not.toHaveBeenCalled();
});

test('« Envoyer » sends the message and the PDF of the claim to the client', async () => {
  await createClaim();
  await screen.findByDisplayValue('21698000000');
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer' }));
  await waitFor(() => expect(sendQuittance).toHaveBeenCalledWith('t', '2973', expect.objectContaining({ canal: 'whatsapp', destinataire: '21698000000', fichier: 'Sinistre 202612010.pdf' })));
  expect(sendQuittance.mock.calls[0][2].message).toContain('N° 202612010');
  expect(await screen.findByRole('status')).toHaveTextContent('Sinistre envoyé à 21698000000.');
  expect(screen.queryByRole('button', { name: 'Ne pas envoyer' })).toBeNull(); // sent: the button is « Fermer »
});

test('the message « Sinistre » saved in « Messages types » is the one proposed, filled with the claim', async () => {
  getMessageType.mockResolvedValue({ cle: 'sinistre', sujet: 'Dossier {numero}', message: 'Bonjour {client}, sinistre {numero} du {date_sinistre} : {police_vehicule}.' });
  await createClaim();
  await waitFor(() => expect(getMessageType).toHaveBeenCalledWith('t', 'sinistre'));
  // no police nor vehicle typed in this claim: {police_vehicule} is empty
  expect(await screen.findByDisplayValue(/^Bonjour .*, sinistre 202612010 du 24\/12\/2026 à 14:30 : \.$/)).toBeInTheDocument();
});
