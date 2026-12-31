import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import PolicyForm from './PolicyForm';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'x', isAdmin: true } }) }));
const ok = (body, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });
let urls;

beforeEach(() => {
  urls = [];
  global.fetch = (url) => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/api/polices/compagnies')) return ok([{ code_compagnie: 9, nom_compagnie: 'CARTE', nbr_chiffre_code: 2 }]);
    if (u.includes('/api/polices/numero-flotte')) return ok({ num_police: '666202600001' });
    if (u.includes('/api/polices/numero-branche')) return ok({ candidates: [] });
    if (u.includes('/api/polices/client/')) return ok([]);
    if (u.includes('/api/polices/suggestions')) return ok({ items: [] });
    if (u.includes('/api/polices/detail') || u.includes('/api/polices/search')) return ok({ detail: 'Police introuvable.' }, 404);
    if (u.includes('/api/clients/')) return ok({ nom_client: 'JEMMALI WALID', items: [] });
    return ok({});
  };
});

test('a N° typed before ticking « Police flotte » is kept and accepted as it is', async () => {
  render(<div className="policy-modal-expanded"><PolicyForm clientCode="2973" clientName="JEMMALI WALID" /></div>);
  const number = await screen.findByRole('textbox', { name: 'N° Police' });
  await screen.findByRole('option', { name: 'CARTE' });
  fireEvent.change(screen.getByRole('combobox', { name: /Compagnie/ }), { target: { value: '9' } });
  fireEvent.change(number, { target: { value: '6320260459' } });
  fireEvent.change(screen.getByLabelText(/^Risque */), { target: { value: 'FLOTTE' } });
  // not a police flotte: the format rule applies, and its message says how to free the N°
  fireEvent.click(screen.getByRole('button', { name: 'Créer la police' }));
  expect(await screen.findByText(/cochez « Police flotte » : le N° est alors libre/)).toBeInTheDocument();
  // ticked: the typed N° stays (no automatic number) and the rule is gone
  fireEvent.click(screen.getByRole('checkbox', { name: 'Police flotte' }));
  await waitFor(() => expect(screen.queryByText(/le N° est alors libre/)).not.toBeInTheDocument());
  expect(screen.getByRole('textbox', { name: 'N° Police' }).value).toBe('6320260459');
  expect(urls.some(u => u.includes('/api/polices/numero-flotte'))).toBe(false);
});
