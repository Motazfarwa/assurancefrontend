import { render, screen, fireEvent, within } from '@testing-library/react';
import EtatImpayeModal, { accountOf, canChooseAgence, clientsByTotal, inPeriod, inRange, nextMonth, monthEnd, monthLabel, parseMontant, periodMonth, ribDisplay } from './EtatImpayeModal';
import { getClientReglements } from '../../services/reglementClientApi';
import { listBanques } from '../../services/banqueApi';
import { getClientLinks, getMemoireContacts, getRecoveryRate, getUnpaidStatement, sendMemoire } from '../../services/unpaidApi';

let mockUser = { name: 'Admin' };
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: mockUser }) }));
jest.mock('../../services/unpaidApi', () => ({
  getUnpaidStatement: jest.fn(), getRecoveryRate: jest.fn(), getClientLinks: jest.fn(), listStatementCompanies: () => Promise.resolve({ items: [] }),
  getMemoireContacts: jest.fn(), sendMemoire: jest.fn(), downloadMemoirePdf: jest.fn(), fetchMemoirePdf: jest.fn(), saveFile: jest.fn(),
  // the client 1567 was sent its mémoire; the others never
  getLastSending: (token, code) => Promise.resolve({ dernier: code === '1567' ? { date: '2026-12-20T09:05:00', canal: 'email', destinataire: 'x@y.tn' } : null }),
}));
jest.mock('../../services/banqueApi', () => ({ listBanques: jest.fn() }));
jest.mock('../../services/reglementClientApi', () => ({ getClientReglements: jest.fn(() => Promise.resolve({ client: null })) }));

beforeEach(() => {
  // the mocks are reset between tests: a typed code's lookup (350 ms timer) may still fire after its test
  getClientReglements.mockResolvedValue({ client: null });
  listBanques.mockResolvedValue([
    { code_banque: 'GAT ATTIJ 9232', num_compte_b: '076 161 00942492 32', code_compagnie: 9, type_dep: 'T', archive: false, nom_proprietaire: 'Attijari Bank Tunisie', prenom_proprietaire: 'Cabinet Jemmali' },
    { code_banque: 'BIAT CARTE', num_compte_b: 'BIAT 6110 00 629 0 5', code_compagnie: 4, type_dep: 'T', archive: true },
  ]);
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [{
    code_client: '91', nom_client: 'BOUKER TAHAR', num_quittance: '02026094429', num_int: '5219970021', tc: 'T', periode: '09/2026',
    echeance: '2026-09-01', montant_quittance: 1008.159, regle: 0, solde: 1008.159, type_client: 'P',
  }] });
  getRecoveryRate.mockResolvedValue({ annee: 2026, du: '2026-01-01', au: '2026-11-11', encaissements: 2191273.555, primes_exigibles: 3360198.729, quittances_exigibles: 1570, reste: 145160.243, taux: 65.21, precedente: { annee: 2025, taux: 70.97 }, periode: { du: '2022-01-01', au: '2022-12-31', taux: 99.98 } });
});

test('the statement shows only the taux de recouvrement of this year and of the previous one, of every company by default', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  const box = await screen.findByLabelText('Taux de recouvrement');
  expect(within(box).getByText('Taux de recouvrement 2026')).toBeInTheDocument();
  expect(box).toHaveTextContent(/65,21\s%/);
  expect(box).toHaveTextContent(/Taux 2025 : 70,97\s%/);
  expect(box).not.toHaveTextContent(/Primes exigibles|Recouvré|Taux du/);
  // all the companies when none is chosen; the company chosen otherwise
  expect(getRecoveryRate).toHaveBeenCalledWith('t', { code_compagnie: '' });
});

test('every client type is read by default (the sociétés too, as the legacy report); "Type client" narrows it to one', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ type_client: '' }));
});

test('"Type client" ticked with Société reads the sociétés only', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Type client' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Société' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ type_client: 'S' }));
});

test('"Automobile": every policy by default; ticked, the automobile ones only or the others, named on the état', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ automobile: '' }));
});

test('"Automobile" ticked with Non automobile reads the non automobile policies only', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  expect(screen.getByRole('radio', { name: 'Non automobile' })).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Automobile' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Non automobile' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ automobile: 'N' }));
  expect(screen.getByLabelText('Critères')).toHaveTextContent('Branche : Non automobile');
});

