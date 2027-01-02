import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ClientPreviewPage from './ClientPreviewPage';
import { useClient } from '../../contexts/ClientContext';
import { searchRecords } from '../../services/clientRecordsApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { isAdmin: true } }) }));
jest.mock('../../contexts/ClientContext', () => ({ useClient: jest.fn() }));
jest.mock('../../services/clientRecordsApi', () => ({ listClientRecords: jest.fn(), searchRecords: jest.fn(), updateClientRecord: jest.fn() }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: jest.fn(() => new Promise(() => {})), nationalityLabel: () => '' }));
jest.mock('../../services/companyApi', () => ({ listCompanies: () => Promise.resolve([]) }));
jest.mock('../../services/clientExcelExport', () => ({ downloadClientExcel: jest.fn() }));

const flotte = { flotte_police: '012201038280', souscripteur_code: '1251', souscripteur_nom: 'AMICALE PNT .' };

test('Consulter les polices: a vehicle of the client in a police flotte shows its police fictive, the flotte and its souscripteur', async () => {
  useClient.mockReturnValue({ setClient: jest.fn(), client: { clientCode: '5005', clientType: 'Particulier', lastName: 'BEN HAMIDA EP BEJAOUI', firstName: 'MONIA' } });
  searchRecords.mockImplementation((token, kind) => Promise.resolve(kind !== 'policies' ? [] : [
    { ...flotte, num_int: '012201038280', num_police: '012201038280', code_client: '5005', nom_client: 'BEN HAMIDA EP BEJAOUI MONIA', nom_compagnie: 'GAT', etat: 'AN',
      risque: 'FLOTTE', vehicules_client: '8111 TU 260', police_fictive: '999012201038280', prime_total: 325218.481, prime_total_aff: 1000, commission_aff: 90 },
    { ...flotte, num_int: '999202600030', num_police: '999202600030', code_client: '5005', nom_client: 'BEN HAMIDA EP BEJAOUI MONIA', nom_compagnie: 'GAT', etat: 'AN',
      risque: 'DEEPAL TR SF', flotte_vehicules: '2746 TU 267' },
  ]));
  render(<ClientPreviewPage />);
  userEvent.click(screen.getAllByRole('button', { name: /Consulter les polices/ })[0]);
  const dialog = await screen.findByRole('dialog', { name: 'Polices du client' });
  const rows = await within(dialog).findAllByRole('row');
  expect(rows[1]).toHaveTextContent('999012201038280');
  expect(rows[1]).toHaveTextContent('Véhicule de flotte · 8111 TU 260 · Flotte 012201038280 · 1251 AMICALE PNT .');
  expect(rows[1]).not.toHaveTextContent('325');
  expect(rows[2]).toHaveTextContent('DEEPAL TR SF · Flotte 012201038280 · 1251 AMICALE PNT .');
  userEvent.click(rows[1]);
  const detail = await screen.findByRole('dialog', { name: 'Police 999012201038280' });
  expect(detail).toHaveTextContent('Nom clientBEN HAMIDA EP BEJAOUI MONIA');
  expect(detail).toHaveTextContent('Police flotte012201038280');
  expect(detail).toHaveTextContent('Souscripteur1251 AMICALE PNT .');
});
