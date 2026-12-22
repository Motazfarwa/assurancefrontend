import { PERMISSIONS as P } from '../auth/permissions';

export const MODULE_CATEGORIES = [
  { id: 'production', label: 'Production', icon: '01', description: 'Clients, contrats et quittances' },
  { id: 'accounting', label: 'Comptabilite', icon: '02', description: 'Operations et etats financiers' },
  { id: 'collections', label: 'Recouvrement', icon: '03', description: 'Suivi des impayes et relances' },
  { id: 'claims', label: 'Sinistres', icon: '04', description: 'Declarations et suivi des dossiers' },
  { id: 'settings', label: 'Parametrage', icon: '05', description: 'Compagnies et configuration' },
];

export const INSURANCE_MODULES = [
  { id: '100', category: 'production', title: 'Gestion des clients', description: 'Creer et mettre a jour les dossiers clients.', permission: P.USERS_MANAGE, form: 'client' },
  { id: '105', category: 'production', title: 'Clients a completer', description: 'Administrateur : les clients dont il manque des informations (coordonnees, polices, quittances, sinistres), avec le detail.', permission: P.USERS_MANAGE, adminOnly: true, form: 'clients-incomplets' },
  { id: '110', category: 'production', title: 'Gestion des polices', description: 'Consulter et administrer les contrats.', permission: P.POLICIES_VIEW_ALL, form: 'policy' },
  { id: '120', category: 'production', title: 'Gestion des quittances', description: 'Consulter les quittances de tous les clients par client, police, compagnie, echeance ou date de saisie, et les modifier.', permission: P.POLICIES_VIEW_ALL, form: 'quittances' },
  { id: '130', category: 'production', title: 'Operations journalieres (production)', description: 'Polices ou quittances ajoutees, modifiees ou supprimees entre deux dates (production).', permission: P.REPORTS_VIEW, form: 'operations-journalieres' },
  { id: '150', category: 'production', title: 'Journal du jour', description: 'Mes taches du jour, validees et envoyees a l administrateur sur WhatsApp. Administrateur : le suivi de chaque employe.', permission: P.REPORTS_VIEW, everyone: true, form: 'journal-jour' },

  { id: '530', category: 'production', title: 'Reception terme', description: 'Importer le bordereau terme (Excel) recu du siege de la compagnie.', permission: P.REPORTS_VIEW, form: 'bordereau-reception' },
  { id: '535', category: 'production', title: 'Reception comptant', description: 'Importer le bordereau comptant (Excel) recu du siege de la compagnie.', permission: P.REPORTS_VIEW, form: 'bordereau-comptant' },
  { id: '545', category: 'production', title: 'Retour', description: 'Retourner a la compagnie les quittances d’une periode (comptant ou terme) et consulter celles deja retournees.', permission: P.REPORTS_VIEW, form: 'retour-quittances' },
  { id: '548', category: 'production', title: 'Recodification de client', description: 'Passer une police et ses quittances non comptabilisees a un autre client ; corriger un N° police, quittance ou attestation.', permission: P.REPORTS_VIEW, form: 'reconciliation-police' },
  { id: '547', category: 'production', title: 'Etat du terme', description: 'Polices en cours dont le terme tombe dans le mois, par compagnie ou toutes ; les polices temporaires (date d’expiration) sont signalees.', permission: P.REPORTS_VIEW, form: 'etat-terme' },
  { id: '550', category: 'production', title: 'Fusion bordereau', description: 'Verifier puis fusionner le bordereau recu du siege.', permission: P.REPORTS_VIEW, form: 'bordereau-fusion' },
  { id: '730', category: 'settings', title: 'Gestion des compagnies', description: 'Fiche de chaque compagnie et de l’agence : code agent, adresse, CAS, numerotation des quittances.', permission: P.REPORTS_VIEW, form: 'companies' },
  { id: '735', category: 'settings', title: 'Table Branche', description: 'Les branches de chaque compagnie : code, nom, taux de commission, taxes, frais de quittance, timbre, attestation, transport.', permission: P.REPORTS_VIEW, form: 'branches' },
  { id: '760', category: 'settings', title: 'Controle des tables', description: 'Administrateur : analyser chaque table de la base (lignes en double, meme cle sur plusieurs lignes, copie incomplete, lignes sans cle), en lecture seule.', permission: P.USERS_MANAGE, adminOnly: true, form: 'controle-tables' },
  { id: '740', category: 'settings', title: 'Gestion des banques', description: 'Comptes bancaires de l’agence : technique par compagnie ou frais generaux, soldes en cours, import d’un RIB scanne.', permission: P.REPORTS_VIEW, form: 'banques' },
  { id: '555', category: 'production', title: 'Gestion des ristournes', description: 'Saisir, modifier ou supprimer les ristournes (restitutions de prime) d’une police.', permission: P.REPORTS_VIEW, form: 'ristournes' },
  { id: '400', category: 'accounting', title: 'Saisie frais generaux', description: 'Saisir les frais generaux de l’agence (salaires, loyers, telephone, STEG…) par type.', permission: P.REPORTS_VIEW, form: 'frais-generaux' },
  { id: '404', category: 'accounting', title: 'Saisie sorties diverses', description: 'Saisir une sortie diverse : type, mode de paiement, N° piece, compte, montant et observation.', permission: P.REPORTS_VIEW, form: 'sorties-diverses' },
  { id: '406', category: 'accounting', title: 'Saisie recettes diverses', description: 'Saisir une recette diverse (commissions des compagnies, entrees diverses) : type, mode, N° piece, compte, montant.', permission: P.REPORTS_VIEW, form: 'recettes-diverses' },
  { id: '408', category: 'accounting', title: 'Saisie reglement sinistre / ristourne', description: 'Payer un sinistre, une ristourne, un expert ou un recours (depense technique) depuis un compte de l’agence.', permission: P.REPORTS_VIEW, form: 'reglement-technique' },
  { id: '402', category: 'accounting', title: 'Etat détaillé des comptes dépenses', description: 'Mouvements d’un compte dépense (type de frais) entre deux dates : débit, crédit, solde de départ et solde.', permission: P.REPORTS_VIEW, form: 'comptes-depenses' },
  { id: '403', category: 'accounting', title: 'Suppression dépense / recette', description: 'Supprimer une dépense technique, un frais général, une sortie diverse ou une recette diverse non comptabilisée.', permission: P.REPORTS_VIEW, form: 'suppression-depense' },
  { id: '405', category: 'accounting', title: 'Déclaration mensuelle d’impôt', description: 'La déclaration du mois (R/S salaire, TFP, FOPROLOS, chiffre d’affaires des feuilles de caisse, TCL) et le total à payer, imprimable.', permission: P.REPORTS_VIEW, form: 'declaration-impot' },
  { id: '410', category: 'accounting', title: 'Bilan annuel', description: 'Compte d’exploitation, impôt sur le revenu, certificats RS des compagnies et tableau d’amortissements de l’exercice, imprimables.', permission: P.REPORTS_VIEW, form: 'bilan' },
  { id: '415', category: 'accounting', title: 'Déclaration employeur', description: 'Les salaires de chaque salarié et les loyers de chaque bailleur sur toute l’année, avec leurs retenues à la source (IRPP, CSS, RS loyers), imprimables.', permission: P.REPORTS_VIEW, form: 'declaration-employeur' },
  { id: '745', category: 'settings', title: 'Message mémoire de règlement', description: 'Le message (et l’objet de l’email) envoyé avec le mémoire de règlement par WhatsApp et par email, modifiable ici pour tous.', permission: P.REPORTS_VIEW, form: 'message-memoire' },
  { id: '401', category: 'accounting', title: 'État frais généraux / Recettes diverses / Sorties diverses / Sinistres et ristournes', description: 'Consulter et imprimer les frais généraux, recettes diverses, sorties diverses, sinistres et ristournes sur une periode.', permission: P.REPORTS_VIEW, form: 'frais-generaux-liste' },
  { id: '560', category: 'collections', title: 'Saisir les pieces de reglement', description: 'Saisir les cheques, traites et autres reglements en instance.', permission: P.REPORTS_VIEW, form: 'cheques' },
  { id: '565', category: 'collections', title: 'Recette Technique', description: 'Consulter les pieces en instance et les verser sur un compte de l’agence.', permission: P.REPORTS_VIEW, form: 'cheques-instance' },
  { id: '575', category: 'collections', title: 'Visualisation reglement client', description: 'Consulter les reglements d’un client et les quittances qu’ils ont payees.', permission: P.REPORTS_VIEW, form: 'reglement-client' },
  { id: '580', category: 'accounting', title: 'Journal d’encaissement', description: 'Choisir les quittances encaissees d’une compagnie, les comptabiliser et imprimer la feuille de caisse.', permission: P.REPORTS_VIEW, form: 'journal-encaissement' },
  { id: '585', category: 'accounting', title: 'Journal de depense', description: 'Comptabiliser les sinistres et ristournes payes d’une compagnie et imprimer la feuille de depense.', permission: P.REPORTS_VIEW, form: 'journal-depense' },
  { id: '587', category: 'accounting', title: 'Etat des depenses techniques', description: 'Sinistres, ristournes et reglements d’expert payes dans un mois pour une compagnie, avec la feuille de caisse de chacun.', permission: P.REPORTS_VIEW, form: 'depenses-techniques' },
  { id: '590', category: 'accounting', title: 'Feuille de caisse', description: 'Recettes et depenses comptabilisees d’une compagnie a une date : JEQ, sinistres, ristournes, commission.', permission: P.REPORTS_VIEW, form: 'feuille-caisse' },
  { id: '131', category: 'accounting', title: 'Operations journalieres (financieres)', description: 'Etat financier des operations d’une periode : technique (reglements clients, sinistres, ristournes) ou divers.', permission: P.REPORTS_VIEW, form: 'operations-financieres' },
  { id: '598', category: 'accounting', title: 'Etat detaille des comptes', description: 'Mouvements d’un compte bancaire de l’agence entre deux dates (global ou detaille) et confrontation avec le releve Excel de la banque.', permission: P.REPORTS_VIEW, form: 'etat-comptes-banque' },
  { id: '599', category: 'accounting', title: 'Vérification des comptes compagnies', description: 'Pour chaque compte compagnie, primes encaissées non remises − sinistres non passés sur FC, comparé au solde du relevé bancaire (trou de caisse).', permission: P.REPORTS_VIEW, form: 'verification-comptes' },
  { id: '597', category: 'production', title: 'Etat des comptes client', description: 'Par client : quittances et primes par compagnie ; pour l’administrateur, la synthese avec reglements et commissions.', permission: P.REPORTS_VIEW, form: 'comptes-clients' },
  { id: '595', category: 'collections', title: 'Etat des moins percus & trop percus', description: 'Restes de quittances abandonnes (moins percus) ou montants payes en trop par les clients sur une periode.', permission: P.REPORTS_VIEW, form: 'etat-percus' },

  { id: '340', category: 'collections', title: 'Etat des impayes', description: 'Quittances impayees avec ou sans piece en instance, global par client ou memoire de reglement.', permission: P.REPORTS_VIEW, form: 'etat-impaye' },
  { id: '350', category: 'collections', title: 'Etat des acomptes', description: 'Quittances partiellement reglees : montant regle et reste a payer par client.', permission: P.REPORTS_VIEW, form: 'acompte' },

  { id: '600', category: 'claims', title: 'Declarer un sinistre', description: 'Ouvrir un dossier de sinistre.', permission: P.CLAIMS_CREATE, adminOnly: true, form: 'sinistre-new' }, // employees declare from Gestion des sinistres (620)
  { id: '620', category: 'claims', title: 'Gestion des sinistres', description: 'Saisir, scanner (constat, declaration) et suivre les dossiers sinistres.', permission: P.CLAIMS_VIEW_ALL, form: 'sinistre' },
];
