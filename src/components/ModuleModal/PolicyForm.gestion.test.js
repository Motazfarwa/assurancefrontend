import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import PolicyForm from './PolicyForm';

let mockAdmin = true;
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'x', isAdmin: mockAdmin } }) }));
const ok = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
const polices = [
  { num_int: 'A1', num_police: '053202535665', nom_compagnie: 'GAT', code_compagnie: 9, nom_branche: 'MRP', etat: 'AN', effet: '2025-11-01', expiration: null },
  { num_int: 'B1', num_police: '074202336918', nom_compagnie: 'GAT', code_compagnie: 9, nom_branche: 'ASSISTANCE VOYAGE', etat: 'AN', effet: '2023-03-03', expiration: '2024-03-01T00:00:00' },
  { num_int: 'C1', num_police: '6320200013', nom_compagnie: 'CARTE', code_compagnie: 3, nom_branche: 'EPARGNE', etat: 'SS', effet: '2020-02-01', expiration: null },
  { num_int: 'D1', num_police: '011202324153', nom_compagnie: 'GAT', code_compagnie: 9, nom_branche: 'AUTO PARTICULIER', etat: 'AN', effet: '2023-06-08', expiration: '2099-06-08T00:00:00' },
];
const detail = (num) => {
  const item = polices.find((row) => row.num_police === num) || polices[0];
  return { police: { num_police: num, num_int: item.num_int, code_client: '2973', code_compagnie: item.code_compagnie, effet: `${item.effet}T00:00:00`, expiration: item.expiration, echeance: '01/11', duree: 12, etat: item.etat, risque: 'MRP RUE ALI', obser: '' }, quittances: [], nom_branche: item.nom_branche, nom_client: 'JEMMALI WALID', matches: 1 };
};
let puts;

beforeEach(() => {
  mockAdmin = true;
  puts = [];
  global.fetch = (url, options = {}) => {
    const u = String(url);
    if (options.method === 'PUT') { puts.push({ url: u, body: JSON.parse(options.body), headers: options.headers }); return ok({ num_int: 'A1' }); }
    if (u.includes('/api/polices/compagnies')) return ok([{ code_compagnie: 9, nom_compagnie: 'GAT', nbr_chiffre_code: 3 }, { code_compagnie: 3, nom_compagnie: 'CARTE', nbr_chiffre_code: 2 }]);
    if (u.includes('/api/polices/client/')) return ok(polices);
    if (u.includes('/api/polices/numero-branche')) return ok({ candidates: [] });
    if (u.includes('/api/polices/detail')) {
      const params = new URL(u).searchParams;
      return ok(detail(params.get('num_police') || polices.find((row) => row.num_int === params.get('num_int'))?.num_police));
    }
    if (u.includes('/api/clients/')) return ok({ nom_client: 'JEMMALI WALID', items: [] });
    return ok({});
  };
});

const quittance = { num_quittance: 'Q1', echeance: '2025-11-01', montant_quittance: 100, solde_quittance: 0 };
const policesTable = () => screen.findByRole('region', { name: 'Visualisation des polices' });
// The client's polices are listed; a click on one shows it.
const openClient = async (numero = '053202535665') => {
  render(<div className="policy-modal-expanded"><PolicyForm initialClient="2973" /></div>);
  fireEvent.click(await within(await policesTable()).findByText(numero));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue(numero));
};

test('a client typed lists its polices instead of the quittances, without N° police; a click shows the police, « Quittances » its quittances', async () => {
  const base = global.fetch;
  global.fetch = (url, options) => (String(url).includes('num_int=A1') ? ok({ ...detail('053202535665'), quittances: [quittance] }) : base(url, options));
  render(<div className="policy-modal-expanded"><PolicyForm /></div>);
  expect(screen.getByRole('textbox', { name: 'N° Police' })).toBeInTheDocument(); // no client: a number can be typed
  fireEvent.change(screen.getByLabelText('Code client'), { target: { value: '2973' } });
  const table = await policesTable();
  await within(table).findByText('053202535665');
  expect(within(table).getAllByRole('row')).toHaveLength(3); // only the polices en vigueur
  expect(within(table).queryByText('6320200013')).toBeNull(); // suspendue
  expect(within(table).queryByText('074202336918')).toBeNull(); // expirée
  expect(within(table).getByRole('heading', { name: 'Visualisation des polices en vigueur (2 sur 4)' })).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'N° Police' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Visualisation des quittances' })).toBeNull();

  // a click: the police in the form (no window), the list still there; « Quittances » opens its quittances
  fireEvent.click(within(table).getByText('053202535665'));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('053202535665'));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Quittances de la police 053202535665' }));
  const receipts = await screen.findByRole('dialog', { name: /Visualisation des quittances/ });
  expect(await within(receipts).findByText('Q1')).toBeInTheDocument();
  expect(within(receipts).getByText('POLICE N° 053202535665 · GAT')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('053202535665');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(within(table).getAllByRole('row')[1]).toHaveAttribute('aria-selected', 'true');

  // another police: its own quittances only
  // the button of another row: that police in the form and its own quittances
  fireEvent.click(screen.getByRole('button', { name: 'Quittances de la police 011202324153' }));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('011202324153'));
  const other = await screen.findByRole('dialog', { name: 'Visualisation des quittances (0)' });
  expect(within(other).getByText('Aucune quittance à afficher')).toBeInTheDocument();
  expect(screen.queryByText('Q1')).toBeNull();
});

