import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BanqueModal, { formatRib, ribProblem, showRibGroups } from './BanqueModal';
import { listBanques, updateBanque } from '../../services/banqueApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/toast', () => ({ showToast: jest.fn() }));
jest.mock('../../services/companyApi', () => ({ listCompanies: () => Promise.resolve([{ code_compagnie: 14, nom_compagnie: 'BH ASSURANCES' }]) }));
jest.mock('../../services/banqueApi', () => ({ listBanques: jest.fn(), updateBanque: jest.fn(), createBanque: jest.fn(), deleteBanque: jest.fn(), extractBanque: jest.fn() }));

const bh = { code_banque: 'ATTIJARI BH', nom_banque: 'BH ATTIJ 2211', num_compte_b: '076 161 00949922 11', credit_ini: 0, date_ini: '2026-03-18', debit: 0, credit: 0, date_maj: '2026-03-19', type_dep: 'T', code_compagnie: 14, archive: false, nom_proprietaire: '', prenom_proprietaire: '' };

test('the N° compte is a RIB written by 4 digits: 24 characters, spaces included', () => {
  expect(formatRib('04 076 1610094992211 63')).toBe('0407 6161 0094 9922 1163');
  expect(formatRib('0407-6161-0094-9922-1163')).toHaveLength(24);
  expect(formatRib('040761')).toBe('0407 61');
  expect(ribProblem('0407 6161 0094 9922 1163')).toBe('');
  expect(ribProblem('0407 6161 0094 9922 1164')).toMatch(/clé RIB/);
  expect(ribProblem('0407 6161 0094 9922')).toMatch(/24 caractères/);
  expect(ribProblem('076 161 00949922 11', '076 161 00949922 11')).toBe(''); // a legacy N° not changed is kept
  expect(ribProblem('0761 6100 9499 2211', '076 161 00949922 11')).toBe(''); // only shown by 4
  expect(ribProblem('')).toBe('');
  expect(showRibGroups('076 161 00949922 11')).toBe('0761 6100 9499 2211');
  expect(showRibGroups('ATB 20 1107 0090 33')).toBe('ATB 20 1107 0090 33');
});

test('the N° compte is shown by 4; saved unchanged as kept, or typed whole by 4', async () => {
  listBanques.mockResolvedValue([bh]);
  updateBanque.mockImplementation((token, code, payload) => Promise.resolve({ ...bh, ...payload }));
  render(<BanqueModal onClose={() => {}} />);
  await screen.findByDisplayValue('0761 6100 9499 2211');
  userEvent.click(screen.getByRole('button', { name: 'Modifier' }));
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(updateBanque).toHaveBeenLastCalledWith('t', 'ATTIJARI BH', expect.objectContaining({ num_compte_b: '076 161 00949922 11' })));
  userEvent.click(await screen.findByRole('button', { name: 'Modifier' }));
  const field = screen.getByLabelText(/^N° compte bancaire/);
  userEvent.clear(field);
  userEvent.type(field, '04 076 16100949922');
  expect(field).toHaveValue('0407 6161 0094 9922');
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByText(/doit comporter 24 caractères, espaces compris \(19 saisis\)/)).toBeInTheDocument();
  userEvent.type(field, '1163');
  expect(field).toHaveValue('0407 6161 0094 9922 1163');
  expect(screen.getByText('24 caractères, espaces compris (24/24)')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(updateBanque).toHaveBeenLastCalledWith('t', 'ATTIJARI BH', expect.objectContaining({ num_compte_b: '0407 6161 0094 9922 1163' })));
});

test('« Archiver » replaces « Supprimer »: the account is kept, archived, and can be brought back', async () => {
  listBanques.mockResolvedValueOnce([bh]).mockResolvedValueOnce([{ ...bh, archive: true }]);
  updateBanque.mockImplementation((token, code, payload) => Promise.resolve({ ...bh, ...payload }));
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BanqueModal onClose={() => {}} />);
  const button = await screen.findByRole('button', { name: 'Archiver' });
  expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument();
  userEvent.click(button);
  await waitFor(() => expect(updateBanque).toHaveBeenCalledWith('t', 'ATTIJARI BH', expect.objectContaining({
    archive: true, nom_banque: 'BH ATTIJ 2211', num_compte_b: '076 161 00949922 11', date_ini: '2026-03-18', code_compagnie: 14 })));
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Archiver le compte ATTIJARI BH'));
  window.confirm.mockRestore();
});
