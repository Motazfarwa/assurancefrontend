import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { hasPermission, ROLES } from '../../auth/permissions';
import { INSURANCE_MODULES, MODULE_CATEGORIES } from '../../data/insuranceModules';
import { navigate, takeReturnModule } from '../../navigation';
import ModuleModal from '../ModuleModal/ModuleModal';
import ExpertManagementModal from '../ExpertManagementModal/ExpertManagementModal';
import CompanyManagementModal from '../CompanyManagementModal/CompanyManagementModal';
import BanqueModal from '../BanqueModal/BanqueModal';
import AccessUsersModal from '../AccessUsersModal/AccessUsersModal';
import HistoriqueModal from '../HistoriqueModal/HistoriqueModal';
import { getMyModules } from '../../services/accessApi';
import BranchManagementModal from '../BranchManagementModal/BranchManagementModal';
import DocumentEntryModal from '../DocumentEntryModal/DocumentEntryModal';
import AgencyUnpaidModal from '../AgencyUnpaidModal/AgencyUnpaidModal';
import AcompteModal from '../AcompteModal/AcompteModal';
import EtatImpayeModal from '../EtatImpayeModal/EtatImpayeModal';
import BordereauReceptionModal from '../BordereauModal/BordereauReceptionModal';
import BordereauFusionModal from '../BordereauModal/BordereauFusionModal';
import ChequeModal from '../ChequeModal/ChequeModal';
import ChequeInstanceModal from '../ChequeInstanceModal/ChequeInstanceModal';
import JournalModal from '../JournalModal/JournalModal';
import FeuilleCaisseModal from '../JournalModal/FeuilleCaisse';
import EtatPercusModal from '../JournalModal/EtatPercus';
import EtatComptesClientsModal from '../JournalModal/EtatComptesClients';
import EtatDepensesTechniquesModal from '../JournalModal/EtatDepensesTechniques';
import ClientsIncompletsModal from '../ClientsIncompletsModal/ClientsIncompletsModal';
import ControleTablesModal from '../ControleTablesModal/ControleTablesModal';
import JournalJourModal from '../JournalJourModal/JournalJourModal';
import RetourQuittancesModal from '../JournalModal/RetourQuittances';
import EtatTermeModal from '../JournalModal/EtatTerme';
import EtatComptesBanqueModal from '../JournalModal/EtatComptesBanque';
import ReconciliationPoliceModal from '../JournalModal/ReconciliationPolice';
import QuittancesModal from '../QuittancesModal/QuittancesModal';
import OperationsJournalieresModal from '../JournalModal/OperationsJournalieres';
import RistourneModal from '../RistourneModal/RistourneModal';
import FraisGenerauxModal, { AfficherFraisModal } from '../FraisGenerauxModal/FraisGenerauxModal';
import EtatComptesDepensesModal from '../FraisGenerauxModal/EtatComptesDepenses';
import SuppressionDepenseModal from '../FraisGenerauxModal/SuppressionDepense';
import ReglementTechniqueModal from '../FraisGenerauxModal/ReglementTechnique';
import DeclarationImpotModal from '../DeclarationImpotModal/DeclarationImpotModal';
import BilanModal from '../BilanModal/BilanModal';
import DeclarationEmployeurModal from '../DeclarationEmployeurModal/DeclarationEmployeurModal';
import AcompteProvisionnelModal from '../AcompteProvisionnelModal/AcompteProvisionnelModal';
import VerificationComptesModal from '../VerificationComptesModal/VerificationComptesModal';
import MessageTypeModal from '../MessageTypeModal/MessageTypeModal';
import RecetteModal from '../RecetteModal/RecetteModal';
import ReglementClientModal from '../ReglementClientModal/ReglementClientModal';
import SinistreModal from '../SinistreModal/SinistreModal';
import NotificationBell from '../NotificationBell/NotificationBell';
import ZoomControl from '../ZoomControl/ZoomControl';
import SyncStatus from '../SyncStatus/SyncStatus';
import './ModulesWorkspace.css';

