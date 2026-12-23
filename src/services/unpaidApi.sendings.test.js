import { getMemoireSendings } from './unpaidApi';

test('the last sendings are asked with one « ? » (canal=whatsapp, not « whatsapp? »)', async () => {
  global.fetch = jest.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve({ envois: { 343: '2026-12-22T10:00:00+01:00' } }) }));
  const body = await getMemoireSendings('t', 'whatsapp');
  expect(global.fetch.mock.calls[0][0]).toMatch(/\/api\/impayes-agence\/memoire\/envois\?canal=whatsapp$/);
  expect(body.envois[343]).toBe('2026-12-22T10:00:00+01:00');
});
