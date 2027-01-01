import { fireEvent, render, screen, within } from '@testing-library/react';
import FlotteDialog from './FlotteDialog';
import { getFleet } from '../../services/flotteApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/flotteApi', () => ({ ...jest.requireActual('../../services/flotteApi'), getFleet: jest.fn() }));

const vehicle = (index) => ({ tous_risque: index === 5, dommages_cumules: index % 10 === 0, ordre: String(index).padStart(4, '0'), num_imat: `${1000 + index} TU 2${String(index).padStart(2, '0')}`, marque: index === 77 ? 'CHERY' : 'KIA', code_client: String(4000 + index), nom_client: index === 77 ? 'AIT KHALIFA LILIA' : `CLIENT ${index}`, actif: true, prime_total: 100, sinistres: 0 });

test('a big fleet: 50 vehicles per page, all reachable, and a search by immatriculation / client / marque', async () => {
  getFleet.mockResolvedValue({ contrat: { num_int: '012201038280', num_police: '012201038280', code_client: '1251', nom_client: 'AMICALE PNT .', effet: '2010-12-15', flotte: true },
    vehicules: Array.from({ length: 120 }, (_, index) => vehicle(index + 1)), avenants: [], nb_actifs: 120, prime_nette: 0, prime_totale: 0 });
  render(<FlotteDialog numInt="012201038280" onClose={() => {}} />);
  const dialog = await screen.findByRole('dialog', { name: 'Véhicules de la flotte' });
  expect(await within(dialog).findByText('Page 1 / 3')).toBeInTheDocument();
  expect(within(dialog).getAllByRole('row')).toHaveLength(51); // header + 50
  expect(within(dialog).getByText('120 véhicule(s) · 1–50 affichés · un véhicule retiré reste dans l’historique')).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Dernière page' }));
  expect(within(dialog).getByText('Page 3 / 3')).toBeInTheDocument();
  expect(within(dialog).getAllByRole('row')).toHaveLength(21);
  expect(within(dialog).getByText('1120 TU 2120')).toBeInTheDocument();
  // the filters: client (name or code), immatriculation (spaces ignored), marque (one of the fleet's)
  fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Client' }), { target: { value: 'khalifa' } });
  expect(within(dialog).getAllByRole('row')).toHaveLength(2);
  expect(within(dialog).getByText('1077 TU 277')).toBeInTheDocument();
  expect(within(dialog).queryByText(/Page \d/)).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Effacer les filtres' }));
  fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Immatriculation' }), { target: { value: '1077TU277' } });
  expect(within(dialog).getAllByRole('row')).toHaveLength(2);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Effacer les filtres' }));
  expect(within(within(dialog).getByRole('combobox', { name: 'Marque' })).getAllByRole('option').map((option) => option.textContent)).toEqual(['Toutes', 'CHERY', 'KIA']);
  fireEvent.change(within(dialog).getByRole('combobox', { name: 'Marque' }), { target: { value: 'KIA' } });
  expect(within(dialog).getByText('119 véhicule(s) · 1–50 affichés · un véhicule retiré reste dans l’historique')).toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Client' }), { target: { value: '4077' } });
  expect(within(dialog).getByText('Aucun véhicule ne correspond aux filtres.')).toBeInTheDocument();
  // Garanties: tous risques / dommages cumulés (vehicle 5 TR; 10, 20… 120 DC)
  fireEvent.click(within(dialog).getByRole('button', { name: 'Effacer les filtres' }));
  const garanties = within(dialog).getByRole('combobox', { name: 'Garanties' });
  fireEvent.change(garanties, { target: { value: 'tr_ou_dc' } });
  expect(within(dialog).getAllByRole('row')).toHaveLength(14);
  fireEvent.change(garanties, { target: { value: 'tr' } });
  expect(within(dialog).getAllByRole('row')).toHaveLength(2);
  expect(within(dialog).getByText('Tous risques', { selector: 'small' })).toBeInTheDocument();
  fireEvent.change(garanties, { target: { value: 'dc' } });
  expect(within(dialog).getAllByRole('row')).toHaveLength(13);
  // no « Remplacer »; « Retirer »: with or without ristourne
  expect(within(dialog).queryByRole('button', { name: 'Remplacer' })).toBeNull();
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Retirer' })[0]);
  const exit = await screen.findByRole('dialog', { name: /Retirer/ });
  expect(within(exit).getByRole('button', { name: 'Retirer avec ristourne' })).toBeInTheDocument();
  fireEvent.click(within(exit).getByRole('radio', { name: /Sans ristourne/ }));
  expect(within(exit).getByRole('button', { name: 'Retirer sans ristourne' })).toBeInTheDocument();
});
