import { normalizeClientRecord } from './clientApi';

test('the fiche shows every email of the file (email1… then the bureau ones), not only « adresse_email »; placeholders left out', () => {
  // client 5079 of the file: adresse_email « . », the address in email1 (with a space before it)
  const client = normalizeClientRecord({ code_client: '5079', adresse_email: '.', email1: ' aldograndi58@gmail.com', email2: '.', email3: '.', emailb2: '.', emailb3: '.' });
  expect(client.emailsShown).toEqual(['aldograndi58@gmail.com']);
  expect(client.email).toBe('.'); // what is saved is unchanged
  expect(normalizeClientRecord({ emails_domicile: [{ value: 'a@b.tn' }], emails_bureau: [{ value: 'a@b.tn' }, { value: 'c@d.tn' }] }).emailsShown).toEqual(['a@b.tn', 'c@d.tn']);
});
