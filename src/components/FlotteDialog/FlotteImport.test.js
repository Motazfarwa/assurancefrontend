import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fromTable } from '../../services/flotteImport';
import { ImportPreview } from './FlotteDialog';
import { searchClients } from '../../services/clientApi';
import { clientsOfPlates } from '../../services/flotteApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: jest.fn(), searchClients: jest.fn() }));
jest.mock('../../services/flotteApi', () => ({ ...jest.requireActual('../../services/flotteApi'), clientsOfPlates: jest.fn() }));

// The old software's list (NomPrnAssure, Marque, NumImm, PrmNetAnn, TaxAnn), as the AMICALE PNT one.
const sheet = [
  ['', 'NomPrnAssure', 'Marque', 'NumImm', 'PrmNetAnn', 'TaxAnn'],
  ['', 'TISSAOUI  MALEK', 'KIA', '3895TU194', 942.95, 115.534],
  ['', 'BEN YOUNES  SOFIENE', 'BMW', '396TU200', 1047.575, 128.089],
  ['', 'KHMILI  SLAH', 'FORD', 'RS211174', 912.645, 113.709],
  ['', 'INCONNU  TEST', 'OPEL', '8621TU255', 583.27, 72.512],
];

test('the old software’s columns are read: plate, make, client name, prime nette, taxe and their total', () => {
  const rows = fromTable(sheet);
  expect(rows).toHaveLength(4);
  expect(rows[0]).toEqual({ num_imat: '3895 TU 194', marque: 'KIA', nom_client: 'TISSAOUI MALEK', prime_net: 942.95, taxe: 115.534, prime_total: 1058.484 });
  expect(rows[2].num_imat).toBe('RS211174');
});

