import { DEFAULT_MEMOIRE_MESSAGE, fillMemoire } from './messageTemplates';

test('the mémoire message is filled with the client values', () => {
  const text = fillMemoire(DEFAULT_MEMOIRE_MESSAGE, { client: 'JEMMALI WALID', date: '01/12/2026', nombre: 3, total: '322,371' });
  expect(text).toContain('Bonjour JEMMALI WALID,');
  expect(text).toContain('au 01/12/2026 : 3 quittances impayées, total 322,371 TND.');
  expect(fillMemoire('{nombre} / {quittances}', { nombre: 1 })).toBe('1 / 1 quittance impayée');
});
