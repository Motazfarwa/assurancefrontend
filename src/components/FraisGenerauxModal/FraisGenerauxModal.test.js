import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import FraisGenerauxModal, { AfficherFraisModal } from './FraisGenerauxModal';
import { INSURANCE_MODULES } from '../../data/insuranceModules';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../NewWindow/NewWindow', () => ({ __esModule: true, default: () => null, openReportWindow: jest.fn() }));
jest.mock('../../services/fraisApi', () => ({
  createFrais: jest.fn(), listFrais: jest.fn(),
  getFraisOptions: () => Promise.resolve({ natures: [{ code: 'D', libelle: 'Frais Généraux (W.J)', types: [] }, { code: 'S', libelle: 'Sorties diverses', types: [] }, { code: 'E', libelle: 'Recettes diverses', types: [] }], modes: [{ code: 'C', libelle: 'Chèque' }], banques: [{ code_banque: 'ATTIJARI FGX', frais_generaux: true }, { code_banque: 'ATTIJARI GAT', frais_generaux: false }], banque_par_nature: { D: 'ATTIJARI FGX', S: 'ATTIJARI FGX', E: 'ATTIJARI FGX' } }),
}));

test('"Saisie frais généraux" only enters the frais: no aperçu', async () => {
  render(<FraisGenerauxModal moduleId="400" onClose={() => {}} />);
  expect(await screen.findByRole('button', { name: 'Enregistrer' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Aperçu' })).not.toBeInTheDocument();
});

test('the accounts follow the nature: frais généraux its own, sorties and recettes diverses all of them', async () => {
  render(<FraisGenerauxModal moduleId="400" onClose={() => {}} />);
  await screen.findByRole('option', { name: 'ATTIJARI FGX' });
  expect(screen.queryByRole('option', { name: 'ATTIJARI GAT' })).not.toBeInTheDocument();
  ['S', 'E'].forEach((nature) => {
    fireEvent.change(screen.getByLabelText('Nature frais'), { target: { value: nature } });
    expect(screen.getByRole('option', { name: 'ATTIJARI GAT' })).toBeInTheDocument();
  });
  fireEvent.change(screen.getByLabelText('Compte (banque)'), { target: { value: 'ATTIJARI GAT' } });
  fireEvent.change(screen.getByLabelText('Nature frais'), { target: { value: 'D' } });
  expect(screen.queryByRole('option', { name: 'ATTIJARI GAT' })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Compte (banque)')).toHaveValue('ATTIJARI FGX');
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
