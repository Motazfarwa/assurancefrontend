import { API_BASE_URL } from './apiBase';

export async function listClients(accessToken) {
  const limit = 500;
  let offset = 0;
  const clients = [];
  let hasMore = true;

  while (hasMore) {
    let response;
    try {
      response = await fetch(`${API_BASE_URL}/api/clients?limit=${limit}&offset=${offset}`, {
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
      });
    } catch {
      throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que FastAPI est démarré et que CORS autorise cette adresse.`);
    }

    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(typeof body.detail === 'string' ? body.detail : 'Impossible de charger la liste des clients.');
    }
    const page = Array.isArray(body.items) ? body.items : [];
    clients.push(...page);
    hasMore = page.length === limit;
    offset += page.length;
  }

  return clients;
}

export async function getClientByCode(accessToken, code) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/clients/${encodeURIComponent(code)}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
    });
  } catch {
    throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que FastAPI est démarré.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Client introuvable.');
  return normalizeClientRecord(body);
}

// Last client code + 1. Uses the dedicated endpoint, or falls back to scanning the client list.
export async function getNextClientCode(accessToken) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/clients/next-code`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok && body.next_code) return String(body.next_code);
  } catch { /* fall through to the list */ }
  const clients = await listClients(accessToken);
  const last = clients.reduce((max, item) => (/^\d+$/.test(item.code_client) ? Math.max(max, Number(item.code_client)) : max), 0);
  return String(last + 1);
}

