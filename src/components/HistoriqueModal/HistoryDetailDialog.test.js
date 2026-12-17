import { render, screen } from '@testing-library/react';
import HistoryDetailDialog from './HistoryDetailDialog';
import { getHistoryDetail } from '../../services/historiqueApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/historiqueApi', () => ({ getHistoryDetail: jest.fn() }));

const action = {
  n: 724915, utilisateur: 'Bouazzi M.', mvt: 'Impression', code: 5, date: '2026-12-16', heure: '13:40:41', design: 'Impression Etat financier du 15/12/2026 au 16/12/2026', details: null,
  description: { phrase: 'Le 16/12/2026 à 13:40:41, Bouazzi M. a affiché ou imprimé : Etat financier du 15/12/2026 au 16/12/2026.', valeurs: [{ champ: 'Période', valeur: 'du 15/12/2026 au 16/12/2026' }] },
};

test('an action without details shows its description', async () => {
  getHistoryDetail.mockResolvedValue(action);
  render(<HistoryDetailDialog n={724915} onClose={() => {}} />);
  expect(await screen.findByText(action.description.phrase)).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'du 15/12/2026 au 16/12/2026' })).toBeInTheDocument();
  expect(screen.queryByText(/Pas de détail/)).not.toBeInTheDocument();
});

test('an action with details shows its description, then what was changed', async () => {
  getHistoryDetail.mockResolvedValue({ ...action, details: { type: 'modification', table: 'TClient', changements: [{ champ: 'Ville', avant: 'A', apres: 'B' }] } });
  render(<HistoryDetailDialog n={724915} onClose={() => {}} />);
  expect(await screen.findByText(action.description.phrase)).toBeInTheDocument();
  expect(screen.getByRole('cell', { name: 'Ville' })).toBeInTheDocument();
});

test('a server not updated yet: the name of the action', async () => {
  getHistoryDetail.mockResolvedValue({ ...action, description: undefined });
  render(<HistoryDetailDialog n={724915} onClose={() => {}} />);
  expect(await screen.findAllByText(action.design)).toHaveLength(2);
});
