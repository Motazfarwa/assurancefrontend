import { dureeCode, dureeLabel, dureeParts } from './PolicyForm';

test('the durée is read with its unit, as the legacy software stores it (duree + Unite)', () => {
  expect(dureeCode(1, 'A')).toBe('1A');
  expect(dureeLabel(dureeCode(1, 'A'))).toBe('1 année');
  expect(dureeCode(6, 'M ')).toBe('6M');
  expect(dureeLabel(dureeCode(8, 'J'))).toBe('8 jours');
  expect(dureeLabel(dureeCode(61, 'J'))).toBe('61 jours');
  // a police of the app saved without unit: months
  expect(dureeCode(12, null)).toBe('1A');
  expect(dureeCode(3, '')).toBe('3M');
  expect(dureeCode(null, 'A')).toBe('');
  expect(dureeParts('15J')).toEqual({ duree: 15, unite: 'J' });
});
