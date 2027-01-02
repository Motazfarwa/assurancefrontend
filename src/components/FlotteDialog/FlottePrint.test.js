import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FlotteDialog from './FlotteDialog';
import { clientFleets, flotteVars } from './FlottePrint';
import { drawClientFleets, garantiesOf, vehiclesInFleet } from './flottePdf';
import { getFleet, listFleets } from '../../services/flotteApi';
import { MESSAGE_KINDS, fillTemplate, messageKind } from '../../data/messageTemplates';
import { getMemoireContacts } from '../../services/unpaidApi';
import { getMessageType } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/flotteApi', () => ({ ...jest.requireActual('../../services/flotteApi'), getFleet: jest.fn(), listFleets: jest.fn() }));
jest.mock('../../services/unpaidApi', () => ({ ...jest.requireActual('../../services/unpaidApi'), getMemoireContacts: jest.fn(), sendQuittance: jest.fn() }));
jest.mock('../../services/fraisApi', () => ({ ...jest.requireActual('../../services/fraisApi'), getMessageType: jest.fn() }));

const vehicle = (index, more = {}) => ({ ordre: String(index).padStart(4, '0'), num_imat: `${1000 + index} TU 2${index}`, marque: 'KIA', code_client: String(4000 + index),
  nom_client: `CLIENT ${index}`, actif: true, prime_total: 100, police_fictive: `99920${index}`, tous_risque: index === 1, dommages_cumules: index === 2, ...more });
const fleet = (numPolice, count, more = []) => ({ contrat: { num_int: numPolice, num_police: numPolice, code_client: '1251', nom_client: 'AMICALE PNT .', nom_compagnie: 'GAT', effet: '2010-12-15', risque: 'FLOTTE' },
  vehicules: [...Array.from({ length: count }, (_, index) => vehicle(index + 1)), ...more], avenants: [], nb_actifs: count, prime_nette: 0, prime_totale: 0 });
const text = (bytes) => String.fromCharCode(...bytes);
const pages = (bytes) => (text(bytes).match(/\/Type \/Page\b/g) || []).length;

test('the polices flotte en vigueur of a client, each with its fleet, the oldest first', async () => {
  listFleets.mockResolvedValue({ items: [
    { num_int: 'B', num_police: '012201135220', etat: 'AN', effet: '2011-01-10', expiration: null },
    { num_int: 'A', num_police: '012201038280', etat: 'AN', effet: '2010-12-15', expiration: null },
    { num_int: 'C', num_police: 'OLD', etat: 'AN', effet: '2009-01-01', expiration: '2020-01-01' },
    { num_int: 'D', num_police: 'RES', etat: 'RS', effet: '2009-01-01', expiration: null },
  ] });
  getFleet.mockImplementation((token, numInt) => Promise.resolve(fleet(numInt === 'A' ? '012201038280' : '012201135220', 2)));
  const found = await clientFleets('t', '1251');
  expect(listFleets).toHaveBeenCalledWith('t', '1251');
  expect(getFleet.mock.calls.map((call) => call[1])).toEqual(['A', 'B']);
  expect(found.map((item) => item.contrat.num_police)).toEqual(['012201038280', '012201135220']);
});

test('the PDF: only the vehicles in the fleet, a page per police (more when long), and the message codes', () => {
  const gone = vehicle(99, { actif: false });
  const fleets = [fleet('012201038280', 40, [gone]), fleet('012201135220', 6)];
  expect(vehiclesInFleet(fleets[0])).toHaveLength(40);
  expect(garantiesOf(vehicle(1))).toBe('Tous risques');
  expect(garantiesOf(vehicle(2))).toBe('Dommages cumulés');
  const bytes = drawClientFleets({ client: { code: '1251', nom: 'AMICALE PNT .' }, fleets, jour: '02/01/2027' });
  expect(text(bytes.slice(0, 5))).toBe('%PDF-');
  expect(pages(bytes)).toBe(3); // the 40 vehicles of the first police on 18 + 22 rows, then one page for the second
  const values = flotteVars({ client: 'AMICALE PNT .', fleets, jour: '02/01/2027' });
  expect(values).toEqual({ client: 'AMICALE PNT .', nombre: 2, vehicules: 46, polices: '012201038280, 012201135220', date: '02/01/2027' });
  expect(fillTemplate(messageKind('flotte').message, values)).toContain('vos polices flotte (012201038280, 012201135220) au 02/01/2027 : 2 police(s), 46 véhicule(s)');
});

