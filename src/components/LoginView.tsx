import { useState, type FormEvent } from 'react';

interface LoginViewProps {
  setupRequired: boolean;
  setupEnabled: boolean;
  setupTokenRequired: boolean;
  busy: boolean;
  error: string;
  onLogin: (credentials: { username: string; password: string }) => void;
  onSetup: (credentials: { setupToken: string; name: string; username: string; password: string }) => void;
}

export function LoginView({ setupRequired, setupEnabled, setupTokenRequired, busy, error, onLogin, onSetup }: LoginViewProps) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (setupRequired) onSetup({ setupToken, name, username, password });
    else onLogin({ username, password });
  };

  return (
    <section className="login-view">
      <div className="login-visual">
        <img src="/menu/zinger.jpg" alt="Gillani Zinger Burger" />
        <div className="login-visual-shade" />
        <div className="login-brandline"><span>GH</span><strong>GILLANI HOTEL &amp; RESTAURANT</strong></div>
        <div className="login-caption">
          <p>GOOD FOOD. GREAT SERVICE.</p>
          <h2>One team.<br />One smooth service.</h2>
          <span>Gillani hospitality operations · Gulberg III, Lahore</span>
        </div>
      </div>
      <div className="login-panel">
        <div className="login-heading">
          <p className="eyebrow">TEAM ACCESS</p>
          <h2>{setupRequired ? 'Set up your Admin account' : 'Welcome back'}</h2>
          <p>{setupRequired ? 'Create the owner account to get started.' : 'Sign in with the username and password your Admin gave you.'}</p>
        </div>
        {setupRequired && !setupEnabled ? <p className="login-error">Admin setup is locked until the server owner configures ADMIN_SETUP_TOKEN.</p> : (
          <form className="auth-form" onSubmit={submit}>
            {setupRequired ? <>
              {setupTokenRequired ? <label>Setup token<input value={setupToken} onChange={(event) => setSetupToken(event.target.value)} autoComplete="off" required /></label> : null}
              <label>Admin name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" minLength={2} maxLength={80} required /></label>
            </> : null}
            <label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username" minLength={3} maxLength={32} required /></label>
            <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete={setupRequired ? 'new-password' : 'current-password'} minLength={setupRequired ? 6 : undefined} required /></label>
            {error ? <p className="login-error" role="alert">{error}</p> : null}
            <button className="btn btn-primary btn-wide auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : setupRequired ? 'Create Admin account' : 'Sign in'}<span aria-hidden="true">→</span></button>
            {setupRequired ? <small className="login-security-note-inline">Use a password of at least 6 characters. This setup can create only the first Admin account.</small> : null}
          </form>
        )}
        <p className="login-security-note">Your account opens only the workspace assigned to your role.</p>
      </div>
    </section>
  );
}