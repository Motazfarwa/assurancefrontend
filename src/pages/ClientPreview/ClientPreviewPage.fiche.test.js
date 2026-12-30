import { render, screen, within } from '@testing-library/react';
import ClientPreviewPage from './ClientPreviewPage';
import { useClient } from '../../contexts/ClientContext';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't', user: { isAdmin: true } }) }));
jest.mock('../../contexts/ClientContext', () => ({ useClient: jest.fn() }));
jest.mock('../../services/clientRecordsApi', () => ({ listClientRecords: () => Promise.resolve([]), searchRecords: () => Promise.resolve([]), updateClientRecord: jest.fn() }));
jest.mock('../../services/clientApi', () => ({ getClientByCode: jest.fn(() => new Promise(() => {})), nationalityLabel: () => '' }));
jest.mock('../../services/companyApi', () => ({ listCompanies: () => Promise.resolve([]) }));
jest.mock('../../services/clientExcelExport', () => ({ downloadClientExcel: jest.fn() }));

const card = (title) => screen.getByRole('heading', { name: title }).closest('section');
const value = (section, label) => within(section).getByText(label).nextSibling.textContent;

test('a société: raison sociale, secteur and matricule fiscale; the bureau first, marked as the correspondence', () => {
  useClient.mockReturnValue({ setClient: jest.fn(), client: { clientCode: '3632', clientType: 'Societe', lastName: 'AMICALE DE LA', firstName: 'BFPME', profession: 'BFPME',
    identityNumber: '.', createdAt: '2011-04-01', birthDate: '1969-07-09', homeAddress: '.', officeAddress: '34 RUE HEDI KARRAY', correspondence: 'Bureau', notes: 'OUSSEMA' } });
  render(<ClientPreviewPage />);
  expect(screen.getByRole('heading', { level: 1, name: 'AMICALE DE LA BFPME' })).toBeInTheDocument();
  const societe = card('Société');
  expect(value(societe, 'Raison sociale')).toBe('AMICALE DE LA BFPME');
  expect(value(societe, 'Secteur')).toBe('BFPME');
  expect(value(societe, 'Matricule fiscale')).toBe('—'); // the legacy "." is empty
  expect(within(societe).queryByText('Prénom')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Identité' })).toBeNull();
  const addresses = within(card('Coordonnées')).getAllByText(/^(Bureau|Domicile)$/);
  expect(addresses.map((node) => node.textContent)).toEqual(['Bureau', 'Domicile']);
  expect(screen.getByText('Adresse de correspondance').closest('.fc-address')).toHaveTextContent('34 RUE HEDI KARRAY');
  expect(screen.getByText('01/04/2011')).toBeInTheDocument();
});

test('a particulier: nom, prénom and C.I.N., the domicile first', () => {
  useClient.mockReturnValue({ setClient: jest.fn(), client: { clientCode: '10', clientType: 'Particulier', lastName: 'BEN ALI', firstName: 'SAMI', identityNumber: '01234567', correspondence: 'Domicile' } });
  render(<ClientPreviewPage />);
  const identite = card('Identité');
  expect(value(identite, 'Nom')).toBe('BEN ALI');
  expect(value(identite, 'Prénom')).toBe('SAMI');
  expect(value(identite, 'N° C.I.N.')).toBe('01234567');
  expect(within(card('Coordonnées')).getAllByText(/^(Bureau|Domicile)$/).map((node) => node.textContent)).toEqual(['Domicile', 'Bureau']);
});
