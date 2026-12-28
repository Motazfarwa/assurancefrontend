// The rows of a mémoire de règlement: a quittance with a « Montant à payer » (Gestion des quittances) is asked for that
// amount instead of its solde (never more). Only the mémoire: the état des impayés keeps the soldes. As for_memoire of
// the server (app/quittance_a_payer.py).
const amount = (value) => Number(value || 0);

export const forMemoire = (rows) => rows.map((row) => (row.montant_a_payer != null && amount(row.montant_a_payer) > 0
  ? { ...row, solde: Math.round(Math.min(amount(row.montant_a_payer), amount(row.solde)) * 1000) / 1000 } : row));
