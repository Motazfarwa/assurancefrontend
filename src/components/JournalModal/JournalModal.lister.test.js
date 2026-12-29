import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import JournalModal from './JournalModal';
import { CashSheet, isJournalDay, journalDay } from './FeuilleCaisse';
import { getExpensesJournal, getReceiptsJournal } from '../../services/journalApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Sami' } }) }));
jest.mock('../../services/journalApi', () => ({
  getReceiptsJournal: jest.fn(), getExpensesJournal: jest.fn(), listJournalCompanies: jest.fn(), postReceipts: jest.fn(), postExpenses: jest.fn(),
  getReceiptChoices: jest.fn(), saveReceiptChoices: jest.fn(), tickReceipts: jest.fn(), getJournalPeriods: jest.fn(), validateJournal: jest.fn(),
}));
jest.mock('./FeuilleCaisse', () => ({
  ...jest.requireActual('./FeuilleCaisse'),
  CashSheet: jest.fn(() => null),
}));

const { listJournalCompanies, tickReceipts, getJournalPeriods, validateJournal } = jest.requireMock('../../services/journalApi');
const period = (jour, debut, extra) => ({ jour, debut, declarees: 2, montant_declare: 200, a_declarer: 1, montant_a_declarer: 100, lignes: 3, montant: 300, validation: null, ...extra });
// The journal opens on its lines (the table); "Lister" opens the window of the journals of the half months.
async function openDetails() {
  await screen.findByRole('button', { name: 'Lister' });
}
const line = (number, extra) => ({
  num_quittance: number, tc: 'T', echeance: '2026-01-01', num_police: '6320245109', code_agence: '00', code_compagnie: 4, nom_compagnie: 'CARTE',
  montant: 100, a_s: 'S', frais: 0, timbre: 0, comm: 2.5, assure: 'MIDANI NEJLA', regle: 100, date_reglement: '2026-02-17T00:00:00',
  comptabilise: false, paye: true, solde_quittance: 0, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(window, 'confirm').mockReturnValue(true); // « Êtes-vous sûr de vouloir confirmer votre modification ? » : OK
  listJournalCompanies.mockResolvedValue([{ code_compagnie: 4, nom_compagnie: 'CARTE' }]);
  tickReceipts.mockImplementation((token, date, items) => Promise.resolve({
    date, comptabilisees: items.filter((item) => item.coche).map((item) => item.num_quittance), retirees: items.filter((item) => !item.coche).map((item) => item.num_quittance),
  }));
  getReceiptsJournal.mockResolvedValue({ items: [
    line('02026017527', { prime_total: 120 }),
    line('02026000001', { comptabilise: true, date_comptabilise: '2026-11-11' }),
    line('02026000002', { comptabilise: true, date_comptabilise: '2026-11-15' }),
  ] });
  getJournalPeriods.mockImplementation((token, params) => Promise.resolve({ items: [period(params.date, '2026-11-01'), period('2026-10-31', '2026-10-16', { a_declarer: 0, montant_a_declarer: 0, montant: 200 }),
    period('2026-10-15', '2026-10-01', { a_declarer: 0, montant_a_declarer: 0, validation: { utilisateur: 'Sami', date_saisie: '2026-10-15T17:30' } })], anterieur: null }));
  getExpensesJournal.mockResolvedValue({ items: [{ num_dep: 9037, numero: '2020007074', nature: 'S', montant: 184.111, code_compagnie: 6, nom_compagnie: 'ASTREE', comptabilise: false }] });
});

test('the journal days: the 15th and the last day of the month', () => {
  expect(journalDay(new Date(2026, 10, 11))).toBe('2026-11-15');
  expect(journalDay(new Date(2026, 1, 16))).toBe('2026-02-28');
  expect(isJournalDay('2026-11-30')).toBe(true);
  expect(isJournalDay('2026-11-11')).toBe(false);
  // the 30th of a month of 31 days is a journal day too, as the 31st; February: its last day (28 / 29)
  ['2026-12-15', '2026-12-30', '2026-12-31', '2026-02-28', '2028-02-29'].forEach((day) => expect(isJournalDay(day)).toBe(true));
  ['2026-12-29', '2026-12-16', '2026-02-27'].forEach((day) => expect(isJournalDay(day)).toBe(false));
});