test('"Automobile" with its Période (du ... au ...): the clients with an automobile quittance between the dates, with all their quittances', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    { code_client: '91', nom_client: 'BOUKER TAHAR', num_quittance: 'A1', num_int: '011001', tc: 'C', echeance: '2026-12-05', montant_quittance: 300, regle: 0, solde: 300, type_client: 'P', automobile: true },
    { code_client: '91', nom_client: 'BOUKER TAHAR', num_quittance: 'S1', num_int: '701002', tc: 'C', echeance: '2026-03-01', montant_quittance: 120, regle: 0, solde: 120, type_client: 'P', automobile: false },
    { code_client: '92', nom_client: 'SALEM ALI', num_quittance: 'S2', num_int: '701003', tc: 'C', echeance: '2026-12-10', montant_quittance: 80, regle: 0, solde: 80, type_client: 'P', automobile: false },
    { code_client: '93', nom_client: 'KHALED NOUR', num_quittance: 'A2', num_int: '011004', tc: 'C', echeance: '2026-11-10', montant_quittance: 50, regle: 0, solde: 50, type_client: 'P', automobile: true },
  ] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Automobile' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Période' }));
  fireEvent.change(screen.getByLabelText('Début de la période automobile'), { target: { value: '2026-12-01' } });
  fireEvent.change(screen.getByLabelText('Fin de la période automobile'), { target: { value: '2026-12-31' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  // every quittance is read (no automobile nor échéance criterion), the month only chooses the clients
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ automobile: '', date_debut: '', date_fin: '' }));
  expect(screen.getByText('BOUKER TAHAR')).toBeInTheDocument();
  expect(screen.queryByText('SALEM ALI')).not.toBeInTheDocument(); // only a non automobile quittance in December
  expect(screen.queryByText('KHALED NOUR')).not.toBeInTheDocument(); // its automobile quittance is of November
  expect(screen.getByLabelText('Critères')).toHaveTextContent('Période automobile : du 01/12/2026 au 31/12/2026');
});

test('"Automobile" Période: the next month by default (January after December)', () => {
  expect(nextMonth('2026-12-23')).toBe('2027-01');
  expect(nextMonth('2026-03-31')).toBe('2026-04');
  render(<EtatImpayeModal onClose={() => {}} />);
  const next = nextMonth(new Date().toISOString().slice(0, 10));
  expect(screen.getByLabelText('Début de la période automobile')).toHaveValue(`${next}-01`);
  expect(screen.getByLabelText('Fin de la période automobile')).toHaveValue(monthEnd(next));
});

test('"Automobile" Période: both dates are included, and the start must precede the end', async () => {
  expect(inRange([
    { code_client: '1', echeance: '2026-11-10', solde: 5, automobile: true },
    { code_client: '1', echeance: '2026-03-01', solde: 9, automobile: false },
    { code_client: '2', echeance: '2026-11-21', solde: 5, automobile: true },
    { code_client: '3', echeance: '2026-11-15', solde: 0, automobile: true },
  ], '2026-11-10', '2026-11-20', 'O').map((row) => row.echeance)).toEqual(['2026-11-10', '2026-03-01']);
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Automobile' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Période' }));
  fireEvent.change(screen.getByLabelText('Début de la période automobile'), { target: { value: '2026-12-20' } });
  fireEvent.change(screen.getByLabelText('Fin de la période automobile'), { target: { value: '2026-12-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByText('La date de début de la période automobile doit précéder la date de fin.')).toBeInTheDocument();
});

test('"Quittances": every one by default, or only the comptant / the terme', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  expect(screen.getByRole('radio', { name: 'Tous' })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ tc: '' }));
});

test('the dates and the criteria chosen are printed at the top of the état', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /Entre deux dates/ }));
  fireEvent.change(screen.getByLabelText('Date début'), { target: { value: '2026-01-01' } });
  fireEvent.change(screen.getByLabelText('Date fin'), { target: { value: '2026-11-30' } });
  fireEvent.click(screen.getByRole('radio', { name: 'Terme' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  const line = await screen.findByLabelText('Critères');
  expect(line).toHaveTextContent('Échéances : du 01/01/2026 au 30/11/2026');
  expect(line).toHaveTextContent('Affichage : Global');
  expect(line).toHaveTextContent('Pièce : Avec pièce');
  expect(line).toHaveTextContent('Quittances : Terme');
  expect(line).toHaveTextContent('Compagnie : Toutes');
});

test('"Comptant" reads the quittances au comptant only', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Comptant' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ tc: 'C' }));
});

