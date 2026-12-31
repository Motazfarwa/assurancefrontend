import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { fromTable } from '../../services/flotteImport';
import { ImportPreview } from './FlotteDialog';
import { searchClients } from '../../services/clientApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: jest.fn(), searchClients: jest.fn() }));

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
  expect(await screen.findByText('aucun client à ce nom')).toBeInTheDocument();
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
