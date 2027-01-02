import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import BilanModal, { amortissement, byCompany, computeBilan, currentExercice, impotBareme, rollImmobilisations } from './BilanModal';
import { getBilan, saveBilan } from '../../services/journalApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/journalApi', () => ({ getBilan: jest.fn(), saveBilan: jest.fn() }));

// The accountant's workbook BILAN 2024 (frais généraux of 2024 by type, its D16 of 3 063,700).
const FRAIS_2024 = { D01: 34200, D03: 43966.129, D04: 5446.823, D05: 1531.579, D06: 2131.4, D07: 118.4, D08: 4899.249, D09: 4400, D11: 20858.595, D13: 17726.172, D14: 4003.7, D15: 1873.188, D16: 3063.7 };
const IMMOS_2024 = [
  { date: '2018', designation: 'VEHICULE MAZDA', valeur: 21400, taux: 0.2, amort_anterieur: 21400, amort_exercice: null },
  { date: '2023', designation: 'VEHICULE DACIA', valeur: 98958, taux: 0.2, amort_anterieur: 9895.8, amort_exercice: null },
  { date: '2024', designation: 'IMPRIMANTE', valeur: 653.7, taux: 0.3333, amort_anterieur: 0, amort_exercice: null },
  { date: '2024', designation: 'PC PORTABLE', valeur: 2620, taux: 0.3333, amort_anterieur: 0, amort_exercice: null },
];
const INPUTS_2024 = { salaire_imposable: 45193.527, rs_foprolos: 8280.401, foprolos: 497.607, report_anterieur: 172982.683, immobilisations: IMMOS_2024 };
const CERTIFICATS = [{ code_type: 'E06', compagnie: 'GAT', date: '2024-01-16', libelle: 'COM FC GAT DU 15/01/2024', brut: 257751.587, rs: 25775.13, net: 231976.457 }];

test('computes the bilan 2024 of the workbook: compte d’exploitation, impôt and report', () => {
  const bilan = computeBilan({ annee: 2024, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null }, INPUTS_2024);
  expect(bilan.lines).toEqual({ revenus: 257751.587, achats: 5446.823, personnel: 80879.255, dotations: 20882.724, autres_charges: 61103.59 });
  expect(bilan.charges).toBe(168312.392);
  expect(bilan.exploitation).toBe(89439.195);
  expect(bilan.revenuImposable).toBe(89440);
  expect(bilan.bareme.impot).toBe(26904);
  expect(bilan.minimum).toBe(258);
  expect(bilan.net).toBe(62535.195);
  expect(bilan.report).toBe(171853.813);
});

test('the barème of 2023 (revenu imposable 70 493) and the minimum d’impôt when it is higher', () => {
  expect(impotBareme(70493, 2023).impot).toBe(20272.55);
  const bilan = computeBilan({ frais: {}, certificats: [{ compagnie: 'GAT', brut: 100000, rs: 10000, net: 90000 }] }, { personnel: 99000, immobilisations: [] });
  expect(bilan.bareme.impot).toBe(0); // résultat 1 000: in the first tranche
  expect(bilan.impot).toBe(100); // 0,1 % of 100 000
});

test('the revenus since 2025 follow the barème of the loi de finances 2025 (0 % to 40 %)', () => {
  const { tranches, impot } = impotBareme(89440, 2025);
  expect(tranches.map((tranche) => [tranche.a, tranche.taux, tranche.impot])).toEqual([
    [5000, 0, 0], [10000, 0.15, 750], [20000, 0.25, 2500], [30000, 0.3, 3000], [40000, 0.33, 3300], [50000, 0.36, 3600], [70000, 0.38, 7600], [Infinity, 0.4, 7776],
  ]);
  expect(impot).toBe(28526);
  expect(impotBareme(89440, 2024).impot).toBe(26904); // up to 2024: the barème of 2017
  const bilan = computeBilan({ annee: 2025, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null }, INPUTS_2024);
  expect(bilan.impot).toBe(28526);
  expect(bilan.net).toBe(60913.195);
});

