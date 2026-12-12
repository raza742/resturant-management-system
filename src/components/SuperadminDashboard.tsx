import { useMemo, useState, type FormEvent } from 'react';
import { formatMoney, formatStamp, minutesSince } from '../lib';
import type {
  AdminTab,
  AuditLogEntry,
  DashboardRole,
  ManagedAccount,
  Session,
  SuperadminTab,
  WorkspaceSettings,
} from '../types';

interface SuperadminDashboardProps {
  tab: SuperadminTab;
  onTabChange: (tab: SuperadminTab) => void;
  currentUserUsername: string;
  accounts: ManagedAccount[];
  workspace: WorkspaceSettings;
  auditLogs: AuditLogEntry[];
  activeSessionCount: number;
  floorSessions: Session[];
  history: Session[];
  customerSessions: Session[];
  now: number;
  onAssignAccount: (details: {
    name: string;
    username: string;
    password: string;
    role: DashboardRole;
  }) => Promise<string | null>;
  onUpdateAccount: (
    accountId: string,
    patch: { name?: string; role?: DashboardRole; isActive?: boolean },
  ) => Promise<string | null>;
  onResetAccountPassword: (accountId: string, password: string) => Promise<string | null>;
  onDeleteAccount: (accountId: string) => Promise<string | null>;
  onSaveWorkspace: (next: Partial<WorkspaceSettings>) => Promise<string | null>;
  onRevokeAllSessions: () => Promise<string | null>;
  onChangeOwnPassword: (currentPassword: string, newPassword: string) => Promise<string | null>;
  onJumpToWorkspace: (role: DashboardRole, adminTab?: AdminTab) => void;
  onRequestResetFloor: () => void;
}

const ROLE_OPTIONS: { value: DashboardRole; label: string }[] = [
  { value: 'admin', label: 'Admin (Operations Manager)' },
  { value: 'cashier', label: 'Accountant / Cashier' },
  { value: 'kitchen', label: 'Kitchen Staff' },
  { value: 'waiter', label: 'Floor Waiter' },
  { value: 'delivery', label: 'Delivery Rider' },
  { value: 'superadmin', label: 'Co-Superadmin' },
];

const ROLE_LABELS: Record<DashboardRole, string> = {
  superadmin: 'Superadmin',
  admin: 'Admin',
  cashier: 'Cashier',
  kitchen: 'Kitchen',
  waiter: 'Waiter',
  delivery: 'Delivery',
};

function generateStrongPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$';
  const bytes = new Uint8Array(12);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (value) => alphabet[value % alphabet.length]).join('');
}