test('Messages types: a tab « Police flotte »', () => {
  expect(MESSAGE_KINDS.map((kind) => kind.onglet)).toEqual(['Mémoire de règlement', 'Sinistre', 'Quittance', 'Liste des polices', 'Police flotte']);
  expect(messageKind('flotte').it.message).toContain('{polices}');
});

test('Véhicules de la flotte: « Envoyer au client » shows the PDF of this police, and its sending window', async () => {
  global.URL.createObjectURL = jest.fn(() => 'blob:flotte');
  global.URL.revokeObjectURL = jest.fn();
  getMemoireContacts.mockResolvedValue({ emails: ['client@example.tn'], telephones: [], canal: 'email' });
  getMessageType.mockResolvedValue({});
  getFleet.mockResolvedValue(fleet('012201135220', 6));
  render(<FlotteDialog numInt="012201135220" onClose={() => {}} />);
  const dialog = await screen.findByRole('dialog', { name: 'Véhicules de la flotte' });
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Envoyer au client' })).toBeEnabled());
  userEvent.click(within(dialog).getByRole('button', { name: 'Envoyer au client' }));
  const preview = await screen.findByRole('dialog', { name: 'Polices flotte du client 1251' });
  expect(within(preview).getByText('Police flotte · 1251 AMICALE PNT .')).toBeInTheDocument();
  userEvent.click(within(preview).getByRole('button', { name: 'Envoyer (WhatsApp / mail)' }));
  expect(await screen.findByText('Envoyer la police flotte · AMICALE PNT .')).toBeInTheDocument();
  expect(getMessageType).toHaveBeenCalledWith('t', 'flotte');
  await screen.findByDisplayValue('Vos polices flotte – AMICALE PNT .');
});

test('Polices flotte: « Envoyer » on a police sends it with its vehicles; « Envoyer les 2 polices » sends both, oldest first', async () => {
  // eslint-disable-next-line global-require
  const FleetPicker = require('./FleetPicker').default;
  global.URL.createObjectURL = jest.fn(() => 'blob:flotte');
  global.URL.revokeObjectURL = jest.fn();
  getMemoireContacts.mockResolvedValue({ emails: ['client@example.tn'], telephones: [], canal: 'email' });
  getMessageType.mockResolvedValue({});
  listFleets.mockResolvedValue({ items: [
    { num_int: '012201135220', num_police: '012201135220', code_client: '1251', nom_client: 'AMICALE PNT .', nom_compagnie: 'GAT', etat: 'AN', effet: '2011-01-10', expiration: null, vehicules_actifs: 6, vehicules: 6 },
    { num_int: '012201038280', num_police: '012201038280', code_client: '1251', nom_client: 'AMICALE PNT .', nom_compagnie: 'GAT', etat: 'AN', effet: '2010-12-15', expiration: null, vehicules_actifs: 231, vehicules: 231 },
  ] });
  getFleet.mockImplementation((token, numInt) => Promise.resolve(fleet(numInt, numInt === '012201038280' ? 231 : 6)));
  render(<FleetPicker codeClient="1251" onPick={() => {}} onClose={() => {}} />);
  userEvent.click(await screen.findByRole('button', { name: 'Envoyer la police flotte 012201135220' }));
  expect(await screen.findByText('Envoyer la police flotte · AMICALE PNT .')).toBeInTheDocument();
  expect(getFleet.mock.calls.map((call) => call[1])).toEqual(['012201135220']);
  expect(await screen.findByDisplayValue(/vos polices flotte \(012201135220\) au .* : 1 police\(s\), 6 véhicule\(s\)/)).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: '← Retour' }));

  getFleet.mockClear();
  userEvent.click(screen.getByRole('button', { name: 'Envoyer les 2 polices' }));
  expect(await screen.findByText('Envoyer les polices flotte · AMICALE PNT .')).toBeInTheDocument();
  expect(getFleet.mock.calls.map((call) => call[1])).toEqual(['012201038280', '012201135220']);
  expect(await screen.findByDisplayValue(/\(012201038280, 012201135220\) au .* : 2 police\(s\), 237 véhicule\(s\)/)).toBeInTheDocument();
});
