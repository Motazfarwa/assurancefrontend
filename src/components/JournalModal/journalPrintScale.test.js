import { journalPrintScale } from './JournalModal';

const font = (lines) => parseFloat(journalPrintScale(lines)['--jeq-font']);

test('the printed journal on one page: the text as big as the number of lines allows, never under 4.5 px', () => {
  expect(font(20)).toBe(8.8);
  expect(font(70)).toBeGreaterThan(8.4);
  expect(font(110)).toBeLessThan(font(70));
  expect(font(300)).toBe(4.5);
});
