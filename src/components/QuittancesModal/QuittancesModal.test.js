import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import QuittancesModal, { cachetOf, nextFilters, notPaid } from './QuittancesModal';
import { searchRecords, updateClientRecord } from '../../services/clientRecordsApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { name: 'Admin', isAdmin: true } }) }));
jest.mock('../../services/clientRecordsApi', () => ({ searchRecords: jest.fn(), updateClientRecord: jest.fn(), listQuittanceAttestations: () => Promise.resolve([{ num_attestation: 'N° A1', observation: '', date_attestation: '2026-12-16' }]) }));
jest.mock('./QuittancePrintPreview', () => ({ record, signature }) => <div role="dialog" aria-label="Aperçu PDF">{record.num_quittance} · {signature}</div>);
jest.mock('../ChequeModal/ChequeModal', () => ({ initialClientCode, initialQuittance, onClose }) => <div role="dialog" aria-label="Saisir pièce de règlement">{initialClientCode} · {initialQuittance}<button type="button" onClick={onClose}>Fermer règlement</button></div>);
jest.mock('../../services/companyApi', () => ({ listCompanies: () => Promise.resolve([]), isBordereauCompany: () => true }));

const month = { date_min: '2026-11-01', date_max: '2026-11-30' };
const start = { num_quittance: '', num_police: '', code_client: '', nom_client: '', date_saisie: '', code_compagnie: '', reglement: 'tous', ...month };

test('a number, a client or a date de saisie is searched whatever the échéance, and the month comes back after', () => {
  const typed = nextFilters(start, 'num_quittance', '20260501052700', month);
  expect(typed).toMatchObject({ num_quittance: '20260501052700', date_min: '', date_max: '', autoDates: true });
  const more = nextFilters(typed, 'code_client', '5007', month);
  expect(more).toMatchObject({ date_min: '', date_max: '' });
  const cleared = nextFilters(nextFilters(more, 'code_client', '', month), 'num_quittance', '', month);
  expect(cleared).toMatchObject({ ...month, autoDates: false });
});

test('échéance dates chosen by the user are kept with the other criteria', () => {
  const chosen = nextFilters(start, 'date_min', '2026-05-01', month);
  const typed = nextFilters(chosen, 'nom_client', 'BEN', month);
  expect(typed).toMatchObject({ nom_client: 'BEN', date_min: '2026-05-01', date_max: '2026-11-30' });
  expect(nextFilters(typed, 'nom_client', '', month)).toMatchObject({ date_min: '2026-05-01' });
});

test('the company and the règlement keep the échéance of the month', () => {
  expect(nextFilters(start, 'code_compagnie', '4', month)).toMatchObject({ code_compagnie: '4', ...month });
});

test('only the answer of the last search is shown', async () => {
  let answerFirst;
  searchRecords
    .mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve; }))
    .mockImplementation((token, kind, filters) => Promise.resolve(filters.num_quittance
      ? [{ num_quittance: filters.num_quittance, num_police: 'P1', code_client: '5007', nom_client: 'X', echeance: '2026-05-13' }] : []));
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  await waitFor(() => expect(searchRecords).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByPlaceholderText('Ex : 2026…'), { target: { value: '20260501052700' } });
  await waitFor(() => expect(searchRecords).toHaveBeenCalledTimes(2));
  expect(searchRecords.mock.calls[1][2]).toMatchObject({ num_quittance: '20260501052700', date_min: '', date_max: '' });
  expect(searchRecords.mock.calls[1][2]).not.toHaveProperty('autoDates');
  expect(await screen.findByText('20260501052700')).toBeInTheDocument();
  await act(async () => { answerFirst([{ num_quittance: 'OLD', num_police: 'P0' }]); });
  expect(screen.queryByText('OLD')).toBeNull();
  expect(screen.getByText('20260501052700')).toBeInTheDocument();
});

