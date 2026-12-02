import { act, fireEvent, render, screen, within } from '@testing-library/react';
import ReglementClientModal from './ReglementClientModal';
import { getClientReglements, getReglement } from '../../services/reglementClientApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 'token' }) }));
jest.mock('../../services/clientApi', () => ({ searchClients: jest.fn(() => Promise.resolve([])) }));
jest.mock('../../services/reglementClientApi', () => ({ getClientReglements: jest.fn(), getReglement: jest.fn() }));

const REGLEMENTS = [
  { num_reg_cli: 39930, date_reg_cli: '2025-12-24', mont_reg_cli: 0.243 },
  { num_reg_cli: 39929, date_reg_cli: '2025-12-24', mont_reg_cli: 606 },
  { num_reg_cli: 36420, date_reg_cli: '2024-04-19', mont_reg_cli: 606 },
];
const opened = (num) => ({ reglement: { num_reg_cli: num, code_client: '4664', date_reg_cli: '2025-12-24', type_libelle: 'Chèque' }, details: [] });

test('N° Règlement lists the client’s règlements in a dropdown (works on an iPad), and opens the one touched', async () => {
  jest.useFakeTimers();
  getClientReglements.mockResolvedValue({ client: { code_client: '4664', nom_client: 'TRIPI STEFANO' }, reglements: REGLEMENTS, total: 1212.243 });
  getReglement.mockImplementation((token, num) => Promise.resolve(opened(Number(num))));
  render(<ReglementClientModal moduleId="575" onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('Ex : 4717'), { target: { value: '4664' } });
  await act(async () => { jest.advanceTimersByTime(500); await Promise.resolve(); await Promise.resolve(); });
  const numero = screen.getByPlaceholderText('Ex : 41802');
  expect(numero.value).toBe('39930');

  fireEvent.focus(numero);
  const list = screen.getByRole('listbox', { name: 'Règlements du client' });
  expect(within(list).getAllByRole('option')).toHaveLength(3);
  fireEvent.change(numero, { target: { value: '364' } });
  expect(within(screen.getByRole('listbox', { name: 'Règlements du client' })).getAllByRole('option')).toHaveLength(1);
  fireEvent.mouseDown(screen.getByRole('option', { name: /36420/ }));
  await act(async () => { await Promise.resolve(); });
  expect(getReglement).toHaveBeenLastCalledWith('token', 36420);
  expect(screen.queryByRole('listbox', { name: 'Règlements du client' })).not.toBeInTheDocument();
  expect(numero.value).toBe('36420');
  jest.useRealTimers();
});
