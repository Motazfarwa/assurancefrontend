import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ReceiptDetailDialog, receiptTc } from './ClientPreviewPage';
import EditQuittanceDialog from '../../components/QuittancesModal/EditQuittanceDialog';
import { forMemoire } from '../../components/EtatImpayeModal/memoireRows';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/clientRecordsApi', () => ({ listQuittanceAttestations: () => Promise.resolve([]) }));

const RECEIPT = { num_quittance: '20270101141464', num_police: '012202638784', code_client: '249', nom_client: 'TECHNIC MARKETING', tc: 'T', type_quittance: 'P',
  date_saisie: '2026-12-21T00:00:00', echeance: '2026-12-21T00:00:00', prime_net: 868.957, Taxe: 50, montant_quittance: 1029.931, solde_quittance: 1029.931, commission: 107.112, montant_a_payer: 500 };

test('« Terme / Comptant »: the TC of the quittance; a prime without one is comptant, a ristourne has none', () => {
  expect(receiptTc({ tc: 'T ' })).toBe('T');
  expect(receiptTc({ tc: 'c' })).toBe('C');
  expect(receiptTc({ tc: '', type_quittance: 'P' })).toBe('C');
  expect(receiptTc({ tc: null, type_quittance: 'R' })).toBe('');
});

test('« Détails » shows the fields of the quittance, with its montant à payer', () => {
  render(<ReceiptDetailDialog receipt={RECEIPT} onClose={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Quittance 20270101141464' })).toBeInTheDocument();
  const dialog = screen.getByRole('dialog', { name: 'Quittance 20270101141464' });
  expect(dialog).toHaveTextContent('Terme / ComptantTerme');
  expect(dialog).toHaveTextContent(/Montant quittance1\s029,931/);
  expect(dialog).toHaveTextContent('Montant à payer (mémoire)500,000');
});

test('the mémoire asks the montant à payer instead of the solde (never more); the other quittances keep their solde', () => {
  expect(forMemoire([{ solde: 1029.931, montant_a_payer: 500 }, { solde: 300, montant_a_payer: null }, { solde: 100, montant_a_payer: 250 }]).map((row) => row.solde))
    .toEqual([500, 300, 100]);
});

test('« Montant à payer » in Modifier la quittance: saved, emptied (the solde again), never more than the solde', async () => {
  const saved = [];
  render(<EditQuittanceDialog moduleId="130" record={RECEIPT} isAdmin={false} onSave={(changes) => { saved.push(changes); return Promise.resolve(); }} onClose={() => {}} />);
  const field = screen.getByLabelText('Montant à payer');
  expect(field).toHaveValue(500);
  expect(field).toBeEnabled(); // every user, not only the administrator
  fireEvent.change(field, { target: { value: '2000' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('ne peut pas dépasser le solde de la quittance (1029.931)');
  fireEvent.change(field, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(saved).toEqual([{ montant_a_payer: null }]));
});
