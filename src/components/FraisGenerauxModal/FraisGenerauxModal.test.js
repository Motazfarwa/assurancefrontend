import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FraisGenerauxModal, { AfficherFraisModal } from './FraisGenerauxModal';
import { listFrais } from '../../services/fraisApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: ({ children }) => children, openReportWindow: jest.fn() }));
jest.mock('../../services/fraisApi', () => ({
  createFrais: jest.fn(), listFrais: jest.fn(), getNextExpenseNumber: () => Promise.resolve({ num_dep: 10671 }),
  getFraisOptions: () => Promise.resolve({ natures: [{ code: 'D', libelle: 'Frais Généraux (W.J)', types: [] }, { code: 'S', libelle: 'Sorties diverses', types: [] }, { code: 'E', libelle: 'Recettes diverses', types: [] }], modes: [{ code: 'C', libelle: 'Chèque' }], banques: [{ code_banque: 'ATTIJARI FGX', frais_generaux: true }, { code_banque: 'ATTIJARI GAT', frais_generaux: false }], banque_par_nature: { D: 'ATTIJARI FGX', S: 'ATTIJARI FGX', E: 'ATTIJARI FGX' } }),
}));

test('"Saisie frais généraux" only enters the frais: no aperçu', async () => {
  render(<FraisGenerauxModal moduleId="400" onClose={() => {}} />);
  expect(await screen.findByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Aperçu' })).not.toBeInTheDocument();
});

test('frais généraux: only its nature and the frais généraux accounts; the N° dépense is shown', async () => {
  render(<FraisGenerauxModal moduleId="400" onClose={() => {}} />);
  await screen.findByRole('option', { name: 'ATTIJARI FGX' });
  expect(screen.queryByRole('option', { name: 'ATTIJARI GAT' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Nature frais')).toHaveValue('Frais Généraux (W.J)');
  expect(screen.queryByRole('option', { name: /Sorties|Recettes/ })).not.toBeInTheDocument();
  expect(await screen.findByDisplayValue('10671')).toHaveAttribute('readonly');
});

test.each([['404', 'S', 'Saisie sorties diverses', 'Sorties diverses'], ['406', 'E', 'Saisie recettes diverses', 'Recettes diverses']])(
  'module %s: its own nature, every account and a N° dépense', async (id, nature, title, label) => {
    render(<FraisGenerauxModal moduleId={id} nature={nature} onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: 'ATTIJARI GAT' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nature frais')).toHaveValue(label);
    expect(screen.getByLabelText('N° dépense')).toHaveValue('10671');
    expect(screen.getByLabelText('Compte (banque)')).toHaveValue('ATTIJARI FGX');
  });

test('the modules 404, 406 and 408 exist', () => {
  expect(INSURANCE_MODULES.find((module) => module.id === '404')).toMatchObject({ title: 'Saisie sorties diverses', form: 'sorties-diverses' });
  expect(INSURANCE_MODULES.find((module) => module.id === '406')).toMatchObject({ title: 'Saisie recettes diverses', form: 'recettes-diverses' });
  expect(INSURANCE_MODULES.find((module) => module.id === '408')).toMatchObject({ form: 'reglement-technique' });
});

describe('module 401: every nature consulted from one état', () => {
  const title = 'État frais généraux / Recettes diverses / Sorties diverses / Sinistres et ristournes';
  const row = (nature, num_dep, montant, more = {}) => ({ nature, num_dep, montant, date_dep: '2026-12-02', code_type: `${nature}01`, libelle: `type ${nature}`, mode: 'C', ...more });
  const open = async (nature) => {
    render(<AfficherFraisModal moduleId="401" onClose={() => {}} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aperçu' })).toBeEnabled());
    if (nature) userEvent.selectOptions(screen.getByLabelText('Nature'), nature);
    userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));
  };

  test('its name and its natures', async () => {
    expect(INSURANCE_MODULES.find((module) => module.id === '401')).toMatchObject({ title, form: 'frais-generaux-liste' });
    render(<AfficherFraisModal moduleId="401" onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    const natures = within(screen.getByLabelText('Nature')).getAllByRole('option').map((option) => option.textContent);
    expect(natures).toEqual(['Tous', 'Frais généraux', 'Recettes diverses', 'Sorties diverses', 'Sinistres et ristournes']);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Aperçu' })).toBeEnabled());
  });

  test('Tous: the total of each nature, then of all', async () => {
    listFrais.mockResolvedValue({ items: [row('D', 1, 10), row('S', 2, 20), row('T', 3, 30), row('E', 4, 100)], total: 160, total_depenses: 60, total_recettes: 100 });
    await open();
    expect(await screen.findByRole('row', { name: /^Sinistres et ristournes \(1\) 30,000$/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /^Sorties diverses \(1\) 20,000$/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /^Total \(3 dépense\(s\), 1 recette\(s\)\) 60,000 100,000$/ })).toBeInTheDocument();
    expect(listFrais).toHaveBeenLastCalledWith('t', expect.objectContaining({ nature: 'T' }));
  });

  test('Sinistres et ristournes: the police, the client and the N°', async () => {
    listFrais.mockResolvedValue({ items: [row('T', 3, 30, { num_police: '011202122599', code_client: '4118', nom_client: 'CLIENT X', reference: '20260132519F' })], total: 30, total_depenses: 30, total_recettes: 0 });
    await open('Sinistres et ristournes');
    expect(await screen.findByRole('cell', { name: '4118 CLIENT X' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '20260132519F' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '011202122599' })).toBeInTheDocument();
    expect(listFrais).toHaveBeenLastCalledWith('t', expect.objectContaining({ nature: 'R' }));
  });
});

test('Etat recap « Tous »: the frais généraux and the RCOMM only, not the recettes / sorties diverses, sinistres, ristournes', () => {
  // eslint-disable-next-line global-require
  const { inRecap } = require('./FraisGenerauxModal');
  const kept = [
    { nature: 'D', code_type: 'D01' }, { nature: 'E', code_type: 'E06' }, { nature: 'E', code_type: 'E01' },
    { nature: 'S', code_type: 'S01' }, { nature: 'T', code_type: 'T01' }, { nature: 'T', code_type: 'T04' }, { nature: 'T', code_type: 'T06' },
  ].filter(inRecap).map((item) => item.code_type);
  expect(kept).toEqual(['D01', 'E06']);
});
