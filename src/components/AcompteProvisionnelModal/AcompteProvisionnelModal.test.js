import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AcompteProvisionnelModal, { computeAcompte, numeroOf, rowWithBrut } from './AcompteProvisionnelModal';
import { getAcompteProvisionnel, getBilan, saveAcompteProvisionnel } from '../../services/journalApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/journalApi', () => ({ getAcompteProvisionnel: jest.fn(), saveAcompteProvisionnel: jest.fn(), getBilan: jest.fn() }));

const cert = (cle, compagnie, libelle, brut, rs) => ({ cle, code_type: 'E06', compagnie, date: '2026-10-29', libelle, brut, rs, net: brut - rs });

test('module 416 « Acompte provisionnel » is in Comptabilité; the acompte of the month by default', () => {
  expect(INSURANCE_MODULES.find((item) => item.id === '416')).toMatchObject({ category: 'accounting', form: 'acompte-provisionnel' });
  expect([numeroOf(6), numeroOf(7), numeroOf(9), numeroOf(12)]).toEqual([1, 2, 2, 3]);
});

test('the 3rd acompte 2026 of the paper form: 30 % of 46 730 less the retenues and the excédent before = excédent 146 030,559', () => {
  const result = computeAcompte({ base: 46730, excedent_precedent: 147702.763, certificats: [{ retenue: 12346.796 }] });
  expect(result).toMatchObject({ theorique: 14019, retenues: 12346.796, total: 160049.559, reste: -146030.559 });
});

test('the 2nd acompte 2026 of the télédéclaration: excédent 147 702,763 (ف), total 0; plus/moins-value and pénalités', () => {
  const second = computeAcompte({ base: 46730, excedent_precedent: 155466.642, certificats: [{ retenue: 6255.121 }] });
  expect(second).toMatchObject({ baseTheorique: 46730, theorique: 14019, total: 161721.763, reste: -147702.763, aPayer: 0 });
  // base théorique = base + moins-value − plus-value; the pénalités added to what is due
  expect(computeAcompte({ base: 10000, plus_value: 2000, moins_value: 500, penalites: 12.5, certificats: [] }))
    .toMatchObject({ baseTheorique: 8500, theorique: 2550, reste: 2550, aPayer: 2562.5 });
});

