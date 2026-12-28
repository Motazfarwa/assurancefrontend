import { API_BASE_URL } from './apiBase';

async function request(path, accessToken, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error(`Impossible de joindre l'API (${API_BASE_URL}). Vérifiez que le serveur est démarré.`);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body?.detail;
    // a refused value (422): which one, e.g. « items › 3 › date_op : … », instead of a message saying nothing
    const first = Array.isArray(detail) ? detail[0] : null;
    const where = first?.loc ? first.loc.filter((part) => part !== 'body').join(' › ') : '';
    throw new Error(typeof detail === 'string' ? detail
      : first ? `Donnée refusée par le serveur${where ? ` (${where})` : ''} : ${first.msg}`
        : `La requête a échoué (erreur ${response.status}). Réessayez.`);
  }
  return body;
}

const query = (params) => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value != null)).toString();

export const listJournalCompanies = (token) => request('/api/journaux/compagnies', token);
// Journal d'encaissement: receipts of a company to declare on a date (and, with comptabilises, those declared that day).
export const getReceiptsJournal = (token, params) => request(`/api/journaux/encaissement?${query(params)}`, token);
// The ticks kept for the journal d'encaissement of a date: { choix: { num_quittance: ticked } } (absent: ticked).
export const getReceiptChoices = (token, date) => request(`/api/journaux/encaissement/choix?${query({ date })}`, token);
export const saveReceiptChoices = (token, date, items) => request('/api/journaux/encaissement/choix', token, { method: 'PUT', body: JSON.stringify({ date, items }) });
// Ticks of the journal d'encaissement of a journal day: ticked = comptabilisée on that date at once, unticked = taken back
// out. items: [{ num_quittance, coche }] -> { date, comptabilisees, retirees }.
export const tickReceipts = (token, date, items) => request('/api/journaux/encaissement/coche', token, { method: 'PUT', body: JSON.stringify({ date, items }) });
// The journals of the half months, one line each, from the one of the date back: { items, anterieur }.
export const getJournalPeriods = (token, params) => request(`/api/journaux/periodes?${query(params)}`, token);
// Validates the journal (encaissement / dépense) of a half month: { type, jour, compagnie, nature }.
export const validateJournal = (token, payload) => request('/api/journaux/valider-journal', token, { method: 'POST', body: JSON.stringify(payload) });
export const postReceipts = (token, payload) => request('/api/journaux/encaissement/comptabiliser', token, { method: 'POST', body: JSON.stringify(payload) });
// One encaissement validated on the day of the validation: { num_quittance, date_validation, montant, a_s, code_compagnie, valide_par }.
export const validateReceipt = (token, numQuittance) => request('/api/journaux/encaissement/valider', token, { method: 'POST', body: JSON.stringify({ num_quittance: numQuittance }) });
// Journal de dépense: claim (S) and rebate (R) payments of a company.
export const getExpensesJournal = (token, params) => request(`/api/journaux/depense?${query(params)}`, token);
// A tick comptabilises dépenses on the journal date, an untick takes them back out: items [{ num_dep, coche }].
export const tickExpenses = (token, date, items) => request('/api/journaux/depense/coche', token, { method: 'PUT', body: JSON.stringify({ date, items }) });
export const postExpenses = (token, payload) => request('/api/journaux/depense/comptabiliser', token, { method: 'POST', body: JSON.stringify(payload) });
// Etat des moins perçus (type moins) or trop perçus (type trop) of the client settlements between two dates.
export const getReceivedGaps = (token, params) => request(`/api/journaux/percus?${query(params)}`, token);
// Déclaration mensuelle d'impôt (administrator): { declaration (saved or null), declarant, feuilles: [{ compagnie, jour, montant }] }.
export const getTaxDeclaration = (token, mois) => request(`/api/declaration-impot?${query({ mois })}`, token);
export const saveTaxDeclaration = (token, body) => request('/api/declaration-impot', token, { method: 'PUT', body: JSON.stringify(body) });
// Bilan annuel (administrator): the year's figures from the app and the inputs saved for the year and the one before.
export const getBilan = (token, annee) => request(`/api/bilan?${query({ annee })}`, token);
export const saveBilan = (token, body) => request('/api/bilan', token, { method: 'PUT', body: JSON.stringify(body) });
// Déclaration employeur (module 415): the salaires and loyers of a year, typed and saved per year.
export const getDeclarationEmployeur = (token, annee) => request(`/api/declaration-employeur?${query({ annee })}`, token);
export const saveDeclarationEmployeur = (token, body) => request('/api/declaration-employeur', token, { method: 'PUT', body: JSON.stringify(body) });
// Acompte provisionnel (module 416): an acompte (1, 2, 3) of a year, its calcul and the certificats RS it declares.
export const getAcompteProvisionnel = (token, annee, numero) => request(`/api/acompte-provisionnel?${query({ annee, numero })}`, token);
export const saveAcompteProvisionnel = (token, body) => request('/api/acompte-provisionnel', token, { method: 'PUT', body: JSON.stringify(body) });
// Vérification des comptes compagnies (administrator): primes not remises − sinistres not on a feuille, per account, and the balances typed.
export const getAccountsVerification = (token, params) => request(`/api/verification-comptes?${query(params)}`, token);
export const saveAccountsVerification = (token, body) => request('/api/verification-comptes', token, { method: 'PUT', body: JSON.stringify(body) });
// Opérations journalières (production): the policies or quittances added, modified or deleted between two dates.
export const getDailyProduction = (token, params) => request(`/api/journaux/production?${query(params)}`, token);
// Opérations journalières (financières): technique (client payments, claims and rebates paid) or divers, between two dates.
export const getDailyFinancial = (token, params) => request(`/api/journaux/financier?${query(params)}`, token);
// The lines of an imported état financier saved in the database: { type: technique | divers, items, depense, entree,
// apply }. apply false: only says what would be saved (lignes with statut nouveau | existe | ignore).
export const importDailyFinancial = (token, body) => request('/api/journaux/financier/import', token, { method: 'POST', body: JSON.stringify(body) });
// Etat des comptes client: per client, primes, ristournes, sinistres, règlements and commissions (filters: dates, company,
// client, police, état tous | comptabilise | instance | ristourne).
// Etat du terme: the policies en cours whose terme falls in the month (1-12), of every company or one.
export const getTermStatement = (token, params) => request(`/api/journaux/terme?${query(params)}`, token);
export const getClientAccounts =(token, params) => request(`/api/journaux/comptes-clients?${query(params)}`, token);
// Etat de la recette technique: the client payments between two dates, one line per quittance paid.
export const getRecetteTechnique = (token, params) => request(`/api/journaux/recette?${query(params)}`, token);
// Retour: the quittances of a company, type and period, and their return to the company (retour true / false).
export const listReturns = (token, params) => request(`/api/journaux/retours?${query(params)}`, token);
export const setReturn = (token, payload) => request('/api/journaux/retours/quittance', token, { method: 'PUT', body: JSON.stringify(payload) });
// Feuille de caisse of a company over a period (no dates: every day): the JEQ of each journal day and the claims and rebates.
// "Lister" of the feuille de caisse: { items: [{ jour, debut, quinzaine, encaissements, montant_encaissements, depenses,
// montant_depenses, validation }] }, the feuilles of the company from the one of the date back.
export const getCashPeriods = (token, params) => request(`/api/journaux/feuille/periodes?${query(params)}`, token);
export const getCashSheet = (token, params) => request(`/api/journaux/feuille?${query(params)}`, token);
// The solde and montant à déclarer kept for the feuille of a company on a day (± 1 DT of the computed ones, with a remarque).
export const getCashAdjustment = (token, params) => request(`/api/journaux/feuille/ajustement?${query(params)}`, token);
export const saveCashAdjustment = (token, payload) => request('/api/journaux/feuille/ajustement', token, { method: 'PUT', body: JSON.stringify(payload) });
// Etat détaillé des comptes: the agency accounts, and one account's movements between two dates with its balances.
export const getBankAccounts = (token) => request('/api/journaux/comptes-banque/banques', token);
export const getBankStatement = (token, params) => request(`/api/journaux/comptes-banque?${query(params)}`, token);
// Etat des dépenses techniques: the technical payments of a company's policies in a month (mois: AAAA-MM).
export const getTechnicalExpenses = (token, params) => request(`/api/journaux/depenses-techniques?${query(params)}`, token);
// Validation of the feuille de caisse of a company on a day: { validation: null | { jour, quittances, encaissements,
// depenses, montant_depenses, utilisateur, date_saisie } }. Validating declares on that day the encaissements and the
// dépenses still to declare (quittances / depenses: the lines chosen in a journal; omitted: all of them).
export const getCashValidation = (token, params) => request(`/api/journaux/feuille/validation?${query(params)}`, token);
// The agency bank accounts of a company, offered when its feuille de caisse is validated: { items: [{ code_banque, nom_banque, num_compte }] }.
export const getCompanyAccounts = (token, compagnie) => request(`/api/journaux/feuille/banques?${query({ compagnie })}`, token);
export const validateCashSheet = (token, payload) => request('/api/journaux/feuille/valider', token, { method: 'POST', body: JSON.stringify(payload) });
// The administrator takes back the validation of a feuille de caisse ({ compagnie, jour }), to validate it again: { validation: null }.
export const unvalidateCashSheet = (token, payload) => request('/api/journaux/feuille/devalider', token, { method: 'POST', body: JSON.stringify(payload) });
