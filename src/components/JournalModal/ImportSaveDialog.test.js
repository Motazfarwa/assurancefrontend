import { fireEvent, render, screen } from '@testing-library/react';
import ImportSaveDialog, { kindsFor } from './ImportSaveDialog';
import { listExpenseAccounts } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/fraisApi', () => ({ listExpenseAccounts: jest.fn() }));

const items = [{ ope: 'R', reglement: 100 }, { ope: 'D', reglement: 50 }];
beforeEach(() => window.localStorage.clear());

test('the type of the dépenses is asked once, then remembered for the next imports', async () => {
  listExpenseAccounts.mockResolvedValue([{ code_type: 'T05', libelle: 'SINISTRE AUTO', nature: 'T' }, { code_type: 'S01', libelle: 'DIVERS', nature: 'S' }]);
  expect(kindsFor('technique', items)).toBeNull(); // not chosen yet
  expect(kindsFor('technique', [{ ope: 'R' }])).toEqual({}); // only payments: nothing to ask
  const onChoose = jest.fn();
  render(<ImportSaveDialog type="technique" items={items} onChoose={onChoose} onClose={jest.fn()} />);

  const save = screen.getByRole('button', { name: 'Enregistrer l’import' });
  expect(save).toBeDisabled();
  await screen.findByRole('option', { name: 'T05 · SINISTRE AUTO' });
  expect(screen.queryByRole('option', { name: 'S01 · DIVERS' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Type' }), { target: { value: 'T05' } });
  fireEvent.click(save);

  const depense = { typ_dep: 'T', code_type: 'T05', mod_dep: 'C' };
  expect(onChoose).toHaveBeenCalledWith({ depense });
  expect(kindsFor('technique', items)).toEqual({ depense }); // the next import saves at once
  expect(kindsFor('divers', items)).toBeNull(); // each état its own
});