test('Modifier la quittance: the fields of the legacy form; a part of the prime recomputes the totals, the solde follows', async () => {
  updateClientRecord.mockResolvedValue({});
  searchRecords.mockResolvedValue([{
    num_quittance: 'Q1', num_police: 'P1', num_int: 'P1', code_client: '5007', nom_client: 'X', nom_compagnie: 'GAT', branche: 'AUTO', echeance: '2026-12-04T10:30:00', date_saisie: '2026-12-16T00:00:00',
    tc: 'C', Periode: '', type_quittance: 'P', prime_net: 1000, frais_quit: 20, Taxe: 135, prime_total: 1155, timbre: 0, cout_attestation: 0, transport: 0,
    montant_quittance: 1155, solde_quittance: 1000, commission: 90, TNE: 'N', RE: 'N', AV: 'N', Num_Attestation: '', observation: 'SERIE 1', infoquittance: null,
    Date_Reglement: '2026-12-17T00:00:00', Comptabiliser: 'N',
  }]);
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  fireEvent.click(await screen.findByText('Q1'));
  const dialog = await screen.findByRole('dialog', { name: 'Modifier la quittance Q1' });
  expect(within(dialog).getByLabelText('Compagnie')).toHaveValue('GAT');
  expect(within(dialog).getByLabelText('Coût de contrat')).toHaveValue(20);
  expect(within(dialog).getByRole('checkbox', { name: /Réglée/ })).toBeChecked();
  expect(await within(dialog).findByText('N° A1')).toBeInTheDocument(); // the attestations of the quittance
  fireEvent.change(within(dialog).getByLabelText('Taxe'), { target: { value: '140' } }); // Prime Total = 1000 + 20 + 140
  expect(within(dialog).getByLabelText('Prime Total')).toHaveValue(1160);
  expect(within(dialog).getByLabelText('Mont. Quittance')).toHaveValue(1160);
  expect(within(dialog).getByLabelText('Solde')).toHaveValue(1005); // 155 already paid
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'T.N.E.' }));
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Débitée le' }));
  fireEvent.change(within(dialog).getByLabelText('Débitée · mois'), { target: { value: '12' } });
  fireEvent.change(within(dialog).getByLabelText('Débitée · année'), { target: { value: '2026' } });
  fireEvent.change(within(dialog).getByLabelText('Informations supplémentaires'), { target: { value: 'Note' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(updateClientRecord).toHaveBeenCalledWith('t', 'receipts', 'Q1', { taxe: 140, prime_total: 1160, montant_quittance: 1160, periode: '12/2026', tne: true, infoquittance: 'Note' }));
});

test('Modifier la quittance: a legacy taxe with many decimals is shown to the millime and not resent unchanged', async () => {
  updateClientRecord.mockClear();
  searchRecords.mockResolvedValue([{
    num_quittance: 'Q3', num_police: 'P3', num_int: 'P3', code_client: '5007', nom_client: 'X', echeance: '2025-01-01T00:00:00', tc: 'T', type_quittance: 'P',
    prime_net: 911.255, Taxe: 111.75059999999999, prime_total: 1023.006, timbre: 0, montant_quittance: 1053.845, solde_quittance: 0, commission: 120.5, TNE: 'N', RE: 'N', AV: 'N',
  }]);
  const onClose = jest.fn();
  render(<QuittancesModal moduleId="120" onClose={onClose} />);
  fireEvent.click(await screen.findByText('Q3'));
  const dialog = await screen.findByRole('dialog', { name: 'Modifier la quittance Q3' });
  expect(within(dialog).getByLabelText('Taxe')).toHaveValue(111.751);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Modifier la quittance Q3' })).not.toBeInTheDocument());
  expect(updateClientRecord).not.toHaveBeenCalled();
});

