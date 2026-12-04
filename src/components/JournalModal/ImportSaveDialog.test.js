import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ImportSaveDialog from './ImportSaveDialog';
import { importDailyFinancial } from '../../services/journalApi';
import { listExpenseAccounts } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/journalApi', () => ({ importDailyFinancial: jest.fn() }));
jest.mock('../../services/fraisApi', () => ({ listExpenseAccounts: jest.fn() }));

const items = [
  { ope: 'R', date_op: '2026-12-01', code_client: '1000', nom_client: 'CLIENT TEST', num_police: '0112', echeance: '2026-12-01', reglement: 100, total: 100, num_cheq: 'ESP1' },
  { ope: 'D', date_op: '2026-12-01', code_client: '2000', reglement: 50, num_cheq: 'ATT1' },
];

test('the imported lines are checked first, then saved once confirmed', async () => {
  listExpenseAccounts.mockResolvedValue([{ code_type: 'T05', libelle: 'SINISTRE AUTO', nature: 'T' }, { code_type: 'S01', libelle: 'DIVERS', nature: 'S' }]);
  importDailyFinancial
    .mockResolvedValueOnce({ nouveau: 1, existe: 1, ignore: 0, lignes: [
      { index: 0, ope: 'R', code_client: '1000', nom_client: 'CLIENT TEST', num_cheq: 'ESP1', montant: 100, statut: 'nouveau', detail: 'Quittance Q1' },
      { index: 1, ope: 'D', code_client: '2000', nom_client: '', num_cheq: 'ATT1', montant: 50, statut: 'existe', detail: 'Déjà enregistré (n° 7).' },
    ] })
    .mockResolvedValueOnce({ operations: 1, nouveau: 1, existe: 1, ignore: 0 });
  const onSaved = jest.fn();
  render(<ImportSaveDialog type="technique" items={items} onClose={jest.fn()} onSaved={onSaved} />);

  const check = screen.getByRole('button', { name: 'Vérifier' });
  expect(check).toBeDisabled(); // the type of the dépenses is not chosen yet
  await screen.findByRole('option', { name: 'T05 · SINISTRE AUTO' });
  expect(screen.queryByRole('option', { name: 'S01 · DIVERS' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: 'T05' } });
  fireEvent.click(check);

  expect(await screen.findByText('Quittance Q1', { exact: false })).toBeInTheDocument();
  expect(importDailyFinancial).toHaveBeenLastCalledWith('t', { type: 'technique', items, apply: false, depense: { typ_dep: 'T', code_type: 'T05', mod_dep: 'C' } });
  expect(screen.getByText('Déjà dans la base')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer 1 ligne(s)' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith({ operations: 1, nouveau: 1, existe: 1, ignore: 0 }));
  expect(importDailyFinancial).toHaveBeenLastCalledWith('t', expect.objectContaining({ apply: true }));
});