test('each name gets its client (exact name, one client); an unknown one must be typed; no avenant, forced when asked', async () => {
  clientsOfPlates.mockResolvedValue({ clients: {}, par_nom: {
    'TISSAOUI MALEK': [{ code_client: '4371', nom_client: 'TISSAOUI MALEK' }],
    'BEN YOUNES SOFIENE': [{ code_client: '3628', nom_client: 'BEN YOUNES SOFIENE' }],
    'KHMILI SLAH': [{ code_client: '3636', nom_client: 'KHMILI SLAH' }],
  } });
  searchClients.mockImplementation((token, name) => Promise.resolve({
    'TISSAOUI MALEK': [{ clientCode: '4371', nom_client: 'TISSAOUI MALEK', lastName: '', firstName: 'MALEK' }],
    'BEN YOUNES SOFIENE': [{ clientCode: '3628', nom_client: 'BEN YOUNES SOFIENE', lastName: '', firstName: 'SOFIENE' }, { clientCode: '9', nom_client: 'BEN YOUNES SOFIENE ALI', lastName: '', firstName: '' }],
    'KHMILI SLAH': [{ clientCode: '3636', nom_client: 'KHMILI SLAH', lastName: '', firstName: 'SLAH' }],
  }[name] || []));
  const onImport = jest.fn(() => Promise.resolve([]));
  const contract = { num_int: '012201135220', effet: '2011-01-10', expiration: null };
  render(<ImportPreview contract={contract} file={{ name: 'pnt.xlsx' }} vehicles={fromTable(sheet)} onImport={onImport} onClose={() => {}} />);
  expect(await screen.findByDisplayValue('4371')).toBeInTheDocument();
  expect(await screen.findByDisplayValue('3628')).toBeInTheDocument(); // the other one only contains the name
  expect(await screen.findByDisplayValue('3636')).toBeInTheDocument();
  expect(await screen.findByText('aucune police pour ce véhicule, aucun client à ce nom')).toBeInTheDocument();
  // an unknown client blocks the import (it would go to the souscripteur)
  fireEvent.click(screen.getByRole('button', { name: 'Importer 4 véhicule(s)' }));
  expect(await screen.findByText(/Client à choisir pour : INCONNU TEST/)).toBeInTheDocument();
  expect(onImport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Importer 8621 TU 255' }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Facturer l’entrée/ }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Rattacher aussi les véhicules déjà assurés/ }));
  expect(within(screen.getByRole('dialog')).getByText(/aucune quittance n’est créée/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Importer 3 véhicule(s)' }));
  await waitFor(() => expect(onImport).toHaveBeenCalled());
  const payload = onImport.mock.calls[0][0];
  expect(payload).toHaveLength(3);
  expect(payload[0]).toEqual(expect.objectContaining({ num_imat: '3895 TU 194', code_client: '4371', prime_net: 942.95, prime_total: 1058.484, forcer: true, avenant: false }));
  expect(payload[0]).not.toHaveProperty('nom_client');
  expect(payload[0]).not.toHaveProperty('taxe');
});

test('refused because already insured: « Rattacher quand même » sends them again forced, here without avenant', async () => {
  clientsOfPlates.mockResolvedValue({ clients: {} });
  searchClients.mockResolvedValue([]);
  const vehicles = [{ num_imat: '3895 TU 194', code_client: '4371', prime_net: 942.95, prime_total: 1058.484 }, { num_imat: 'RS211174', code_client: '3636', prime_net: 912.645, prime_total: 1026.354 }];
  const onImport = jest.fn()
    .mockResolvedValueOnce([
      { num_imat: '3895 TU 194', ok: false, confirmer: true, message: 'Le véhicule 3895 TU 194 est assuré par la police 999202300018 en vigueur. L’ajouter quand même ?' },
      { num_imat: 'RS211174', ok: false, confirmer: true, message: 'Le véhicule RS211174 est assuré par la police 999202000025 en vigueur. L’ajouter quand même ?' },
    ])
    .mockResolvedValueOnce([{ num_imat: '3895 TU 194', ok: true, message: 'Véhicule 3895 TU 194 ajouté.' }, { num_imat: 'RS211174', ok: true, message: 'Véhicule RS211174 ajouté.' }]);
  render(<ImportPreview contract={{ num_int: '012201135220', effet: '2011-01-10', expiration: null }} file={{ name: 'pnt.xlsx' }} vehicles={vehicles} onImport={onImport} onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Importer 2 véhicule(s)' }));
  const attach = await screen.findByRole('button', { name: 'Rattacher quand même 2 véhicule(s)' });
  expect(onImport.mock.calls[0][0][0]).toEqual(expect.objectContaining({ forcer: false }));
  fireEvent.click(screen.getByRole('checkbox', { name: /Facturer l’entrée/ }));
  expect(screen.getByText('Aucune quittance n’est créée.')).toBeInTheDocument();
  fireEvent.click(attach);
  await waitFor(() => expect(onImport).toHaveBeenCalledTimes(2));
  expect(onImport.mock.calls[1][0]).toEqual([
    expect.objectContaining({ num_imat: '3895 TU 194', code_client: '4371', forcer: true, avenant: false }),
    expect.objectContaining({ num_imat: 'RS211174', code_client: '3636', forcer: true, avenant: false }),
  ]);
  expect(await screen.findByText('2 ajouté(s), 0 refusé(s)')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Rattacher quand même/ })).toBeNull();
});

test('the client is found by the registration first (police en vigueur); several: the file’s name chooses, else a list', async () => {
  searchClients.mockResolvedValue([]);
  clientsOfPlates.mockResolvedValue({ clients: {
    '3895 TU 194': [{ code_client: '4371', nom_client: 'TISSAOUI MALEK', num_police: '999202300018', etat: 'AN', en_vigueur: true }],
    '4052 TU 158': [{ code_client: '3735', nom_client: 'AFIF LASSAAD', num_police: '999202600015', en_vigueur: true }, { code_client: '3730', nom_client: 'SAADA MOHAMED', num_police: '999201200047', en_vigueur: true }],
    '1111 TU 111': [{ code_client: '10', nom_client: 'A', num_police: 'P1', en_vigueur: true }, { code_client: '11', nom_client: 'B', num_police: 'P2', en_vigueur: true }],
  } });
  const vehicles = [
    { num_imat: '3895 TU 194', nom_client: 'AUTRE NOM' },
    { num_imat: '4052 TU 158', nom_client: 'AFIF LASSAAD' },
    { num_imat: '1111 TU 111' },
  ];
  const onImport = jest.fn(() => Promise.resolve([]));
  render(<ImportPreview contract={{ num_int: '012201135220', effet: '2011-01-10', expiration: null }} file={{ name: 'pnt.xlsx' }} vehicles={vehicles} onImport={onImport} onClose={() => {}} />);
  await waitFor(() => expect(clientsOfPlates).toHaveBeenCalledWith('t', [{ plaque: '3895 TU 194', nom: 'AUTRE NOM' }, { plaque: '4052 TU 158', nom: 'AFIF LASSAAD' }, { plaque: '1111 TU 111', nom: '' }], '012201135220'));
  expect(await screen.findByDisplayValue('4371')).toBeInTheDocument(); // by the registration, whatever the name
  expect(screen.getByText('TISSAOUI MALEK · police 999202300018')).toBeInTheDocument();
  expect(screen.getAllByText('nom différent dans le fichier : vérifiez le client')).toHaveLength(1); // « AUTRE NOM » only
  expect(screen.getByDisplayValue('3735')).toBeInTheDocument(); // two clients: the file's name
  const choice = screen.getByRole('combobox', { name: 'Client de 1111 TU 111' });
  expect(screen.getByText('plusieurs clients assurent ce véhicule')).toBeInTheDocument();
  // the vehicles grouped by how their client was found
  expect(screen.getByText('client trouvé par l’immatriculation (police en vigueur)', { exact: false }).textContent).toBe('2 client trouvé par l’immatriculation (police en vigueur)');
  expect(screen.getByText('client à choisir', { exact: false }).textContent).toBe('1 client à choisir');
  expect(searchClients).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Importer 3 véhicule(s)' }));
  expect(await screen.findByText(/Client à choisir pour : 1111 TU 111/)).toBeInTheDocument();
  fireEvent.change(choice, { target: { value: '11' } });
  fireEvent.click(screen.getByRole('button', { name: 'Importer 3 véhicule(s)' }));
  await waitFor(() => expect(onImport).toHaveBeenCalled());
  expect(onImport.mock.calls[0][0].map((line) => line.code_client)).toEqual(['4371', '3735', '11']);
  expect(onImport.mock.calls[0][0][0]).not.toHaveProperty('candidates');
});

test('names match on their words: order, EP / EPSE / NEE and MOHAMMED / MED do not matter', async () => {
  searchClients.mockResolvedValue([]);
  clientsOfPlates.mockResolvedValue({ clients: {
    'RS116233': [{ code_client: '3732', nom_client: 'DRAOUI ABDELLATIF', num_police: '999201200055', en_vigueur: true }],
    '195964 RS': [{ code_client: '4165', nom_client: 'BEN JEMAA NEE BOUZID SABHA', num_police: '999201900027', en_vigueur: true }],
  } });
  const vehicles = [{ num_imat: 'RS116233', nom_client: 'DRAOUI AMINE' }, { num_imat: '195964 RS', nom_client: 'BOUZID EP BEN JEMAA SABHA' }];
  render(<ImportPreview contract={{ num_int: '012201135220', effet: '2011-01-10', expiration: null }} file={{ name: 'pnt.xlsx' }} vehicles={vehicles} onImport={jest.fn()} onClose={() => {}} />);
  expect(await screen.findByDisplayValue('3732')).toBeInTheDocument();
  expect(screen.getByDisplayValue('4165')).toBeInTheDocument();
  // the same person (NEE / EP, words in another order): no warning; another first name: to check
  expect(screen.getAllByText('nom différent dans le fichier : vérifiez le client')).toHaveLength(1);
});

test('no client of his own: the client of the police flotte’s quittance bearing his name; else « Au nom du souscripteur »', async () => {
  searchClients.mockResolvedValue([]);
  clientsOfPlates.mockResolvedValue({ clients: {}, par_nom: {}, par_quittance: {
    'MAALAOUI HAYDER': [{ code_client: '1251', nom_client: 'AMICALE PNT .', num_quittance: '20261101056163' }],
  } });
  const vehicles = [{ num_imat: '5288 TU 228', nom_client: 'MAALAOUI HAYDER' }, { num_imat: '9999 TU 999', nom_client: 'PERSONNE INCONNUE' }];
  const onImport = jest.fn(() => Promise.resolve([]));
  render(<ImportPreview contract={{ num_int: '012201038280', code_client: '1251', effet: '2010-12-15', expiration: null }} file={{ name: 'pnt.xlsx' }} vehicles={vehicles} onImport={onImport} onClose={() => {}} />);
  expect(await screen.findByDisplayValue('1251')).toBeInTheDocument();
  expect(screen.getByText('AMICALE PNT . · quittance 20261101056163 à son nom')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Au nom du souscripteur (1251)' }));
  expect(screen.getAllByDisplayValue('1251')).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Importer 2 véhicule(s)' }));
  await waitFor(() => expect(onImport).toHaveBeenCalled());
  expect(onImport.mock.calls[0][0].map((line) => line.code_client)).toEqual(['1251', '1251']);
});
