import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BanqueModal, { formatRib, ribProblem } from './BanqueModal';
import { listBanques, updateBanque } from '../../services/banqueApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/toast', () => ({ showToast: jest.fn() }));
jest.mock('../../services/companyApi', () => ({ listCompanies: () => Promise.resolve([{ code_compagnie: 14, nom_compagnie: 'BH ASSURANCES' }]) }));
jest.mock('../../services/banqueApi', () => ({ listBanques: jest.fn(), updateBanque: jest.fn(), createBanque: jest.fn(), deleteBanque: jest.fn(), extractBanque: jest.fn() }));

const bh = { code_banque: 'ATTIJARI BH', nom_banque: 'BH ATTIJ 2211', num_compte_b: '076 161 00949922 11', credit_ini: 0, date_ini: '2026-03-18', debit: 0, credit: 0, date_maj: '2026-03-19', type_dep: 'T', code_compagnie: 14, archive: false, nom_proprietaire: '', prenom_proprietaire: '' };

test('the N° compte is a RIB of 23 characters, spaces included', () => {
  expect(formatRib('0407 6161 0094 9922 1163')).toBe('04 076 1610094992211 63');
  expect(formatRib('0407 6161 0094 9922 1163')).toHaveLength(23);
  expect(formatRib('0407')).toBe('04 07');
  expect(ribProblem('04 076 1610094992211 63')).toBe('');
  expect(ribProblem('04 076 1610094992211 64')).toMatch(/clé RIB/);
  expect(ribProblem('04 076 16100949922')).toMatch(/23 caractères/);
  expect(ribProblem('076 161 00949922 11', '076 161 00949922 11')).toBe(''); // a legacy N° not changed is kept
  expect(ribProblem('')).toBe('');
});

test('Modifier: the RIB typed is set in its form, refused while incomplete, saved complete', async () => {
  listBanques.mockResolvedValue([bh]);
  updateBanque.mockImplementation((token, code, payload) => Promise.resolve({ ...bh, ...payload }));
  render(<BanqueModal onClose={() => {}} />);
  await screen.findByDisplayValue('076 161 00949922 11');
  userEvent.click(screen.getByRole('button', { name: 'Modifier' }));
  const field = screen.getByLabelText(/^N° compte bancaire/);
  userEvent.clear(field);
  userEvent.type(field, '0407 6161 0094 9922');
  expect(field).toHaveValue('04 076 16100949922');
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByText(/doit comporter 23 caractères, espaces compris \(18 saisis\)/)).toBeInTheDocument();
  expect(updateBanque).not.toHaveBeenCalled();
  userEvent.type(field, '1163');
  expect(field).toHaveValue('04 076 1610094992211 63');
  expect(screen.getByText('23 caractères, espaces compris (23/23)')).toBeInTheDocument();
  userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(updateBanque).toHaveBeenCalledWith('t', 'ATTIJARI BH', expect.objectContaining({ num_compte_b: '04 076 1610094992211 63' })));
});