export function SuperadminDashboard({
  tab,
  onTabChange,
  currentUserUsername,
  accounts,
  workspace,
  auditLogs,
  activeSessionCount,
  floorSessions,
  history,
  customerSessions,
  now,
  onAssignAccount,
  onUpdateAccount,
  onResetAccountPassword,
  onDeleteAccount,
  onSaveWorkspace,
  onRevokeAllSessions,
  onChangeOwnPassword,
  onJumpToWorkspace,
  onRequestResetFloor,
}: SuperadminDashboardProps) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<DashboardRole>('admin');
  const [assignBusy, setAssignBusy] = useState(false);
  const [assignError, setAssignError] = useState('');

  const [roleFilter, setRoleFilter] = useState<'all' | DashboardRole>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [accountActionError, setAccountActionError] = useState('');

  const [restaurantName, setRestaurantName] = useState(workspace.restaurantName);
  const [shortBrand, setShortBrand] = useState(workspace.shortBrand);
  const [tagline, setTagline] = useState(workspace.tagline);
  const [address, setAddress] = useState(workspace.address);
  const [phone, setPhone] = useState(workspace.phone);
  const [ntn, setNtn] = useState(workspace.ntn);
  const [serviceChargePct, setServiceChargePct] = useState(String(workspace.serviceChargePct));
  const [defaultEtaMinutes, setDefaultEtaMinutes] = useState(String(workspace.defaultEtaMinutes));
  const [qrOrderingEnabled, setQrOrderingEnabled] = useState(workspace.qrOrderingEnabled);
  const [deliveryOrderingEnabled, setDeliveryOrderingEnabled] = useState(workspace.deliveryOrderingEnabled);
  const [waiterBellEnabled, setWaiterBellEnabled] = useState(workspace.waiterBellEnabled);
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [securityError, setSecurityError] = useState('');
  const [securityBusy, setSecurityBusy] = useState(false);

  const syncWorkspaceDraft = (source: WorkspaceSettings) => {
    setRestaurantName(source.restaurantName);
    setShortBrand(source.shortBrand);
    setTagline(source.tagline);
    setAddress(source.address);
    setPhone(source.phone);
    setNtn(source.ntn);
    setServiceChargePct(String(source.serviceChargePct));
    setDefaultEtaMinutes(String(source.defaultEtaMinutes));
    setQrOrderingEnabled(source.qrOrderingEnabled);
    setDeliveryOrderingEnabled(source.deliveryOrderingEnabled);
    setWaiterBellEnabled(source.waiterBellEnabled);
  };

  const activeAdmins = accounts.filter((acc) => acc.role === 'admin' && acc.isActive).length;
  const activeTeam = accounts.filter((acc) => acc.isActive).length;
  const paidQr = customerSessions.filter((sess) => Boolean(sess.payment));
  const unpaidQr = customerSessions.filter((sess) => !sess.payment);
  const revenueToday =
    history.reduce((sum, entry) => sum + (entry.payment?.amount ?? 0), 0) +
    paidQr.reduce((sum, entry) => sum + (entry.payment?.amount ?? 0), 0);
  const openOrdersCount =
    floorSessions.reduce((sum, entry) => sum + entry.orders.length, 0) +
    unpaidQr.reduce((sum, entry) => sum + entry.orders.length, 0);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== 'all' && acc.role !== roleFilter) return false;
      if (q && !acc.name.toLowerCase().includes(q) && !acc.username.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [accounts, roleFilter, searchQuery]);

  const submitAssignAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAssignBusy(true);
    setAssignError('');
    const err = await onAssignAccount({ name, username, password, role });
    setAssignBusy(false);
    if (err) {
      setAssignError(err);
      return;
    }
    setName('');
    setUsername('');
    setPassword('');
  };

  const submitResetPassword = async (accountId: string) => {
    setAccountActionError('');
    const err = await onResetAccountPassword(accountId, resetPasswordValue);
    if (err) {
      setAccountActionError(err);
      return;
    }
    setResetTargetId(null);
    setResetPasswordValue('');
  };

  const toggleSuspend = async (account: ManagedAccount) => {
    setAccountActionError('');
    const err = await onUpdateAccount(account.id, { isActive: !account.isActive });
    if (err) setAccountActionError(err);
  };

  const changeAccountRole = async (account: ManagedAccount, nextRole: DashboardRole) => {
    if (nextRole === account.role) return;
    setAccountActionError('');
    const err = await onUpdateAccount(account.id, { role: nextRole });
    if (err) setAccountActionError(err);
  };

  const removeAccount = async (accountId: string) => {
    setAccountActionError('');
    const err = await onDeleteAccount(accountId);
    if (err) {
      setAccountActionError(err);
      return;
    }
    setConfirmDeleteId(null);
  };

  const submitWorkspace = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setWorkspaceBusy(true);
    setWorkspaceError('');
    const err = await onSaveWorkspace({
      restaurantName,
      shortBrand,
      tagline,
      address,
      phone,
      ntn,
      serviceChargePct: Number(serviceChargePct),
      defaultEtaMinutes: Number(defaultEtaMinutes),
      qrOrderingEnabled,
      deliveryOrderingEnabled,
      waiterBellEnabled,
    });
    setWorkspaceBusy(false);
    if (err) setWorkspaceError(err);
  };

  const submitOwnPassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSecurityBusy(true);
    setSecurityError('');
    const err = await onChangeOwnPassword(currentPw, newPw);
    setSecurityBusy(false);
    if (err) {
      setSecurityError(err);
      return;
    }
    setCurrentPw('');
    setNewPw('');
  };

  return (
    <section className="role-view superadmin-view" aria-label="Superadmin Control Center">
      <div className="role-head superadmin-head">
        <div>
          <span className="role-badge superadmin-badge">Superadmin Control Center</span>
          <h1>Centralized Workspace &amp; Access</h1>
          <p className="role-muted">
            Assign Admin and staff credentials, control customer ordering channels, configure billing
            and branding, and monitor security audit logs from one central command deck.
          </p>
        </div>
        <div className="superadmin-subtabs" role="tablist" aria-label="Superadmin sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'control'}
            className={tab === 'control' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
            onClick={() => onTabChange('control')}
          >
            Admins &amp; Access
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'workspace'}
            className={tab === 'workspace' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
            onClick={() => {
              syncWorkspaceDraft(workspace);
              onTabChange('workspace');
            }}
          >
            Workspace Controls
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'security'}
            className={tab === 'security' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}
            onClick={() => onTabChange('security')}
          >
            Sessions &amp; Audit
          </button>
        </div>
      </div>

      <div className="stat-grid">
        <article className="stat-card">
          <span>Active Admins</span>
          <strong>{activeAdmins}</strong>
          <small>Operations managers</small>
        </article>
        <article className="stat-card">
          <span>Total Active Team</span>
          <strong>{activeTeam}</strong>
          <small>{accounts.length - activeTeam} suspended</small>
        </article>
        <article className="stat-card">
          <span>Live Orders &amp; Revenue</span>
          <strong>{formatMoney(revenueToday)}</strong>
          <small>{openOrdersCount} open kitchen/table orders</small>
        </article>
        <article className="stat-card">
          <span>Active Sessions</span>
          <strong>{activeSessionCount}</strong>
          <small>Service fee {workspace.serviceChargePct}% · ETA {workspace.defaultEtaMinutes}m</small>
        </article>
      </div>

      {tab === 'control' ? (
        <>
          <section className="role-section superadmin-assign-section">
            <div className="role-section-head">
              <h2>Assign Admin or Staff Credentials</h2>
              <span className="role-muted">
                Admins handle daily operations; only Superadmin assigns Admins
              </span>
            </div>

            <form className="superadmin-assign-form" onSubmit={submitAssignAccount}>
              <label>
                Role
                <select value={role} onChange={(event) => setRole(event.target.value as DashboardRole)}>
                  {ROLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Full name
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="e.g. Bilal Ahmed"
                  minLength={2}
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Username
                <input
                  value={username}
                  onChange={(event) =>
                    setUsername(event.target.value.replace(/\s/g, '').toLowerCase())
                  }
                  placeholder="e.g. bilal.admin"
                  minLength={3}
                  maxLength={32}
                  required
                />
              </label>
              <label>
                Assigned password
                <div className="pw-input-group">
                  <input
                    type="text"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Minimum 6 characters"
                    minLength={6}
                    maxLength={256}
                    autoComplete="new-password"
                    required
                  />
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setPassword(generateStrongPassword())}
                  >
                    Generate
                  </button>
                </div>
              </label>
              <div className="superadmin-assign-submit">
                <button type="submit" className="btn btn-primary" disabled={assignBusy}>
                  {assignBusy
                    ? 'Assigning…'
                    : `Create ${ROLE_LABELS[role]} Credentials`}
                </button>
              </div>
              {assignError ? (
                <small className="staff-error" role="alert">
                  {assignError}
                </small>
              ) : null}
            </form>
          </section>

          <section className="role-section">
            <div className="role-section-head">
              <h2>Centralized Credential Directory ({filteredAccounts.length})</h2>
              <div className="directory-filters">
                <input
                  type="search"
                  className="directory-search"
                  placeholder="Search name or @username…"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
                <select
                  aria-label="Filter by role"
                  value={roleFilter}
                  onChange={(event) => setRoleFilter(event.target.value as 'all' | DashboardRole)}
                >
                  <option value="all">All roles</option>
                  <option value="superadmin">Superadmin</option>
                  <option value="admin">Admin</option>
                  <option value="cashier">Cashier</option>
                  <option value="kitchen">Kitchen</option>
                  <option value="waiter">Waiter</option>
                  <option value="delivery">Delivery</option>
                </select>
              </div>
            </div>

            {accountActionError ? (
              <p className="login-error" role="alert">
                {accountActionError}
              </p>
            ) : null}

            <div className="managed-account-list">
              {filteredAccounts.length ? (
                filteredAccounts.map((acc) => {
                  const isSelf = acc.username === currentUserUsername;
                  const isResetting = resetTargetId === acc.id;
                  const isConfirmingDelete = confirmDeleteId === acc.id;
                  return (
                    <article
                      className={acc.isActive ? 'managed-account-row' : 'managed-account-row is-suspended'}
                      key={acc.id}
                    >
                      <div className="managed-account-identity">
                        <span className="staff-avatar" aria-hidden="true">
                          {acc.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div>
                          <div className="managed-account-title">
                            <strong>{acc.name}</strong>
                            <span className={`role-chip role-${acc.role}`}>
                              {ROLE_LABELS[acc.role]}
                            </span>
                            {!acc.isActive ? (
                              <span className="status-chip-suspended">Suspended</span>
                            ) : null}
                            {isSelf ? <span className="status-chip-self">You</span> : null}
                          </div>
                          <small>
                            @{acc.username} · Added {formatStamp(acc.createdAt)}
                          </small>
                        </div>
                      </div>

                      <div className="managed-account-actions">
                        <select
                          aria-label={`Role for ${acc.name}`}
                          value={acc.role}
                          disabled={isSelf}
                          onChange={(event) =>
                            void changeAccountRole(acc, event.target.value as DashboardRole)
                          }
                        >
                          {ROLE_OPTIONS.map((option) => (
                            <option key={option.value} value={option.value}>
                              {ROLE_LABELS[option.value]}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setResetTargetId(isResetting ? null : acc.id);
                            setResetPasswordValue(isResetting ? '' : generateStrongPassword());
                            setAccountActionError('');
                          }}
                        >
                          {isResetting ? 'Cancel' : 'Reset password'}
                        </button>

                        {!isSelf ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => void toggleSuspend(acc)}
                          >
                            {acc.isActive ? 'Suspend' : 'Reactivate'}
                          </button>
                        ) : null}

                        {!isSelf ? (
                          isConfirmingDelete ? (
                            <div className="inline-confirm-group">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => void removeAccount(acc.id)}
                              >
                                Confirm remove
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setConfirmDeleteId(acc.id)}
                            >
                              Remove
                            </button>
                          )
                        ) : null}
                      </div>

                      {isResetting ? (
                        <div className="managed-account-reset-bar">
                          <input
                            type="text"
                            value={resetPasswordValue}
                            onChange={(event) => setResetPasswordValue(event.target.value)}
                            placeholder="New password (min 6 chars)"
                            minLength={6}
                            maxLength={256}
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setResetPasswordValue(generateStrongPassword())}
                          >
                            Generate
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => void submitResetPassword(acc.id)}
                          >
                            Save new password
                          </button>
                        </div>
                      ) : null}
                    </article>
                  );
                })
              ) : (
                <p className="role-muted">No accounts match this filter.</p>
              )}
            </div>
          </section>

          <section className="role-section">
            <div className="role-section-head">
              <h2>Central Workspace Switchboard</h2>
              <span className="role-muted">Jump directly into any operational desk</span>
            </div>
            <div className="switchboard-grid">
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('admin', 'overview')}
              >
                <strong>Admin Operations</strong>
                <small>Menu catalog, floor overview &amp; staff roster</small>
              </button>
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('admin', 'qr-codes')}
              >
                <strong>QR Code Generator</strong>
                <small>Standee sheets &amp; table QR posters</small>
              </button>
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('kitchen')}
              >
                <strong>Kitchen Display (KDS)</strong>
                <small>Live prep queue &amp; dish checklist</small>
              </button>
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('cashier')}
              >
                <strong>Cashier Desk</strong>
                <small>Bills &amp; cash counter overview</small>
              </button>
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('waiter')}
              >
                <strong>Waiter Floor</strong>
                <small>Tables T1–T10, tickets &amp; bells</small>
              </button>
              <button
                type="button"
                className="switchboard-card"
                onClick={() => onJumpToWorkspace('delivery')}
              >
                <strong>Delivery Dispatch</strong>
                <small>Rider assignments &amp; drops</small>
              </button>
            </div>
          </section>
        </>
      ) : null}

      {tab === 'workspace' ? (
        <section className="role-section">
          <div className="role-section-head">
            <h2>Centralized Workspace Settings</h2>
            <span className="role-muted">
              Changes update headers, guest menus, bills, and QR cards everywhere
            </span>
          </div>

          <form className="workspace-settings-form" onSubmit={submitWorkspace}>
            <div className="workspace-form-grid">
              <label>
                Restaurant / Hotel Name
                <input
                  value={restaurantName}
                  onChange={(event) => setRestaurantName(event.target.value)}
                  minLength={2}
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Header Short Brand
                <input
                  value={shortBrand}
                  onChange={(event) => setShortBrand(event.target.value)}
                  minLength={2}
                  maxLength={40}
                  required
                />
              </label>
              <label>
                Operations Tagline
                <input
                  value={tagline}
                  onChange={(event) => setTagline(event.target.value)}
                  minLength={2}
                  maxLength={80}
                  required
                />
              </label>
              <label>
                Address (Printed on Bills)
                <input
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                  minLength={2}
                  maxLength={160}
                  required
                />
              </label>
              <label>
                Contact Phone
                <input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  minLength={3}
                  maxLength={40}
                  required
                />
              </label>
              <label>
                NTN / Tax Reference
                <input
                  value={ntn}
                  onChange={(event) => setNtn(event.target.value)}
                  minLength={2}
                  maxLength={40}
                  required
                />
              </label>
              <label>
                Service Charge (%)
                <input
                  type="number"
                  min={0}
                  max={25}
                  value={serviceChargePct}
                  onChange={(event) => setServiceChargePct(event.target.value)}
                  required
                />
              </label>
              <label>
                Default Prep ETA (minutes)
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={defaultEtaMinutes}
                  onChange={(event) => setDefaultEtaMinutes(event.target.value)}
                  required
                />
              </label>
            </div>

            <div className="workspace-toggles">
              <label className="workspace-toggle-card">
                <input
                  type="checkbox"
                  checked={qrOrderingEnabled}
                  onChange={(event) => setQrOrderingEnabled(event.target.checked)}
                />
                <span>
                  <strong>Dine-in QR Table Ordering</strong>
                  <small>Allow guests scanning table QR codes to submit orders</small>
                </span>
              </label>

              <label className="workspace-toggle-card">
                <input
                  type="checkbox"
                  checked={deliveryOrderingEnabled}
                  onChange={(event) => setDeliveryOrderingEnabled(event.target.checked)}
                />
                <span>
                  <strong>Online Delivery Ordering</strong>
                  <small>Accept online delivery baskets from the public menu</small>
                </span>
              </label>

              <label className="workspace-toggle-card">
                <input
                  type="checkbox"
                  checked={waiterBellEnabled}
                  onChange={(event) => setWaiterBellEnabled(event.target.checked)}
                />
                <span>
                  <strong>Guest Waiter Call Bell</strong>
                  <small>Allow seated table guests to ring waiter alerts</small>
                </span>
              </label>
            </div>

            {workspaceError ? (
              <p className="login-error" role="alert">
                {workspaceError}
              </p>
            ) : null}

            <div className="workspace-form-actions">
              <button type="submit" className="btn btn-primary" disabled={workspaceBusy}>
                {workspaceBusy ? 'Saving settings…' : 'Save Workspace Configuration'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => syncWorkspaceDraft(workspace)}
              >
                Reset Form
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {tab === 'security' ? (
        <>
          <div className="superadmin-security-grid">
            <section className="role-section">
              <div className="role-section-head">
                <h2>Update Superadmin Password</h2>
              </div>
              <form className="superadmin-pw-form" onSubmit={submitOwnPassword}>
                <label>
                  Current password
                  <input
                    type="password"
                    value={currentPw}
                    onChange={(event) => setCurrentPw(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    value={newPw}
                    onChange={(event) => setNewPw(event.target.value)}
                    minLength={6}
                    maxLength={256}
                    autoComplete="new-password"
                    required
                  />
                </label>
                {securityError ? (
                  <small className="staff-error" role="alert">
                    {securityError}
                  </small>
                ) : null}
                <button type="submit" className="btn btn-primary" disabled={securityBusy}>
                  {securityBusy ? 'Updating…' : 'Update my password'}
                </button>
              </form>
            </section>

            <section className="role-section">
              <div className="role-section-head">
                <h2>Global Session &amp; Workspace Actions</h2>
              </div>
              <div className="superadmin-emergency-actions">
                <div>
                  <strong>Active Login Sessions: {activeSessionCount}</strong>
                  <p className="role-muted">
                    Immediately sign out all other Admins and staff across every browser (your
                    current Superadmin session stays active).
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => void onRevokeAllSessions()}
                >
                  Revoke All Other Staff Sessions
                </button>
                <hr />
                <div>
                  <strong>Floor Demo / Shift Reset</strong>
                  <p className="role-muted">
                    Restore the active table floor to its clean baseline state.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={onRequestResetFloor}
                >
                  Reset Floor Workspace Data
                </button>
              </div>
            </section>
          </div>

          <section className="role-section">
            <div className="role-section-head">
              <h2>Centralized Audit Trail</h2>
              <span className="role-muted">Latest {auditLogs.length} privileged events</span>
            </div>
            <div className="audit-log-list">
              {auditLogs.length ? (
                auditLogs.map((entry) => (
                  <article className="audit-log-row" key={entry.id}>
                    <div>
                      <strong>{entry.action}</strong>
                      {entry.target ? <span className="audit-target">{entry.target}</span> : null}
                      {entry.details ? <small>{entry.details}</small> : null}
                    </div>
                    <div className="audit-meta">
                      <span>
                        {entry.actorName} ({entry.actorRole})
                      </span>
                      <small>{minutesSince(entry.createdAt, now)} min ago · {formatStamp(entry.createdAt)}</small>
                    </div>
                  </article>
                ))
              ) : (
                <p className="role-muted">No governance events recorded yet.</p>
              )}
            </div>
          </section>
        </>
      ) : null}
    </section>
  );
}
