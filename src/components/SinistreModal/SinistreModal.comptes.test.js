import { technicalAccounts } from './SinistreModal';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));

test('the règlement du sinistre offers the comptes techniques only, not the frais généraux', () => {
  const rows = [
    { code_banque: 'ATTIJARI BH', type_dep: 'T' },
    { code_banque: 'ATTIJARI FGX', type_dep: 'D' },
    { code_banque: 'UBCI FGX M. JEM', type_dep: 'F ' },
    { code_banque: 'SANS TYPE', type_dep: null },
  ];
  expect(technicalAccounts(rows).map((row) => row.code_banque)).toEqual(['ATTIJARI BH', 'SANS TYPE']);
  expect(technicalAccounts(null)).toEqual([]);
});
