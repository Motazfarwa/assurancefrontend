import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import FeuilleCaisseModal, { journalDay } from './FeuilleCaisse';
import { getCashPeriods, getCashSheet, getCashValidation, getCompanyAccounts, getExpensesJournal, getReceiptsJournal, listJournalCompanies, validateCashSheet } from '../../services/journalApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Sami' } }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: () => null, openReportWindow: jest.fn() }));
jest.mock('../OrdreVirement/OrdreVirementDialog', () => ({ __esModule: true, default: ({ initialCompagnie, initialJour }) => <div role="dialog" aria-label="Ordre de virement">{`${initialCompagnie} ${initialJour}`}</div> }));
jest.mock('../../services/journalApi', () => ({
  getCashAdjustment: jest.fn(), getCashPeriods: jest.fn(), getCashSheet: jest.fn(() => new Promise(() => {})), saveCashAdjustment: jest.fn(), listJournalCompanies: jest.fn(),
  getCompanyAccounts: jest.fn(), getReceiptsJournal: jest.fn(), getExpensesJournal: jest.fn(), getCashValidation: jest.fn(), validateCashSheet: jest.fn(),
}));

const receipt = (number, extra) => ({ num_quittance: number, echeance: '2026-10-01', num_police: 'P1', assure: 'CLIENT', a_s: 'S', montant: 100, regle: 100, comptabilise: false, paye: true, ...extra });

beforeEach(() => {
  getCashPeriods.mockResolvedValue({ items: [
    { jour: '2026-11-30', debut: '2026-11-16', quinzaine: true, encaissements: 70, montant_encaissements: 107390.898, depenses: 4, montant_depenses: 19303.6, validation: { utilisateur: 'Sami', date_saisie: '2026-12-01T09:00' } },
    { jour: '2026-11-15', debut: '2026-11-01', quinzaine: true, encaissements: 106, montant_encaissements: 92252.067, depenses: 0, montant_depenses: 0, validation: null },
  ] });
  listJournalCompanies.mockResolvedValue([{ code_compagnie: 4, nom_compagnie: 'CARTE', code_agent: '123' }]);
  getCashValidation.mockResolvedValue({ validation: null });
  getReceiptsJournal.mockResolvedValue({ items: [receipt('Q1'), receipt('Q2', { paye: false, a_s: 'S' }), receipt('Q3', { comptabilise: true, date_comptabilise: '2026-11-11' })] });
  getExpensesJournal.mockResolvedValue({ items: [{ num_dep: 5, numero: 'S5', nature: 'S', montant: 40, comptabilise: false }] });
  getCompanyAccounts.mockResolvedValue({ items: [{ code_banque: 'B12', nom_banque: 'BIAT CARTE', num_compte: '0800' }] });
  validateCashSheet.mockResolvedValue({ validation: { jour: journalDay(), quittances: 1, encaissements: 100, depenses: 1, montant_depenses: 40, utilisateur: 'Sami', date_saisie: '2026-11-11T16:00' } });
});

test('the feuille de caisse: "Lister" shows the feuilles of several months, "Détails" the lines of one; there is no "Valider" in the module itself', async () => {
  render(<FeuilleCaisseModal moduleId="590" onClose={() => {}} />);
  expect(screen.getByLabelText('Date')).toHaveValue(journalDay());
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });

  fireEvent.click(screen.getByRole('button', { name: 'Lister' }));
  const list = await screen.findByRole('dialog', { name: 'Feuilles de caisse par quinzaine' });
  expect(getCashPeriods).toHaveBeenCalledWith('t', { compagnie: 4, date: journalDay(), nombre: 12 });
  const validated = await within(list).findByRole('row', { name: /Feuille de caisse du 30\/11\/2026/ });
  expect(validated).toHaveTextContent('du 16/11 au 30/11');
  expect(validated).toHaveTextContent('Validée');
  const pending = within(list).getByRole('row', { name: /Feuille de caisse du 15\/11\/2026/ });
  expect(pending).toHaveTextContent('Non validée');
  expect(getReceiptsJournal).not.toHaveBeenCalled();
  // « Détails »: the lines of that feuille, its date the one of the module
  fireEvent.click(within(pending).getByRole('button', { name: 'Détails' }));
  expect(await screen.findByText('Q1')).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Feuilles de caisse par quinzaine' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Date')).toHaveValue('2026-11-15');
  expect(getReceiptsJournal).toHaveBeenCalledWith('t', expect.objectContaining({ compagnie: '4', date: '2026-11-15', regles: true, periode: true, comptabilises: true }));
  expect(screen.getByRole('row', { name: /Q2/ })).toHaveTextContent('Reste dû (non déclaré)');
  expect(screen.getByText('S5')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Valider' })).not.toBeInTheDocument();
});

