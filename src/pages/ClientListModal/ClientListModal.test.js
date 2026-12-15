import { fireEvent, render, screen } from '@testing-library/react';
import ClientListModal from './ClientListModal';

const ok = (body) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });

test('the client typed is shown at once (server search), without waiting for the whole list; a click outside keeps the window', async () => {
  // the whole list never answers: only the search does
  global.fetch = jest.fn((url) => (String(url).includes('q=2973')
    ? ok({ items: [{ code_client: '2973', nom_client: 'JEMMALI WALID', Type_Client: 'P', date_creation: '2010-01-05T00:00:00' }] }) : new Promise(() => {})));
  const onClose = jest.fn();
  const onView = jest.fn();
  render(<ClientListModal accessToken="t" onClose={onClose} onView={onView} />);
  fireEvent.change(screen.getByLabelText('Nom ou code client'), { target: { value: '2973' } });
  const client = await screen.findByRole('button', { name: /JEMMALI WALID/ });
  fireEvent.mouseDown(screen.getByRole('presentation'));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.click(client);
  expect(onView).toHaveBeenCalledWith(expect.objectContaining({ clientCode: '2973' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fermer' }));
  expect(onClose).toHaveBeenCalled();
});
