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
  fireEvent.change(screen.getByLabelText('Prime nette *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('Q1', { code: '2789', nom: 'AMMAR AHMED' }, ['Q1']));
  expect(posted.map((body) => [body.num_int, body.echeance, body.tc, body.prime_total])).toEqual([['2026011000123', '2026-12-02T00:00:00', 'C', 100]]);
  expect(posted[0]).toMatchObject({ montant_quittance: 100, solde_quittance: 100 });
  expect(posted[0]).not.toHaveProperty('periode'); // none chosen: left to Réception comptant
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
  fireEvent.change(screen.getByLabelText('Prime nette *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Le serveur a accepté la quittance Q9 mais elle n’apparaît pas sur la police 2026011000123');
  expect(onSaved).not.toHaveBeenCalled();
});

test('prime totale = prime nette + coût de quittance + taxes; montant = prime totale + timbre + coût d’attestation + transport', async () => {
  global.fetch = jest.fn((url) => (String(url).includes('/api/polices/client/')
    ? ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]) : ok({ candidates: [] })));
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={() => {}} onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Prime nette *'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Coût de quittance'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Taxes'), { target: { value: '10.5' } });
  expect(screen.getByLabelText('Prime totale')).toHaveValue(115.5);
  fireEvent.change(screen.getByLabelText('Timbre'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('Coût d’attestation'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Frais de transport'), { target: { value: '3' } });
  expect(screen.getByLabelText('Montant quittance')).toHaveValue(121.5);
  expect(screen.getByLabelText('Prime totale')).toHaveAttribute('readonly');
});

test('the période (month and year) is optional, sent as MM/YYYY, and needs both parts', async () => {
  const posted = [];
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/polices/client/')) return ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]);
    if (String(url).includes('/api/records/receipts')) return ok({ items: [{ num_quittance: 'Q1', num_int: '2026011000123' }] });
    if (options.method !== 'POST') return ok({ candidates: [] });
    posted.push(JSON.parse(options.body));
    return ok({ num_quittance: 'Q1' });
  });
  const onSaved = jest.fn();
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={onSaved} onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Prime nette *'), { target: { value: '100' } });
  expect(screen.getByLabelText('Période · mois')).toHaveValue('');
  fireEvent.change(screen.getByLabelText('Période · mois'), { target: { value: '12' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez le mois et l’année de la période');
  expect(posted).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Période · année'), { target: { value: '2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(posted[0].periode).toBe('12/2026');
});