test('the certificats not declared before are ticked; one of another acompte is greyed; the excédent of the acompte before is carried', async () => {
  getAcompteProvisionnel.mockResolvedValue({ annee: 2026, numero: 3, acompte: null, declarant: { declarant: 'JEMMALI WALID', matricule_fiscal: '043083F', adresse: '4 RUE OHOD' },
    certificats: [cert('a', 'GAT', 'COM FC GAT DU 31/10/2026', 16892.541, 1689.254), cert('b', 'GAT', 'COM FC GAT DU 15/09/2026', 6477.443, 647.744)],
    autres: [{ annee: 2026, numero: 2, donnees: { base: 46730, excedent_precedent: 160000, certificats: [{ cle: 'b', date: '15/09/2026', organisme: 'GAT', brut: 6477.443, retenue: 647.744 }] } }] });
  saveAcompteProvisionnel.mockResolvedValue({ enregistre: true });
  render(<AcompteProvisionnelModal moduleId="416" onClose={() => {}} />);
  // the base of the year (same for the three acomptes) and the excédent of the 2nd: 14 019 − (160 000 + 647,744) < 0
  expect(await screen.findByLabelText('Base : impôt de l’année précédente')).toHaveValue('46.730,000');
  expect(screen.getByLabelText('Excédent de l’acompte provisionnel précédent')).toHaveValue('146.628,744');
  expect(screen.getByRole('checkbox', { name: 'Déclarer GAT 31/10/2026' })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Déclarer GAT 15/09/2026' })).toBeDisabled();
  expect(screen.getByText('déclaré en acompte n° 2 de 2026')).toBeInTheDocument();
  // a vie certificat at 20 %
  const retenue = screen.getByLabelText('Retenue 1');
  await userEvent.clear(retenue);
  await userEvent.type(retenue, '3378,508');
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const sent = saveAcompteProvisionnel.mock.calls[0][1];
  expect(sent).toMatchObject({ annee: 2026, numero: 3, base: 46730, excedent_precedent: 146628.744, declarant: 'JEMMALI WALID' });
  expect(sent.certificats).toEqual([{ cle: 'a', date: '31/10/2026', organisme: 'GAT', brut: 16892.541, retenue: 3378.508 }]);
  expect(await screen.findByRole('status')).toHaveTextContent('3ème acompte 2026 enregistré');
  expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled();
});

test('« Reprendre l’impôt du bilan » takes the impôt of the bilan of the year before', async () => {
  getAcompteProvisionnel.mockResolvedValue({ annee: 2026, numero: 1, acompte: null, declarant: null, certificats: [], autres: [] });
  getBilan.mockResolvedValue({ bilan: null });
  render(<AcompteProvisionnelModal moduleId="416" onClose={() => {}} />);
  await userEvent.click(await screen.findByRole('button', { name: /Reprendre l’impôt du bilan/ }));
  expect(await screen.findByText('Le bilan 2025 n’est pas enregistré (module 410).')).toBeInTheDocument();
});

test('no base yet: a hint (not an error) until it is typed; then the calcul is shown', async () => {
  getAcompteProvisionnel.mockResolvedValue({ annee: 2026, numero: 1, acompte: null, declarant: null, certificats: [], autres: [] });
  render(<AcompteProvisionnelModal moduleId="416" onClose={() => {}} />);
  expect(await screen.findByText(/Pour calculer l’acompte, saisissez la base/)).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  await userEvent.type(screen.getByLabelText('Base : impôt de l’année précédente'), '46730');
  expect(screen.queryByText(/Pour calculer l’acompte/)).toBeNull();
  expect(screen.getByLabelText('Résumé de l’acompte')).toHaveTextContent('14.019,000');
});

test('a certificat typed: the montant brut fills the retenue (10 %), which stays modifiable', () => {
  const typed = rowWithBrut({ brut: '', retenue: '', autoRs: true }, '2.353,000');
  expect(typed).toMatchObject({ brut: '2.353,000', retenue: '235,300', autoRs: true });
  // the retenue typed otherwise (20 % on the vie) is kept when the brut changes
  expect(rowWithBrut({ ...typed, retenue: '470,600', autoRs: false }, '2.400,000')).toMatchObject({ retenue: '470,600' });
  // a line of the app (its retenue the 10 %) follows its brut corrected
  expect(rowWithBrut({ brut: '1.000,000', retenue: '100,000' }, '1.200,000')).toMatchObject({ retenue: '120,000' });
});

test('« Aperçu » and « Enregistrer » without the base: they say what is missing, beside the buttons, and show the base field', async () => {
  getAcompteProvisionnel.mockResolvedValue({ annee: 2026, numero: 3, acompte: null, declarant: { declarant: 'JEMMALI WALID' },
    certificats: [cert('a', 'BH ASSURANCE', 'COM FC BH DU 15/12/2026', 1308.25, 130.825)], autres: [] });
  render(<AcompteProvisionnelModal moduleId="416" onClose={() => {}} />);
  const base = await screen.findByLabelText('Base : impôt de l’année précédente');
  expect(base).toHaveValue('');
  await userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Saisissez d’abord la base (impôt sur le revenu de 2025)');
  expect(base).toHaveFocus();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveAcompteProvisionnel).not.toHaveBeenCalled();
  await userEvent.type(base, '46730');
  saveAcompteProvisionnel.mockResolvedValue({ enregistre: true });
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveAcompteProvisionnel).toHaveBeenCalledWith('token', expect.objectContaining({ annee: 2026, numero: 3, base: 46730 }));
});
