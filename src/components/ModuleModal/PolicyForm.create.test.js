import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import PolicyForm from './PolicyForm';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'x', isAdmin: true } }) }));
const ok = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
let posts;
let created;

beforeEach(() => {
  posts = [];
  created = false;
  global.fetch = (url, options = {}) => {
    const u = String(url);
    if (options.method === 'POST') {
      posts.push({ url: u, body: JSON.parse(options.body) });
      if (u.endsWith('/api/polices')) { created = true; return ok({ num_int: '2026011444444', num_police: '2026011444444', num_quittance: null }, 201); }
      return ok({ num_quittance: `Q${posts.length}` }, 201);
    }
    // the quittances of the police, read back after a quittance is stored
    if (u.includes('/api/records/receipts')) return ok({ items: posts.map((post, index) => ({ num_quittance: `Q${index + 1}` })) });
    if (u.includes('/api/polices/compagnies')) return ok([{ code_compagnie: 9, nom_compagnie: 'GAT', nbr_chiffre_code: 3 }]);
    if (u.includes('/api/polices/client/')) return ok(created ? [{ num_int: '2026011444444', num_police: '2026011444444', code_compagnie: 9, nom_compagnie: 'GAT', etat: 'AN', expiration: null }] : []);
    if (u.includes('/api/polices/numero-branche')) return ok({ candidates: [{ code_compagnie: 9, nom_compagnie: 'GAT', code_branche: '011', nom_branche: 'AUTO PARTICULIER', taux_comm: 0.09, forme: 'annee' }] });
    if (u.includes('/api/polices/suggestions')) return ok({ items: [] });
    if (u.includes('/api/polices/detail') || u.includes('/api/polices/search')) return ok({ detail: 'Police introuvable.' }, 404);
    if (u.includes('/api/clients/')) return ok({ nom_client: 'JEMMALI WALID', items: [] });
    return ok({});
  };
});

test('« Créer la police » stores the police, then its quittances with their commission', async () => {
  render(<div className="policy-modal-expanded"><PolicyForm clientCode="2973" clientName="JEMMALI WALID" /></div>);
  const number = await screen.findByRole('textbox', { name: 'N° Police' });
  fireEvent.change(number, { target: { value: '2026011444444' } });
  await screen.findByDisplayValue('AUTO PARTICULIER', {}, { timeout: 4000 });
  await waitFor(() => expect(screen.getByRole('combobox', { name: /Compagnie/ }).value).toBe('9'));
  // the durée does not move the échéance; Terme oui by default (no field); no IND conducteur
  const echeance = screen.getByPlaceholderText('jj/mm');
  const before = echeance.value;
  fireEvent.change(screen.getByRole('combobox', { name: 'Durée' }), { target: { value: '6M' } });
  expect(screen.getByPlaceholderText('jj/mm').value).toBe(before);
  expect(screen.queryByText('IND conducteur')).not.toBeInTheDocument();
  // the observation of the police, typed at its creation
  // eslint-disable-next-line testing-library/no-node-access
  fireEvent.change(screen.getByRole('heading', { name: 'Observation' }).parentElement.querySelector('textarea'), { target: { value: 'GARAGE FERME' } });
  // Tous risques ticks Revalorisation, its date today
  fireEvent.click(screen.getByRole('checkbox', { name: 'Tous risques' }));
  expect(screen.getByRole('checkbox', { name: 'Revalorisation' })).toBeChecked();
  const now = new Date();
  expect(screen.getByLabelText('Date de revalorisation').value).toBe(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
  // the garanties under Tous risques, with their montant
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dommages collision' }));
  fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '50000' } });
  // risque is required; immatriculation and observation are optional
  fireEvent.click(screen.getByRole('button', { name: 'Créer la police' }));
  expect(await screen.findByText(/Corrigez le champ signalé/)).toBeInTheDocument();
  expect(posts).toHaveLength(0);
  fireEvent.change(screen.getByLabelText(/^Risque */), { target: { value: 'VOITURE' } });
  fireEvent.click(screen.getByRole('button', { name: 'Créer la police' }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].body.quittance).toBeNull();
  expect(posts[0].body.dommages_cumules).toEqual({ collision: 50000 });
  expect(posts[0].body.police.expiration).toBeNull();
  expect(posts[0].body.police.terme).toBe(true);
  expect(posts[0].body.police.duree).toBe(6);
  expect(posts[0].body.police.unite).toBe('M');
  expect(posts[0].body.police.obser).toBe('GARAGE FERME');
  // the quittance window opens at once; closed without a quittance, « Saisir sa quittance » opens it again
  await screen.findByLabelText('Prime Net *');
  fireEvent.click(screen.getByRole('button', { name: '← Retour' }));
  expect(screen.queryByLabelText('Prime Net *')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Saisir sa quittance' }));
  // the quittance window of that police, the commission computed from the prime nette (9 % for this branch)
  const prime = await screen.findByLabelText('Prime Net *');
  fireEvent.change(prime, { target: { value: '1000' } });
  expect(screen.getByLabelText(/^Commission/).value).toBe('90');
  fireEvent.change(screen.getByLabelText('Taxe'), { target: { value: '200' } });
  expect(screen.getByLabelText('Prime Total')).toHaveValue(1200);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer la quittance' }));
  await waitFor(() => expect(posts).toHaveLength(2));
  expect(posts[1].body).toMatchObject({ num_int: '2026011444444', prime_net: 1000, commission: 90, prime_total: 1200 });
  expect(await screen.findByText(/Quittance Q2 enregistrée/)).toBeInTheDocument();
});

