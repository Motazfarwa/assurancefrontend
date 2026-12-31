import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import ClientPolicesModal from './ClientPolicesModal';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
const ok = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const row = { num_int: '011201717896', num_police: '011201717896', code_client: '4030', nom_compagnie: 'GAT', code_branche: '011', effet: '2017-06-21', echeance: '21/12', expiration: null, etat: 'AN', commission: 29.862, prime_total: 288.753, observation: '', risque: 'MAZDA VOL+INC 27 000D+SP+ASS', num_imat: '9614 TU 170' };

beforeEach(() => {
  global.fetch = (url) => {
    const u = String(url);
    if (u.includes('/api/polices/search')) return ok({ items: [row], total: 1 });
    if (u.includes('/api/clients/4030/policies')) return ok({ items: [{ ...row, obser: '', duree: 6, Unite: 'M', prime_net: 232.922, quittance_aff: '20261201120780', tc_aff: 'T', prime_total_aff: 288.753 }] });
    if (u.includes('/api/clients/4030')) return ok({ nom_client: 'BEN SASSI MOHAMED YASSINE' });
    return ok({});
  };
});

test('a click on a police opens its details; « Sélectionner » there loads it, Escape closes only the details', async () => {
  const onSelect = jest.fn();
  const onClose = jest.fn();
  render(<ClientPolicesModal codeClient="4030" onClose={onClose} onSelect={onSelect} />);
  fireEvent.click(await screen.findByText('011201717896', {}, { timeout: 3000 }));
  const dialog = await screen.findByRole('dialog', { name: 'Police 011201717896' });
  expect(await within(dialog).findByText('20261201120780 · dernière prime terme')).toBeInTheDocument();
  expect(within(dialog).getByText('6 mois')).toBeInTheDocument();
  expect(within(dialog).getByText('GAT')).toBeInTheDocument();
  expect(within(dialog).getByText('9614 TU 170')).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Police 011201717896' })).toBeNull());
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('011201717896'));
  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Police 011201717896' })).getByRole('button', { name: 'Sélectionner' }));
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ num_int: '011201717896' }));
});
