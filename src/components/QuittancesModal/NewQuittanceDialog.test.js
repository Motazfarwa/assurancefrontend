import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NewQuittanceDialog from './NewQuittanceDialog';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
const ok = (body) => Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve(body) });

test('after « Créer la police »: that police chosen, several quittances stored at once', async () => {
  const posted = [];
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/polices/client/')) return ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]);
    if (options.method !== 'POST') return ok({ candidates: [] });
    posted.push(JSON.parse(options.body));
    return ok({ num_quittance: `Q${posted.length}` });
  });
  const onSaved = jest.fn();
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={onSaved} onClose={() => {}} />);
  expect(await screen.findByDisplayValue(/2026011000123/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Prime totale *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: '＋ Ajouter une quittance' }));
  // the second one: as the first, its échéance one month later
  expect(screen.getAllByLabelText('Échéance').map((input) => input.value)).toEqual(['2026-12-02', '2027-01-02']);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer les 2 quittances' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('Q1, Q2', { code: '2789', nom: 'AMMAR AHMED' }, ['Q1', 'Q2']));
  expect(posted.map((body) => [body.num_int, body.echeance, body.prime_total])).toEqual([
    ['2026011000123', '2026-12-02T00:00:00', 100], ['2026011000123', '2027-01-02T00:00:00', 100],
  ]);
});
