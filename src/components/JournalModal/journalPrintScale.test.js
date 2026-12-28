import { journalPrintScale } from './JournalModal';

test('the printed journal fits one landscape page: the text gets smaller with the number of lines, never under 5.5 px', () => {
  const font = (lines) => parseFloat(journalPrintScale(lines)['--jeq-font']);
  expect(font(8)).toBe(10.5);
  expect(font(45)).toBeLessThan(font(30));
  expect(font(45)).toBeGreaterThan(7);
  expect(font(200)).toBe(5.5);
});
