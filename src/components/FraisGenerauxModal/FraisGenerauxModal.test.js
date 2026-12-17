import { render, screen, waitFor } from '@testing-library/react';
import FraisGenerauxModal, { AfficherFraisModal } from './FraisGenerauxModal';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: () => null, openReportWindow: jest.fn() }));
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

test('"État des frais généraux" is a module of its own: nature, period, aperçu', async () => {
  expect(INSURANCE_MODULES.find((module) => module.id === '401')).toMatchObject({ title: 'État des frais généraux', form: 'frais-generaux-liste' });
  render(<AfficherFraisModal moduleId="401" onClose={() => {}} />);
  expect(screen.getByRole('heading', { name: 'État des frais généraux' })).toBeInTheDocument();
  // Dépenses, Recettes or Tous (both); no Sorties diverses
  expect(await screen.findByRole('option', { name: 'Dépenses' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Recettes' })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: 'Tous' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /Sorties/ })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Aperçu' })).toBeEnabled());
});
