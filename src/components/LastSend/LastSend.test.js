import { render, screen } from '@testing-library/react';
import LastSend, { sentAt } from './LastSend';
import { getLastSending } from '../../services/unpaidApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/unpaidApi', () => ({ getLastSending: jest.fn() }));

test('the date, the canal and the number of the last sending of this kind to the client', async () => {
  getLastSending.mockResolvedValue({ dernier: { date: '2026-12-24T14:30:00', canal: 'whatsapp', destinataire: '21698000000' } });
  render(<LastSend code=" 4504 " objet="memoire" label="Dernier envoi du mémoire" />);
  const box = screen.getByRole('status', { name: 'Dernier envoi du mémoire du client 4504' });
  expect(await screen.findByText('24/12/2026 14:30')).toBeInTheDocument();
  expect(box).toHaveTextContent('WhatsApp · 21698000000');
  expect(getLastSending).toHaveBeenCalledWith('t', '4504', 'memoire');
});

test('never sent; no client: no box', async () => {
  getLastSending.mockResolvedValue({ dernier: null });
  const { rerender } = render(<LastSend code="4504" objet="sinistre" />);
  expect(await screen.findByText('Jamais envoyé')).toBeInTheDocument();
  rerender(<LastSend code="" objet="sinistre" />);
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(sentAt('x')).toBe('');
});
