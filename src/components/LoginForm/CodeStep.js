import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { resendLoginCode } from '../../services/authApi';

// The first connection of a browser: the 6-digit code sent to the email of the user's account. Once it is given, this
// browser is trusted and stays signed in: the code is not asked again.
export default function CodeStep({ otp, onBack }) {
  const { verifyCode } = useAuth();
  const [current, setCurrent] = useState(otp);
  const [code, setCode] = useState('');
  const [notice, setNotice] = useState({ text: '', error: false });
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(60); // seconds before a new code can be asked
  const [left, setLeft] = useState(otp.expiresIn || 180); // seconds the code is still valid (3 minutes)

  useEffect(() => {
    if (wait <= 0 && left <= 0) return undefined;
    const timer = window.setTimeout(() => { setWait((value) => Math.max(0, value - 1)); setLeft((value) => Math.max(0, value - 1)); }, 1000);
    return () => window.clearTimeout(timer);
  }, [wait, left]);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setNotice({ text: '', error: false });
    try {
      await verifyCode({ challenge: current.challenge, code, admin: current.admin });
      window.location.assign('/workspace');
    } catch (error) {
      setNotice({ text: error.message || 'Code incorrect.', error: true });
      setCode('');
      setBusy(false);
    }
  }

  async function resend() {
    setNotice({ text: '', error: false });
    try {
      const next = await resendLoginCode(current.challenge);
      setCurrent({ ...current, challenge: next.challenge, email: next.email });
      setCode('');
      setWait(60);
      setLeft(next.expires_in || 180);
      setNotice({ text: `Nouveau code envoyé à ${next.email}.`, error: false });
    } catch (error) {
      setNotice({ text: error.message, error: true });
    }
  }

  return (
    <form onSubmit={submit} className="code-step" data-keep-case>
      <p className="code-step-intro">Un code de vérification à 6 chiffres a été envoyé à <b>{current.email}</b>. Saisissez-le pour vous connecter.</p>
      <label className="field credentials-field"><span>Code de vérification</span><span className="input-wrap">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3.5 6.5 8.5 6 8.5-6" /></svg>
        <input className="code-step-input" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6} autoFocus required aria-label="Code de vérification" />
      </span></label>
      <button className="submit-button" type="submit" disabled={busy || code.length !== 6 || left <= 0}><span>{busy ? 'Vérification...' : 'Vérifier et se connecter'}</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" /></svg></button>
      <div className="code-step-actions">
        <button type="button" onClick={onBack}>← Retour</button>
        <button type="button" onClick={resend} disabled={wait > 0}>{wait > 0 ? `Renvoyer le code (${wait} s)` : 'Renvoyer le code'}</button>
      </div>
      <p className={`code-step-hint${left <= 0 ? ' form-error' : ''}`} role="timer">{left > 0
        ? <>Code valable encore <b>{clock}</b> (3 minutes).</>
        : 'Le code a expiré : cliquez sur « Renvoyer le code ».'}</p>
      <p className="code-step-hint">Une seule fois par compte : ensuite ce navigateur vous connecte directement, même après « Se déconnecter ».</p>
      {notice.text && <p className={`form-notice${notice.error ? ' form-error' : ''}`} role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    </form>
  );
}
