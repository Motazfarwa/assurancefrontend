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
  expect(screen.queryByRole('button', { name: /Ajouter une quittance/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Autre client/ })).not.toBeInTheDocument();
  // « Retour » goes back to the police (the dialog is closed)
  fireEvent.click(screen.getByRole('button', { name: '← Retour' }));
  expect(onClose).toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Prime Net *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith('Q1', { code: '2789', nom: 'AMMAR AHMED' }, ['Q1']));
  expect(posted.map((body) => [body.num_int, body.echeance.slice(0, 10), body.tc, body.prime_total])).toEqual([['2026011000123', '2026-12-02', 'C', 100]]);
  expect(posted[0]).toMatchObject({ montant_quittance: 100, solde_quittance: 100, type_quittance: 'P', tne: false, re: false, avenant: false });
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
  fireEvent.change(screen.getByLabelText('Prime Net *'), { target: { value: '100' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Le serveur a accepté la quittance Q9 mais elle n’apparaît pas sur la police 2026011000123');
  expect(onSaved).not.toHaveBeenCalled();
});

test('Prime Total = Prime Net + Coût de contrat + Taxe; Mont. Quittance = Prime Total + FSSR + Timbre + transport', async () => {
  global.fetch = jest.fn((url) => (String(url).includes('/api/polices/client/')
    ? ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]) : ok({ candidates: [] })));
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2789', nom: 'AMMAR AHMED' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={() => {}} onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Prime Net *'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Coût de contrat'), { target: { value: '5' } });
  fireEvent.change(screen.getByLabelText('Taxe'), { target: { value: '10.5' } });
  expect(screen.getByLabelText('Prime Total')).toHaveValue(115.5);
  fireEvent.change(screen.getByLabelText('Timbre'), { target: { value: '1' } });
  fireEvent.change(screen.getByLabelText('FSSR'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('Frais de transport'), { target: { value: '3' } });
  expect(screen.getByLabelText('Mont. Quittance')).toHaveValue(121.5);
  expect(screen.getByLabelText('Prime Total')).toHaveAttribute('readonly');
});

test('the other legacy fields are sent; « Débitée le » is unticked at first, and needs its month and year', async () => {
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
  fireEvent.change(await screen.findByLabelText('Prime Net *'), { target: { value: '100' } });
  expect(screen.getByLabelText('Compagnie')).toHaveValue('GAT');
  expect(screen.getByLabelText('Débitée · mois')).toBeDisabled();
  ['Retournée', 'Réglée', 'Comptabilisée'].forEach((name) => expect(screen.getByRole('checkbox', { name })).toBeDisabled());
  fireEvent.change(screen.getByLabelText('Effet'), { target: { value: '2026-12-15T18:26' } });
  fireEvent.change(screen.getByLabelText('Saisie'), { target: { value: '2026-12-14' } });
  fireEvent.change(screen.getByLabelText('Type Quittance'), { target: { value: 'R' } });
  fireEvent.change(screen.getByLabelText('N° Attestation'), { target: { value: 'A12' } });
  fireEvent.change(screen.getByLabelText('Observation Quittance'), { target: { value: 'note' } });
  ['T.N.E.', 'RE', 'AVENANT'].forEach((name) => fireEvent.click(screen.getByRole('checkbox', { name })));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Débitée le' }));
  expect(screen.getByLabelText('Débitée · mois')).not.toHaveValue(''); // this month
  fireEvent.change(screen.getByLabelText('Débitée · mois'), { target: { value: '12' } });
  fireEvent.change(screen.getByLabelText('Débitée · année'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Choisissez le mois et l’année de « Débitée le »');
  expect(posted).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Débitée · année'), { target: { value: '2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(posted[0]).toMatchObject({ periode: '12/2026', echeance: '2026-12-15T18:26:00', date_saisie: '2026-12-14T00:00:00', date_emission: '2026-12-14T00:00:00', type_quittance: 'R', num_attestation: 'A12', observation: 'note', tne: true, re: true, avenant: true });
});

test('« Montant à payer »: sent with the quittance (for the mémoire de règlement), refused above the solde, not sent when empty', async () => {
  const posted = [];
  global.fetch = jest.fn((url, options = {}) => {
    if (String(url).includes('/api/polices/client/')) return ok([{ num_int: '2026011000123', num_police: '2026011000123', nom_compagnie: 'GAT', etat: 'AN', expiration: null }]);
    if (String(url).includes('/api/records/receipts')) return ok({ items: posted.map((body, index) => ({ num_quittance: `Q${index + 1}`, num_int: body.num_int })) });
    if (options.method !== 'POST') return ok({ candidates: [] });
    posted.push(JSON.parse(options.body));
    return ok({ num_quittance: `Q${posted.length}` });
  });
  const onSaved = jest.fn();
  render(<NewQuittanceDialog moduleId="120" initialClient={{ code: '2973', nom: 'JEMMALI WALID' }} initialPolice={{ num_int: '2026011000123', effet: '2026-12-02' }} onSaved={onSaved} onClose={() => {}} />);
  expect(await screen.findByDisplayValue(/2026011000123/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Prime Net *'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Montant à payer'), { target: { value: '150' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ne peut pas dépasser le solde (100.000)');
  expect(posted).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Montant à payer'), { target: { value: '40' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalled());
  expect(posted[0]).toMatchObject({ solde_quittance: 100, montant_a_payer: 40 });
});