test('Modifier la quittance: a ristourne has no TC; a montant below what is paid is refused before sending', async () => {
  updateClientRecord.mockResolvedValue({});
  searchRecords.mockResolvedValue([{ num_quittance: 'Q2', num_police: 'P1', code_client: '5007', echeance: '2026-12-04T00:00:00', tc: 'C', type_quittance: 'P', prime_net: 100, prime_total: 100, montant_quittance: 100, solde_quittance: 40, commission: 9 }]);
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  fireEvent.click(await screen.findByText('Q2'));
  const dialog = await screen.findByRole('dialog', { name: 'Modifier la quittance Q2' });
  fireEvent.change(within(dialog).getByLabelText('Mont. Quittance'), { target: { value: '50' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('60.000 DT sont déjà réglés');
  fireEvent.change(within(dialog).getByLabelText('Mont. Quittance'), { target: { value: '100' } });
  fireEvent.change(within(dialog).getByLabelText('Type Quittance'), { target: { value: 'R' } });
  expect(within(dialog).getByLabelText('TC')).toBeDisabled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(updateClientRecord).toHaveBeenCalledWith('t', 'receipts', 'Q2', { type_quittance: 'R' }));
});

test('« Imprimer PDF » shows the quittance in PDF at once, with the cachet of the agency (no signature to choose)', async () => {
  searchRecords.mockResolvedValue([{ num_quittance: '20261201054343', num_police: '011202661322', code_client: '5070', nom_client: 'RIARIO', echeance: '2026-12-19' }]);
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Imprimer la quittance 20261201054343 en PDF' }));
  expect(screen.getByRole('dialog', { name: 'Aperçu PDF' })).toHaveTextContent('20261201054343 · /cachets/cachet.png');
  expect(screen.queryByText('Imprimer sans signature')).not.toBeInTheDocument();
  expect(screen.queryByText(/Signer la quittance/)).not.toBeInTheDocument();
});

test('GAT, BH ASSURANCES, MAGHREBIA, LLOYD, ASTREE and CARTE quittances are printed with their own cachet, the others with the agency’s', () => {
  expect(cachetOf('BH ASSURANCES')).toBe('/cachets/bh.png');
  expect(cachetOf('Maghrebia ')).toBe('/cachets/maghrebia.png');
  expect(cachetOf('LLOYD')).toBe('/cachets/lloyd.png');
  expect(cachetOf('ASTREE')).toBe('/cachets/jemmali.png');
  expect(cachetOf('CARTE')).toBe('/cachets/jemmali.png');
  expect(cachetOf('GAT')).toBe('/cachets/gat.png');
  expect(cachetOf('STAR')).toBe('/cachets/cachet.png');
  expect(cachetOf(null)).toBe('/cachets/cachet.png');
});

test('« Imprimer PDF » of a LLOYD quittance puts the LLOYD cachet', async () => {
  searchRecords.mockResolvedValue([{ num_quittance: 'L1', num_police: 'P9', code_client: '2973', nom_client: 'X', nom_compagnie: 'LLOYD', echeance: '2026-12-19' }]);
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Imprimer la quittance L1 en PDF' }));
  expect(screen.getByRole('dialog', { name: 'Aperçu PDF' })).toHaveTextContent('L1 · /cachets/lloyd.png');
});

test('a quittance not réglée (solde, no date de règlement, no feuille de caisse): « régler ? » asked before printing; Oui opens Saisir pièce de règlement on it', async () => {
  expect(notPaid({ solde_quittance: 1370.52, Date_Reglement: null, feuille_caisse: '' })).toBe(true);
  expect(notPaid({ solde_quittance: 0, Date_Reglement: '2026-12-04', feuille_caisse: '2026-12-01' })).toBe(false);
  expect(notPaid({ solde_quittance: 100, Date_Reglement: '2026-12-04', feuille_caisse: '' })).toBe(false);
  searchRecords.mockResolvedValue([{ num_quittance: '4623.2026', num_police: '00A59157', code_client: '4623', nom_client: 'BELKHIRIA AMIRA', nom_compagnie: 'MAGHREBIA', echeance: '2026-12-01', solde_quittance: 1370.52, Date_Reglement: null, feuille_caisse: null }]);
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Imprimer la quittance 4623.2026 en PDF' }));
  const ask = screen.getByRole('alertdialog', { name: 'Quittance non réglée' });
  expect(ask).toHaveTextContent('Voulez-vous la régler ?');
  expect(screen.queryByRole('dialog', { name: 'Aperçu PDF' })).not.toBeInTheDocument();
  fireEvent.click(within(ask).getByRole('button', { name: 'Oui, régler' }));
  expect(screen.getByRole('dialog', { name: 'Saisir pièce de règlement' })).toHaveTextContent('4623 · 4623.2026');
  const searches = searchRecords.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Fermer règlement' }));
  await waitFor(() => expect(searchRecords.mock.calls.length).toBeGreaterThan(searches)); // the list read again
  // no « Imprimer sans régler »: Annuler closes, nothing printed
  fireEvent.click(await screen.findByRole('button', { name: 'Imprimer la quittance 4623.2026 en PDF' }));
  expect(screen.queryByRole('button', { name: 'Imprimer sans régler' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Aperçu PDF' })).not.toBeInTheDocument();
});

test('a client searched with quittances not réglées: « régler ? » asked at once (once), Oui opens Saisir pièce de règlement on all of them', async () => {
  const rows = [
    { num_quittance: '4623.2026', code_client: '4623', nom_client: 'BELKHIRIA AMIRA', solde_quittance: 1370.52, Date_Reglement: null, feuille_caisse: null },
    { num_quittance: '4624.2026', code_client: '4623', nom_client: 'BELKHIRIA AMIRA', solde_quittance: 100, Date_Reglement: null, feuille_caisse: null },
    { num_quittance: '12026127004', code_client: '4623', nom_client: 'BELKHIRIA AMIRA', solde_quittance: 0, Date_Reglement: '2026-12-04', feuille_caisse: '2026-12-01' },
  ];
  searchRecords.mockReset();
  searchRecords.mockImplementation((token, kind, filters) => Promise.resolve(filters.nom_client || filters.code_client ? rows : []));
  render(<QuittancesModal moduleId="120" onClose={() => {}} />);
  await waitFor(() => expect(searchRecords).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); // no client searched: nothing asked
  fireEvent.change(screen.getByPlaceholderText('Nom ou prénom'), { target: { value: 'BELKHIRIA AMIRA' } });
  const ask = await screen.findByRole('alertdialog', { name: 'Quittance non réglée' });
  expect(ask).toHaveTextContent('2 quittances du client 4623 BELKHIRIA AMIRA ne sont pas réglées');
  expect(ask).toHaveTextContent('4623.2026 (solde 1370.52), 4624.2026 (solde 100)');
  expect(ask).not.toHaveTextContent('12026127004');
  expect(within(ask).queryByRole('button', { name: 'Imprimer sans régler' })).not.toBeInTheDocument();
  fireEvent.click(within(ask).getByRole('button', { name: 'Oui, régler' }));
  expect(screen.getByRole('dialog', { name: 'Saisir pièce de règlement' })).toHaveTextContent('4623 · 4623.20264624.2026');
  fireEvent.click(screen.getByRole('button', { name: 'Fermer règlement' }));
  await screen.findByText('12026127004');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); // the same client: not asked again
});
