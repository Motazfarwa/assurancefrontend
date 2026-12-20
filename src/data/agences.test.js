import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { agenceLabel, agenceOfClient, agenceOfVille } from './agences';
import { normalizeClientRecord, toClientPayload } from '../services/clientApi';
import { IdentityFields } from '../pages/ClientManagement/ClientFormFields';

test('a client is of the agency it is rattaché to, else of its ville (Hammamet / Mrezga, any other ville Tunis)', () => {
  expect(agenceOfVille('HAMMAMET NORD')).toBe('hammamet');
  expect(agenceOfVille("M'RAZGA")).toBe('hammamet');
  expect(agenceOfVille('HAMMAM LIF')).toBe('tunis');
  expect(agenceOfClient({ homeCity: 'HAMMAMET' })).toBe('hammamet');
  expect(agenceOfClient({ homeAddress: '.', homeCity: '.', officeAddress: 'ZONE TOURISTIQUE', officeCity: 'MREZGA' })).toBe('hammamet'); // a placeholder: the Bureau address
  expect(agenceOfClient({ homeAddress: 'RUE X', homeCity: 'TUNIS', officeAddress: 'AV Y', officeCity: 'HAMMAMET', correspondence: 'Bureau' })).toBe('hammamet'); // Bureau chosen
  expect(agenceOfClient({ homeAddress: 'RUE X', homeCity: 'TUNIS', officeAddress: 'AV Y', officeCity: 'HAMMAMET', correspondence: 'Domicile' })).toBe('tunis');
  expect(agenceOfClient({ homeCity: 'HAMMAMET', agence: 'tunis' })).toBe('tunis'); // the choice wins
  expect(agenceOfClient({ ville: 'TUNIS', agence: 'hammamet' })).toBe('hammamet'); // a row of the état
  expect(agenceLabel('hammamet')).toBe('Hammamet');
});

test('« Client rattaché à l’agence » is read from and saved to agence_rattachement; none chosen is saved empty', () => {
  expect(normalizeClientRecord({ code_client: '1', agence_rattachement: 'hammamet' }).agence).toBe('hammamet');
  expect(toClientPayload({ ...normalizeClientRecord({ code_client: '1' }), agence: 'hammamet' }).agence_rattachement).toBe('hammamet');
  expect(toClientPayload(normalizeClientRecord({ code_client: '1', ville: 'HAMMAMET' })).agence_rattachement).toBeNull();
});

function Form({ initial }) {
  const [client, setClient] = useState(initial);
  return <IdentityFields client={client} updateField={(name, value) => setClient((current) => ({ ...current, [name]: value }))} changeClientType={() => {}} accessToken="t" pickExistingClient={() => {}} />;
}

test('the form shows the agency of the ville until one is chosen, beside Type d’envoi', () => {
  render(<Form initial={{ ...normalizeClientRecord({ code_client: '5060', ville: 'HAMMAMET' }), clientType: 'Particulier', sendType: 'whatsapp' }} />);
  const group = screen.getByRole('group', { name: 'Client rattaché à l’agence' });
  expect(group).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Hammamet' })).toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Tunis' }));
  expect(screen.getByRole('radio', { name: 'Tunis' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Hammamet' })).not.toBeChecked();
});