test('« Envoyer » sends the mémoire by the Type d’envoi of the client file (email here) with its PDF', async () => {
  getClientReglements.mockResolvedValue({ client: { nom_client: 'BOUKER TAHAR' } });
  getClientLinks.mockResolvedValue({ client: { code_client: '91', nom_client: 'BOUKER TAHAR' }, liens: [] });
  getMemoireContacts.mockResolvedValue({ code_client: '91', nom_client: 'BOUKER TAHAR', emails: ['tahar@domaine.tn'], telephones: ['22 123 456'], canal: 'email' });
  sendMemoire.mockResolvedValue({ canal: 'email', destinataire: 'tahar@domaine.tn', envoye: true, fichier: 'memoire_reglement_91_20261114.pdf' });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '91' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Envoyer' }, { timeout: 5000 }));
  expect(screen.queryByRole('button', { name: /par WhatsApp/ })).not.toBeInTheDocument();
  const dialog = await screen.findByRole('dialog', { name: /Envoyer par email/ }, { timeout: 5000 });
  await within(dialog).findByDisplayValue('tahar@domaine.tn', {}, { timeout: 5000 });
  expect(within(dialog).getByLabelText('Message').value).toMatch(/1 quittance impayée, total 1\s008,159 TND/);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
  expect(await within(dialog).findByRole('status', {}, { timeout: 5000 })).toHaveTextContent('envoyé par email à tahar@domaine.tn');
  expect(sendMemoire).toHaveBeenCalledWith('t', '91', expect.objectContaining({ canal: 'email', destinataire: 'tahar@domaine.tn', piece: 'avec' }));
}, 15000);

test('« Non débitées » reads the quittances still sans période only', async () => {
  render(<EtatImpayeModal onClose={() => {}} />);
  expect(screen.getByRole('radio', { name: 'Débitées et non débitées' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Non débitées' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByLabelText('Taux de recouvrement');
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ debitee: 'N' }));
  expect(screen.getByLabelText('Critères')).toHaveTextContent('Quittances : Tous · non débitées');
});

test('the mémoire of a client at several compagnies shows all of them (its total is the état\'s), then the account of each', async () => {
  const row = { code_client: '710', nom_client: 'CLIENT TEST', tc: 'T', echeance: '2026-09-01', regle: 0, type_client: 'P' };
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    { ...row, num_quittance: 'A1', num_int: 'P-CARTE', nom_compagnie: 'CARTE', code_compagnie: 4, montant_quittance: 361.4, solde: 361.4 },
    { ...row, num_quittance: 'B1', num_int: 'P-GAT', nom_compagnie: 'GAT', code_compagnie: 9, montant_quittance: 671.824, solde: 671.824 },
  ] });
  getClientLinks.mockResolvedValue({ client: { code_client: '710', nom_client: 'CLIENT TEST' }, liens: [] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '710' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByText('Compagnie : GAT', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByText('Compagnie : CARTE')).toBeInTheDocument();
  expect(screen.getByText('P-CARTE')).toBeInTheDocument();
  expect(screen.getByText((_, el) => el?.tagName === 'P' && /^Total client/.test(el.textContent))).toHaveTextContent(/1\s033,224/);
  // CARTE has no active account (archived): only the GAT one, without its compagnie's name
  const note = await screen.findByLabelText('Règlement par virement');
  expect(note).toHaveTextContent('par virement bancaire');
  expect(note).not.toHaveTextContent('Remarque');
  // the RIB: the compagnie's account in Gestion des banques
  expect(await screen.findByText('0407 6161 0094 2492 3237')).toBeInTheDocument();
  // one row of boxes: the Bénéficiaire and the Banque de l'agence of Gestion des banques, then the RIB
  expect(note).toHaveTextContent(/ci-dessous :BénéficiaireCabinet JemmaliBanqueAttijari Bank TunisieRIB0407 6161 0094 2492 3237Nous vous prions/);
  expect(note).toHaveTextContent('copie de l’ordre de virement');
}, 15000);

