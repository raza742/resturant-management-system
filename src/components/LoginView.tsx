import { useState, type FormEvent, type MouseEvent } from 'react';
import type { WorkspaceSettings } from '../types';

interface LoginViewProps {
  setupRequired: boolean;
  setupEnabled: boolean;
  setupTokenRequired: boolean;
  busy: boolean;
  error: string;
  workspace?: WorkspaceSettings;
  onLogin: (credentials: { username: string; password: string }) => void;
  onSetup: (credentials: { setupToken: string; name: string; username: string; password: string }) => void;
  onOpenCustomerMenu?: () => void;
}

export function LoginView({
  setupRequired,
  setupEnabled,
  setupTokenRequired,
  busy,
  error,
  workspace,
  onLogin,
  onSetup,
  onOpenCustomerMenu,
}: LoginViewProps) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (setupRequired) onSetup({ setupToken, name, username, password });
    else onLogin({ username, password });
  };

  const handleVisualMove = (event: MouseEvent<HTMLDivElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    event.currentTarget.style.setProperty('--vx', `${x * 18}px`);
    event.currentTarget.style.setProperty('--vy', `${y * 14}px`);
    event.currentTarget.style.setProperty('--vrx', `${-y * 6}deg`);
    event.currentTarget.style.setProperty('--vry', `${x * 6}deg`);
  };

  const handleVisualLeave = (event: MouseEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--vx', '0px');
    event.currentTarget.style.setProperty('--vy', '0px');
    event.currentTarget.style.setProperty('--vrx', '0deg');
    event.currentTarget.style.setProperty('--vry', '0deg');
  };

  return (
    <section className="login-view">
      <div
        className="login-visual"
        onMouseMove={handleVisualMove}
        onMouseLeave={handleVisualLeave}
      >
        <img
          src="/menu/zinger.jpg"
          alt="Gillani Zinger Burger"
          referrerPolicy="no-referrer"
        />
        <div className="login-visual-shade" />
        <div className="login-floating-stage" aria-hidden="true">
          <div className="login-dish-float dish-one">
            <img src="/menu/fajita-pizza.jpg" alt="" referrerPolicy="no-referrer" />
            <span>Stone-Baked Pizza</span>
          </div>
          <div className="login-dish-float dish-two">
            <img src="/menu/bihari.jpg" alt="" referrerPolicy="no-referrer" />
            <span>Charcoal BBQ</span>
          </div>
        </div>
        <div className="login-brandline">
          <span>
            {(workspace?.shortBrand || 'Gillani Hotel')
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0])
              .join('')
              .toUpperCase()}
          </span>
          <strong>{(workspace?.restaurantName || 'Gillani Hotel and Restaurant').toUpperCase()}</strong>
        </div>
        <div className="login-caption">
          <p>CENTRALIZED OPERATIONS</p>
          <h2>
            One owner.
            <br />
            Every desk in sync.
          </h2>
          <span>{workspace?.address || 'Main Boulevard, Gulberg III, Lahore'}</span>
          {onOpenCustomerMenu ? (
            <button
              type="button"
              className="login-guest-cta"
              onClick={onOpenCustomerMenu}
            >
              <span>Browse Menu &amp; Order Online</span>
              <span aria-hidden="true">→</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="login-panel">
        <div className="login-heading">
          <p className="eyebrow">TEAM &amp; MANAGEMENT ACCESS</p>
          <h2>{setupRequired ? 'Set up your Superadmin account' : 'Welcome back'}</h2>
          <p>
            {setupRequired
              ? 'Create the central Superadmin account to assign Admin credentials and control all workspaces.'
              : 'Sign in with the username and password assigned by your Superadmin or Admin.'}
          </p>
        </div>

        {setupRequired && !setupEnabled ? (
          <p className="login-error">
            Superadmin setup is locked until the server owner configures ADMIN_SETUP_TOKEN.
          </p>
        ) : (
          <form className="auth-form" onSubmit={submit}>
            {setupRequired ? (
              <>
                {setupTokenRequired ? (
                  <label>
                    Setup token
                    <input
                      value={setupToken}
                      onChange={(event) => setSetupToken(event.target.value)}
                      autoComplete="off"
                      required
                    />
                  </label>
                ) : null}
                <label>
                  Superadmin full name
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    autoComplete="name"
                    minLength={2}
                    maxLength={80}
                    required
                  />
                </label>
              </>
            ) : null}
            <label>
              Username
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                minLength={3}
                maxLength={32}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={setupRequired ? 'new-password' : 'current-password'}
                minLength={setupRequired ? 6 : undefined}
                required
              />
            </label>
            {error ? (
              <p className="login-error" role="alert">
                {error}
              </p>
            ) : null}
            <button
              className="btn btn-primary btn-wide auth-submit"
              type="submit"
              disabled={busy}
            >
              {busy ? 'Please wait…' : setupRequired ? 'Create Superadmin account' : 'Sign in'}
              <span aria-hidden="true">→</span>
            </button>
            {setupRequired ? (
              <small className="login-security-note-inline">
                Use a password of at least 6 characters. Once created, you can assign Admin
                credentials and manage every workspace centrally.
              </small>
            ) : null}
          </form>
        )}

        {onOpenCustomerMenu ? (
          <div className="login-guest-card">
            <div>
              <strong>Here to dine or order delivery?</strong>
              <small>Explore our interactive 3D menu, customize dishes &amp; track your order live.</small>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={onOpenCustomerMenu}
            >
              Guest Menu →
            </button>
          </div>
        ) : null}

        <p className="login-security-note">
          Your account opens only the workspace assigned to your role.
        </p>
      </div>
    </section>
  );
}