test('the revenus de placement add to the résultat avant impôt (not to the revenus d’exploitation)', () => {
  const bilan = computeBilan({ annee: 2024, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null }, { ...INPUTS_2024, revenus_placement: 1000.5 });
  expect(bilan.lines.revenus).toBe(257751.587);
  expect(bilan.placements).toBe(1000.5);
  expect(bilan.avantImpot).toBe(90439.695);
  expect(bilan.revenuImposable).toBe(90440);
  expect(bilan.minimum).toBe(258); // 0,1 % of the revenus d'exploitation only
});

test('a typed line replaces the computed one; the déclarations of the year fill the salaires left empty', () => {
  const donnees = { frais: { D03: 1000 }, certificats: [], declarations: { mois: 12, salaire_imposable: 5000, irpp: 300, css: 50, foprolos: 60 } };
  const bilan = computeBilan(donnees, { immobilisations: [], achats: 12.5 });
  expect(bilan.lines.achats).toBe(12.5);
  expect(bilan.lines.personnel).toBe(5590); // 5 000 + 1 000 − (300 + 50 + 60)
  expect(bilan.lines.autres_charges).toBe(60);
});

test('amortissements: valeur × taux within what is left, rolled to the next year', () => {
  expect(IMMOS_2024.map(amortissement)).toEqual([0, 19791.6, 217.878, 873.246]);
  expect(amortissement({ valeur: 1000, taux: 0.3333, amort_anterieur: 900 })).toBe(100);
  expect(rollImmobilisations(IMMOS_2024)[1]).toMatchObject({ amort_anterieur: 29687.4, amort_exercice: null });
});

test('groups the certificate lines by company', () => {
  const groups = byCompany([{ compagnie: 'GAT', brut: 10, rs: 1, net: 9 }, { compagnie: 'BH', brut: 20, rs: 2, net: 18 }, { compagnie: 'GAT', brut: 5, rs: 0.5, net: 4.5 }]);
  expect(groups.map((group) => [group.compagnie, group.lines.length, group.brut, group.rs])).toEqual([['GAT', 2, 15, 1.5], ['BH', 1, 20, 2]]);
});

test('module 410 is given to users in Access users (not for the administrator only)', () => {
  const module = INSURANCE_MODULES.find((item) => item.form === 'bilan');
  expect(module).toMatchObject({ id: '410', category: 'accounting' });
  expect(module.adminOnly).toBeFalsy();
});

test('shows the year from the app, its certificats, and saves what was typed', async () => {
  getBilan.mockResolvedValue({
    annee: 2024, donnees: { annee: 2024, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null },
    donnees_precedent: { annee: 2023, frais: {}, certificats: [], declarations: null }, bilan: null, bilan_precedent: null,
    declarant: { declarant: 'DÉCLARANT TEST', matricule_fiscal: '000', adresse: 'TUNIS' },
  });
  saveBilan.mockResolvedValue({ enregistre: true });
  render(<BilanModal moduleId="410" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('DÉCLARANT TEST')).toBeInTheDocument();
  expect(screen.getByText(/Pas encore enregistré/)).toBeInTheDocument();
  const summary = screen.getByLabelText('Résumé du bilan');
  expect(within(summary).getByText('257.751,587')).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText('Salaire imposable'), '45193,527');
  await userEvent.click(screen.getByRole('tab', { name: 'Certificats RS' }));
  expect(screen.getByText('Sous-total GAT')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(saveBilan).toHaveBeenCalledWith('token', expect.objectContaining({ annee: expect.any(Number), declarant: 'DÉCLARANT TEST', salaire_imposable: 45193.527, rs_foprolos: null, revenus: null, immobilisations: [] }));
  expect(await screen.findByRole('status')).toHaveTextContent('enregistré');
  // saved: nothing to save until something changes again (the same amount typed another way is no change)
  const button = screen.getByRole('button', { name: 'Enregistrer' });
  expect(button).toBeDisabled();
  await userEvent.click(screen.getByRole('tab', { name: "Compte d'exploitation" }));
  const salaire = screen.getByLabelText('Salaire imposable');
  await userEvent.clear(salaire);
  await userEvent.type(salaire, '45 193,5270');
  expect(button).toBeDisabled();
  await userEvent.type(salaire, '1');
  expect(button).toBeEnabled();
});

