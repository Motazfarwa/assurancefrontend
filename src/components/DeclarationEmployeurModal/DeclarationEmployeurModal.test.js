import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DeclarationEmployeurModal, { cnssOf, loyerOf, readForm, salaireOf } from './DeclarationEmployeurModal';
import { getDeclarationEmployeur, saveDeclarationEmployeur } from '../../services/journalApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/journalApi', () => ({ getDeclarationEmployeur: jest.fn(), saveDeclarationEmployeur: jest.fn() }));

const APP = { declarations: [], salaires_payes: [], loyers_payes: [{ date: '2026-01-02', libelle: 'LOYER AGENCE 1ER TR 2026', montant: 4385.745 }] };
const zeros = (value) => Array.from({ length: 12 }, () => value);

test('module 415 « Déclaration employeur » is in Comptabilité', () => {
  expect(INSURANCE_MODULES.find((item) => item.id === '415')).toMatchObject({ category: 'accounting', form: 'declaration-employeur' });
});

test('loyer: retenue = brut × taux rounded to the millime, net = brut − retenue', () => {
  const total = loyerOf({ taux: 10, mois: [4873.05, 0, 0, 1000.005, ...zeros(0).slice(4)] });
  expect(total.mois[0]).toEqual({ brut: 4873.05, rs: 487.305, net: 4385.745 });
  expect(total.mois[3].rs).toBe(100.001);
  expect(total).toMatchObject({ brut: 5873.055, rs: 587.306, net: 5285.749 });
});

test('salaire: totals of the year, net servi = imposable − IRPP − CSS, période of the months worked', () => {
  const mois = zeros({ brut: 0, imposable: 0, irpp: 0, css: 0 });
  mois[2] = { brut: 1000, imposable: 908.2, irpp: 50.5, css: 4.541 };
  mois[3] = { brut: 1000, imposable: 908.2, irpp: 50.5, css: 4.541 };
  const total = salaireOf({ mois });
  expect(total).toMatchObject({ brut: 2000, imposable: 1816.4, irpp: 101, css: 9.082, net: 1706.318, periode: [3, 4] });
});

test('readForm: an amount that is not a number or a missing name is refused', () => {
  const form = { declarant: '', matricule_fiscal: '', adresse: '', salaries: [{ identifiant: '', nom: '', adresse: '', situation: '', emploi: '', mois: zeros({ brut: 'abc', imposable: '', irpp: '', css: '' }) }], bailleurs: [] };
  const { invalid } = readForm(form);
  expect(invalid[0]).toBe('nom du salarié 1');
  expect(invalid).toContain('Salaire brut Janvier (salarié 1)');
});

test('a new year takes the employees and bailleurs of the year before, amounts empty; saved, Enregistrer is grey until a change', async () => {
  getDeclarationEmployeur.mockResolvedValue({ annee: 2026, declaration: null, app: APP, declarant: { declarant: 'JEMMALI WALID', matricule_fiscal: '123/A', adresse: 'TUNIS' },
    precedent: { donnees: { declarant: 'JEMMALI WALID', matricule_fiscal: '123/A', adresse: 'TUNIS',
      salaries: [{ identifiant: '0123', nom: 'MOUNA MAY', adresse: '', situation: '', emploi: '', mois: zeros({ brut: 600, imposable: 600, irpp: 0, css: 0 }) }],
      bailleurs: [{ identifiant: 'MF1', nom: 'STE IMMO', adresse: '', local: 'Agence Tunis', taux: 10, mois: zeros(100) }] } } });
  saveDeclarationEmployeur.mockResolvedValue({ enregistre: true });
  render(<DeclarationEmployeurModal moduleId="415" onClose={() => {}} />);
  expect(await screen.findByLabelText('Nom du salarié')).toHaveValue('MOUNA MAY');
  expect(screen.getByLabelText('Salaire brut Janvier')).toHaveValue('');
  const save = screen.getByRole('button', { name: 'Enregistrer' });
  expect(save).toBeEnabled(); // the year is new

  await userEvent.type(screen.getByLabelText('Salaire brut Janvier'), '1000');
  await userEvent.type(screen.getByLabelText('Salaire imposable Janvier'), '908,2');
  await userEvent.click(screen.getByRole('tab', { name: 'Loyers' }));
  expect(screen.getByLabelText('Nom du bailleur')).toHaveValue('STE IMMO');
  await userEvent.type(screen.getByLabelText('Loyer Janvier'), '4873,05');
  await userEvent.tab();
  expect(screen.getAllByText('487,305').length).toBeGreaterThan(0); // retenue of January (and its total)
  expect(screen.getByText(/Loyers payés dans les frais généraux/)).toHaveTextContent('4.385,745');

  await userEvent.click(save);
  expect(saveDeclarationEmployeur).toHaveBeenCalledWith('token', expect.objectContaining({ annee: new Date().getFullYear(), declarant: 'JEMMALI WALID' }));
  const sent = saveDeclarationEmployeur.mock.calls[0][1];
  expect(sent.salaries[0].mois[0]).toEqual({ brut: 1000, cnss: 96.6, imposable: 908.2, irpp: 0, css: 0, net: null }); // CNSS not typed: 9,66 %; net servi calculated
  expect(sent.bailleurs[0]).toMatchObject({ taux: 10, mois: [4873.05, ...zeros(0).slice(1)] });
  expect(await screen.findByRole('status')).toHaveTextContent('enregistrée');
  expect(save).toBeDisabled();
  const summary = screen.getByLabelText('Résumé de la déclaration');
  expect(within(summary).getByText('4.873,050')).toBeInTheDocument();
});