test('in the new-client flow, « Enregistrer client et police » stores the client then the police alone, and ends the flow', async () => {
  const beforeSave = jest.fn(() => Promise.resolve());
  const onSaveHere = jest.fn();
  render(<div className="policy-modal-expanded"><PolicyForm embedded clientCode="2973" clientName="JEMMALI WALID" beforeSave={beforeSave} onSaveHere={onSaveHere} onReceiptReady={() => {}} /></div>);
  const number = await screen.findByRole('textbox', { name: 'N° Police' });
  fireEvent.change(number, { target: { value: '2026011444444' } });
  await screen.findByDisplayValue('AUTO PARTICULIER', {}, { timeout: 4000 });
  fireEvent.change(screen.getByLabelText(/^Risque */), { target: { value: 'VOITURE' } });
  expect(screen.getByRole('button', { name: 'Suivant : quittance →' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer client et police' }));
  await waitFor(() => expect(onSaveHere).toHaveBeenCalledWith(expect.objectContaining({ num_int: '2026011444444' }), false));
  expect(beforeSave).toHaveBeenCalled();
  expect(posts).toHaveLength(1);
  expect(posts[0].body.quittance).toBeNull();
  // no quittance window in the flow
  expect(screen.queryByLabelText('Prime Net *')).not.toBeInTheDocument();
});

test('the quittance step of the new-client flow opens without red messages; Revalorisation ticked takes today’s date', async () => {
  render(<div className="policy-modal-expanded"><PolicyForm embedded clientCode="2973" clientName="JEMMALI WALID" onSaveHere={() => {}} onReceiptReady={() => {}} /></div>);
  fireEvent.change(await screen.findByRole('textbox', { name: 'N° Police' }), { target: { value: '2026011444444' } });
  await screen.findByDisplayValue('AUTO PARTICULIER', {}, { timeout: 4000 });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Revalorisation' }));
  const now = new Date();
  expect(screen.getByLabelText('Date de revalorisation').value).toBe(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
  fireEvent.change(screen.getByLabelText(/^Risque */), { target: { value: 'VOITURE' } });
  fireEvent.click(screen.getByRole('button', { name: 'Suivant : quittance →' }));
  expect(await screen.findByText('Informations Quittance')).toBeInTheDocument();
  expect(screen.queryByText('Ce champ est obligatoire.')).not.toBeInTheDocument();
  expect(screen.queryByText(/Corrigez/)).not.toBeInTheDocument();
  // the fields of the legacy quittance form, stored with the police
  expect(screen.getByLabelText('Branche')).toHaveValue('AUTO PARTICULIER');
  expect(screen.getByRole('checkbox', { name: 'Réglée' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText(/^Prime Net/), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('FSSR'), { target: { value: '2' } });
  fireEvent.change(screen.getByLabelText('N° Quittance'), { target: { value: 'Q77' } });
  fireEvent.change(screen.getByLabelText('Effet'), { target: { value: '2026-12-15T18:26' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'T.N.E.' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Débitée' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Débitée le' }), { target: { value: '12/2026' } });
  fireEvent.click(screen.getByRole('button', { name: /^Enregistrer/ }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].body.quittance).toMatchObject({ num_quittance: 'Q77', echeance: '2026-12-15T18:26:00', periode: '12/2026', type_quittance: 'P', tne: true, re: false, avenant: false, cout_attestation: 2, montant_quittance: 102 });
  expect(posts[0].body.quittance).not.toHaveProperty('q_effet');
});
