import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import JournalJourModal, { localDay } from './JournalJourModal';
import { createRequest, getMyJournal, getMyRequests, getRequestTargets, getTeamDay, handleRequest, listRequests, updateRequest, validateMyJournal } from '../../services/journalJourApi';
import { INSURANCE_MODULES } from '../../data/insuranceModules';
import { searchClients } from '../../services/clientApi';

let mockUser = { name: 'Sami', isAdmin: false };
jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: mockUser }) }));
jest.mock('../../services/journalJourApi', () => ({
  getMyJournal: jest.fn(), saveMyJournal: jest.fn(), validateMyJournal: jest.fn(), getTeamDay: jest.fn(),
  getEmployeeHistory: jest.fn(), markJournalSeen: jest.fn(), reopenJournal: jest.fn(), saveJournalParams: jest.fn(),
  getMyRequests: jest.fn(), handleRequest: jest.fn(), getRequestTargets: jest.fn(), listRequests: jest.fn(), createRequest: jest.fn(), deleteRequest: jest.fn(), updateRequest: jest.fn(),
}));

jest.mock('../../services/clientApi', () => ({ searchClients: jest.fn() }));

const activite = { total: 3, par_type: [{ type: 'Ajout', libelle: 'ajouts', nombre: 3 }], dernieres: [{ heure: '10:12', design: 'Ajout Quittance N° 341175' }] };
const empty = (day) => ({ journal: { date_jour: day, taches: [], remarques: '', demain: '', statut: 'vide' }, activite, rapport: '', whatsapp: { numero: true, lien: null } });

beforeEach(() => {
  window.confirm = () => true;
  getMyJournal.mockImplementation((token, day) => Promise.resolve(empty(day)));
  getMyRequests.mockResolvedValue({ items: [] });
  searchClients.mockResolvedValue([]);
  validateMyJournal.mockImplementation((token, body) => Promise.resolve({
    journal: { ...body, statut: 'valide', date_validation: `${body.date_jour}T17:05`, envoi: 'lien' }, activite,
    rapport: '📋 Journal — Sami', whatsapp: { numero: true, envoye: false, lien: 'https://wa.me/21698123456?text=x' },
    email: { destinataire: 'farwamotez@gmail.com', envoye: true, erreur: null },
  }));
});

test('the daily journal is a module of every user', () => {
  expect(INSURANCE_MODULES.find((module) => module.form === 'journal-jour')).toMatchObject({ id: '150', everyone: true });
});

test('an employee writes the day, adds a software action as a task, validates and sends it on WhatsApp', async () => {
  mockUser = { name: 'Sami', isAdmin: false };
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  fireEvent.change(await screen.findByLabelText('Tâche 1'), { target: { value: 'Relance du client 4914' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'En cours' })[0]);
  // each task: the day (calendar) and the time it was done
  expect(screen.getByLabelText('Date de la tâche 1')).toHaveValue(localDay());
  fireEvent.change(screen.getByLabelText('Heure de la tâche 1'), { target: { value: '09:45' } });
  fireEvent.click(screen.getByRole('button', { name: '+ Tâche' }));
  fireEvent.click(screen.getByRole('button', { name: 'Soumettre' }));
  await waitFor(() => expect(validateMyJournal).toHaveBeenCalledWith('t', {
    date_jour: localDay(), remarques: '', demain: '',
    taches: [
      { texte: 'Relance du client 4914', statut: 'en_cours', date: localDay(), heure: '09:45' },
      // taken from the activity: the time of that action
      { texte: 'Ajout Quittance N° 341175', statut: 'fait', date: localDay(), heure: '10:12' },
    ],
  }));
  expect(await screen.findByText('Rapport envoyé par email à l’administrateur (farwamotez@gmail.com).')).toBeInTheDocument();
  expect(screen.getByText(/^Soumis le/)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Envoyer le rapport sur WhatsApp/ })).toHaveAttribute('href', 'https://wa.me/21698123456?text=x');
  expect(screen.queryByLabelText('Tâche 1')).not.toBeInTheDocument();
});

