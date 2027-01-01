import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FleetPicker from './FleetPicker';
import { listFleets } from '../../services/flotteApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/flotteApi', () => ({ listFleets: jest.fn() }));

test('« Consulter police flotte »: the polices flotte of the client typed (else all), one chosen is opened', async () => {
  listFleets.mockResolvedValue({ items: [{ num_int: '999202600031', num_police: '999202600031', code_client: '1251', nom_client: 'AMICALE PNT .', nom_compagnie: 'GAT', etat: 'AN', effet: '2026-12-30', expiration: null, vehicules_actifs: 2, vehicules: 3 }] });
  const onPick = jest.fn();
  const onClientChange = jest.fn();
  render(<FleetPicker codeClient="1251" onPick={onPick} onClose={() => {}} onClientChange={onClientChange} />);
  await waitFor(() => expect(listFleets).toHaveBeenCalledWith('t', '1251'));
  expect(await screen.findByText('999202600031')).toBeInTheDocument();
  expect(screen.getByText('1251 AMICALE PNT .')).toBeInTheDocument();
  expect(screen.getByText('2 / 3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Consulter la police flotte 999202600031' }));
  expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ num_int: '999202600031' }));
  // no client: all of them
  fireEvent.change(screen.getByLabelText('Code client'), { target: { value: '' } });
  await waitFor(() => expect(listFleets).toHaveBeenLastCalledWith('t', ''));
  expect(onClientChange).toHaveBeenLastCalledWith(''); // kept for the return to the list
});

test('only the polices flotte en vigueur are listed (AN / RV, not expired)', async () => {
  const row = (num, etat, expiration = null) => ({ num_int: num, num_police: num, code_client: '1', nom_client: 'X', nom_compagnie: 'GAT', etat, effet: '2011-01-10', expiration, vehicules_actifs: 0, vehicules: 0 });
  listFleets.mockResolvedValue({ items: [row('012201135220', 'AN'), row('666202300007', 'RE'), row('012200835007', 'SS'), row('012201138311', 'RV'), row('580108349', 'AN', '2020-01-01')] });
  render(<FleetPicker codeClient="" onPick={() => {}} onClose={() => {}} />);
  expect(await screen.findByText('012201135220')).toBeInTheDocument();
  expect(screen.getByText('012201138311')).toBeInTheDocument();
  expect(screen.queryByText('666202300007')).toBeNull(); // résiliée
  expect(screen.queryByText('012200835007')).toBeNull(); // suspendue
  expect(screen.queryByText('580108349')).toBeNull(); // expirée
  expect(screen.getByText('2 polices flotte en vigueur')).toBeInTheDocument();
});