export default function ModulesWorkspace() {
  const { user, logout, accessToken } = useAuth();
  const [allowedModules, setAllowedModules] = useState(null); // set by the admin in Access users; null: every module
  const [showAccessModal, setShowAccessModal] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false); // phone: the actions menu (☰)
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (event) => { if (!menuRef.current?.contains(event.target)) setMenuOpen(false); };
    const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);
  const [activeCategory, setActiveCategory] = useState('production');
  const [search, setSearch] = useState('');
  const [selectedModule, setSelectedModule] = useState(null);
  const [showExpertModal, setShowExpertModal] = useState(false);
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [banqueModule, setBanqueModule] = useState(null);
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [showDocumentModal, setShowDocumentModal] = useState(false);
  const [showUnpaidModal, setShowUnpaidModal] = useState(false);
  const [acompteModule, setAcompteModule] = useState(null);
  const [etatImpayeModule, setEtatImpayeModule] = useState(null);
  const [bordereauModal, setBordereauModal] = useState(null);
  const [showChequeModal, setShowChequeModal] = useState(false);
  const [chequeInstanceModule, setChequeInstanceModule] = useState(null);
  const [journalModule, setJournalModule] = useState(null);
  const [feuilleCaisseModule, setFeuilleCaisseModule] = useState(null);
  const [percusModule, setPercusModule] = useState(null);
  const [declarationModule, setDeclarationModule] = useState(null);
  const [bilanModule, setBilanModule] = useState(null);
  const [employeurModule, setEmployeurModule] = useState(null);
  const [acompteProvModule, setAcompteProvModule] = useState(null);
  const [verificationModule, setVerificationModule] = useState(null);
  const [operationsModule, setOperationsModule] = useState(null);
  const [comptesModule, setComptesModule] = useState(null);
  const [retourModule, setRetourModule] = useState(null);
  const [termeModule, setTermeModule] = useState(null);
  const [bankModule, setBankModule] = useState(null);
  const [depensesTechModule, setDepensesTechModule] = useState(null);
  const [incompleteModule, setIncompleteModule] = useState(null);
  const [controleModule, setControleModule] = useState(null);
  const [incompleteInitial, setIncompleteInitial] = useState(undefined); // its filters, coming back from a fiche
  const [journalJourModule, setJournalJourModule] = useState(null);
  const [reconciliationModule, setReconciliationModule] = useState(null);
  const [quittancesModule, setQuittancesModule] = useState(null);
  const [ristourneModule, setRistourneModule] = useState(null);
  const [fraisModule, setFraisModule] = useState(null);
  const [reglementTechniqueModule, setReglementTechniqueModule] = useState(null);
  const [fraisListModule, setFraisListModule] = useState(null);
  const [comptesDepensesModule, setComptesDepensesModule] = useState(null);
  const [suppressionDepenseModule, setSuppressionDepenseModule] = useState(null);
  const [messageModule, setMessageModule] = useState(null);
  const [showRecetteModal, setShowRecetteModal] = useState(false);
  const [reglementClientModule, setReglementClientModule] = useState(null);
  const [sinistreModule, setSinistreModule] = useState(null);
  const [activeModuleId, setActiveModuleId] = useState(null);
  useEffect(() => {
    if (user.isAdmin || !accessToken) return;
    getMyModules(accessToken).then(setAllowedModules).catch(() => setAllowedModules(null));
  }, [accessToken, user.isAdmin]);
  const visibleModules = useMemo(
    // "everyone": a module of every user (the daily journal), whatever their role and the modules allowed to them.
    () => INSURANCE_MODULES.filter((module) => (!module.adminOnly || user.isAdmin) && (module.everyone || ((!user.role || hasPermission(user, module.permission))
      && (user.isAdmin || !allowedModules || allowedModules.includes(module.id))))),
    [user, allowedModules],
  );
  // A category without any module yet (e.g. Comptabilite) stays listed; otherwise it needs a module the user may open.
  const categories = MODULE_CATEGORIES.filter((category) => visibleModules.some((module) => module.category === category.id)
    || !INSURANCE_MODULES.some((module) => module.category === category.id));
  const filteredModules = visibleModules.filter((module) => {
    const matchesCategory = activeCategory === 'all' || module.category === activeCategory;
    const query = search.trim().toLocaleLowerCase();
    const matchesSearch = !query || `${module.id} ${module.title} ${module.description}`.toLocaleLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });
  const selectedCategory = MODULE_CATEGORIES.find((category) => category.id === selectedModule?.category);
  const currentCategory = MODULE_CATEGORIES.find((category) => category.id === activeCategory);

  // Back from a page a module window was left for (a client's fiche): that window opens again as it was.
  useEffect(() => {
    const back = takeReturnModule();
    const module = back && INSURANCE_MODULES.find((item) => item.id === back.moduleId);
    if (!module) return;
    if (module.form === 'clients-incomplets') setIncompleteInitial(back.state || {});
    openModule(module);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the modules are shown again
  }, []);

  function openModule(module) {
    if (module.id === '100' && module.form === 'client') {
      navigate('/clients');
      return;
    }
    if (module.form === 'expert') {
      setActiveModuleId(module.id);
      setShowExpertModal(true);
      return;
    }
    if (module.form === 'companies' || module.form === 'branches') {
      setActiveModuleId(module.id);
      setShowCompanyModal(module.form === 'companies');
      setShowBranchModal(module.form === 'branches');
      return;
    }
    if (module.form === 'banques') {
      setActiveModuleId(module.id);
      setBanqueModule(module);
      return;
    }
    if (module.form === 'documents') {
      setActiveModuleId(module.id);
      setShowDocumentModal(true);
      return;
    }
    if (['bordereau-reception', 'bordereau-comptant', 'bordereau-fusion'].includes(module.form)) {
      setActiveModuleId(module.id);
      setBordereauModal(module.form);
      return;
    }
    if (module.form === 'cheques') {
      setActiveModuleId(module.id);
      setShowChequeModal(true);
      return;
    }
    if (module.form === 'declaration-impot') {
      setActiveModuleId(module.id);
      setDeclarationModule(module);
      return;
    }
    if (module.form === 'acompte-provisionnel') {
      setActiveModuleId(module.id);
      setAcompteProvModule(module);
      return;
    }
    if (module.form === 'declaration-employeur') {
      setActiveModuleId(module.id);
      setEmployeurModule(module);
      return;
    }
    if (module.form === 'bilan') {
      setActiveModuleId(module.id);
      setBilanModule(module);
      return;
    }
    if (module.form === 'verification-comptes') {
      setActiveModuleId(module.id);
      setVerificationModule(module);
      return;
    }
    if (module.form === 'frais-generaux' || module.form === 'sorties-diverses' || module.form === 'recettes-diverses') {
      setActiveModuleId(module.id);
      setFraisModule(module);
      return;
    }
    if (module.form === 'reglement-technique') {
      setActiveModuleId(module.id);
      setReglementTechniqueModule(module);
      return;
    }
    if (module.form === 'comptes-depenses') {
      setActiveModuleId(module.id);
      setComptesDepensesModule(module);
      return;
    }
    if (module.form === 'suppression-depense') {
      setActiveModuleId(module.id);
      setSuppressionDepenseModule(module);
      return;
    }
    if (module.form === 'message-memoire') {
      setActiveModuleId(module.id);
      setMessageModule(module);
      return;
    }
    if (module.form === 'frais-generaux-liste' || module.form === 'recettes-sorties-liste') {
      setActiveModuleId(module.id);
      setFraisListModule(module);
      return;
    }
    if (module.form === 'ristournes') {
      setActiveModuleId(module.id);
      setRistourneModule(module);
      return;
    }
    if (module.form === 'operations-journalieres' || module.form === 'operations-financieres') {
      setActiveModuleId(module.id);
      setOperationsModule(module);
      return;
    }
    if (module.form === 'comptes-clients') {
      setActiveModuleId(module.id);
      setComptesModule(module);
      return;
    }
    if (module.form === 'quittances') {
      setActiveModuleId(module.id);
      setQuittancesModule(module);
      return;
    }
    if (module.form === 'retour-quittances') {
      setActiveModuleId(module.id);
      setRetourModule(module);
      return;
    }
    if (module.form === 'etat-comptes-banque') {
      setBankModule(module);
      return;
    }
    if (module.form === 'journal-jour') {
      setActiveModuleId(module.id);
      setJournalJourModule(module);
      return;
    }
    if (module.form === 'controle-tables') {
      if (!user.isAdmin) return;
      setActiveModuleId(module.id);
      setControleModule(module);
      return;
    }
    if (module.form === 'clients-incomplets') {
      if (!user.isAdmin) return;
      setActiveModuleId(module.id);
      setIncompleteModule(module);
      return;
    }
    if (module.form === 'depenses-techniques') {
      setActiveModuleId(module.id);
      setDepensesTechModule(module);
      return;
    }
    if (module.form === 'etat-terme') {
      setActiveModuleId(module.id);
      setTermeModule(module);
      return;
    }
    if (module.form === 'reconciliation-police') {
      setActiveModuleId(module.id);
      setReconciliationModule(module);
      return;
    }
    if (module.form === 'etat-percus') {
      setActiveModuleId(module.id);
      setPercusModule(module);
      return;
    }
    if (module.form === 'feuille-caisse') {
      setActiveModuleId(module.id);
      setFeuilleCaisseModule(module);
      return;
    }
    if (module.form === 'journal-encaissement' || module.form === 'journal-depense') {
      setActiveModuleId(module.id);
      setJournalModule(module);
      return;
    }
    if (module.form === 'cheques-instance') {
      setActiveModuleId(module.id);
      setChequeInstanceModule(module);
      return;
    }
    if (module.form === 'sinistre' || module.form === 'sinistre-new') {
      setActiveModuleId(module.id);
      setSinistreModule(module);
      return;
    }
    if (module.form === 'recette') {
      setActiveModuleId(module.id);
      setShowRecetteModal(true);
      return;
    }
    if (module.form === 'reglement-client') {
      setActiveModuleId(module.id);
      setReglementClientModule(module);
      return;
    }
    if (module.form === 'unpaid-agency') {
      setActiveModuleId(module.id);
      setShowUnpaidModal(true);
      return;
    }
    if (module.form === 'acompte') {
      setActiveModuleId(module.id);
      setAcompteModule(module);
      return;
    }
    if (module.form === 'etat-impaye') {
      setActiveModuleId(module.id);
      setEtatImpayeModule(module);
      return;
    }
    setActiveModuleId(module.id);
    setSelectedModule(module);
  }

  // Gestion des polices / quittances / sinistres open each other: the current one closes, the chosen one opens.
  const visibleIds = visibleModules.map((module) => module.id);
  function goToModule(id) {
    const module = visibleModules.find((item) => item.id === id);
    if (!module) return;
    setSelectedModule(null);
    setQuittancesModule(null);
    setSinistreModule(null);
    openModule(module);
  }

  return (
    <main className="workspace-shell">
      <section className="workspace-window" aria-label="Gestion Assurance">
        <header className="workspace-topbar">
          <a className="workspace-brand" href="/workspace"><span className="workspace-brand-mark">A</span><span><strong>Gestion Assurances</strong><small>ESPACE PROFESSIONNEL</small></span></a>
          <div className="workspace-company"><div><strong>Assurance Jemmali</strong></div><SyncStatus /></div>
          <div className="workspace-user" ref={menuRef}>
            <ZoomControl />
            <NotificationBell onOpenHistory={() => setShowHistory(true)} />
            <span className="workspace-avatar">{user.name.slice(0, 1).toUpperCase()}</span>
            <span className="workspace-user-copy"><strong>{user.name}</strong><small>{user.role ? (user.role === ROLES.ADMIN ? 'Administrateur' : 'Membre') : user.lieu ? `Agence ${user.lieu}` : 'Compte authentifie'}</small></span>
            {/* On a phone the actions are in a menu (☰); on a larger screen they are buttons in the bar */}
            <button type="button" className="workspace-menu-toggle" aria-expanded={menuOpen} aria-controls="workspace-actions" aria-label="Menu" onClick={() => setMenuOpen((open) => !open)}>
              <svg viewBox="0 0 24 24" aria-hidden="true">{menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}</svg>
            </button>
            <div id="workspace-actions" className={`workspace-actions${menuOpen ? ' is-open' : ''}`} onClick={(event) => { if (event.target.closest('button')) setMenuOpen(false); }}>
              <span className="workspace-actions-user"><strong>{user.name}</strong><small>{user.isAdmin ? 'Administrateur' : user.lieu ? `Agence ${user.lieu}` : 'Compte authentifie'}</small></span>
              {user.isAdmin && <><button type="button" className="workspace-logout" onClick={() => navigate('/admin/users')}>Utilisateurs</button><button type="button" className="workspace-logout" onClick={() => setShowAccessModal(true)}>Access users</button><button type="button" className="workspace-logout" onClick={() => setShowHistory(true)}>Historique</button></>}
              <button type="button" className="workspace-logout" onClick={logout}>Quitter <span aria-hidden="true">↗</span></button>
            </div>
          </div>
        </header>

        <fieldset className="nature-selector">
          <legend>Nature du programme</legend>
          <div className="nature-options">
            {categories.map((category) => {
              const count = visibleModules.filter((module) => module.category === category.id).length;
              return <label className={`nature-option ${activeCategory === category.id ? 'is-active' : ''}`} key={category.id}>
                <input type="radio" name="program-nature" value={category.id} checked={activeCategory === category.id} onChange={() => { setActiveCategory(category.id); setSearch(''); }} />
                <span className="nature-option-icon">{category.icon}</span><span>{category.label}</span><b>{count}</b>
              </label>;
            })}
            <label className={`nature-option nature-all ${activeCategory === 'all' ? 'is-active' : ''}`}>
              <input type="radio" name="program-nature" value="all" checked={activeCategory === 'all'} onChange={() => { setActiveCategory('all'); setSearch(''); }} />
              <span className="nature-option-icon">ALL</span><span>Tous</span><b>{visibleModules.length}</b>
            </label>
          </div>
        </fieldset>

        <div className="workspace-workbench">
          <aside className="workspace-intro">
            <div className="workspace-intro-copy"><span>VOTRE ESPACE DE GESTION</span><h1>Bonjour,<br /><em>{user.name}</em></h1><p>Selectionnez un programme pour acceder rapidement aux fonctionnalites de votre agence.</p></div>
            <svg className="workspace-illustration" viewBox="0 0 520 440" role="img" aria-label="Illustration moderne d'un espace professionnel">
              <defs><linearGradient id="building-glass" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stopColor="#e9faf8"/><stop offset="1" stopColor="#a6d9d2"/></linearGradient><linearGradient id="floor-glow" x1="0" x2="1"><stop offset="0" stopColor="#64bdad" stopOpacity="0"/><stop offset=".52" stopColor="#64bdad" stopOpacity=".36"/><stop offset="1" stopColor="#64bdad" stopOpacity="0"/></linearGradient></defs>
              <path d="M69 380 157 60l76-28v348M233 31l118 47v302M351 78l106 40v262" fill="url(#building-glass)" stroke="#74b9b0" strokeWidth="2"/>
              <path d="M87 315h360M103 255h342M121 195h323M138 135h303M160 77v291M204 58v314M278 50v320M320 66v300M388 91v279M424 105v266" fill="none" stroke="#fff" strokeWidth="5" opacity=".9"/>
              <path d="M36 370h440M20 392h478M92 414h352" fill="none" stroke="url(#floor-glow)" strokeWidth="8" strokeLinecap="round"/>
              <circle cx="420" cy="73" r="22" fill="#fff" opacity=".65"/><circle cx="420" cy="73" r="8" fill="#52ad9d"/>
              <g fill="#24475a"><path d="M184 230c0-8 5-14 12-14s12 6 12 14-5 13-12 13-12-5-12-13m-9 133 5-84c1-12 7-19 16-19s15 7 16 19l7 84h-16l-4-57-4 57z"/><path d="M303 256c0-7 4-12 10-12s10 5 10 12-4 11-10 11-10-4-10-11m-7 105 4-67c1-9 5-15 13-15s12 6 13 15l6 67h-13l-4-42-4 42z" opacity=".7"/></g>
              <g fill="#54ad9c"><circle cx="82" cy="341" r="13"/><circle cx="448" cy="330" r="17"/><circle cx="130" cy="360" r="8"/></g>
            </svg>
            <div className="workspace-intro-footer"><span className="workspace-secure-dot" /> Acces securise selon votre profil <span className="workspace-role-tag">{user.role ? user.role.toUpperCase() : 'CONNECTE'}</span></div>
          </aside>

          <section className="module-browser" aria-label="Liste des programmes">
            <div className="module-browser-heading"><div><span className="dashboard-kicker">{activeCategory === 'all' ? 'CATALOGUE DES PROGRAMMES' : 'PROGRAMMES DISPONIBLES'}</span><h2>{activeCategory === 'all' ? 'Tous les modules' : currentCategory?.label}</h2><p>{activeCategory === 'all' ? 'Choisissez un module dans la liste.' : currentCategory?.description}</p></div><div className="workspace-count"><strong>{filteredModules.length}</strong><span>programmes</span></div></div>
            <label className="workspace-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4 4"/></svg><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher par numero ou nom..." aria-label="Rechercher un programme" />{search && <button type="button" onClick={() => setSearch('')} aria-label="Effacer la recherche">×</button>}</label>
            <div className="module-table-head"><span>N° PGM.</span><span>Nom du programme</span><span aria-hidden="true" /></div>
            <div className="module-list" role="region" aria-label="Programmes disponibles">
              {/* "Tous" without a search: the modules under the title of their nature, in number order */}
              {(activeCategory === 'all' && !search.trim()
                ? MODULE_CATEGORIES.map((category) => ({ category, modules: filteredModules.filter((module) => module.category === category.id).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true })) })).filter((group) => group.modules.length)
                : [{ category: null, modules: filteredModules }]
              ).map(({ category, modules }) => <div className={`module-group${category ? '' : ' is-flat'}`} key={category?.id || 'list'} style={{ '--n': modules.length }}>
                {category && <h3 className="module-group-title"><span>{category.icon}</span>{category.label}<b>{modules.length}</b></h3>}
                {modules.map((module) => <button type="button" className={`module-row ${activeModuleId === module.id ? 'is-selected' : ''}`} key={`${module.category}-${module.id}`} onClick={() => openModule(module)} title={`${module.id} · ${module.title}\n${module.description}`}><span className="module-row-code">{module.id}</span><span className="module-row-info"><strong>{module.title}</strong><small>{module.description}</small></span><span className="module-row-action" aria-hidden="true">↗</span></button>)}
              </div>)}
              {!filteredModules.length && <div className="module-list-empty"><span>⌕</span><strong>Aucun programme trouve</strong><small>Modifiez votre recherche ou choisissez une autre nature.</small></div>}
            </div>
            <div className="module-browser-footer"><span /><span>{filteredModules.length} resultats</span></div>
          </section>
        </div>
        <footer className="workspace-footer"><span>© 2026 Assurance Jemmali</span><span>Interface de gestion · Les acces dependent de votre profil</span></footer>
      </section>
      {selectedModule && selectedCategory && <ModuleModal key={selectedModule.id} module={selectedModule} category={selectedCategory} onClose={() => setSelectedModule(null)} onNavigate={goToModule} available={visibleIds} />}
      {showExpertModal && <ExpertManagementModal onClose={() => setShowExpertModal(false)} />}
      {showCompanyModal && <CompanyManagementModal moduleId={activeModuleId} onClose={() => setShowCompanyModal(false)} />}
      {showHistory && <HistoriqueModal onClose={() => setShowHistory(false)} />}
      {showAccessModal && <AccessUsersModal onClose={() => setShowAccessModal(false)} />}
      {banqueModule && <BanqueModal moduleId={banqueModule.id} onClose={() => setBanqueModule(null)} />}
      {showBranchModal && <BranchManagementModal moduleId={activeModuleId} onClose={() => setShowBranchModal(false)} />}
      {showDocumentModal && <DocumentEntryModal onClose={() => setShowDocumentModal(false)} />}
      {showUnpaidModal && <AgencyUnpaidModal onClose={() => setShowUnpaidModal(false)} />}
      {acompteModule && <AcompteModal moduleId={acompteModule.id} onClose={() => setAcompteModule(null)} />}
      {etatImpayeModule && <EtatImpayeModal moduleId={etatImpayeModule.id} onClose={() => setEtatImpayeModule(null)} />}
      {bordereauModal === 'bordereau-reception' && <BordereauReceptionModal tc="T" onClose={() => setBordereauModal(null)} />}
      {bordereauModal === 'bordereau-comptant' && <BordereauReceptionModal tc="C" onClose={() => setBordereauModal(null)} />}
      {bordereauModal === 'bordereau-fusion' && <BordereauFusionModal onClose={() => setBordereauModal(null)} />}
      {showChequeModal && <ChequeModal onClose={() => setShowChequeModal(false)} />}
      {feuilleCaisseModule && <FeuilleCaisseModal moduleId={feuilleCaisseModule.id} onClose={() => setFeuilleCaisseModule(null)} />}
      {percusModule && <EtatPercusModal moduleId={percusModule.id} onClose={() => setPercusModule(null)} />}
      {comptesModule && <EtatComptesClientsModal moduleId={comptesModule.id} onClose={() => setComptesModule(null)} />}
      {quittancesModule && <QuittancesModal moduleId={quittancesModule.id} onClose={() => setQuittancesModule(null)} onNavigate={goToModule} available={visibleIds} />}
      {retourModule && <RetourQuittancesModal moduleId={retourModule.id} onClose={() => setRetourModule(null)} />}
      {termeModule && <EtatTermeModal moduleId={termeModule.id} onClose={() => setTermeModule(null)} />}
      {bankModule && <EtatComptesBanqueModal moduleId={bankModule.id} onClose={() => setBankModule(null)} />}
      {journalJourModule && <JournalJourModal moduleId={journalJourModule.id} onClose={() => { setJournalJourModule(null); setActiveModuleId(null); }} />}
      {controleModule && user.isAdmin && <ControleTablesModal moduleId={controleModule.id} onClose={() => { setControleModule(null); setActiveModuleId(null); }} />}
      {incompleteModule && user.isAdmin && <ClientsIncompletsModal moduleId={incompleteModule.id} initial={incompleteInitial} onClose={() => { setIncompleteModule(null); setIncompleteInitial(undefined); setActiveModuleId(null); }} />}
      {depensesTechModule && <EtatDepensesTechniquesModal moduleId={depensesTechModule.id} onClose={() => { setDepensesTechModule(null); setActiveModuleId(null); }} />}
      {reconciliationModule && <ReconciliationPoliceModal moduleId={reconciliationModule.id} onClose={() => setReconciliationModule(null)} />}
      {operationsModule && <OperationsJournalieresModal key={operationsModule.id} moduleId={operationsModule.id} familyKey={operationsModule.form === 'operations-financieres' ? 'financier' : 'production'} onClose={() => setOperationsModule(null)} />}
      {ristourneModule && <RistourneModal moduleId={ristourneModule.id} onClose={() => setRistourneModule(null)} />}
      {fraisModule && <FraisGenerauxModal key={fraisModule.id} moduleId={fraisModule.id} nature={{ 'sorties-diverses': 'S', 'recettes-diverses': 'E' }[fraisModule.form] || 'D'} onClose={() => setFraisModule(null)} />}
      {reglementTechniqueModule && <ReglementTechniqueModal moduleId={reglementTechniqueModule.id} onClose={() => setReglementTechniqueModule(null)} />}
      {declarationModule && <DeclarationImpotModal moduleId={declarationModule.id} onClose={() => { setDeclarationModule(null); setActiveModuleId(null); }} />}
      {acompteProvModule && <AcompteProvisionnelModal moduleId={acompteProvModule.id} onClose={() => { setAcompteProvModule(null); setActiveModuleId(null); }} />}
      {employeurModule && <DeclarationEmployeurModal moduleId={employeurModule.id} onClose={() => { setEmployeurModule(null); setActiveModuleId(null); }} />}
      {bilanModule && <BilanModal moduleId={bilanModule.id} onClose={() => { setBilanModule(null); setActiveModuleId(null); }} />}
      {verificationModule && <VerificationComptesModal moduleId={verificationModule.id} onClose={() => { setVerificationModule(null); setActiveModuleId(null); }} />}
      {suppressionDepenseModule && <SuppressionDepenseModal moduleId={suppressionDepenseModule.id} onClose={() => setSuppressionDepenseModule(null)} />}
      {comptesDepensesModule && <EtatComptesDepensesModal moduleId={comptesDepensesModule.id} onClose={() => setComptesDepensesModule(null)} />}
      {messageModule && <MessageTypeModal moduleId={messageModule.id} onClose={() => setMessageModule(null)} />}
      {fraisListModule && <AfficherFraisModal moduleId={fraisListModule.id} onClose={() => setFraisListModule(null)} />}
      {journalModule && <JournalModal key={journalModule.id} kind={journalModule.form === 'journal-depense' ? 'depense' : 'encaissement'} moduleId={journalModule.id} onClose={() => setJournalModule(null)} />}
      {chequeInstanceModule && <ChequeInstanceModal moduleId={chequeInstanceModule.id} onClose={() => setChequeInstanceModule(null)} />}
      {showRecetteModal && <RecetteModal onClose={() => setShowRecetteModal(false)} />}
      {reglementClientModule && <ReglementClientModal moduleId={reglementClientModule.id} onClose={() => setReglementClientModule(null)} />}
      {sinistreModule && <SinistreModal key={sinistreModule.id} moduleId={sinistreModule.id} mode={sinistreModule.form === 'sinistre-new' ? 'new' : 'manage'} onClose={() => setSinistreModule(null)} onNavigate={sinistreModule.id === '620' ? goToModule : undefined} available={visibleIds} />}
    </main>
  );
}
