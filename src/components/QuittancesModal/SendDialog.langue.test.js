import { render, screen, waitFor } from '@testing-library/react';
import { SendDialog } from './QuittancePrintPreview';
import { getMessageType } from '../../services/fraisApi';
import { sinistreVars } from '../SinistreModal/sinistrePdf';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/fraisApi', () => ({ getMessageType: jest.fn() }));
jest.mock('../../services/unpaidApi', () => ({
  getMemoireContacts: (token, code) => Promise.resolve({ emails: ['a@b.it'], telephones: ['39333'], canal: 'email', langue: code === 'IT1' ? 'it' : 'fr' }),
  sendQuittance: () => Promise.resolve({ envoye: true, destinataire: 'a@b.it' }),
}));

const SINISTRE = { numero: '9', dateSinistre: '2026-12-24T14:30', police: 'P1', immatriculation: '', compagnie: 'GAT', client: { nom: 'ROSSI' } };
const dialog = (code) => <SendDialog code={code} title="Envoyer" fichier="s.pdf" template="sinistre" vars={(values, lang) => sinistreVars(SINISTRE, lang)}
  makePdf={() => Promise.resolve(new Blob())} onClose={() => {}} />;

beforeEach(() => {
  getMessageType.mockImplementation((token, cle) => Promise.resolve(cle === 'sinistre_it'
    ? { sujet: 'Sinistro {numero}', message: 'Gentile {client}, sinistro {numero} del {date_sinistre}.' } : { sujet: null, message: null }));
});

test('a client of Italian nationality: the Italian message of « Messages types »', async () => {
  render(dialog('IT1'));
  await waitFor(() => expect(screen.getByLabelText('Message')).toHaveValue('Gentile ROSSI, sinistro 9 del 24/12/2026 alle 14:30.'));
  expect(screen.getByLabelText('Objet')).toHaveValue('Sinistro 9');
  expect(screen.getByRole('note')).toHaveTextContent('nationalité italienne');
  expect(getMessageType).toHaveBeenCalledWith('t', 'sinistre_it');
});

test('another client: the French message', async () => {
  render(dialog('TN1'));
  await waitFor(() => expect(screen.getByLabelText('Objet')).toHaveValue('Votre déclaration de sinistre N° 9'));
  expect(screen.getByLabelText('Message').value).toContain('survenu le 24/12/2026 à 14:30');
  expect(screen.queryByRole('note')).not.toBeInTheDocument();
  expect(getMessageType).not.toHaveBeenCalledWith('t', 'sinistre_it');
});
