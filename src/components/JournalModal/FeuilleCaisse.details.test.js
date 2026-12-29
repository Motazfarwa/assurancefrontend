import { render, screen } from '@testing-library/react';
import { CashDetails } from './FeuilleCaisse';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));

// The BH sheet of the 15/12/2026: commission 1 308,250, RS 130,825, à verser 10 463,510 (the solde less the RS, paid apart)
const summary = { primes: 11772.585 - 130.825, rsCommissions: 130.825, commRistourne: 0, miseEnDemeure: 0, commissionBrute: 1308.25, sinistres: 0, ristournes: 0,
  rsCommRistourne: 0, encaissements: 11772.585, solde: 10594.335, commissionNette: 1177.425, aDeclarer: 1308.25 };
const text = (value) => value.replace(/\s/g, ' ');
// the result line starting with this label (its amount beside it)
const line = (label) => text(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent.startsWith(label)).textContent);

test('BH: the montant à verser is the solde less the RS; the RS nette and the commission nette, each with its virement date', () => {
  render(<CashDetails company={{ code_compagnie: 14, nom_compagnie: 'BH ASSURANCES', code_agent: '00' }} title="LE 15/12/2026" jour="2026-12-15" summary={summary} adjusted={null} />);
  expect(line('MONTANT À VERSER À BH ASSURANCES')).toMatch(/10 463,510/);
  expect(line('RETENUE À LA SOURCE NETTE')).toMatch(/130,825/);
  expect(line('COMMISSION NETTE')).toMatch(/1 177,425/);
  expect(screen.getAllByText('DÉCEMBRE')).toHaveLength(2);
});

test('another compagnie: the montant à verser is its solde (the RS stays in it)', () => {
  render(<CashDetails company={{ code_compagnie: 9, nom_compagnie: 'GAT', code_agent: '144' }} title="LE 15/12/2026" jour="2026-12-15" summary={summary} adjusted={null} />);
  expect(line('MONTANT À VERSER À GAT')).toMatch(/10 594,335/);
});

test('a modified RS / commissions: shown in the sheet, with the RS nette, the commission nette and the total following it', () => {
  const adjusted = { solde: 10594.335, solde_calcule: 10594.335, a_declarer: 1308.25, a_declarer_calcule: 1308.25, rs: 131, rs_calcule: 130.825, remarque: 'arrondi' };
  render(<CashDetails company={{ code_compagnie: 9, nom_compagnie: 'GAT', code_agent: '144' }} title="LE 15/12/2026" jour="2026-12-15" summary={summary} adjusted={adjusted} />);
  expect(line('RETENUE À LA SOURCE NETTE')).toMatch(/131,000/);
  expect(line('COMMISSION NETTE')).toMatch(/1 177,250/);
  expect(line('Remarque')).toMatch(/RS \/ commissions 130,825/);
  expect(screen.getAllByText((_, el) => el?.tagName === 'TD' && text(el.textContent) === '11 772,760')).toHaveLength(2);
});
