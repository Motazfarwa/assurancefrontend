import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import OrdreVirementDialog from './OrdreVirementDialog';
import { amountSentence, completeRib, ibanOk, inWords, ribOk } from './virement';
import { listTransferAccounts, saveTransferAccount } from '../../services/virementApi';

const gat = { beneficiaire: 'GAT ASSURANCES', banque: 'BIAT', adresse: 'TUNIS', iban: 'TN5908005000651000780671', banque_debit: 'ATTIJARI BANK Mutuelle Ville', compte_debit: '04076161009424923237' };
const agence = { beneficiaire: 'WALID JEMMALI AGENCE', banque: 'ATTIJARI BANK', adresse: 'Mutuelle Ville', iban: 'TN5904076161009519496588', banque_debit: '', compte_debit: '' };
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: ({ children }) => <div data-testid="apercu">{children}</div>, openReportWindow: () => ({}) }));
jest.mock('../../services/virementApi', () => ({ listTransferAccounts: jest.fn(), saveTransferAccount: jest.fn() }));
jest.mock('../../services/journalApi', () => ({
  listJournalCompanies: () => Promise.resolve([{ code_compagnie: 9, nom_compagnie: 'GAT' }, { code_compagnie: 14, nom_compagnie: 'BH' }]),
  getCashPeriods: () => Promise.resolve({ items: [{ jour: '2099-12-31', quinzaine: true }, { jour: '2020-12-15', quinzaine: true, validation: {} }] }),
  getCashAdjustment: () => Promise.resolve({ ajustement: null }),
  // the figures of the feuille GAT of the 15/12/2026 given as the model
  getCashSheet: () => Promise.resolve({
    journaux: [{ jour: '2020-12-15', quittances: 1, primes: 57829.794, tq: 0, frais: 0, commission: 7011 }],
    depenses: [{ nature: 'S', numero: '1', montant: 21654.55 }, { nature: 'R', numero: '2', montant: 2950.046, d_com: 316.923 }],
  }),
  getCompanyAccounts: () => Promise.resolve({ items: [{ code_banque: 'ATTIJARI BH', nom_banque: 'BH ATTIJ 2211', num_compte: '076 161 00949922 11' }] }),
}));
beforeEach(() => {
  listTransferAccounts.mockResolvedValue({ comptes: { 0: agence, 9: gat }, modifiable: true });
  saveTransferAccount.mockReset();
});
const choose = async (name) => {
  render(<OrdreVirementDialog onClose={() => {}} />);
  await screen.findByRole('option', { name });
  userEvent.selectOptions(screen.getByLabelText('Compagnie'), name);
  await waitFor(() => expect(screen.getByLabelText('Feuille de caisse du')).toHaveValue('2020-12-15'));
  await act(() => new Promise((resolve) => { setTimeout(resolve, 0); })); // the amounts and the bank details of the feuille
};
const apercu = async () => {
  userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  return within(screen.getByTestId('apercu')).getAllByRole('article');
};
const spaces = (value) => value.replace(/ /g, ' ');

test('amounts in words', () => {
  expect(spaces(amountSentence(6024.67))).toBe('Six Mille Vingt Quatre Dinars ,670 Millimes (6 024,670) DT');
  expect(spaces(amountSentence(27200.528))).toBe('Vingt Sept Mille Deux Cents Dinars ,528 Millimes (27 200,528) DT');
  expect([0, 21, 71, 80, 81, 91, 99, 100, 180, 1000, 1971, 80000, 200000, 1000000, 2300001].map(inWords)).toEqual([
    'Zéro', 'Vingt Et Un', 'Soixante Et Onze', 'Quatre Vingts', 'Quatre Vingt Un', 'Quatre Vingt Onze', 'Quatre Vingt Dix Neuf', 'Cent', 'Cent Quatre Vingts',
    'Mille', 'Mille Neuf Cent Soixante Et Onze', 'Quatre Vingt Mille', 'Deux Cent Mille', 'Un Million', 'Deux Millions Trois Cent Mille Un']);
});

test('the RIB are completed only when sure', () => {
  expect(completeRib('076 161 00942492 32', true)).toBe('04076161009424923237'); // the one of the agency's letter
  expect(completeRib('76 161 009519496 588', true)).toBe('04076161009519496588');
  expect(completeRib('161 0094378379 14', true)).toBe('04076161009437837914');
  expect(completeRib('032 1100 0263 48', false)).toBe('');
  expect(ibanOk(gat.iban)).toBe(true);
  expect(ribOk('04076161009424923238')).toBe(false);
});