test('the Aperçu of the feuille de caisse has "Valider": after a confirmation the feuille of the day is validated', async () => {
  getCashSheet.mockResolvedValue({ journaux: [{ jour: journalDay(), quittances: 1, primes: 100, tq: 0, commission: 10, frais: 0 }], depenses: [{ num_dep: 5, nature: 'S', jour: journalDay(), montant: 40, numero: 'S5', d_com: 0 }] });
  render(<FeuilleCaisseModal moduleId="590" onClose={() => {}} />);
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  // under the « Cumul des totaux »: the solde, recettes 101 (100 + RS commission 1) less dépenses 50 (10 + 40)
  expect(await screen.findByRole('row', { name: /Solde \(recettes − dépenses\)/ })).toHaveTextContent('51,000');
  fireEvent.click(await screen.findByRole('button', { name: 'Valider' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Valider la feuille de caisse ?' });
  expect(dialog).toHaveTextContent(/Encaissements de la feuille1 · 100,000 TND/);
  expect(dialog).toHaveTextContent(/Dépenses de la feuille1 · 40,000 TND/);
  // the company's account and the N° of the cheque are asked before it can be validated
  expect(await within(dialog).findByRole('option', { name: 'B12 — BIAT CARTE · 0800' })).toBeInTheDocument();
  expect(getCompanyAccounts).toHaveBeenCalledWith('t', 4);
  expect(within(dialog).getByRole('button', { name: 'Oui, valider' })).toBeDisabled();
  fireEvent.change(within(dialog).getByLabelText('N° du chèque 1'), { target: { value: '5544332' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oui, valider' }));
  await waitFor(() => expect(validateCashSheet).toHaveBeenCalledWith('t', { compagnie: 4, jour: journalDay(), code_banque: 'B12', num_cheques: ['5544332'], virement: false }));
  expect(await screen.findByText(/Feuille validée le/)).toBeInTheDocument();
  // not paid by virement: no « Ordre virement »
  expect(screen.queryByRole('button', { name: 'Ordre virement' })).not.toBeInTheDocument();
});

test('several cheques and « Virement » at the validation; the feuille validated with virement has « Ordre virement » beside « Détails »', async () => {
  getCashSheet.mockResolvedValue({ journaux: [{ jour: journalDay(), quittances: 1, primes: 100, tq: 0, commission: 10, frais: 0 }], depenses: [] });
  validateCashSheet.mockResolvedValue({ validation: { jour: journalDay(), quittances: 1, encaissements: 100, depenses: 0, montant_depenses: 0, utilisateur: 'Sami', date_saisie: '2026-11-11T16:00', code_banque: 'B12', num_cheque: '111, 222', virement: true } });
  render(<FeuilleCaisseModal moduleId="590" onClose={() => {}} />);
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByLabelText('Compagnie'), { target: { value: '4' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Valider' }));
  const dialog = screen.getByRole('alertdialog', { name: 'Valider la feuille de caisse ?' });
  await within(dialog).findByRole('option', { name: 'B12 — BIAT CARTE · 0800' });
  // « Virement » alone is enough to validate
  fireEvent.click(within(dialog).getByLabelText('Virement'));
  expect(within(dialog).getByRole('button', { name: 'Oui, valider' })).toBeEnabled();
  fireEvent.change(within(dialog).getByLabelText('N° du chèque 1'), { target: { value: ' 111 ' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Ajouter un chèque' }));
  fireEvent.change(within(dialog).getByLabelText('N° du chèque 2'), { target: { value: '222' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '+ Ajouter un chèque' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Retirer le chèque 3' }));
  expect(within(dialog).queryByLabelText('N° du chèque 3')).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Oui, valider' }));
  await waitFor(() => expect(validateCashSheet).toHaveBeenCalledWith('t', { compagnie: 4, jour: journalDay(), code_banque: 'B12', num_cheques: ['111', '222'], virement: true }));
  expect(await screen.findByText(/Chèques N° 111, 222 · Virement · compte B12/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Ordre virement' }));
  expect(screen.getByRole('dialog', { name: 'Ordre de virement' })).toHaveTextContent(`4 ${journalDay()}`);
});
