// The header of a company's printed « QUITTANCE DE PRIME », as on its own form (the database's TCompagnie has only the
// short name, and "." for the address of most companies). Taken from the companies' printed quittances; a company not
// listed here prints its name and address from the database.
//   lines: the company's name, as printed (one entry per line); adresse, contact: the lines under it;
//   agence: the agency's name printed in AGENCE; categorie: printed in CATEGORIE;
//   logo: an image in public/logos/compagnies/ (when the file is missing, the brand is written in text).
export const COMPANY_PRINT = {
  GAT: {
    lines: ['GROUPE DES ASSURANCES DE', 'TUNISIE'],
    adresse: '92-94 Avenue Hédi Cheker-TUNIS',
    contact: 'Tél: 71 843 900 Fax:71 783 607',
    agence: 'JEMMALI WALID',
    categorie: '0',
    logo: 'gat.png',
    brand: { text: 'GAT', sub: 'ASSURANCES', color: [0.45, 0.13, 0.45], subColor: [0.85, 0.2, 0.25] },
  },
};

export const companyPrint = (name) => COMPANY_PRINT[String(name || '').trim().toUpperCase()] || null;