// Clients whose code or name contains the text (used for autocomplete and duplicate checks).
export async function searchClients(accessToken, text, limit = 8) {
  const response = await fetch(`${API_BASE_URL}/api/clients?q=${encodeURIComponent(text)}&limit=${limit}`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Recherche impossible.');
  return Array.isArray(body.items) ? body.items.map(normalizeClientRecord) : [];
}

export function toClientPayload(client) {
  const civilStatus = { Celibataire: 'C', 'Marie(e)': 'M', 'Divorce(e)': 'D', 'Veuf / Veuve': 'V' };
  const dateTimestamp = (value) => value ? `${value.slice(0, 10)}T00:00:00` : null;
  const dateOnly = (value) => value ? value.slice(0, 10) : null;
  const homePhones = client.homePhones || [{ value: client.homePhone || '', label: '' }];
  const homeEmails = client.homeEmails || [];
  const officePhones = client.officePhones || [{ value: client.officePhone || '', label: '' }, { value: client.officePhone2 || '', label: '' }];
  const officeEmails = client.officeEmails || [{ value: client.email || '', label: '' }];
  return {
    code_client: String(client.clientCode || '').trim(),
    nom_client: [client.lastName, client.firstName].filter(Boolean).join(' ').trim() || null,
    code_locuteur: client.relatedCode || null,
    nom_locuteur: client.relatedName || null,
    date_creation: client.date_creation || dateTimestamp(client.createdAt || new Date().toISOString().slice(0, 10)),
    profession: client.profession || null,
    adresse: client.homeAddress || null,
    ville: client.homeCity || null,
    cp: client.homePostalCode === '' ? null : Number(client.homePostalCode),
    tel: homePhones[0]?.value || client.homePhone || null,
    fax: client.homeFax || null,
    adresse_b: client.officeAddress || null,
    ville_b: client.officeCity || null,
    cp_b: client.officePostalCode === '' ? null : Number(client.officePostalCode),
    tel_b: officePhones[0]?.value || client.officePhone || null,
    tel_b2: officePhones[1]?.value || client.officePhone2 || null,
    fax_b: client.officeFax || null,
    adresse_email: officeEmails[0]?.value || client.email || null,
    telephones_domicile: homePhones,
    emails_domicile: homeEmails,
    telephones_bureau: officePhones,
    emails_bureau: officeEmails,
    Correspondant: client.correspondence === 'Domicile' ? 'D' : 'B',
    Nom: client.lastName || null,
    Prenom: client.firstName || null,
    DateNaissance: dateOnly(client.birthDate),
    Exonerer: client.taxExempt ? 'O' : 'N',
    NumeroCIN: client.identityNumber || null,
    LieuCIN: client.identityPlace || null,
    DateCIN: dateOnly(client.identityDate),
    Pays: client.country || null,
    Nationnalite: nationalityToSave(client),
    LieuNaissance: client.birthPlace || null,
    Sit_Fam: civilStatus[client.civilStatus] || null,
    Titre: client.title || null,
    NumeroPermis: client.licenseNumber || null,
    LieuPermis: client.licensePlace || null,
    DatePermis: dateOnly(client.licenseDate),
    Type_Client: client.clientType === 'Societe' ? 'S' : 'P',
    // Type d'envoi: how the mémoire de règlement (and the other messages) reach the client
    type_envoi: ['email', 'whatsapp'].includes(client.sendType) ? client.sendType : null,
    // « Client rattaché à l'agence »: 'tunis' or 'hammamet' (none chosen: the agency of its ville)
    agence_rattachement: ['tunis', 'hammamet'].includes(client.agence) ? client.agence : null,
    observ: client.notes || null,
    code_agence: client.agencyCode || null,
    code_com: client.companyCode === '' ? null : Number(client.companyCode),
    contact: client.companyContact || null,
    code: client.referenceCode === '' ? null : Number(client.referenceCode),
    tel_contact: client.companyPhone || null,
    mobile: client.companyMobile || null,
  };
}

export async function saveClient(accessToken, client, isUpdate = false) {
  const code = encodeURIComponent(client.clientCode);
  const url = isUpdate ? `${API_BASE_URL}/api/clients/${code}` : `${API_BASE_URL}/api/clients`;
  let response;
  try {
    response = await fetch(url, {
      method: isUpdate ? 'PUT' : 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(toClientPayload(client)),
    });
  } catch {
    throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que FastAPI est démarré et que CORS autorise cette adresse.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'Impossible d’enregistrer le client.');
  return normalizeClientRecord(body);
}

// A name folded for the "similar" search: no case, accents, spaces or punctuation, and a doubled letter counts once
// ("Ben Abdennour" and "BENABDENOUR" both give "benabdenour").
export const foldName = (value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
// Whether `pattern` is in `text` with at most `errors` letters wrong, missing or extra (approximate substring search).
function nearlyContains(pattern, text, errors) {
  const column = Array.from({ length: pattern.length + 1 }, (_, index) => index);
  for (const letter of text) {
    let diagonal = column[0];
    column[0] = 0;
    for (let index = 1; index <= pattern.length; index += 1) {
      const above = column[index];
      column[index] = Math.min(column[index] + 1, column[index - 1] + 1, diagonal + (pattern[index - 1] === letter ? 0 : 1));
      diagonal = above;
    }
    if (column[pattern.length] <= errors) return true;
  }
  return false;
}

// Live client search on a normalized record: digits look up the client code (from its start); words are looked up in
// the nom and prénom, from the closest to the most distant match.
// Rank: 0 = every word is a whole nom/prénom word (or the exact code), 1 = every word begins a word of the name,
// 2 = similar: every word is somewhere in the name, spaces, accents and doubled letters aside ("abdenour" finds
// BEN ABDENNOUR and BENABDENNOUR), 3 = the same with one letter wrong in a word of 5 letters or more, -1 = no match.
export function clientQueryRank(record, query) {
  const text = String(query || '').trim().toLocaleLowerCase();
  if (!text) return 0;
  const code = String(record.clientCode || '');
  if (/^\d+$/.test(text)) return code === text ? 0 : code.startsWith(text) ? 1 : -1;
  const fullName = `${record.firstName || ''} ${record.lastName || ''} ${record.nom_client || ''}`;
  const words = fullName.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const parts = text.split(/\s+/);
  if (parts.every((part) => words.some((word) => word.startsWith(part)))) return parts.every((part) => words.includes(part)) ? 0 : 1;
  const name = foldName(fullName);
  const folded = parts.map(foldName).filter(Boolean);
  if (!folded.length) return -1;
  if (folded.every((part) => name.includes(part)) || name.includes(folded.join(''))) return 2;
  return folded.every((part) => name.includes(part) || (part.length >= 5 && nearlyContains(part, name, 1))) ? 3 : -1;
}

export function matchesClientQuery(record, query) {
  return clientQueryRank(record, query) >= 0;
}

// The clients matching a search, whole-name matches first, then by name.
export function rankClients(records, query) {
  const name = (record) => `${record.lastName} ${record.firstName}`.trim().toLocaleLowerCase();
  return records
    .map((record) => ({ record, rank: clientQueryRank(record, query) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || name(a.record).localeCompare(name(b.record)))
    .map((item) => item.record);
}

// Nationality as stored in TClient.Nationnalite (often in capitals: 'ITALIENNE', 'TUNISIENNE'). It matches one of the
// listed choices whatever its case or accents; any other value is kept exactly as stored ('Autre' + its text).
export const NATIONALITIES = ['Tunisienne', 'Italienne', 'Française'];
const foldText = (value) => String(value ?? '').trim().normalize('NFD').replace(/\p{M}/gu, '').toUpperCase();
const storedNationality = (value) => {
  const text = String(value ?? '').trim();
  return /\p{L}/u.test(text) ? text : ''; // '.', '0'… mean "not filled in"
};
function nationalityFields(raw) {
  const stored = storedNationality(raw);
  if (!stored) return { nationality: '', nationalityOther: '' };
  const listed = NATIONALITIES.find((option) => foldText(option) === foldText(stored));
  return listed ? { nationality: listed, nationalityOther: '' } : { nationality: 'Autre', nationalityOther: stored };
}

// The nationality to save: the stored value unchanged when the user kept it, else what was chosen or typed.
function nationalityToSave(client) {
  const chosen = client.nationality === 'Autre' ? String(client.nationalityOther || '').trim() : (client.nationality || '');
  const stored = storedNationality(client.Nationnalite);
  if (stored && foldText(chosen) === foldText(stored)) return client.Nationnalite;
  if (!chosen && !stored) return client.Nationnalite ?? null; // left empty: '.', '0'… stay as they were
  return chosen || null;
}

// The nationality to display.
export const nationalityLabel = (client) => (client.nationality === 'Autre' ? String(client.nationalityOther || '').trim() : client.nationality) || '';

export function normalizeClientRecord(record) {
  const type = record.Type_Client;
  // A client without a saved list: show what the old columns hold ("." is the old software's "nothing").
  const stored = (...values) => values.map((value) => ({ value: /[0-9a-z]/i.test(value || '') ? String(value).trim() : '', label: '' }));
  const homePhones = record.telephones_domicile || stored(record.tel, record.tel1, record.tel2, record.tel3);
  const homeEmails = record.emails_domicile || stored(record.email1, record.email2, record.email3);
  const officePhones = record.telephones_bureau || stored(record.tel_b, record.tel_b2, record.tel_b3, record.tel_b4);
  const officeEmails = record.emails_bureau || stored(record.adresse_email, record.emailb2, record.emailb3);
  return {
    ...record,
    clientCode: record.code_client || record.clientCode || '',
    lastName: record.Nom || record.lastName || '',
    firstName: record.Prenom || record.firstName || '',
    ...('Nationnalite' in record ? nationalityFields(record.Nationnalite) : { nationality: record.nationality || '', nationalityOther: record.nationalityOther || '' }),
    homePhones,
    homeEmails,
    officePhones,
    officeEmails,
    country: record.Pays || record.country || '',
    birthDate: String(record.DateNaissance || record.birthDate || '').slice(0, 10),
    birthPlace: record.LieuNaissance || record.birthPlace || '',
    profession: record.profession || '',
    civilStatus: ({ C: 'Celibataire', M: 'Marie(e)', D: 'Divorce(e)', V: 'Veuf / Veuve' })[record.Sit_Fam] || record.civilStatus || '',
    title: record.Titre || record.title || '',
    identityNumber: record.NumeroCIN || record.identityNumber || '',
    identityDate: String(record.DateCIN || record.identityDate || '').slice(0, 10),
    identityPlace: record.LieuCIN || record.identityPlace || '',
    licenseNumber: record.NumeroPermis || record.licenseNumber || '',
    licenseDate: String(record.DatePermis || record.licenseDate || '').slice(0, 10),
    licensePlace: record.LieuPermis || record.licensePlace || '',
    relatedCode: record.code_locuteur || record.relatedCode || '',
    relatedName: record.nom_locuteur || record.relatedName || '',
    homeAddress: record.adresse || record.homeAddress || '',
    homeCity: record.ville || record.homeCity || '',
    homePostalCode: record.cp || record.homePostalCode || '',
    homePhone: record.tel || record.homePhone || '',
    homeFax: record.fax || record.homeFax || '',
    officeAddress: record.adresse_b || record.officeAddress || '',
    officeCity: record.ville_b || record.officeCity || '',
    officePostalCode: record.cp_b || record.officePostalCode || '',
    officePhone: record.tel_b || record.officePhone || '',
    officePhone2: record.tel_b2 || record.officePhone2 || '',
    officeFax: record.fax_b || record.officeFax || '',
    email: record.adresse_email || record.email || '',
    // every email of the file, for display only (the domicile ones — email1… — then the bureau ones), placeholders (".")
    // left out; nothing here is saved
    emailsShown: [...new Set([...homeEmails, ...officeEmails].map((item) => String(item?.value ?? '').trim())
      .filter((value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)))],
    correspondence: record.Correspondant === 'D' ? 'Domicile' : record.Correspondant === 'B' ? 'Bureau' : (record.correspondence || ''),
    clientType: type === 'S' ? 'Societe' : type === 'P' ? 'Particulier' : (record.clientType || type || ''),
    sendType: record.type_envoi || record.sendType || '',
    agence: record.agence_rattachement || record.agence || '',
    taxExempt: record.Exonerer === 'O' || record.Exonerer === true || record.taxExempt === true,
    notes: record.observ || record.notes || '',
    createdAt: String(record.date_creation || record.createdAt || '').slice(0, 10),
    agencyCode: record.code_agence || record.agencyCode || '',
    companyCode: record.code_com ?? record.companyCode ?? '',
    companyContact: record.contact || record.companyContact || '',
    companyPhone: record.tel_contact || record.companyPhone || '',
    companyMobile: record.mobile || record.companyMobile || '',
    referenceCode: record.code ?? record.referenceCode ?? '',
  };
}