test('no virement note when the compagnie has no active account in Gestion des banques', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [{ code_client: '710', nom_client: 'CLIENT TEST', num_quittance: 'A1', num_int: 'P-CARTE', nom_compagnie: 'CARTE', code_compagnie: 4, tc: 'T', echeance: '2026-09-01', montant_quittance: 361.4, solde: 361.4, regle: 0, type_client: 'P' }] });
  getClientLinks.mockResolvedValue({ client: { code_client: '710', nom_client: 'CLIENT TEST' }, liens: [] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '710' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByText('Compagnie : CARTE', {}, { timeout: 5000 })).toBeInTheDocument();
  await screen.findByText('Total client');
  expect(listBanques).toHaveBeenCalled();
  expect(screen.queryByLabelText('Règlement par virement')).not.toBeInTheDocument();
}, 15000);

test('the account of the mémoire: Bénéficiaire and Banque de l\'agence of Gestion des banques, else Assurance Jemmali and the Attijari rule', () => {
  const bank = { code_banque: 'ATTIJARI LLOYD', num_compte_b: '076 161 00949921 46', code_compagnie: 2, type_dep: 'T', archive: false };
  expect(accountOf([{ ...bank, nom_proprietaire: 'Attijari Bank', prenom_proprietaire: 'Cabinet Jemmali' }], 2)).toEqual({ rib: '04076161009499214664', beneficiaire: 'Cabinet Jemmali', banque: 'Attijari Bank' });
  expect(accountOf([bank], 2)).toEqual({ rib: '04076161009499214664', beneficiaire: 'Assurance Jemmali', banque: 'Attijari Bank' });
  expect(accountOf([{ ...bank, code_banque: 'ATB ASTREE 032', num_compte_b: '032 1100 0263 48' }], 2)).toEqual({ rib: '032 1100 0263 48', beneficiaire: 'Assurance Jemmali', banque: '' });
});

test('the RIB of the mémoire is written by 4 digits joined by « - »; an old N° with letters as kept', () => {
  expect(ribDisplay('04 076 1610094992146 64')).toBe('0407 6161 0094 9921 4664');
  // the 20 digits of the RIB, also for an Attijari account kept without 04 and its key (as the agency's letters)
  const attijari = (code, num) => ribDisplay(accountOf([{ code_banque: code, num_compte_b: num, code_compagnie: 1, type_dep: 'T' }], 1).rib);
  expect(attijari('ATTIJARI LLOYD', '076 161 00949921 46')).toBe('0407 6161 0094 9921 4664');
  expect(attijari('ATTIJARI BH', '076 161 00949922 11')).toBe('0407 6161 0094 9922 1163');
  expect(attijari('ATTIJARI GAT', '076 161 00942492 32')).toBe('0407 6161 0094 2492 3237');
  expect(attijari('ATTIJARI MAGH', '161 0094378379 14')).toBe('0407 6161 0094 3783 7914');
  expect(attijari('ATB LLOYD 53', 'ATB 53 1101 0029 69')).toBe('ATB 53 1101 0029 69');
  expect(ribDisplay('ATB 20 1107 0090 33')).toBe('ATB 20 1107 0090 33');
  expect(ribDisplay('')).toBe('');
});