test('a salarié is archived, not deleted: kept (and saved) in the year, hidden from the list, not taken into the next year', async () => {
  const salarie = (nom, archive) => ({ identifiant: '', nom, adresse: '', situation: '', emploi: '', archive, mois: zeros({ brut: 500, imposable: 500, irpp: 0, css: 0 }) });
  getDeclarationEmployeur.mockResolvedValue({ annee: 2026, app: APP, declarant: null, precedent: null,
    declaration: { donnees: { declarant: '', matricule_fiscal: '', adresse: '', salaries: [salarie('GHAZOUA MAMI', false), salarie('MOUNA MAY', false)], bailleurs: [] } } });
  saveDeclarationEmployeur.mockResolvedValue({ enregistre: true });
  render(<DeclarationEmployeurModal moduleId="415" onClose={() => {}} />);
  expect(await screen.findByLabelText('Nom du salarié')).toHaveValue('GHAZOUA MAMI');
  expect(screen.queryByRole('button', { name: /Retirer/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Archiver ce salarié' }));
  expect(screen.queryByRole('button', { name: 'GHAZOUA MAMI' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Nom du salarié')).toHaveValue('MOUNA MAY');
  await userEvent.click(screen.getByRole('checkbox', { name: /Afficher les archivés \(1\)/ }));
  expect(screen.getByRole('button', { name: 'GHAZOUA MAMI (archivé)' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const sent = saveDeclarationEmployeur.mock.calls[0][1];
  expect(sent.salaries.map((item) => [item.nom, item.archive])).toEqual([['GHAZOUA MAMI', true], ['MOUNA MAY', false]]);
  expect(sent.salaries[0].mois[0].brut).toBe(500); // its salaries stay in the year's déclaration
});

test('the next year takes only the salariés not archived', async () => {
  getDeclarationEmployeur.mockResolvedValue({ annee: 2027, app: APP, declarant: null, declaration: null,
    precedent: { donnees: { declarant: '', matricule_fiscal: '', adresse: '', bailleurs: [], salaries: [
      { identifiant: '', nom: 'GHAZOUA MAMI', adresse: '', situation: '', emploi: '', archive: true, mois: zeros({ brut: 0, imposable: 0, irpp: 0, css: 0 }) },
      { identifiant: '', nom: 'MOUNA MAY', adresse: '', situation: '', emploi: '', archive: false, mois: zeros({ brut: 0, imposable: 0, irpp: 0, css: 0 }) }] } } });
  render(<DeclarationEmployeurModal moduleId="415" onClose={() => {}} />);
  expect(await screen.findByLabelText('Nom du salarié')).toHaveValue('MOUNA MAY');
  expect(screen.queryByText(/GHAZOUA/)).not.toBeInTheDocument();
});

test('CNSS = brut × 9,66 % and salaire imposable = brut − CNSS when not typed; both may be typed', () => {
  expect(cnssOf(2463.716)).toBe(237.995);
  const month = (values) => ({ brut: '', cnss: '', imposable: '', irpp: '', css: '', ...values });
  const mois = zeros(month({}));
  mois[0] = month({ brut: '2.463,716' });
  mois[1] = month({ brut: '2.463,716', cnss: '238,488' });
  mois[2] = month({ brut: '2.463,716', cnss: '238,488', imposable: '2.225,228', irpp: '330,902', css: '9,334' });
  const form = { declarant: '', matricule_fiscal: '', adresse: '', bailleurs: [], salaries: [{ identifiant: '', nom: 'BOUAZZI MOURAD', adresse: '', situation: '', emploi: '', archive: false, mois }] };
  const lines = readForm(form).payload.salaries[0].mois;
  expect(lines[0]).toMatchObject({ cnss: 237.995, imposable: 2225.721 });
  expect(lines[1]).toMatchObject({ cnss: 238.488, imposable: 2225.228 });
  expect(lines[2]).toMatchObject({ cnss: 238.488, imposable: 2225.228 });
  expect(salaireOf({ mois: lines }).mois[2].net).toBe(1884.992); // as the module shows for BOUAZZI MOURAD
});

test('net servi: the one typed replaces imposable − IRPP − CSS; empty, it is calculated', () => {
  const month = (net) => ({ brut: '2 000', cnss: '', imposable: '', irpp: '100', css: '10', net });
  const form = { declarant: 'X', matricule_fiscal: '', adresse: '', bailleurs: [],
    salaries: [{ identifiant: '', nom: 'A', adresse: '', situation: '', emploi: '', archive: false, mois: [month('1 884,992'), month(''), ...Array.from({ length: 10 }, () => month(''))] }] };
  const { payload, invalid } = readForm(form);
  expect(invalid).toEqual([]);
  expect(payload.salaries[0].mois[0].net).toBe(1884.992);
  expect(payload.salaries[0].mois[1].net).toBeNull();
  const total = salaireOf(payload.salaries[0]);
  expect(total.mois[0].net).toBe(1884.992); // typed
  expect(total.mois[1].net).toBe(1696.8); // 2000 − 193,2 − 100 − 10
  expect(readForm({ ...form, salaries: [{ ...form.salaries[0], mois: [month('abc'), ...form.salaries[0].mois.slice(1)] }] }).invalid).toEqual(['Net servi Janvier (A)']);
});

test('the Net servi of a month is a box: typed, it is kept and saved', async () => {
  getDeclarationEmployeur.mockResolvedValue({ annee: 2026, declaration: { donnees: { declarant: 'X', matricule_fiscal: '', adresse: '', bailleurs: [],
    salaries: [{ identifiant: '', nom: 'A', adresse: '', situation: '', emploi: '', mois: zeros({ brut: 2000, cnss: 193.2, imposable: 1806.8, irpp: 100, css: 10 }) }] } }, app: APP });
  saveDeclarationEmployeur.mockResolvedValue({ enregistre: true });
  render(<DeclarationEmployeurModal moduleId="415" onClose={() => {}} />);
  const box = await screen.findByLabelText('Net servi Janvier');
  expect(box.value).toMatch(/^1\D?696,800$/); // shown like the other amounts: calculated 1806,8 − 100 − 10
  await userEvent.click(box);
  expect(box.value).toMatch(/^1\D?696,800$/); // typing starts from the calculated amount
  await userEvent.click(screen.getByLabelText('Net servi Février'));
  expect(box.value).toMatch(/^1\D?696,800$/); // left unchanged: still calculated
  await userEvent.clear(box);
  await userEvent.type(box, '1884,992');
  await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  const sent = saveDeclarationEmployeur.mock.calls.at(-1)[1];
  expect(sent.salaries[0].mois[0].net).toBe(1884.992);
  expect(sent.salaries[0].mois[1].net).toBeNull();
  expect(await screen.findByRole('status')).toHaveTextContent('enregistrée');
});
