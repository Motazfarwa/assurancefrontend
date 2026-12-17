import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReglementTechniqueModal from './ReglementTechnique';
import { createTechnique, findTechniquePolice, getTechniqueOptions } from '../../services/fraisApi';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));
jest.mock('../../services/fraisApi', () => ({ getTechniqueOptions: jest.fn(), findTechniquePolice: jest.fn(), createTechnique: jest.fn() }));

const OPTIONS = {
  types: [{ code_type: 'T01', libelle: 'Ristournes', nature: 'R' }, { code_type: 'T02', libelle: 'Reglement Expert', nature: '' }, { code_type: 'T04', libelle: 'Reglement Sinistre Auto', nature: 'S' }],
  modes: [{ code: 'C', libelle: 'Chèque' }, { code: 'P', libelle: 'Prélèvement' }],
  banques: [{ code_banque: 'ATB ASTREE 032', num_compte: '032 1100 0263 48', code_compagnie: 6 }, { code_banque: 'ATTIJARI GAT', num_compte: '076 161 00942492 32', code_compagnie: 9 }],
  prochain: 10657,
};
const POLICE = {
  num_int: '012201738021', num_police: '012201738021', code_client: '727', nom_client: 'HYDRITEC SYSTEMS', code_compagnie: 9, nom_compagnie: 'GAT',
  ristournes: [{ numero: '20260901055893', date_emission: '2026-09-15', montant: 1099.588, solde: 1099.588 }],
  sinistres: [{ numero: '20262505838', dossier: '202608010', date_sinistre: '2026-08-01', deja_regle: 0 }],
};

beforeEach(() => {
  getTechniqueOptions.mockResolvedValue(OPTIONS);
  findTechniquePolice.mockResolvedValue({ polices: [POLICE] });
  createTechnique.mockResolvedValue({ num_dep: 10657, objet: 'R20260901055893' });
});

const findPolice = async () => {
  fireEvent.change(screen.getByLabelText(/N° police/), { target: { value: '012201738021' } });
  fireEvent.click(screen.getByRole('button', { name: 'Rechercher la police' }));
  await waitFor(() => expect(screen.getByLabelText('Code client')).toHaveValue('727'));
};

test('the legacy fields: date of the day, Technique, N° dépense, the compte of the banque, Prélèvement offered', async () => {
  render(<ReglementTechniqueModal moduleId="408" onClose={() => {}} />);
  expect(await screen.findByDisplayValue('10657')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Type de dépense')).toHaveValue('Technique');
  expect(screen.getByRole('option', { name: 'Prélèvement' })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Banque'), { target: { value: 'ATB ASTREE 032' } });
  expect(screen.getByLabelText('Compte')).toHaveValue('032 1100 0263 48');
});

test('a ristourne: the police gives the client and its compagnie account, the ristourne its solde; the entry is sent', async () => {
  render(<ReglementTechniqueModal moduleId="408" onClose={() => {}} />);
  await screen.findByDisplayValue('10657');
  fireEvent.change(screen.getByLabelText('Nature dépense'), { target: { value: 'T01' } });
  await findPolice();
  expect(screen.getByLabelText('Nom client')).toHaveValue('HYDRITEC SYSTEMS · GAT');
  expect(screen.getByLabelText('Banque')).toHaveValue('ATTIJARI GAT');
  fireEvent.change(screen.getByLabelText('N° ristourne *'), { target: { value: '20260901055893' } });
  expect(screen.getByLabelText('Montant')).toHaveValue(1099.588);
  fireEvent.change(screen.getByLabelText('N° pièce'), { target: { value: 'VIR17122026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  await waitFor(() => expect(createTechnique).toHaveBeenCalled());
  expect(createTechnique.mock.calls[0][1]).toMatchObject({ code_type: 'T01', mode: 'C', montant: 1099.588, code_banque: 'ATTIJARI GAT', num_piece: 'VIR17122026', numero: '20260901055893', num_int: '012201738021', objet: null });
  expect(await screen.findByText(/Dépense technique n° 10657 enregistrée/)).toBeInTheDocument();
});

test('a sinistre: its N° is typed or picked among the police files, and what was paid is shown', async () => {
  render(<ReglementTechniqueModal moduleId="408" onClose={() => {}} />);
  await screen.findByDisplayValue('10657');
  fireEvent.change(screen.getByLabelText('Nature dépense'), { target: { value: 'T04' } });
  await findPolice();
  fireEvent.change(screen.getByLabelText('N° sinistre *'), { target: { value: '20262505838' } });
  expect(screen.getByText(/dossier 202608010\) : aucun règlement encore/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('N° sinistre *'), { target: { value: '999' } });
  expect(screen.getByText(/pas dans Gestion des sinistres/)).toBeInTheDocument();
});