test('encaissement: listed as it opens, on the journal day (the 15th, or the last day of the month after the 15th)', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  const day = journalDay();
  expect(screen.getByLabelText('Date')).toHaveValue(day);
  await openDetails();
  expect(await screen.findByText('02026017527')).toBeInTheDocument();
  expect(getReceiptsJournal).toHaveBeenCalledWith('t', expect.objectContaining({ date: day, regles: true, periode: true, comptabilises: true }));
  expect(getReceiptsJournal.mock.lastCall[1]).not.toHaveProperty('debut');
});

test('encaissement: the quittances comptabilisées in the journal ticked, those to declare unticked, no validation column; every day is a journal day (nothing red); Réglé shows the prime totale', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-11-15', regles: true, periode: true, comptabilises: true })));
  const row = (await screen.findByText('02026017527')).closest('tr');
  expect(screen.queryByRole('columnheader', { name: 'Validation' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument();
  expect(within(row).getByRole('checkbox')).not.toBeChecked();
  expect(screen.getByLabelText('Choisir 02026000002')).toBeChecked();
  expect(row).not.toHaveClass('is-offday');
  expect(screen.getByText('02026000001').closest('tr')).not.toHaveClass('is-offday');
  expect(screen.getByText('02026000002').closest('tr')).not.toHaveClass('is-offday');
  expect(screen.queryByText(/En rouge/)).not.toBeInTheDocument();
  // « Réglé »: the prime totale (what the client paid in its title)
  const cell = within(row).getByTitle(/Payé par le client : 100,000/);
  expect(cell).toHaveTextContent('120,000');

  // another date: listed again for that date
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-12' } });
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-11-12' })));
  // any day: its lines can be ticked (declared on it), not shown in red, no warning
  await waitFor(() => expect(screen.getByLabelText('Choisir 02026017527')).not.toBeDisabled());
  expect(screen.getByText('02026017527').closest('tr')).not.toHaveClass('is-offday');
  expect(screen.queryByText(/n’est ni le 15/)).not.toBeInTheDocument();
  // "Lister": the window of the journals of the half months, over the table
  expect(getJournalPeriods).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Lister' }));
  expect(await screen.findByRole('dialog', { name: 'Journal d’encaissement · journaux par quinzaine' })).toBeInTheDocument();
  await waitFor(() => expect(getJournalPeriods).toHaveBeenCalled());
  expect(screen.getByText('02026017527')).toBeInTheDocument();
});

test('encaissement: nothing declared or to declare at the date', async () => {
  getReceiptsJournal.mockResolvedValue({ items: [] });
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  expect(await screen.findByText('Aucune quittance déclarée ou à déclarer au 15/11/2026.')).toBeInTheDocument();
});

test('the feuille de caisse opened from the journal is the whole journal of the date (as the legacy JEQ): no selection', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ compagnie: '4' })));
  await screen.findByText('02026017527');
  fireEvent.click(screen.getByRole('button', { name: 'Feuille de caisse' }));
  expect(CashSheet.mock.lastCall[0]).toMatchObject({ date: '2026-11-15' });
  expect(CashSheet.mock.lastCall[0].selection).toBeUndefined();
});

