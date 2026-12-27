import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import VerificationComptesModal, { PrimesSheet, ecartOf, readReleves, totalsOf } from './VerificationComptesModal';
import { getAccountsVerification, saveAccountsVerification } from '../../services/journalApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/journalApi', () => ({ getAccountsVerification: jest.fn(), saveAccountsVerification: jest.fn() }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: ({ children }) => <div data-testid="liste">{children}</div>, openReportWindow: () => ({}) }));

const account = (code, primes, sinistres, extra = {}) => ({
  code_banque: code, nom_banque: code, archive: false, primes_non_remises: primes, primes_non_comptabilisees: primes, primes_fc_non_remise: 0,
  primes_autres_compagnies: 0, sinistres_non_passes: sinistres, solde_attendu: Math.round((primes - sinistres) * 1000) / 1000, solde_releve: null, ecart: null,
  solde_app: 0, primes: [], sinistres: [], ...extra,
});
const BODY = {
  date_debut: '2026-11-16', date_fin: '2026-12-18', total: {}, enregistrement: null,
  compagnies: [
    { code_compagnie: 14, nom_compagnie: 'BH ASSURANCES', dernieres_remises: [{ jour: '2026-12-15', sorties: [] }], comptes: [account('ATTIJARI BH', 24243, 0, {
      primes: [{ date: '2026-12-15', num_reg_cli: 1, code_client: '4355', nom_client: 'CLIENT', num_quittance: 'Q1', montant: 24243, etat: 'fc_non_remise', jour_fc: '2026-12-15', autre_compagnie: false, sans_compagnie: false }],
    })] },
    { code_compagnie: 9, nom_compagnie: 'GAT', dernieres_remises: [], comptes: [account('ATTIJARI GAT', 3494.063, 316.527), account('ATB GAT 032', 11.06, 0, { archive: true })] },
  ],
};

test('the écart is the balance typed less the solde attendu (negative: money missing)', () => {
  expect(ecartOf(24243, 24662.268)).toBe(419.268);
  expect(ecartOf(3177.536, 3000)).toBe(-177.536);
  expect(ecartOf(100, null)).toBeNull();
});

test('reads the balances typed and totals a company only when every account has its balance', () => {
  expect(readReleves({ A: '1.234,500', B: '', C: 'abc' })).toEqual({ releves: { A: 1234.5, B: null }, invalid: ['C'] });
  const comptes = BODY.compagnies[1].comptes;
  expect(totalsOf(comptes, { 'ATTIJARI GAT': 3177.536 })).toMatchObject({ attendu: 3188.596, releve: null, ecart: null });
  expect(totalsOf(comptes, { 'ATTIJARI GAT': 3177.536, 'ATB GAT 032': 0 })).toMatchObject({ primes: 3505.123, sinistres: 316.527, releve: 3177.536, ecart: -11.06 });
});

test('module 599 is given to users in Access users (not for the administrator only)', () => {
  const module = INSURANCE_MODULES.find((item) => item.form === 'verification-comptes');
  expect(module).toMatchObject({ id: '599', category: 'accounting' });
  expect(module.adminOnly).toBeFalsy();
});

test('calculates, shows the écart of the balance typed, the detail of an account, and saves the balances', async () => {
  getAccountsVerification.mockImplementation((token, params) => Promise.resolve({ ...BODY, date_fin: params.date_fin }));
  saveAccountsVerification.mockResolvedValue({ enregistre: true });
  render(<VerificationComptesModal moduleId="599" onClose={() => {}} />);
  expect(screen.queryByRole('button', { name: /Reprendre/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  // only the date of the verification is chosen (the start is the server's: the 16th of the month before)
  expect(getAccountsVerification).toHaveBeenCalledWith('token', { date_fin: expect.any(String) });
  expect(screen.queryByLabelText(/Primes encaissées depuis le/)).toBeNull();
  const input = await screen.findByLabelText('Solde relevé ATTIJARI BH');
  await userEvent.type(input, '24000');
  expect(screen.getAllByText('-243,000')[0]).toHaveClass('is-missing');
  expect(screen.getByText('archivé')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /ATTIJARI BH/ }));
  expect(screen.getByText('Sur la FC du 15/12/2026, non remise')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer les soldes' }));
  expect(saveAccountsVerification).toHaveBeenCalledWith('token', { date_debut: expect.any(String), date_fin: expect.any(String), releves: { 'ATTIJARI BH': 24000, 'ATTIJARI GAT': null, 'ATB GAT 032': null } });
  expect(await screen.findByRole('status')).toHaveTextContent('enregistrée');
});

test('« Lister »: the primes non remises from the 1st of January of the year, by account, with their état and totals', async () => {
  getAccountsVerification.mockImplementation((token, params) => Promise.resolve({ ...BODY, date_debut: params.date_debut || BODY.date_debut, date_fin: params.date_fin }));
  render(<VerificationComptesModal moduleId="599" onClose={() => {}} />);
  const year = new Date().getFullYear();
  await userEvent.click(screen.getByRole('button', { name: `Lister les primes non remises ${year}` }));
  expect(getAccountsVerification).toHaveBeenCalledWith('token', expect.objectContaining({ date_debut: `${year}-01-01` }));
  const list = await screen.findByTestId('liste');
  expect(list).toHaveTextContent('BH ASSURANCES · ATTIJARI BH');
  expect(list).toHaveTextContent('Sur la FC du 15/12/2026, non remise');
  expect(list).not.toHaveTextContent('ATTIJARI GAT'); // nothing listed for an account without primes
});

test('the list: totals by état and the total', () => {
  render(<PrimesSheet data={{ ...BODY, date_debut: '2026-01-01' }} onClose={() => {}} />);
  expect(screen.getByRole('row', { name: 'Sur une FC non remise (1) 24.243,000' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'Pas encore sur une feuille de caisse (0) 0,000' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: 'TOTAL DES PRIMES NON REMISES 24.243,000 DT' })).toBeInTheDocument();
});
