// The header of a company's printed « QUITTANCE DE PRIME », as on its own form (the database's TCompagnie has only the
// short name, and "." for the address of most companies). Taken from the companies' printed quittances; a company not
// listed here prints its name and address from the database.
//   lines: the company's name, as printed (one entry per line; its name in the database when not given);
//   adresse: the lines of its address under it (as given by the agency, cut to fit the header); contact: a line after it;
//   agence: the agency's name printed in AGENCE; categorie: printed in CATEGORIE;
//   brand: the company's name written in colour when its logo (COMPANY_LOGOS) cannot be loaded.
export const COMPANY_PRINT = {
  GAT: {
    lines: ['GROUPE DES ASSURANCES DE', 'TUNISIE'],
    adresse: ['92-94 avenue Hédi Chaker,', '1002 Tunis (Belvédère)'],
    contact: 'Tél: 71 843 900 Fax:71 783 607',
    agence: 'JEMMALI WALID',
    categorie: '0',
    brand: { text: 'GAT', sub: 'ASSURANCES', color: [0.45, 0.13, 0.45], subColor: [0.85, 0.2, 0.25] },
  },
  MAGHREBIA: { adresse: ['64, rue de Palestine,', '1002 Tunis'] },
  ASTREE: { adresse: ['45, avenue Kheireddine Pacha,', '1002 Tunis (Montplaisir)'] },
  'BH ASSURANCES': { adresse: ['Lotissement AFH/BC5,', 'Centre Urbain Nord, 1003 Tunis'] },
  CARTE: { adresse: ['Immeuble CARTE - Lot BC4,', 'Centre Urbain Nord, 1082 Tunis'] },
  LLOYD: { adresse: ['Immeuble Lloyd Assurances,', 'Avenue de la Monnaie,', 'Les Berges du Lac 2, 1053 Tunis'] },
};

// The companies' logos (public/logos/compagnies/), printed on their quittances. By the company's name in the database
// (TCompagnie.nom_compagnie); a company without a logo prints its name.
export const COMPANY_LOGOS = {
  GAT: 'gat.jpg',
  LLOYD: 'lloyd.jpg',
  MAGHREBIA: 'maghrebia.jpg',
  CARTE: 'carte.jpg',
  ASTREE: 'astree.jpg',
  'BH ASSURANCES': 'bh.jpg',
};

export const companyLogo = (name) => COMPANY_LOGOS[String(name || '').trim().toUpperCase()] || null;
export const companyPrint = (name) => COMPANY_PRINT[String(name || '').trim().toUpperCase()] || null;
