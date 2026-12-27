import { fireEvent, render, screen, within } from '@testing-library/react';
import BulkSendDialog from './BulkSendDialog';
import { getMemoireContacts, getMemoireSendings, sendMemoire } from '../../services/unpaidApi';
import { getMessageType } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/fraisApi', () => ({ getMessageType: jest.fn() }));
jest.mock('../../services/unpaidApi', () => ({ getMemoireContacts: jest.fn(), getMemoireSendings: jest.fn(), sendMemoire: jest.fn() }));

const CLIENTS = [
  { code_client: '267', nom_client: 'ZARGOUNI MOHAMED NEJIB', rows: [{ solde: 2451.721 }, { solde: 2432.341 }] },
  { code_client: '300', nom_client: 'SANS CONTACT', rows: [{ solde: 100 }] },
  { code_client: '4664', nom_client: 'TRIPI STEFANO', rows: [{ solde: 50 }] },
];
const CRITERIA = { piece: 'avec', date_debut: '2020-01-01', date_fin: '2026-12-03', code_compagnie: '', tc: '' };

// « Type d'envoi » of each client file, as the server gives it with the contacts
let canals = {};

beforeEach(() => {
  canals = { 267: 'whatsapp', 300: 'whatsapp', 4664: 'whatsapp' };
  getMemoireSendings.mockImplementation((token, canal) => Promise.resolve({ envois: canal === canals[4664] ? { 4664: '2026-12-01T10:30:00' } : {} }));
  getMessageType.mockResolvedValue({ sujet: 'Mémoire – {client}', message: 'Bonjour {client}, total {total}.' });
  getMemoireContacts.mockImplementation((token, code) => Promise.resolve(code === '300'
    ? { emails: [], telephones: [] }
    : { emails: [`c${code}@mail.tn`], telephones: [`2${code}`.padEnd(8, '0')], canal: canals[code] }));
  sendMemoire.mockImplementation((token, code, payload) => Promise.resolve({ canal: payload.canal, destinataire: payload.destinataire, envoye: true, fichier: `m_${code}.pdf`, date_envoi: '2026-12-09T09:15:00' }));
});

test('each client with an email on its file gets its own mémoire, after a confirmation; the others are skipped', async () => {
  canals = { 267: 'email', 300: 'email', 4664: 'email' };
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  const button = await screen.findByRole('button', { name: 'Envoyer à 2 clients' });
  expect(within(screen.getByRole('row', { name: /SANS CONTACT/ })).getByText('Aucun contact')).toBeInTheDocument();
  expect(await screen.findByText(/01\/12\/2026 10:30/)).toBeInTheDocument(); // « Date envoi »: the last mémoire sent
  expect(screen.getByRole('columnheader', { name: 'Date envoi' })).toBeInTheDocument();
  fireEvent.click(button);
  expect(screen.getByRole('alert')).toHaveTextContent(/selon la fiche\) à 2 clients/);
  expect(sendMemoire).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’envoi' }));
  await screen.findByRole('button', { name: 'Fermer' });
  expect(sendMemoire).toHaveBeenCalledTimes(2);
  expect(sendMemoire).toHaveBeenCalledWith('token', '267', expect.objectContaining({ canal: 'email', destinataire: 'c267@mail.tn', sujet: 'Mémoire – ZARGOUNI MOHAMED NEJIB', message: expect.stringMatching(/^Bonjour ZARGOUNI MOHAMED NEJIB, total 4.884,062 TND\.$/), piece: 'avec' }));
  expect(sendMemoire).not.toHaveBeenCalledWith('token', '300', expect.anything());
  // the date of the sending replaces the one of the last sending
  expect(screen.getByRole('row', { name: /TRIPI/ })).toHaveTextContent('09/12/2026 09:15');
  expect(screen.getByRole('row', { name: /SANS CONTACT/ })).toHaveTextContent('—');
});

