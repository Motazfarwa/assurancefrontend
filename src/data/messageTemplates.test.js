import { DEFAULT_MEMOIRE_MESSAGE, fillMemoire } from './messageTemplates';

test('the mémoire message is filled with the client values', () => {
  const text = fillMemoire(DEFAULT_MEMOIRE_MESSAGE, { client: 'JEMMALI WALID', date: '01/12/2026', nombre: 3, total: '322,371' });
  expect(text).toContain('Bonjour JEMMALI WALID,');
  expect(text).toContain('au 01/12/2026 : 3 quittances impayées, total 322,371 TND.');
  expect(fillMemoire('{nombre} / {quittances}', { nombre: 1 })).toBe('1 / 1 quittance impayée');
});

test('a message saved in capitals ({CLIENT}, {QUITTANCES}…) is filled as well', () => {
  const saved = 'BONJOUR {CLIENT},\n\nVEUILLEZ TROUVER CI-JOINT VOTRE MÉMOIRE DE RÈGLEMENT AU {DATE} : {QUITTANCES}, TOTAL {TOTAL}. ({ Nombre } / {Quittance})';
  expect(fillMemoire(saved, { client: 'TRIPI STEFANO', date: '03/12/2026', nombre: 3, total: '322,371' }))
    .toBe('BONJOUR TRIPI STEFANO,\n\nVEUILLEZ TROUVER CI-JOINT VOTRE MÉMOIRE DE RÈGLEMENT AU 03/12/2026 : 3 quittances impayées, TOTAL 322,371 TND. (3 / 3 quittances impayées)');
});
