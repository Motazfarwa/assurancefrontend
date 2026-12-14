import { render, screen, fireEvent, within } from '@testing-library/react';
import EtatImpayeModal from './EtatImpayeModal';
import { getClientReglements } from '../../services/reglementClientApi';
import { getClientLinks, getMemoireContacts, getRecoveryRate, getUnpaidStatement, sendMemoire } from '../../services/unpaidApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Admin' } }) }));
jest.mock('../../services/unpaidApi', () => ({
  getUnpaidStatement: jest.fn(), getRecoveryRate: jest.fn(), getClientLinks: jest.fn(), listStatementCompanies: () => Promise.resolve({ items: [] }),
  getMemoireContacts: jest.fn(), sendMemoire: jest.fn(), downloadMemoirePdf: jest.fn(), fetchMemoirePdf: jest.fn(), saveFile: jest.fn(),
}));
jest.mock('../../services/reglementClientApi', () => ({ getClientReglements: jest.fn(() => Promise.resolve({ client: null })) }));

beforeEach(() => {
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

test('the mémoire of a client at several compagnies shows only the one with the most to pay, then the virement note', async () => {
  const row = { code_client: '710', nom_client: 'CLIENT TEST', tc: 'T', echeance: '2026-09-01', regle: 0, type_client: 'P' };
  getUnpaidStatement.mockResolvedValue({ limit: 5000, items: [
    { ...row, num_quittance: 'A1', num_int: 'P-CARTE', nom_compagnie: 'CARTE', montant_quittance: 361.4, solde: 361.4 },
    { ...row, num_quittance: 'B1', num_int: 'P-GAT', nom_compagnie: 'GAT', montant_quittance: 671.824, solde: 671.824 },
  ] });
  getClientLinks.mockResolvedValue({ client: { code_client: '710', nom_client: 'CLIENT TEST' }, liens: [] });
  render(<EtatImpayeModal onClose={() => {}} />);
  fireEvent.change(screen.getByLabelText(/Code client/i), { target: { value: '710' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(await screen.findByText('Compagnie : GAT', {}, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByText('Compagnie : CARTE')).not.toBeInTheDocument();
  expect(screen.queryByText('P-CARTE')).not.toBeInTheDocument();
  const note = screen.getByLabelText('Règlement par virement');
  expect(note).toHaveTextContent('par virement bancaire');
  expect(note).not.toHaveTextContent('Remarque');
  expect(note).toHaveTextContent('RIB12456987633254');
  expect(note).toHaveTextContent('copie de l’ordre de virement');
}, 15000);
