import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import MessageTypeModal from './MessageTypeModal';
import { getMessageType, saveMessageType } from '../../services/fraisApi';
import { DEFAULT_QUITTANCE_MESSAGE, IT_MEMOIRE_MESSAGE, IT_SINISTRE_MESSAGE, fillMemoire, fillTemplate } from '../../data/messageTemplates';
import { quittanceMessage } from '../QuittancesModal/QuittancePrintPreview';
import { policesMessage, policesVars } from '../ModuleModal/ClientPolicesModal';
import { sinistreMessage, sinistreVars } from '../SinistreModal/sinistrePdf';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/fraisApi', () => ({ getMessageType: jest.fn(), saveMessageType: jest.fn() }));

beforeEach(() => {
  getMessageType.mockImplementation((token, cle) => Promise.resolve(cle === 'memoire'
    ? { cle, sujet: 'Mémoire – {client}', message: 'Cher client, mémoire au {date}.', modifie_par: 'admin', modifie_le: '2026-12-20T10:00:00' }
    : { cle, sujet: null, message: null }));
  saveMessageType.mockImplementation((token, cle, values) => Promise.resolve({ cle, ...values, modifie_par: 'admin', modifie_le: '2026-12-25T17:00:00' }));
});

test('one tab per message: mémoire de règlement, sinistre, quittance, liste des polices; each saved under its key', async () => {
  render(<MessageTypeModal moduleId="745" onClose={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Messages types' })).toBeInTheDocument();
  const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
  expect(tabs).toEqual(['Mémoire de règlement', 'Sinistre', 'Quittance', 'Liste des polices']);
  expect(await screen.findByDisplayValue('Cher client, mémoire au {date}.')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: 'Quittance' }));
  await waitFor(() => expect(getMessageType).toHaveBeenCalledWith('t', 'quittance'));
  const message = await screen.findByLabelText('Message');
  expect(message).toHaveValue(DEFAULT_QUITTANCE_MESSAGE); // none saved: the default
  expect(screen.getByRole('button', { name: '{reference}' })).toBeInTheDocument();
  fireEvent.change(message, { target: { value: 'Bonjour {client}, quittance {numero} de {montant} DT.' } });
  expect(within(screen.getByLabelText('Aperçu')).getByText('Bonjour JEMMALI WALID, quittance 20261201055351 de 1.157,554 DT.')).toBeInTheDocument();
  // another tab and back: what was typed is kept, marked as not saved
  fireEvent.click(screen.getByRole('tab', { name: /Sinistre/ }));
  expect(await screen.findByDisplayValue(/l’enregistrement de votre déclaration de sinistre N° \{numero\}/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Quittance/ }));
  expect(screen.getByRole('tab', { name: /Quittance/ })).toHaveTextContent('•');
  expect(screen.getByLabelText('Message')).toHaveValue('Bonjour {client}, quittance {numero} de {montant} DT.');
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(saveMessageType).toHaveBeenCalledWith('t', 'quittance', expect.objectContaining({ message: 'Bonjour {client}, quittance {numero} de {montant} DT.' })));
  expect(await screen.findByRole('status')).toHaveTextContent('Message « Quittance » enregistré');
  expect(screen.getByRole('tab', { name: /Quittance/ })).not.toHaveTextContent('•');
});

test('the defaults are the messages sent until now, word for word', () => {
  expect(quittanceMessage({ montant: '1.157,554', reference: '006063', date: '25/12/2026' })).toBe(['Cher client,', '',
    'Nous avons le plaisir de vous communiquer ci-joint votre/vos quittance(s) de règlement d’un montant de 1.157,554 DT.',
    'Référence : 006063', 'En date du : 25/12/2026', '', 'Cordialement,', 'Cabinet d’Assurance Jemmali'].join('\n'));
  expect(policesMessage({ titre: 'Les polices en vigueur', nombre: 7, jour: '24/12/2026' }))
    .toContain('la liste de vos polices d’assurance (polices en vigueur : 7 police(s)) au 24/12/2026.');
  // a claim with no police nor vehicle: no empty brackets
  expect(sinistreMessage({ numero: '1', dateSinistre: '2026-12-24T00:00', compagnie: 'GAT', client: { nom: 'X' } })).toContain('N° 1 survenu le 24/12/2026.');
  expect(fillTemplate('{CLIENT} { numero } {inconnu}', { client: 'A', numero: 2 })).toBe('A 2 {inconnu}');
});

test('each message has an Italian version (clients of Italian nationality), saved under its key « _it »', async () => {
  render(<MessageTypeModal moduleId="745" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('Cher client, mémoire au {date}.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Italiano' }));
  await waitFor(() => expect(getMessageType).toHaveBeenCalledWith('t', 'memoire_it'));
  const message = await screen.findByLabelText('Message');
  expect(message).toHaveValue(IT_MEMOIRE_MESSAGE); // none saved: the Italian default
  expect(within(screen.getByLabelText('Aperçu')).getByText(/3 quietanze non pagate, totale 322,371 TND\./)).toBeInTheDocument();
  fireEvent.change(message, { target: { value: 'Gentile {client}, {quittances}.' } });
  // French and back: each language keeps its own text
  fireEvent.click(screen.getByRole('button', { name: /Français/ }));
  expect(screen.getByLabelText('Message')).toHaveValue('Cher client, mémoire au {date}.');
  fireEvent.click(screen.getByRole('button', { name: /Italiano/ }));
  expect(screen.getByLabelText('Message')).toHaveValue('Gentile {client}, {quittances}.');
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(saveMessageType).toHaveBeenCalledWith('t', 'memoire_it', expect.objectContaining({ message: 'Gentile {client}, {quittances}.' })));
  expect(await screen.findByRole('status')).toHaveTextContent('nationalité italienne');
});

test('the codes of an Italian message are filled in Italian', () => {
  expect(fillMemoire('{quittances}', { nombre: 1 }, 'it')).toBe('1 quietanza non pagata');
  expect(fillTemplate(IT_SINISTRE_MESSAGE, sinistreVars({ numero: '7', dateSinistre: '2026-12-24T14:30', police: 'P1', immatriculation: '209 TU 2222', compagnie: 'GAT' }, 'it')))
    .toContain('N° 7 avvenuto il 24/12/2026 alle 14:30 (la sua polizza N° P1, veicolo 209 TU 2222).');
  expect(policesVars({ titre: 'Les polices en vigueur', nombre: 2, jour: '24/12/2026' }, 'it').liste).toBe('polizze in vigore');
});