test('Détaillé: the administrator chooses the mémoires of the agence Tunis or Hammamet (by the ville); an employee has no choice', async () => {
  const quittance = (code, nom, ville, solde) => ({ code_client: code, nom_client: nom, ville, num_quittance: `Q${code}`, num_int: `P${code}`, tc: 'C', echeance: '2026-11-12', montant_quittance: solde, regle: 0, solde, type_client: 'P', code_compagnie: 9, nom_compagnie: 'GAT' });
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [quittance('249', 'TECHNIC MARKETING', 'TUNIS', 541.037), quittance('392', 'BEN SALAH', 'HAMMAMET NORD', 100), quittance('410', 'TRABELSI', "M'RAZGA", 50), quittance('500', 'GHARBI', 'HAMMAM LIF', 20)] });
  mockUser = { name: 'Admin', isAdmin: true };
  const { unmount } = render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  const agence = await screen.findByLabelText('Agence des mémoires');
  expect(screen.getByRole('button', { name: 'Envoyer (4 clients)' })).toBeInTheDocument();
  fireEvent.change(agence, { target: { value: 'hammamet' } });
  expect(screen.getByRole('button', { name: 'Envoyer (2 clients)' })).toBeInTheDocument();
  expect(screen.getByText('BEN SALAH')).toBeInTheDocument();
  expect(screen.queryByText('GHARBI')).not.toBeInTheDocument(); // Hammam-Lif is not Hammamet
  fireEvent.change(agence, { target: { value: 'tunis' } });
  expect(screen.getByRole('button', { name: 'Envoyer (2 clients)' })).toBeInTheDocument();
  expect(screen.getByText('TECHNIC MARKETING')).toBeInTheDocument();
  expect(screen.queryByText('BEN SALAH')).not.toBeInTheDocument();
  unmount();
  mockUser = { name: 'May M.' };
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('button', { name: 'Envoyer (4 clients)' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Agence des mémoires')).not.toBeInTheDocument();
  mockUser = { name: 'Admin' };
});

test('the administrator and Bouazzi M. choose the agence of the mémoires; the other users do not', () => {
  expect(canChooseAgence({ name: 'Admin', username: 'Admin', isAdmin: true })).toBe(true);
  expect(canChooseAgence({ name: 'Bouazzi M.', username: 'Bouazzi M.', isAdmin: false })).toBe(true);
  expect(canChooseAgence({ name: 'BOUAZZI M', username: 'BOUAZZI M', isAdmin: false })).toBe(true);
  expect(canChooseAgence({ name: 'bouazzi', username: 'bouazzi', isAdmin: false })).toBe(true);
  expect(canChooseAgence({ name: 'May M.', username: 'May M.', isAdmin: false })).toBe(false);
  expect(canChooseAgence({ name: 'Maaoui E.', username: 'Maaoui E.', isAdmin: false })).toBe(false);
  expect(canChooseAgence(null)).toBe(false);
});

const row = (code, nom, echeance, solde, extra = {}) => ({ code_client: code, nom_client: nom, ville: 'TUNIS', num_quittance: `Q${code}${echeance}`, num_int: `P${code}`, tc: 'C', echeance, montant_quittance: 500, regle: 0, solde, type_client: 'P', code_compagnie: 9, nom_compagnie: 'GAT', ...extra });

test('Détaillé: a mémoire whose Total client is 0,000 (covered by pièces en instance) is neither shown nor sent', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [row('249', 'TECHNIC MARKETING', '2026-11-12', 541.037), row('5066', 'CONTI RAFFAELE', '2026-11-17', 0, { nom_compagnie: 'BH ASSURANCES' })] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('button', { name: 'Envoyer' })).toBeInTheDocument();
  expect(screen.getByText('TECHNIC MARKETING')).toBeInTheDocument();
  expect(screen.queryByText('CONTI RAFFAELE')).not.toBeInTheDocument();
  // nor counted: the same figures as « Global »
  expect(screen.getByRole('dialog', { name: 'Mémoire de règlement' })).toHaveTextContent('Avec pièce · 1 quittance · 1 client · 1 page · total 541,037 TND');
});

test('Global: a client whose total is 0,000 is not listed nor counted (the same figures as Détaillé)', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [row('249', 'TECHNIC MARKETING', '2026-11-12', 541.037), row('5066', 'CONTI RAFFAELE', '2026-11-17', 0, { nom_compagnie: 'BH ASSURANCES' })] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  const preview = await screen.findByRole('dialog', { name: 'Etat des impayées' });
  expect(await within(preview).findByText('TECHNIC MARKETING')).toBeInTheDocument();
  expect(within(preview).queryByText('CONTI RAFFAELE')).not.toBeInTheDocument();
  expect(preview).toHaveTextContent('Avec pièce · 1 quittance · 1 client · total 541,037 TND');
});

test('Détaillé: when every mémoire is at 0,000 there is nothing to show', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [row('5066', 'CONTI RAFFAELE', '2026-11-17', 0)] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Aucune quittance impayée ne correspond aux critères.');
});