test('dépense: the journal opened lists every company; "Lister" lists the journals again with the filters', async () => {
  render(<JournalModal kind="depense" moduleId="585" onClose={() => {}} />);
  await openDetails();
  expect(await screen.findByText('2020007074')).toBeInTheDocument();
  expect(getExpensesJournal).toHaveBeenCalledWith('t', expect.objectContaining({ compagnie: '' }));
  expect(screen.getByRole('columnheader', { name: 'Compagnie' })).toBeInTheDocument();
  expect(screen.getByText('ASTREE')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('S/R'), { target: { value: 'S' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Lister' }));
  await waitFor(() => expect(getJournalPeriods).toHaveBeenLastCalledWith('t', expect.objectContaining({ type: 'depense', compagnie: '', nature: 'S' })));
});

test('a tick comptabilises the quittance at once on the journal date, an untick takes it back out; the journal is read again', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-11-15' })));
  const pending = await screen.findByLabelText('Choisir 02026017527');
  expect(pending).not.toBeChecked();
  const calls = getReceiptsJournal.mock.calls.length;
  fireEvent.click(pending);
  await waitFor(() => expect(tickReceipts).toHaveBeenCalledWith('t', '2026-11-15', [{ num_quittance: '02026017527', coche: true }]));
  expect(await screen.findByText('Quittance 02026017527 comptabilisée au 15/11/2026.')).toBeInTheDocument();
  await waitFor(() => expect(getReceiptsJournal.mock.calls.length).toBeGreaterThan(calls));
  await waitFor(() => expect(screen.getByLabelText('Choisir 02026000002')).not.toBeDisabled());
  fireEvent.click(screen.getByLabelText('Choisir 02026000002'));
  await waitFor(() => expect(tickReceipts).toHaveBeenLastCalledWith('t', '2026-11-15', [{ num_quittance: '02026000002', coche: false }]));
  expect(await screen.findByText('Quittance 02026000002 retirée du journal du 15/11/2026 : à déclarer.')).toBeInTheDocument();
});

test('a tick is applied at once, without confirmation', async () => {
  window.confirm.mockReturnValue(false);
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  const pending = await screen.findByLabelText('Choisir 02026017527');
  fireEvent.click(pending);
  expect(window.confirm).not.toHaveBeenCalled();
  await waitFor(() => expect(tickReceipts).toHaveBeenLastCalledWith('t', '2026-11-15', [{ num_quittance: '02026017527', coche: true }]));
});

test('"Lister": one line per journal of the half months, without "Valider" (validated with the feuille de caisse)', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Lister' }));
  await waitFor(() => expect(getJournalPeriods).toHaveBeenLastCalledWith('t', expect.objectContaining({ type: 'encaissement', date: '2026-11-15', nombre: 12 })));
  const current = (await screen.findByRole('button', { name: 'Journal d’encaissement du 15/11/2026' })).closest('tr');
  const previous = screen.getByRole('button', { name: 'Journal d’encaissement du 31/10/2026' }).closest('tr');
  expect(within(current).getByText('300,000')).toBeInTheDocument();
  // everything already comptabilisé (by the old software) but never validated: still to validate
  expect(within(previous).getByText('Non validé')).toBeInTheDocument();
  // validated in the new system: done
  const validated = screen.getByRole('button', { name: 'Journal d’encaissement du 15/10/2026' }).closest('tr');
  expect(within(validated).getByTitle('Validé le 15/10/2026 à 17:30 par Sami')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument();
  expect(validateJournal).not.toHaveBeenCalled();
  // pagination: 12 journals (6 months) per page
  fireEvent.click(screen.getByRole('button', { name: 'Page suivante' }));
  await waitFor(() => expect(getJournalPeriods).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-05-15', nombre: 12 })));
  fireEvent.click(await screen.findByRole('button', { name: '1' }));
  await waitFor(() => expect(getJournalPeriods).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-11-15', nombre: 12 })));
  // "Détails": the window closes, the journal of that date is listed in the table
  fireEvent.click(within(previous).getByRole('button', { name: 'Détails' }));
  expect(screen.queryByRole('dialog', { name: 'Journal d’encaissement · journaux par quinzaine' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Date')).toHaveValue('2026-10-31');
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ date: '2026-10-31' })));
});

test('a quittance comptabilisée then paid again by a pièce not comptabilisée: one line ticked, one line unticked', async () => {
  getReceiptsJournal.mockResolvedValue({ items: [
    line('12690396', { comptabilise: true, date_comptabilise: '2026-11-12', montant: 140, a_s: 'A', partie: 'declaree' }),
    line('12690396', { comptabilise: false, montant: 35, a_s: 'A', partie: 'a_declarer' }),
  ] });
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await waitFor(() => expect(screen.getByLabelText('Choisir 12690396')).toBeChecked());
  const rest = screen.getByLabelText('Choisir 12690396 (à déclarer)');
  expect(rest).not.toBeChecked();
  fireEvent.click(rest);
  await waitFor(() => expect(tickReceipts).toHaveBeenCalledWith('t', '2026-11-15', [{ num_quittance: '12690396', coche: true }]));
});

test('encaissement: the total is the montant à déclarer, the sum of the lines ticked', async () => {
  getReceiptsJournal.mockResolvedValue({ items: [
    line('1195883', { montant: 448.76, comm: 99.5, comptabilise: true, date_comptabilise: '2026-12-15' }),
    line('1179535', { montant: 5295, comm: 708.75, comptabilise: true, date_comptabilise: '2026-12-15' }),
    line('4888.2026', { montant: 3060.6, comm: 409.5 }),
  ] });
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-12-15' } });
  const box = await screen.findByLabelText('Montant à déclarer');
  await waitFor(() => expect(box).toHaveTextContent(/Montant à déclarer \(2 choisies\)5\s743,760 TND/));
  expect(box).toHaveTextContent(/sur 8\s804,360 listés \(3 lignes\)/);
  const total = screen.getByText(/Total à déclarer/).closest('tr');
  expect(total).toHaveTextContent('Total à déclarer (2 lignes choisies)');
  expect(total).toHaveTextContent(/Total général : 5\s743,760/);
  expect(total).toHaveTextContent(/808,250/); // the commissions of the lines ticked
});

test('« Imprimer le journal »: only the quittances ticked (comptabilisées), the same total as the « Montant à déclarer »', async () => {
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  await waitFor(() => expect(getReceiptsJournal).toHaveBeenLastCalledWith('t', expect.objectContaining({ compagnie: '4', date: '2026-11-15' })));
  await screen.findByText('02026017527');
  expect(screen.getByLabelText('Montant à déclarer')).toHaveTextContent('200,000 TND');
  fireEvent.click(screen.getByRole('button', { name: 'Imprimer le journal' }));
  const sheet = await screen.findByRole('article');
  expect(within(sheet).getByText('02026000001')).toBeInTheDocument();
  expect(within(sheet).getByText('02026000002')).toBeInTheDocument();
  expect(within(sheet).queryByText('02026017527')).not.toBeInTheDocument();
  expect(sheet).toHaveTextContent('Total général : 200,000');
});

test('ticks are fast: each box changes at once, the server is told in order, the journal is read again once at the end; a refused tick goes back', async () => {
  const answers = [];
  tickReceipts.mockImplementation((token, date, items) => new Promise((resolve, reject) => answers.push({ items, resolve, reject })));
  render(<JournalModal kind="encaissement" moduleId="580" onClose={() => {}} />);
  await openDetails();
  fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2026-11-15' } });
  const first = await screen.findByLabelText('Choisir 02026017527');
  const reads = getReceiptsJournal.mock.calls.length;
  fireEvent.click(first); // tick
  expect(first).toBeChecked();
  expect(first).not.toBeDisabled();
  fireEvent.click(screen.getByLabelText('Choisir 02026000002')); // untick, before the first answer
  expect(screen.getByLabelText('Choisir 02026000002')).not.toBeChecked();
  await waitFor(() => expect(answers).toHaveLength(1)); // one at a time, in the order of the clicks
  answers[0].resolve({ comptabilisees: ['02026017527'], retirees: [] });
  await waitFor(() => expect(answers).toHaveLength(2));
  expect(answers[1].items).toEqual([{ num_quittance: '02026000002', coche: false }]);
  answers[1].reject(new Error('Refusé par le serveur.'));
  // the refused untick goes back, with the error
  await waitFor(() => expect(screen.getByLabelText('Choisir 02026000002')).toBeChecked());
  expect(await screen.findByText('Refusé par le serveur.')).toBeInTheDocument();
  // read again once, after the last answer
  await waitFor(() => expect(getReceiptsJournal.mock.calls.length).toBe(reads + 1), { timeout: 3000 });
});
