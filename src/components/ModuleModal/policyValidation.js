// Input checks of the police and quittance steps: { field: message }. The maximum lengths are those of dbo.TPolice and dbo.TQuittance.
const REQUIRED_MESSAGE = 'Ce champ est obligatoire.';
export const REQUIRED_POLICY_FIELDS = new Set([
  'heure_effet', 'date_saisie', 'date_emission', 'periode', 'prime_net', 'prime_total', 'montant_quittance', 'solde_quittance',
]);

const text = (value) => String(value ?? '').trim();
const isAmount = (value) => text(value) !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;

export const validEcheance = (echeance) => {
  const match = /^(\d{2})\/(\d{2})$/.exec(echeance || '');
  if (!match) return false;
  const [day, month] = [Number(match[1]), Number(match[2])];
  return month >= 1 && month <= 12 && day >= 1 && day <= new Date(2024, month, 0).getDate(); // leap year: 29/02 allowed
};

function checkAmounts(values, names, errors) {
  names.forEach((name) => {
    if (text(values[name]) && !isAmount(values[name])) errors[name] = 'Saisissez un nombre positif.';
  });
}

function checkRequired(values, names, errors) {
  names.forEach((name) => { if (!text(values[name])) errors[name] = REQUIRED_MESSAGE; });
}

// echeance is expected as "jj/mm". branchLength: the characters of a code branche at the chosen company (Nbr_Chiffre_Code).
// N° police: the year (4 digits), the code branche, then as many digits as wanted, 15 characters at most. The code branche
// is not typed: values.code_branche is the branch of the company found in the number (empty when none matches).
export function policeErrors(values, dcKeys = [], branchLength = 3) {
  const errors = {};
  // a renouvelable police has no expiration
  // a police flotte has no vehicle of its own (each police fictive has its immatriculation)
  checkRequired(values, ['code_compagnie', 'num_police', 'date_creation', 'effet', 'heure_effet', 'echeance', ...(values.renouvelable ? [] : ['expiration']), 'etat',
    'risque'], errors);
  // Non signée: the date de rappel (today or later), the day the employee is reminded of the police.
  if (values.signee === 'N') {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    if (!text(values.date_rappel)) errors.date_rappel = REQUIRED_MESSAGE;
    else if (values.date_rappel < today) errors.date_rappel = 'La date de rappel ne peut pas être passée.';
  }
  const number = text(values.num_police);
  const branch = text(values.code_branche);
  if (number.length > 15) errors.num_police = '15 caractères au maximum.';
  // a police flotte: its N° is free (the automatic one, prefix + year + counter, or any number typed by the user)
  else if (values.flotte_auto) { /* valid as given */ }
  else if (number && !/^\d{4}/.test(number)) errors.num_police = 'Le numéro commence par l’année (4 chiffres). Pour une police flotte, cochez « Police flotte » : le N° est alors libre.';
  else if (number && text(values.code_compagnie) && !branch) errors.num_police = `Après l’année, le code d’une branche de cette compagnie (${branchLength} caractères), puis des chiffres. Pour une police flotte, cochez « Police flotte » : le N° est alors libre.`;
  else if (number && branch && number.slice(4, 4 + branch.length) !== branch) errors.num_police = `Après l’année vient le code branche (${branch}).`;
  else if (number && branch && !/^\d+$/.test(number.slice(4 + branch.length))) errors.num_police = 'Après le code branche, saisissez au moins un chiffre.';
  if (text(values.echeance) && !validEcheance(values.echeance)) errors.echeance = 'Échéance invalide : un jour et un mois (jj/mm).';
  if (values.effet && values.expiration && values.expiration < values.effet) errors.expiration = 'L’expiration ne peut pas précéder la date d’effet.';
  if (text(values.etat) && !/^[A-Za-z]{2}$/.test(text(values.etat))) errors.etat = 'L’état contient 2 lettres (exemple : AN).';
  if (text(values.num_imat).length > 12) errors.num_imat = '12 caractères maximum.';
  if (text(values.risque).length > 50) errors.risque = '50 caractères maximum.';
  if (values.revalorisation && !values.date_revalorisation) errors.date_revalorisation = REQUIRED_MESSAGE;
  checkAmounts(values, ['g_vol', 'g_incendie', 'g_bdg', 'g_personnes', 'g_ind_cond'], errors);
  if (values.tous_risque || values.dommages_cumules) {
    checkAmounts(values, ['neuf', 'venale'], errors);
    checkAmounts(values, dcKeys.filter((key) => values[`dc_${key}`]).map((key) => `dc_${key}_montant`), errors);
    if (text(values.franchise) && !(isAmount(values.franchise) && Number(values.franchise) <= 100)) errors.franchise = 'Saisissez un pourcentage entre 0 et 100.';
  }
  return errors;
}

export function quittanceErrors(values) {
  const errors = {};
  // The Période is asked only when its box is ticked (with_periode false: not ticked; absent: always asked).
  const withPeriode = values.with_periode !== false;
  checkRequired(values, ['date_saisie', 'date_emission', ...(withPeriode ? ['periode'] : []), 'prime_net', 'prime_total', 'montant_quittance', 'solde_quittance'], errors);
  const periode = withPeriode ? text(values.periode) : '';
  if (periode && !/^(0[1-9]|1[0-2])\/\d{4}$/.test(periode)) errors.periode = 'Période invalide : mois/année (exemple : 11/2026).';
  checkAmounts(values, ['prime_net', 'commission', 'prime_total', 'frais_quit', 'taxe', 'timbre', 'cout_attestation', 'transport', 'montant_quittance', 'solde_quittance'], errors);
  if (text(values.num_attestation).length > 50) errors.num_attestation = '50 caractères maximum.';
  if (text(values.observation).length > 50) errors.observation = '50 caractères maximum.';
  if (values.carte_verte) {
    if (!values.cv_du) errors.cv_du = REQUIRED_MESSAGE;
    if (!values.cv_au) errors.cv_au = REQUIRED_MESSAGE;
    if (values.cv_du && values.cv_au && values.cv_du > values.cv_au) errors.cv_au = 'La date de fin doit suivre la date de début.';
  }
  return errors;
}