test('a saved year opens with « Enregistrer » disabled until a change', async () => {
  const kept = { declarant: 'DÉCLARANT TEST', matricule_fiscal: '000', adresse: 'TUNIS', report_reference: '', ...INPUTS_2024, revenus_placement: 0, autres_gains: 0, autres_pertes: 0, elements_extraordinaires: 0 };
  getBilan.mockResolvedValue({
    annee: 2024, donnees: { annee: 2024, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null },
    donnees_precedent: { annee: 2023, frais: {}, certificats: [], declarations: null }, bilan: { donnees: kept }, bilan_precedent: null, declarant: null,
  });
  render(<BilanModal moduleId="410" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('DÉCLARANT TEST')).toBeInTheDocument();
  const button = screen.getByRole('button', { name: 'Enregistrer' });
  expect(button).toBeDisabled();
  await userEvent.type(screen.getByLabelText('Revenus de placement'), '150');
  expect(button).toBeEnabled();
  await userEvent.clear(screen.getByLabelText('Revenus de placement'));
  expect(button).toBeDisabled();
});

test('N and N-1: the year before is shown even when its bilan is not saved, calculated from the app and marked', async () => {
  const n = currentExercice();
  getBilan.mockResolvedValue({
    annee: n, donnees: { annee: n, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null },
    donnees_precedent: { annee: n - 1, frais: { D04: 1000 }, certificats: [{ ...CERTIFICATS[0], brut: 200000, rs: 20000, net: 180000 }], declarations: null },
    bilan: null, bilan_precedent: null, declarant: null,
  });
  render(<BilanModal moduleId="410" onClose={() => {}} />);
  expect(await screen.findByText(/calculé à partir de l'application\)/)).toBeInTheDocument();
  expect(screen.getByText(`Exercice ${n} (N)`)).toBeInTheDocument();
  expect(screen.getByText(`Exercice ${n - 1} (N-1) *`)).toBeInTheDocument();
  // the états financiers: N-1 first, then N
  const heads = screen.getAllByRole('columnheader').map((cell) => cell.textContent).filter((text) => text.startsWith('Exercice '));
  expect(heads).toEqual([`Exercice ${n - 1} (N-1) *`, `Exercice ${n} (N)`]);
  // the compte d'exploitation: N-1 first too, then the calculé and the montant retenu of N
  const lines = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
  expect(lines.slice(lines.indexOf('Désignation'), lines.indexOf('Désignation') + 4)).toEqual(['Désignation', `${n - 1} (N-1)`, `Calculé ${n}`, `Montant retenu ${n} (N)`]);
  const previous = screen.getByLabelText(`Résumé ${n - 1} (N-1)`);
  expect(within(previous).getByText('200.000,000')).toBeInTheDocument(); // revenus N-1
  expect(within(previous).getByText('199.000,000')).toBeInTheDocument(); // résultat avant impôt: 200 000 − achats 1 000
});

test('N-1 saved: its column is the saved bilan, without the mark', async () => {
  const n = currentExercice();
  getBilan.mockResolvedValue({
    annee: n, donnees: { annee: n, frais: {}, certificats: [], declarations: null },
    donnees_precedent: { annee: n - 1, frais: FRAIS_2024, certificats: CERTIFICATS, declarations: null },
    bilan: null, bilan_precedent: { donnees: INPUTS_2024 }, declarant: null,
  });
  render(<BilanModal moduleId="410" onClose={() => {}} />);
  expect(await screen.findByText(`Exercice ${n - 1} (N-1)`)).toBeInTheDocument();
  expect(screen.queryByText(`Exercice ${n - 1} (N-1) *`)).not.toBeInTheDocument();
  expect(screen.getByText(/bilan \d{4} enregistré\)/)).toBeInTheDocument();
});

test('the exercice proposed runs from 26 May to 25 May and is named after its first year', () => {
  expect(currentExercice(new Date(2026, 4, 25))).toBe(2025);
  expect(currentExercice(new Date(2026, 4, 26))).toBe(2026);
  expect(currentExercice(new Date(2027, 0, 2))).toBe(2026);
  expect(currentExercice(new Date(2027, 4, 25, 23, 59))).toBe(2026);
  expect(currentExercice(new Date(2027, 4, 26))).toBe(2027);
});