test('the administrator follows every employee of the day', async () => {
  mockUser = { name: 'Admin', isAdmin: true };
  getTeamDay.mockResolvedValue({
    date_jour: localDay(), compteurs: { valide: 1, brouillon: 0, vide: 1 }, whatsapp: { numero: '98123456', api: false }, email: { adresse: 'farwamotez@gmail.com', configure: true },
    items: [
      { utilisateur: 'Mami G.', statut: 'valide', date_validation: '2026-11-11T17:05', taches: [{ texte: 'Bordereau GAT', statut: 'fait' }], remarques: 'RAS', demain: '', activite },
      { utilisateur: 'May M.', statut: 'vide', taches: [], remarques: '', demain: '', activite: { total: 0, par_type: [], dernieres: [] } },
    ],
  });
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  expect(await screen.findByText('Bordereau GAT')).toBeInTheDocument();
  expect(screen.getByText('Journal des employés')).toBeInTheDocument();
  expect(screen.getByText('Aucun journal pour ce jour.')).toBeInTheDocument();
  expect(screen.getByDisplayValue('98123456')).toBeInTheDocument();
  expect(screen.getByDisplayValue('farwamotez@gmail.com')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Marquer vu' })).toBeInTheDocument();
});

test('the employee view has no client requests block to fill in', async () => {
  mockUser = { name: 'Sami', isAdmin: false };
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  await screen.findByLabelText('Tâche 1');
  expect(screen.queryByRole('region', { name: 'Demandes clients' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Demande du client')).not.toBeInTheDocument();
});

test('an employee sees the requests assigned to them and marks one as handled', async () => {
  mockUser = { name: 'Sami', isAdmin: false };
  const item = { id: 7, client: 'BEN ALI', canaux: ['telephone'], demande: 'Devis auto', observation: '', statut: 'a_traiter', cree_par: 'admin', date_creation: '2026-11-11T09:00' };
  getMyRequests.mockResolvedValue({ items: [item] });
  handleRequest.mockResolvedValue({ items: [{ ...item, statut: 'traitee', reponse: 'Devis envoyé', date_traitement: '2026-11-11T10:30' }] });
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  const box = await screen.findByRole('region', { name: 'Demandes qui me sont affectées' });
  expect(within(box).getByText('1 à traiter')).toBeInTheDocument();
  fireEvent.change(within(box).getByLabelText('Réponse à la demande 7'), { target: { value: 'Devis envoyé' } });
  fireEvent.click(within(box).getByRole('button', { name: 'Marquer traitée' }));
  // a popup asks to confirm first: nothing is saved before « Confirmer »
  const confirm = await screen.findByRole('alertdialog', { name: 'Confirmer le traitement' });
  expect(within(confirm).getByText('Réponse : Devis envoyé')).toBeInTheDocument();
  expect(handleRequest).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole('button', { name: 'Annuler' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.click(within(box).getByRole('button', { name: 'Marquer traitée' }));
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirmer' }));
  await waitFor(() => expect(handleRequest).toHaveBeenCalledWith('t', 7, 'Devis envoyé'));
  expect(await within(box).findByText('Traitée le 11/11 à 10:30 : Devis envoyé')).toBeInTheDocument();
});

test('the administrator assigns a client request to every employee of an agency, or to chosen users', async () => {
  mockUser = { name: 'Admin', isAdmin: true };
  getTeamDay.mockResolvedValue({ date_jour: localDay(), compteurs: {}, whatsapp: { numero: '', api: false }, email: { adresse: '', configure: true }, items: [] });
  getRequestTargets.mockResolvedValue({
    utilisateurs: [{ nom: 'Mami G.', agence: 'Tunis' }, { nom: 'Maaoui E.', agence: 'Tunis' }, { nom: 'May M.', agence: 'Hammamet' }],
    agences: [{ agence: 'Hammamet', utilisateurs: ['May M.'] }, { agence: 'Tunis', utilisateurs: ['Mami G.', 'Maaoui E.'] }],
  });
  listRequests.mockResolvedValue({ items: [] });
  createRequest.mockImplementation((token, body) => Promise.resolve({ id: 1, ...body, cible: body.agence, date_creation: '2026-11-11T09:00',
    affectations: [{ utilisateur: 'Mami G.', statut: 'a_traiter' }, { utilisateur: 'Maaoui E.', statut: 'a_traiter' }] }));
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Demandes clients' }));
  const form = await screen.findByRole('form', { name: 'Nouvelle demande client' });
  await within(form).findByLabelText(/^May M./);
  fireEvent.change(within(form).getByLabelText('Client'), { target: { value: 'BEN ALI' } });
  fireEvent.click(within(form).getByLabelText('Email'));
  fireEvent.change(within(form).getByLabelText('Demande du client'), { target: { value: 'Changement d’adresse' } });
  fireEvent.click(within(form).getByLabelText('Par agence'));
  fireEvent.change(within(form).getByLabelText('Agence'), { target: { value: 'Tunis' } });
  expect(within(form).getByText('Mami G., Maaoui E.')).toBeInTheDocument();
  fireEvent.click(within(form).getByRole('button', { name: 'Affecter la demande' }));
  await waitFor(() => expect(createRequest).toHaveBeenCalledWith('t', expect.objectContaining({
    client: 'BEN ALI', canaux: ['email'], demande: 'Changement d’adresse', cible_type: 'agence', agence: 'Tunis',
  })));
  expect(await screen.findByText('Demande affectée à : Mami G., Maaoui E.')).toBeInTheDocument();
  expect(screen.getByText('Mami G. · à traiter')).toBeInTheDocument();
});

test('the employee searches the assigned requests by client code or client name', async () => {
  mockUser = { name: 'Sami', isAdmin: false };
  const base = { canaux: [], observation: '', statut: 'a_traiter', cree_par: 'admin', date_creation: '2026-11-11T09:00' };
  getMyRequests.mockResolvedValue({ items: [
    { ...base, id: 1, client: '5060', client_nom: 'MOTEZ Motez', demande: 'Attestation' },
    { ...base, id: 2, client: '2973', client_nom: 'JEMMALI WALID', demande: 'Devis auto' },
  ] });
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  const box = await screen.findByRole('region', { name: 'Demandes qui me sont affectées' });
  expect(within(box).getByText('Client : 5060 · MOTEZ Motez')).toBeInTheDocument();
  const search = within(box).getByLabelText('Rechercher par code ou nom du client');
  fireEvent.change(search, { target: { value: 'jemmali' } });
  expect(within(box).queryByText('Attestation')).toBeNull();
  expect(within(box).getByText('Devis auto')).toBeInTheDocument();
  fireEvent.change(search, { target: { value: '506' } });
  expect(within(box).getByText('Attestation')).toBeInTheDocument();
  expect(within(box).queryByText('Devis auto')).toBeNull();
  fireEvent.change(search, { target: { value: 'zzz' } });
  expect(within(box).getByText('Aucune demande pour ce client.')).toBeInTheDocument();
});

test('the administrator picks the client from a search by code or name, and filters the assigned requests', async () => {
  mockUser = { name: 'Admin', isAdmin: true };
  getTeamDay.mockResolvedValue({ date_jour: localDay(), compteurs: {}, whatsapp: { numero: '', api: false }, email: { adresse: '', configure: true }, items: [] });
  getRequestTargets.mockResolvedValue({ utilisateurs: [{ nom: 'Mami G.', agence: 'Tunis' }], agences: [{ agence: 'Tunis', utilisateurs: ['Mami G.'] }] });
  const old = { canaux: [], observation: '', cible_type: 'utilisateur', cible: 'Mami G.', date_creation: '2026-11-10T09:00', affectations: [{ utilisateur: 'Mami G.', statut: 'a_traiter' }] };
  listRequests.mockResolvedValue({ items: [{ ...old, id: 1, client: '5060', client_nom: 'MOTEZ Motez', demande: 'Attestation' }, { ...old, id: 2, client: '4914', client_nom: 'BEN SALAH', demande: 'Résiliation' }] });
  searchClients.mockResolvedValue([{ clientCode: '2973', nom_client: 'JEMMALI WALID' }]);
  createRequest.mockImplementation((token, body) => Promise.resolve({ ...old, id: 3, ...body, client_nom: 'JEMMALI WALID', affectations: [{ utilisateur: 'Mami G.', statut: 'a_traiter' }] }));
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Demandes clients' }));
  const form = await screen.findByRole('form', { name: 'Nouvelle demande client' });
  const client = within(form).getByLabelText('Client');
  fireEvent.focus(client);
  fireEvent.change(client, { target: { value: 'jemm' } });
  const option = await within(form).findByRole('option', { name: /JEMMALI WALID/ });
  expect(searchClients).toHaveBeenCalledWith('t', 'jemm', 8);
  fireEvent.mouseDown(option);
  expect(client).toHaveValue('2973');
  expect(within(form).getByText('JEMMALI WALID')).toBeInTheDocument();
  const log = screen.getByRole('heading', { name: /Demandes affectées/ }).closest('section');
  fireEvent.change(within(log).getByLabelText('Rechercher par code ou nom du client'), { target: { value: 'ben salah' } });
  expect(within(log).queryByText('Attestation')).toBeNull();
  expect(within(log).getByText('Résiliation')).toBeInTheDocument();
  fireEvent.change(within(form).getByLabelText('Demande du client'), { target: { value: 'Devis' } });
  fireEvent.click(within(form).getByLabelText(/^Mami G./));
  fireEvent.click(within(form).getByRole('button', { name: 'Affecter la demande' }));
  await waitFor(() => expect(createRequest).toHaveBeenCalledWith('t', expect.objectContaining({ client: '2973', demande: 'Devis' })));
});

test('a request handled by another employee shows as traitée for me too, with who handled it', async () => {
  mockUser = { name: 'May M.', username: 'May M.', isAdmin: false };
  getMyRequests.mockResolvedValue({ items: [{ id: 9, client: '355', client_nom: 'SACMI .', canaux: ['sur_place'], demande: 'VEHICULE DE REMPLACEMENT', observation: '',
    statut: 'traitee', traitee_par: 'Maaoui E.', reponse: 'Réservé', date_traitement: '2027-01-02T12:50', cree_par: 'admin', date_creation: '2027-01-02T12:45' }] });
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  const box = await screen.findByRole('region', { name: 'Demandes qui me sont affectées' });
  expect(within(box).getByText('Traitée par Maaoui E. le 02/01 à 12:50 : Réservé')).toBeInTheDocument();
  expect(within(box).getByText('Sur place')).toBeInTheDocument();
  expect(within(box).queryByRole('button', { name: 'Marquer traitée' })).toBeNull();
});

test('the administrator: « Sur place » in Reçue par, and « Modifier » a request (its text, canaux and users)', async () => {
  mockUser = { name: 'Admin', isAdmin: true };
  getTeamDay.mockResolvedValue({ date_jour: localDay(), compteurs: {}, whatsapp: { numero: '', api: false }, email: { adresse: '', configure: true }, items: [] });
  getRequestTargets.mockResolvedValue({ utilisateurs: [{ nom: 'Bouazzi M.', agence: 'Tunis' }, { nom: 'Maaoui E.', agence: 'Tunis' }, { nom: 'May M.', agence: 'Tunis' }],
    agences: [{ agence: 'Tunis', utilisateurs: ['Bouazzi M.', 'Maaoui E.', 'May M.'] }] });
  const item = { id: 4, client: '355', client_nom: 'SACMI .', canaux: ['telephone'], demande: 'VEHICULE DE REMPLACEMENT', observation: '', cible_type: 'utilisateur', cible: 'Bouazzi M., Maaoui E.',
    date_creation: '2027-01-02T12:45', statut: 'traitee', traitee_par: 'Maaoui E.', date_traitement: '2027-01-02T12:50', reponse: '',
    affectations: [{ utilisateur: 'Bouazzi M.', statut: 'traitee' }, { utilisateur: 'Maaoui E.', statut: 'traitee' }] };
  listRequests.mockResolvedValue({ items: [item] });
  updateRequest.mockImplementation((token, id, body) => Promise.resolve({ ...item, ...body, id,
    affectations: body.utilisateurs.map((utilisateur) => ({ utilisateur, statut: utilisateur === 'May M.' ? 'a_traiter' : 'traitee' })) }));
  render(<JournalJourModal moduleId="150" onClose={() => {}} />);
  fireEvent.click(screen.getByRole('tab', { name: 'Demandes clients' }));
  expect(await screen.findByText('Traitée par Maaoui E. le 02/01 à 12:50')).toBeInTheDocument();
  expect(screen.getByText('Bouazzi M. · traitée')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Modifier la demande 4' }));
  const form = await screen.findByRole('form', { name: 'Modifier la demande client' });
  expect(within(form).getByLabelText('Demande du client')).toHaveValue('VEHICULE DE REMPLACEMENT');
  expect(within(form).getByLabelText(/^Bouazzi M./)).toBeChecked();
  fireEvent.click(within(form).getByLabelText('Sur place'));
  fireEvent.click(within(form).getByLabelText(/^Bouazzi M./));
  fireEvent.click(within(form).getByLabelText(/^May M./));
  fireEvent.change(within(form).getByLabelText('Demande du client'), { target: { value: 'VEHICULE DE REMPLACEMENT 3 JOURS' } });
  fireEvent.click(within(form).getByRole('button', { name: 'Enregistrer la modification' }));
  await waitFor(() => expect(updateRequest).toHaveBeenCalledWith('t', 4, expect.objectContaining({
    client: '355', canaux: ['telephone', 'sur_place'], demande: 'VEHICULE DE REMPLACEMENT 3 JOURS', cible_type: 'utilisateur', utilisateurs: ['Maaoui E.', 'May M.'] })));
  expect(await screen.findByText('Demande modifiée · affectée à : Maaoui E., May M.')).toBeInTheDocument();
  expect(screen.getByRole('form', { name: 'Nouvelle demande client' })).toBeInTheDocument();
});