test('a client unticked is not sent; WhatsApp without the robot gives the discussion link', async () => {
  sendMemoire.mockImplementation((token, code) => Promise.resolve({ canal: 'whatsapp', destinataire: '216', envoye: false, fichier: 'm.pdf', lien: `https://wa.me/216?text=${code}` }));
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  await screen.findByRole('button', { name: 'Envoyer à 2 clients' });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Envoyer à 267' }));
  fireEvent.click(screen.getByRole('button', { name: 'Envoyer à 1 client' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’envoi' }));
  await screen.findByRole('button', { name: 'Fermer' });
  expect(sendMemoire).toHaveBeenCalledTimes(1);
  expect(sendMemoire).toHaveBeenCalledWith('token', '4664', expect.objectContaining({ canal: 'whatsapp' }));
  expect(within(screen.getByRole('row', { name: /TRIPI/ })).getByRole('link', { name: 'Ouvrir la discussion' })).toHaveAttribute('href', 'https://wa.me/216?text=4664');
});

test('« Tout décocher » unticks every client, « Tout cocher » ticks those with a contact', async () => {
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  await screen.findByRole('button', { name: 'Envoyer à 2 clients' });
  expect(screen.getByRole('checkbox', { name: 'Tout cocher' })).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tout décocher' }));
  expect(screen.getByRole('checkbox', { name: 'Envoyer à 267' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Tout décocher' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Envoyer à 0 client' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tout cocher' }));
  expect(screen.getByRole('checkbox', { name: 'Envoyer à 267' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Envoyer à 300' })).not.toBeChecked(); // no number on its file
  expect(screen.getByRole('button', { name: 'Envoyer à 2 clients' })).toBeEnabled();
});

test('each client is sent by the « Type d’envoi » of its own file', async () => {
  canals = { 267: 'email', 300: 'email', 4664: 'whatsapp' };
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Envoyer à 2 clients' }));
  expect(screen.getByRole('row', { name: /ZARGOUNI/ })).toHaveTextContent('Email');
  expect(screen.getByRole('row', { name: /TRIPI/ })).toHaveTextContent('WhatsApp');
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’envoi' }));
  await screen.findByRole('button', { name: 'Fermer' });
  expect(sendMemoire).toHaveBeenCalledWith('token', '267', expect.objectContaining({ canal: 'email', destinataire: 'c267@mail.tn' }));
  expect(sendMemoire).toHaveBeenCalledWith('token', '4664', expect.objectContaining({ canal: 'whatsapp', destinataire: '24664000' }));
});

test('the particuliers (WhatsApp) and the sociétés (email) are listed apart', async () => {
  canals = { 267: 'whatsapp', 300: 'whatsapp', 4664: 'email' };
  getMemoireContacts.mockImplementation((token, code) => Promise.resolve({ emails: [`c${code}@mail.tn`], telephones: [`2${code}`.padEnd(8, '0')], canal: canals[code], type_client: code === '4664' ? 'S' : 'P' }));
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  await screen.findByRole('button', { name: 'Envoyer à 3 clients' });
  const particuliers = screen.getByRole('rowgroup', { name: 'Particuliers · envoi par WhatsApp' });
  const societes = screen.getByRole('rowgroup', { name: 'Sociétés · envoi par email' });
  expect(within(particuliers).getByText('ZARGOUNI MOHAMED NEJIB')).toBeInTheDocument();
  expect(within(societes).getByText('TRIPI STEFANO')).toBeInTheDocument();
  expect(within(societes).getByRole('row', { name: /TRIPI/ })).toHaveTextContent('Email');
});

test('a client of Italian nationality gets the Italian message (Messages types, memoire_it)', async () => {
  getMessageType.mockImplementation((token, cle) => Promise.resolve(cle === 'memoire_it'
    ? { sujet: 'Estratto – {client}', message: 'Gentile {client}, {quittances}, totale {total}.' }
    : { sujet: 'Mémoire – {client}', message: 'Bonjour {client}, total {total}.' }));
  getMemoireContacts.mockImplementation((token, code) => Promise.resolve(code === '300'
    ? { emails: [], telephones: [] }
    : { emails: [], telephones: [`2${code}`.padEnd(8, '0')], canal: 'whatsapp', langue: code === '4664' ? 'it' : 'fr' }));
  render(<BulkSendDialog clients={CLIENTS} criteria={CRITERIA} onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Envoyer à 2 clients' }));
  expect(screen.getByRole('row', { name: /TRIPI/ })).toHaveTextContent('IT');
  expect(await screen.findByLabelText('Message en italien')).toHaveValue('Gentile {client}, {quittances}, totale {total}.');
  fireEvent.click(screen.getByRole('button', { name: 'Confirmer l’envoi' }));
  await screen.findByRole('button', { name: 'Fermer' });
  expect(sendMemoire).toHaveBeenCalledWith('token', '4664', expect.objectContaining({ message: 'Gentile TRIPI STEFANO, 1 quietanza non pagata, totale 50,000 TND.' }));
  expect(sendMemoire).toHaveBeenCalledWith('token', '267', expect.objectContaining({ message: expect.stringMatching(/^Bonjour ZARGOUNI/) }));
});
