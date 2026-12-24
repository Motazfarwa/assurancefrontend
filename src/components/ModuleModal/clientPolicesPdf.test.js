import { drawClientPolices } from './clientPolicesPdf';
import { policesMessage } from './ClientPolicesModal';

jest.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ accessToken: 't' }) }));

const text = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
const police = (index) => ({ num_police: `40000${index}`, nom_compagnie: 'LLOYD', nom_branche: 'INCENDIE HABITATION', risque: 'MULTIRISQUE HABITATION',
  num_imat: '', effet: '2022-05-24', echeance: '23/05', expiration: null, prime_total: 44.16, commission: 9.938, observation: 'ID : MSH5497346 - MP : secret' });

test('the list sent to the client: its polices, never the commission nor the observation; as many pages as needed', () => {
  const pdf = text(drawClientPolices({ client: { code: '2973', nom: 'JEMMALI WALID' }, polices: Array.from({ length: 30 }, (_, index) => police(index)), titre: 'Les polices en vigueur', jour: '24/12/2026' }));
  ['(Les polices en vigueur)', '(Client : 2973 JEMMALI WALID)', '(400001)', '(LLOYD)', '(INCENDIE HABITATION)', '(24/05/2022)', '(23/05)', '(44,160)', '(30 police\\(s\\))', '(Total : 1.324,800)', '(Page 1 / 2)', '(Page 2 / 2)']
    .forEach((piece) => expect(pdf).toContain(piece));
  expect(pdf).toContain('/Count 2');
  expect(pdf).not.toContain('MSH5497346');
  expect(pdf).not.toContain('9,938');
  expect(pdf).not.toContain('(Comm');
  expect(pdf).not.toContain('Observation');
  // the xref points at each object
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  const offsets = pdf.slice(xref).match(/^\d{10} 00000 n/gm).map((line) => Number(line.slice(0, 10)));
  offsets.forEach((offset, index) => expect(pdf.slice(offset).startsWith(`${index + 1} 0 obj\n`)).toBe(true));
});

test('the message sent with the list', () => {
  const message = policesMessage({ titre: 'Les polices en vigueur', nombre: 7, jour: '24/12/2026' });
  expect(message).toContain('Cher client,');
  expect(message).toContain('la liste de vos polices d’assurance (polices en vigueur : 7 police(s)) au 24/12/2026.');
});