test('Période: the clients with a quittance to pay in that month, with all their unpaid quittances (before and after it)', async () => {
  expect(monthEnd('2027-01')).toBe('2027-01-31');
  expect(monthEnd('2028-02')).toBe('2028-02-29');
  expect(monthLabel('2027-01')).toBe('janvier 2027');
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    row('249', 'TECHNIC MARKETING', '2026-11-12', 541.037), row('249', 'TECHNIC MARKETING', '2027-01-10', 100), row('249', 'TECHNIC MARKETING', '2027-02-03', 60),
    row('392', 'BEN SALAH', '2026-12-01', 80), // nothing in January: no mémoire
    row('410', 'TRABELSI', '2027-01-05', 0), // January covered by a pièce: nothing to pay that month
  ] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Période (ayant au moins une quittance durant ce mois)' }));
  fireEvent.change(screen.getByLabelText('Mois'), { target: { value: '2027-01' } });
  expect(screen.getByRole('checkbox', { name: 'Entre deux dates' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('button', { name: 'Envoyer' })).toBeInTheDocument();
  expect(getUnpaidStatement).toHaveBeenLastCalledWith('t', expect.objectContaining({ date_debut: '', date_fin: '' }));
  expect(screen.getByText('TECHNIC MARKETING')).toBeInTheDocument();
  expect(screen.getByText('12/11/2026')).toBeInTheDocument(); // the older unpaid quittance is on the mémoire too
  expect(screen.getByText('10/01/2027')).toBeInTheDocument();
  expect(screen.getByText('03/02/2027')).toBeInTheDocument(); // and the later one
  expect(screen.queryByText('BEN SALAH')).not.toBeInTheDocument();
  expect(screen.queryByText('TRABELSI')).not.toBeInTheDocument();
  expect(inPeriod([row('1', 'A', '2027-02-01', 5)], '2027-01')).toEqual([]);
});

test('the mémoire of an automobile policy (Nature Tarif « A ») shows its immatriculation; the others have no such column', async () => {
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    row('249', 'TECHNIC MARKETING', '2026-11-12', 541.037),
    row('91', 'BOUKER TAHAR', '2026-11-20', 300, { nature_auto: true, immatriculation: '215 TU 4512', nom_compagnie: 'GAT' }),
  ] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: 'Détaillé' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  await screen.findByRole('button', { name: 'Envoyer (2 clients)' });
  const [plain, auto] = screen.getAllByRole('table');
  expect(within(plain).queryByRole('columnheader', { name: 'Immatriculation' })).not.toBeInTheDocument();
  expect(within(auto).getByRole('columnheader', { name: 'Immatriculation' })).toBeInTheDocument();
  expect(within(auto).getByText('215 TU 4512')).toBeInTheDocument();
});

test('a mémoire with two compagnies: one RIB only, that of the compagnie with the highest total', async () => {
  listBanques.mockResolvedValue([
    { code_banque: 'GAT ATTIJ 9232', num_compte_b: '076 161 00942492 32', code_compagnie: 9, type_dep: 'T', archive: false, nom_proprietaire: 'Attijari Bank Tunisie', prenom_proprietaire: 'Cabinet Jemmali' },
    { code_banque: 'BIAT CARTE', num_compte_b: '08 006 0001234567890 12', code_compagnie: 4, type_dep: 'T', archive: false, nom_proprietaire: 'BIAT', prenom_proprietaire: 'Assurance Jemmali' },
  ]);
  const row = { code_client: '710', nom_client: 'CLIENT TEST', tc: 'T', echeance: '2026-09-01', regle: 0, type_client: 'P' };
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    { ...row, num_quittance: 'A1', num_int: 'P-CARTE', nom_compagnie: 'CARTE', code_compagnie: 4, montant_quittance: 361.4, solde: 361.4 },
    { ...row, num_quittance: 'B1', num_int: 'P-GAT', nom_compagnie: 'GAT', code_compagnie: 9, montant_quittance: 671.824, solde: 671.824 },
  ] });
  getClientLinks.mockResolvedValue({ client: { code_client: '710', nom_client: 'CLIENT TEST' }, liens: [] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '710' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  // GAT 671,824 > CARTE 361,400: the GAT account alone
  expect(await screen.findByLabelText('Compte GAT', {}, { timeout: 5000 })).toHaveTextContent(/^BénéficiaireCabinet JemmaliBanqueAttijari Bank TunisieRIB0407 6161 0094 2492 3237$/);
  expect(screen.queryByLabelText('Compte CARTE')).not.toBeInTheDocument();
  expect(screen.getAllByText('Total compagnie')).toHaveLength(2);
}, 15000);

