import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { listLoginUsers } from '../../services/authApi';
import CodeStep from './CodeStep';

const ADMIN_USER = 'Admin';

export default function LoginForm() {
  const { login } = useAuth();
  // { challenge, email, admin }: the first connection of this browser, the code sent by email is asked
  const [otp, setOtp] = useState(null);
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [agency, setAgency] = useState('Tunis');
  const [username, setUsername] = useState('');
  const [isAdmin, setIsAdmin] = useState(false);
  const [users, setUsers] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  function toggleAdmin() {
    setIsAdmin(!isAdmin);
    setUsername(isAdmin ? '' : ADMIN_USER);
    setNotice('');
  }

  useEffect(() => {
    let active = true;
    setUsername('');
    setIsAdmin(false);
    setUsers([]);
    setLoadingUsers(true);
    listLoginUsers(agency)
      .then((items) => { if (active) setUsers(items); })
      .catch((error) => { if (active) setNotice(error.message || 'Impossible de charger les utilisateurs.'); })
      .finally(() => { if (active) setLoadingUsers(false); });
    return () => { active = false; };
  }, [agency]);

  async function handleSubmit(event) {
    event.preventDefault();
    setNotice('');
    setIsSubmitting(true);
    try {
      const result = await login({ username });
      if (result?.otp) { setOtp(result.otp); return; }
      window.location.assign('/workspace');
    } catch (error) {
      setNotice(error.message || 'Connexion impossible. Verifiez vos identifiants et reessayez.');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (otp) return <CodeStep otp={otp} onBack={() => setOtp(null)} />;

  return (
    <form onSubmit={handleSubmit}>
      <div className="select-row">
        <label className="field select-field"><span>Agence</span><span className="select-wrap"><select value={agency} onChange={(event) => { setAgency(event.target.value); setNotice(''); }} aria-label="Agence"><option value="Tunis">Tunis</option><option value="Hammamet">Hammamet</option></select><span className="chevron" /></span></label>
        <div className="field select-field"><span aria-hidden="true">&nbsp;</span><button type="button" className={`admin-toggle${isAdmin ? ' is-active' : ''}`} aria-pressed={isAdmin} onClick={toggleAdmin}>Admin</button></div>
      </div>
      <label className="field credentials-field"><span>Nom d'utilisateur</span><span className="input-wrap"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M5 20v-1.5a7 7 0 0 1 14 0V20"/></svg><select className="username-select" name="username" value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" required disabled={loadingUsers}><option value="">{loadingUsers ? 'Chargement des utilisateurs…' : users.length ? 'Sélectionner un utilisateur' : 'Aucun utilisateur pour cette agence'}</option>{(users.includes(ADMIN_USER) || !isAdmin ? users : [ADMIN_USER, ...users]).map((user) => <option key={user} value={user}>{user}</option>)}</select></span></label>
      <button className="submit-button" type="submit" disabled={isSubmitting}><span>{isSubmitting ? 'Envoi du code...' : 'Se connecter'}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
      <p className="form-notice">Sans mot de passe : la première fois sur ce navigateur, un code est envoyé à l’email du compte ; ensuite la connexion est directe.</p>
      {notice && <p className="form-notice form-error" role="alert">{notice}</p>}
    </form>
  );
}
