import { fireEvent, render, screen } from '@testing-library/react';
import { FAMILIES, OperationsSheet } from './OperationsJournalieres';
import { getDailyFinancial, importDailyFinancial } from '../../services/journalApi';
import { readOperationsFile } from '../../services/operationsImport';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Admin', isAdmin: true } }) }));
jest.mock('../../services/journalApi', () => ({ getDailyProduction: jest.fn(), getDailyFinancial: jest.fn(), importDailyFinancial: jest.fn() }));
jest.mock('../../services/operationsImport', () => ({ ...jest.requireActual('../../services/operationsImport'), readOperationsFile: jest.fn() }));

const dbLine = { ope: 'R', date_op: '2026-12-03', code_client: '4017', nom_client: 'CLIENT BASE', reglement: 100, total: 100, num_cheq: 'ESP1' };
const fileLines = [
  { ope: 'R', date_op: '2026-12-01', code_client: '1000', nom_client: 'CLIENT NOUVEAU', num_police: '011', echeance: '2026-12-01', reglement: 50, total: 50, num_cheq: 'ESP2' },
  { ope: 'R', date_op: '2026-12-02', code_client: '2000', nom_client: 'CLIENT SANS QUITTANCE', num_police: '022', echeance: '2026-12-02', reglement: 30, total: 30, num_cheq: 'ESP3' },
];

test('an imported file is saved at once, and the état shows the base with the new lines and those not saved', async () => {
  getDailyFinancial
    .mockResolvedValueOnce({ items: [dbLine], total_recette: 100, total_depense: 0 })
    .mockResolvedValue({ items: [dbLine, fileLines[0]], total_recette: 150, total_depense: 0 });
  readOperationsFile.mockResolvedValue({ items: fileLines, total_recette: 80, total_depense: 0 });
  importDailyFinancial.mockResolvedValue({ nouveau: 1, existe: 0, ignore: 1, operations: 1, lignes: [
    { index: 0, statut: 'nouveau', detail: 'Quittance Q1' },
    { index: 1, statut: 'ignore', detail: 'Aucune quittance de la police 022 à l’échéance 02/12/2026.' },
  ] });
  const { container } = render(<OperationsSheet family={FAMILIES.financier} type="technique" debut="2026-12-03" fin="2026-12-04" onClose={() => {}} />);
  await screen.findByText('CLIENT BASE');

  // eslint-disable-next-line testing-library/no-container, testing-library/no-node-access
  fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [new File(['x'], 'OJ.pdf', { type: 'application/pdf' })] } });

  expect(await screen.findByText('CLIENT NOUVEAU')).toBeInTheDocument();
  expect(importDailyFinancial).toHaveBeenCalledWith('t', { type: 'technique', items: fileLines, apply: true });
  expect(screen.getByText('CLIENT BASE')).toBeInTheDocument();
  expect(screen.getByText('CLIENT SANS QUITTANCE').closest('tr')).toHaveClass('jrn-unsaved'); // eslint-disable-line testing-library/no-node-access
  expect(screen.getByRole('status')).toHaveTextContent('OJ.pdf : 1 ligne(s) ajoutée(s) dans la base · 1 non enregistrée(s) (en orange).');
  expect(await screen.findByText('Total recette : 150,000')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enregistrer dans la base' })).not.toBeInTheDocument();
  // the file is of 01/12 and 02/12: the état now runs from 01/12, its lines and those of the base together
  expect(screen.getByText('Période du 01/12/2026 au 04/12/2026')).toBeInTheDocument();
  expect(getDailyFinancial).toHaveBeenLastCalledWith('t', { type: 'technique', debut: '2026-12-01', fin: '2026-12-04' });
});
