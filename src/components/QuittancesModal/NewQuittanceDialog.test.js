import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import NewQuittanceDialog from './NewQuittanceDialog';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
const ok = (body) => Promise.resolve({ ok: true, status: 201, json: () => Promise.resolve(body) });

test('after « Créer la police »: that police chosen, TC comptant by default, one quittance stored, a toast', async () => {
  const posted = [];
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/polices/client/')) return ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]);
    if (String(url).includes('/api/records/receipts')) return ok({ items: posted.map((body, index) => ({ num_quittance: `Q${index + 1}`, num_int: body.num_int })) });
    if (options.method !== 'POST') return ok({ candidates: [] });
    posted.push(JSON.parse(options.body));
    return ok({ num_quittance: `Q${posted.length}` });
  });
  const onSaved = jest.fn();
  const onClose = jest.fn();
  const toasts = [];
  const onToast = (event) => toasts.push(event.detail.text);
  window.addEventListener('app:toast', onToast);
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02', terme: true }} onSaved={onSaved} onClose={onClose} />);
  expect(await screen.findByDisplayValue(/2026011000123/)).toBeInTheDocument();
  expect(screen.getByLabelText('TC')).toHaveValue('C');
  expect(screen.queryByRole('button', { name: /Ajouter une quittance/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Autre client/ })).not.toBeInTheDocument();
  // « Retour » goes back to the police (the dialog is closed)
  fireEvent.click(screen.getByRole('button', { name: '← Retour' }));
  expect(onClose).toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Prime totale *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('Q1', { code: '2789', nom: 'AMMAR AHMED' }, ['Q1']));
  expect(posted.map((body) => [body.num_int, body.echeance, body.tc, body.prime_total])).toEqual([['2026011000123', '2026-12-02T00:00:00', 'C', 100]]);
  expect(toasts).toEqual(['Quittance Q1 créée avec succès sur la police 2026011000123.']);
  window.removeEventListener('app:toast', onToast);
});

test('a quittance the server accepted but does not list on its police is said, the window stays open', async () => {
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/polices/client/')) return ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]);
    if (String(url).includes('/api/records/receipts')) return ok({ items: [] });
    if (options.method !== 'POST') return ok({ candidates: [] });
    return ok({ num_quittance: 'Q9' });
  });
  const onSaved = jest.fn();
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={onSaved} onClose={() => {}} />);
  await screen.findByDisplayValue(/2026011000123/);
  fireEvent.change(screen.getByLabelText('Prime totale *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Le serveur a accepté la quittance Q9 mais elle n’apparaît pas sur la police 2026011000123');
  expect(onSaved).not.toHaveBeenCalled();
});