test('another code client takes away the police shown before', async () => {
  await openClient();
  fireEvent.change(screen.getByLabelText('Code client'), { target: { value: '3086' } });
  expect(screen.queryByDisplayValue('MRP RUE ALI')).toBeNull();
  expect(screen.queryByText('Compagnie *')).toBeNull(); // no police chosen for this client yet
  expect(await policesTable()).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'N° Police' })).toBeNull();
});

test('a N° police typed without client shows that police at once', async () => {
  render(<div className="policy-modal-expanded"><PolicyForm /></div>);
  // no police yet: no Compagnie / Nom branche / Date création
  expect(screen.queryByText('Compagnie *')).toBeNull();
  expect(screen.queryByText('Nom branche')).toBeNull();
  expect(screen.queryByText('Date création')).toBeNull();
  fireEvent.change(screen.getByRole('textbox', { name: 'N° Police' }), { target: { value: '053202535665' } });
  expect(await screen.findByDisplayValue('MRP RUE ALI', {}, { timeout: 3000 })).toBeInTheDocument();
  // the police shown: its compagnie, its branche and its date de création
  expect(screen.getByText('Compagnie *')).toBeInTheDocument();
  await waitFor(() => expect(screen.getByDisplayValue('MRP')).toBeInTheDocument());
  expect(screen.getByText('Date création')).toBeInTheDocument();
  expect(screen.getByLabelText('Code client')).toHaveValue('2973');
  await waitFor(() => expect(screen.getByRole('row', { name: /^053202535665/ })).toHaveAttribute('aria-selected', 'true'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('the police is locked until "Modifier"; "Enregistrer" stores only what changed', async () => {
  await openClient();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument());
  const risque = screen.getByDisplayValue('MRP RUE ALI');
  expect(risque.closest('fieldset')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
  expect(risque.closest('fieldset')).not.toBeDisabled();
  fireEvent.change(risque, { target: { value: 'MRP RUE ALI BALHAOUANE' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].url).toMatch(/\/api\/polices\/A1$/);
  expect(puts[0].body).toEqual({ risque: 'MRP RUE ALI BALHAOUANE' });
  expect(await screen.findByText('Police 053202535665 modifiée.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
});

test('"Annuler" puts the police back as it was', async () => {
  await openClient();
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  fireEvent.change(screen.getByDisplayValue('MRP RUE ALI'), { target: { value: 'autre' } });
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(screen.getByDisplayValue('MRP RUE ALI')).toBeInTheDocument();
  expect(puts).toHaveLength(0);
});

test('an employee (not the administrator) has the "Modifier" button too', async () => {
  mockAdmin = false;
  await openClient();
  await screen.findByDisplayValue('MRP RUE ALI');
  expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument();
});

test('the garanties ticked at the creation, with their montants, and the signature are shown again; Modifier changes them', async () => {
  const base = global.fetch;
  global.fetch = (url, options) => (String(url).includes('/api/polices/detail')
    ? ok({ ...detail('053202535665'), nom_branche: 'AUTO PARTICULIER', police: { ...detail('053202535665').police, tousrisque: 'O' }, dommages_cumules: { collision: 50000, autre: null }, signature: { signee: false, date_rappel: '2026-12-20' } })
    : base(url, options));
  await openClient();
  expect(await screen.findByRole('checkbox', { name: 'Dommages collision' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Autre' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Force de la nature' })).not.toBeChecked();
  expect(screen.getByDisplayValue('50000')).toBeInTheDocument();
  expect(screen.queryByText(/jamais enregistrées/)).not.toBeInTheDocument();
  expect(screen.getByText('Non signée · rappel le 20/12/2026')).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Force de la nature' }));
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].body).toEqual({ dommages_cumules: { collision: 50000, force_nature: null, autre: null } });
});

test('a Tous risques police whose garanties were never saved says so; Modifier stores them', async () => {
  const base = global.fetch;
  global.fetch = (url, options) => (String(url).includes('/api/polices/detail')
    ? ok({ ...detail('053202535665'), nom_branche: 'AUTO PARTICULIER', police: { ...detail('053202535665').police, tousrisque: 'O' }, dommages_cumules: null })
    : base(url, options));
  await openClient();
  expect(await screen.findByText(/Garanties jamais enregistrées/)).toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Dommages collision' }));
  fireEvent.change(screen.getByLabelText('Montant'), { target: { value: '50000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].body).toEqual({ dommages_cumules: { collision: 50000 } });
});

test('while modifying, a click on another police opens it in « Modifier » with its own values; unsaved changes are asked first', async () => {
  await openClient();
  fireEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  const table = await policesTable();
  // nothing changed: the other police opens at once, still in « Modifier »
  fireEvent.click(within(table).getByText('011202324153'));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('011202324153'));
  expect(await screen.findByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Modifier' })).toBeNull();
  // a change not saved: refused, the police stays; accepted, the next one opens
  fireEvent.change(screen.getByDisplayValue('MRP RUE ALI'), { target: { value: 'CHANGE' } });
  window.confirm = jest.fn(() => false);
  fireEvent.click(within(table).getByText('053202535665'));
  expect(window.confirm).toHaveBeenCalled();
  expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('011202324153');
  window.confirm = jest.fn(() => true);
  fireEvent.click(within(table).getByText('053202535665'));
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('053202535665'));
  expect(await screen.findByDisplayValue('MRP RUE ALI')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  expect(puts).toHaveLength(0); // nothing was saved
});

test('« Rechercher un N° police » keeps only the polices whose number contains it', async () => {
  render(<div className="policy-modal-expanded"><PolicyForm initialClient="2973" /></div>);
  const table = await policesTable();
  await within(table).findByText('053202535665');
  fireEvent.change(within(table).getByRole('searchbox', { name: 'Rechercher un N° police' }), { target: { value: '2023 24' } });
  expect(within(table).getByText('011202324153')).toBeInTheDocument();
  expect(within(table).queryByText('053202535665')).toBeNull();
  expect(within(table).getAllByRole('row')).toHaveLength(2); // the header and the police found
  fireEvent.change(within(table).getByRole('searchbox', { name: 'Rechercher un N° police' }), { target: { value: '999' } });
  expect(within(table).getByText('Aucune police ne correspond à « 999 »')).toBeInTheDocument();
});

test('« Police flotte » can be ticked in « Modifier »: saved by the flotte route, not with the police', async () => {
  await openClient();
  const box = await screen.findByRole('checkbox', { name: 'Police flotte' });
  expect(box).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Modifier' }));
  expect(box).not.toBeDisabled();
  fireEvent.click(box);
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].url).toMatch(/\/api\/flotte\/A1$/);
  expect(puts[0].body).toEqual({ flotte: true });
  expect(await screen.findByText('Police 053202535665 modifiée.')).toBeInTheDocument();
});

test('« Immatriculation » in Gestion des polices: typed, it shows the police of that vehicle and its client', async () => {
  const base = global.fetch;
  const asked = [];
  global.fetch = (url, options) => {
    const u = String(url);
    if (u.includes('/api/polices/detail') && u.includes('num_imat=')) {
      asked.push(new URL(u).searchParams.get('num_imat'));
      const found = detail('011202324153');
      return ok({ ...found, police: { ...found.police, num_imat: '6691 TU 123' } });
    }
    return base(url, options);
  };
  render(<div className="policy-modal-expanded"><PolicyForm /></div>);
  const plate = screen.getByLabelText('Immatriculation');
  expect(plate).toHaveValue('');
  fireEvent.change(plate, { target: { value: '6691 tu 123' } });
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('011202324153'), { timeout: 3000 });
  expect(asked).toEqual(['6691TU123']); // spaces and case ignored
  expect(screen.getByLabelText('Code client')).toHaveValue('2973');
  expect(screen.getByLabelText('Immatriculation')).toHaveValue('6691 TU 123');
});

test('a police flotte of the list opens its polices fictives (« Véhicules de la flotte »)', async () => {
  const base = global.fetch;
  global.fetch = (url, options) => {
    const u = String(url);
    if (u.includes('/api/polices/client/')) return ok([{ ...polices[0], est_flotte: true, risque: 'FLOTTE AUTO' }, ...polices.slice(1)]);
    if (u.includes('/api/flotte/A1')) return ok({ contrat: { num_int: 'A1', num_police: '053202535665', code_client: '2973', nom_client: 'JEMMALI WALID', effet: '2025-11-01', flotte: true }, vehicules: [], avenants: [], nb_actifs: 0, prime_nette: 0, prime_totale: 0 });
    return base(url, options);
  };
  render(<div className="policy-modal-expanded"><PolicyForm initialClient="2973" /></div>);
  const table = await policesTable();
  expect(await within(table).findByRole('button', { name: 'Polices fictives de la police 053202535665' })).toBeInTheDocument();
  expect(within(table).queryByRole('button', { name: 'Polices fictives de la police 011202324153' })).toBeNull();
  fireEvent.click(within(table).getByText('053202535665'));
  expect(await screen.findByRole('dialog', { name: 'Véhicules de la flotte' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'N° Police' })).toHaveValue('053202535665'));
});
