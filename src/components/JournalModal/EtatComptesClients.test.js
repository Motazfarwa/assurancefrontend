import { render, screen } from '@testing-library/react';
import { DetailTables, SummaryTable, groupAccountLines } from './EtatComptesClients';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));

const line = (code, nom, compagnie, quittance, prime, regle) => ({ code_client: code, nom_client: nom, nom_compagnie: compagnie, num_police: `P-${quittance}`, num_quittance: quittance, echeance: '2026-12-01', prime, regle, reste: Math.round((prime - regle) * 1000) / 1000 });
const LINES = [
  line('362', 'ETS JEMMALI & CIE', 'GAT', 'Q1', 1157.554, 0), line('362', 'ETS JEMMALI & CIE', 'GAT', 'Q2', 996.114, 500),
  line('362', 'ETS JEMMALI & CIE', 'CARTE', 'Q3', 22.107, 22.107), line('1567', 'JEMMALI KHALED', 'GAT', 'Q4', 42.204, 0),
];

test('the detail: each client framed, its companies, its total row, then the total général with réglé and reste', () => {
  const { container } = render(<DetailTables data={{ presentation: 'detail', lines: LINES, total: 2217.979, total_regle: 522.107, total_reste: 1695.872 }} />);
  expect(groupAccountLines(LINES)).toHaveLength(2);
  expect(screen.getByRole('heading', { name: /Client 362 ETS JEMMALI & CIE/ })).toBeInTheDocument();
  expect(screen.getAllByRole('heading', { name: /^Compagnie : GAT/ })).toHaveLength(2);
  expect(screen.getByRole('row', { name: /^Total client 362 \(2 compagnies\)/ })).toHaveTextContent(/2\s175,775.*522,107.*1\s653,668/);
  expect(screen.getByRole('row', { name: /^Total général \(2 clients\)/ })).toHaveTextContent(/2\s217,979.*522,107.*1\s695,872/);
  if (process.env.DUMP_HTML) require('fs').writeFileSync(process.env.DUMP_HTML, container.innerHTML);
});

test('the synthèse: each client numbered 1, 2, 3… in the order shown, before its code', () => {
  const row = (code_client, nom_client, prime) => ({ code_client, nom_client, prime, ristourne: 0, sinistre: 0, reglement: 0, reste: prime, commission: 0 });
  render(<SummaryTable data={{ items: [row('3429', 'ADELEC INTERNATIONAL', 78710.947), row('355', 'SACMI', 67874.386), row('249', 'TECHNIC MARKETING SERVICE', 44701.96)],
    totals: { prime: 191287.293, ristourne: 0, sinistre: 0, reglement: 0, reste: 191287.293, commission: 0 } }} />);
  expect(screen.getAllByRole('columnheader').slice(0, 3).map((cell) => cell.textContent)).toEqual(['N°', 'Code', 'Nom client']);
  expect(screen.getByRole('row', { name: /^1 3429 ADELEC INTERNATIONAL/ })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /^3 249 TECHNIC MARKETING SERVICE/ })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /^Total \(3 clients\)/ })).toBeInTheDocument();
});