test('the compagnie with the highest total has no account: the RIB of the next one with an account', async () => {
  listBanques.mockResolvedValue([
    { code_banque: 'BIAT CARTE', num_compte_b: '08 006 0001234567890 12', code_compagnie: 4, type_dep: 'T', archive: false, nom_proprietaire: 'BIAT', prenom_proprietaire: 'Assurance Jemmali' },
  ]);
  const row = { code_client: '710', nom_client: 'CLIENT TEST', tc: 'T', echeance: '2026-09-01', regle: 0, type_client: 'P' };
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    { ...row, num_quittance: 'A1', num_int: 'P-CARTE', nom_compagnie: 'CARTE', code_compagnie: 4, montant_quittance: 361.4, solde: 361.4 },
    { ...row, num_quittance: 'B1', num_int: 'P-GAT', nom_compagnie: 'GAT', code_compagnie: 9, montant_quittance: 671.824, solde: 671.824 },
  ] });
  getClientLinks.mockResolvedValue({ client: { code_client: '710', nom_client: 'CLIENT TEST' }, liens: [] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '710' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByLabelText('Compte CARTE', {}, { timeout: 5000 })).toHaveTextContent(/RIB0800 6000 1234 5678 9012/);
  expect(screen.queryByLabelText('Compte GAT')).not.toBeInTheDocument();
}, 15000);

test('Période: the current month until the 22nd, the next one after', () => {
  expect(periodMonth('2026-12-22')).toBe('2026-12');
  expect(periodMonth('2026-12-23')).toBe('2027-01');
  expect(periodMonth('2026-12-26')).toBe('2027-01');
  expect(periodMonth('2027-01-05')).toBe('2027-01');
});

test('« Total client »: the clients whose total is between two amounts, or above one, with all their quittances', async () => {
  expect(parseMontant('1 000,500')).toBe(1000.5);
  expect(parseMontant('abc')).toBeNull();
  const rows = [row('1', 'A', '2026-11-01', 400), row('1', 'A', '2026-12-01', 700), row('2', 'B', '2026-11-01', 500), row('3', 'C', '2026-11-01', 2000)];
  expect(clientsByTotal(rows, 1000).map((item) => item.code_client)).toEqual(['1', '1', '3']); // A: 1 100
  expect(clientsByTotal(rows, 500, 1100).map((item) => item.code_client)).toEqual(['1', '1', '2']); // both bounds included
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: rows.map((item, index) => ({ ...item, nom_client: ['ALPHA', 'ALPHA', 'BETA', 'GAMMA'][index] })) });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Total client' }));
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Saisissez le montant minimum du total client.');
  fireEvent.change(screen.getByLabelText('Total client minimum'), { target: { value: '1 500' } });
  fireEvent.change(screen.getByLabelText('Total client maximum'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Le montant minimum doit être inférieur au montant maximum.');
  fireEvent.click(screen.getByRole('radio', { name: 'Supérieur à' }));
  fireEvent.change(screen.getByLabelText('Total client supérieur à'), { target: { value: '1000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByText('GAMMA')).toBeInTheDocument();
  expect(screen.getByText('ALPHA')).toBeInTheDocument();
  expect(screen.queryByText('BETA')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Critères')).toHaveTextContent(/Total client : supérieur à 1\s000,000 TND/);
});

test('a client searched with a lien: each box shows its own last sending of the mémoire', async () => {
  getClientLinks.mockResolvedValue({ client: { code_client: '91', nom_client: 'BOUKER TAHAR' }, liens: [{ code_client: '1567', nom_client: 'JEMMALI KHALED', relation: 'lien' }] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '91' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  const nav = await screen.findByRole('navigation', { name: 'Client et ses liens' }, { timeout: 5000 });
  const [client, lien] = within(nav).getAllByRole('button').filter((button) => /\d/.test(button.textContent) && !/[◀▶]/.test(button.textContent));
  expect(await within(client).findByText('Jamais envoyé')).toBeInTheDocument();
  expect(await within(lien).findByText(/Envoyé le 20\/12\/2026 09:05 · Email/)).toBeInTheDocument();
}, 15000);