test('GAT: only the 4 fields; Aperçu shows the two letters of the feuille, as the model', async () => {
  await choose('GAT');
  expect(screen.queryByText('Compte à débiter')).not.toBeInTheDocument();
  expect(screen.queryByLabelText(/Montant/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Feuille de caisse du')).toHaveValue('2020-12-15'); // the latest half month reached
  userEvent.type(screen.getByLabelText('N° feuille de caisse'), '202611459');
  const [solde, commission] = await apercu();
  expect(solde).toHaveTextContent('Compte : 04 076 161 0094249232 37');
  expect(solde).toHaveTextContent(/la somme de Vingt Sept Mille Deux Cents Dinars ,52\d Millimes/);
  expect(solde).toHaveTextContent('GAT ASSURANCES');
  expect(solde).toHaveTextContent('IBAN:TN59 080050006510007806 71'); // as the agency's Word letters
  expect(solde).toHaveTextContent('Règlement Feuille De Caisse N°202611459');
  expect(commission).toHaveTextContent(/Six Mille Vingt Quatre Dinars ,6\d\d Millimes/);
  expect(commission).toHaveTextContent('WALID JEMMALI AGENCE');
  expect(commission).toHaveTextContent('Commission Feuille De Caisse du 15/12/2020');
});

test('Aperçu is always enabled and says what is missing', async () => {
  render(<OrdreVirementDialog onClose={() => {}} />);
  await screen.findByRole('option', { name: 'GAT' });
  userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Choisissez la compagnie.');
  expect(screen.queryByTestId('apercu')).not.toBeInTheDocument();
});

test('another compagnie: nothing invented, the administrator types its details once and saves them', async () => {
  saveTransferAccount.mockImplementation((token, code, values) => Promise.resolve(values));
  await choose('BH');
  // BH's own account not known yet: the 2 letters to the agency are shown, those to BH are said to be left out
  const first = await apercu();
  expect(first).toHaveLength(2);
  expect(first[0]).toHaveTextContent('WALID JEMMALI AGENCE');
  expect(first[0]).toHaveTextContent('Compte : 04 076 161 0094992211 63'); // the BH account debited, from Gestion des banques
  expect(first[0]).toHaveTextContent('IBAN:TN59 040761610095194965 88'); // the agency's, as the Word letter « COMM BH »
  expect(first[1]).toHaveTextContent('RS Commission Feuille De Caisse du 15/12/2020');
  expect(screen.getByRole('status')).toHaveTextContent('Lettres non faites (compte de BH à compléter) : Solde à BH ; RS sur commission de l’agence à BH.');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText(/N° de compte/)).toHaveValue('0407 6161 0094 9922 1163'); // from Gestion des banques
  expect(screen.getAllByLabelText('RIB (20 chiffres)')[0]).toHaveValue('');
  userEvent.type(screen.getAllByLabelText('Bénéficiaire')[0], 'X');
  // typed in part: nothing shown, it says what is missing
  userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Coordonnées bancaires de BH incomplètes (compte de BH : banque du bénéficiaire, adresse, RIB)');
  expect(screen.getByRole('alert')).not.toHaveTextContent('compte de l’agence'); // the agency's account is known
  userEvent.type(screen.getAllByLabelText('Banque du bénéficiaire')[0], 'Y');
  userEvent.type(screen.getAllByLabelText('Adresse')[0], 'Z');
  userEvent.type(screen.getAllByLabelText('RIB (20 chiffres)')[0], '08005000651000780671');
  expect(screen.getAllByLabelText('RIB (20 chiffres)')[0]).toHaveValue('0800 5000 6510 0078 0671');
  userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Enregistrez les coordonnées bancaires');
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer les coordonnées' }));
  await screen.findByText('Coordonnées bancaires enregistrées.');
  expect(saveTransferAccount).toHaveBeenCalledTimes(1);
  expect(saveTransferAccount).toHaveBeenCalledWith('t', '14', expect.objectContaining({ beneficiaire: 'X', iban: gat.iban }));
  expect(await apercu()).toHaveLength(4);
});

test('BH: 4 ordres, the RS kept from the solde, transferred to the agency, then paid by the agency to BH', async () => {
  listTransferAccounts.mockResolvedValue({ comptes: { 0: agence, 14: { ...gat, beneficiaire: 'BH' } }, modifiable: true });
  await choose('BH');
  const letters = await apercu();
  expect(letters).toHaveLength(4);
  expect(letters[0]).toHaveTextContent(/26 531,1\d\d\) DT/); // 27 200,525 - 669,408
  expect(letters[2]).toHaveTextContent(/\(669,40\d\) DT/); // 10 % of 7011 - 316,923
  expect(letters[2]).toHaveTextContent('RS Commission Feuille De Caisse du 15/12/2020');
  expect(letters[2]).toHaveTextContent('WALID JEMMALI AGENCE');
  // « RS COMM »: from the agency's own account to BH, the same amount
  expect(letters[3]).toHaveTextContent('ATTIJARI BANK Mutuelle Ville');
  expect(letters[3]).toHaveTextContent('Compte : 04 076 161 0095194965 88');
  expect(letters[3]).toHaveTextContent(/\(669,40\d\) DT/);
  expect(letters[3]).toHaveTextContent(/Bénéficiaire:BH/);
  expect(letters[3]).toHaveTextContent('RS COM Feuille De Caisse du 15/12/2020');
});

test('an employee prints the letters and does not see the bank details', async () => {
  listTransferAccounts.mockResolvedValue({ comptes: { 0: agence, 9: gat }, modifiable: false });
  await choose('GAT');
  expect(screen.queryByRole('button', { name: 'Coordonnées bancaires' })).not.toBeInTheDocument();
  expect(await apercu()).toHaveLength(2);
});
