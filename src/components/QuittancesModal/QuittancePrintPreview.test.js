import { quittanceMessage, readAmounts } from './QuittancePrintPreview';

test('the message sent with the quittance: its montant, référence and date', () => {
  const message = quittanceMessage({ montant: '808,280', reference: 'VIR09.06-2026', date: '12/06/2026' });
  expect(message).toContain('Cher client,');
  expect(message).toContain('nous avons le plaisir'.replace('n', 'N'));
  expect(message).toContain('votre/vos quittance(s) de règlement d’un montant de 808,280 DT.');
  expect(message).toContain('Référence : VIR09.06-2026');
  expect(message).toContain('En date du : 12/06/2026');
});

test('the amounts typed: numbers, an empty one is the quittance’s, a wrong one is said', () => {
  expect(readAmounts({ prime_nette: '1.000,500', taxe: '', prime_totale: '1.100,500' })).toEqual({ edited: { prime_nette: 1000.5, prime_totale: 1100.5 }, invalid: [] });
  expect(readAmounts({ prime_nette: 'abc' }).invalid).toEqual(['Prime nette']);
});
