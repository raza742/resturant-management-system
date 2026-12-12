import type { AdminTab, DashboardRole, SuperadminTab, View, WorkspaceSettings } from '../types';

interface HeaderProps {
  view: View;
  adminTab?: AdminTab;
  onAdminTabChange?: (tab: AdminTab) => void;
  superadminTab?: SuperadminTab;
  onSuperadminTabChange?: (tab: SuperadminTab) => void;
  workspace?: WorkspaceSettings;
  ticketCount: number;
  closedCount: number;
  pendingAlertCount?: number;
  activeQrCount?: number;
  kitchenAlertCount?: number;
  waiterOrderAlertCount?: number;
  soundEnabled?: boolean;
  onToggleSound?: () => void;
  role: DashboardRole;
  accountRole: DashboardRole;
  accountName: string;
  onRoleChange: (role: DashboardRole) => void;
  onNavigate: (view: View) => void;
  onReset: () => void;
  onSignOut: () => void;
}

export function Header({
  view,
  adminTab = 'overview',
  onAdminTabChange,
  superadminTab = 'control',
  onSuperadminTabChange,
  workspace,
  ticketCount,
  closedCount,
  pendingAlertCount = 0,
  activeQrCount = 0,
  kitchenAlertCount = 0,
  waiterOrderAlertCount = 0,
  soundEnabled = true,
  onToggleSound,
  role,
  accountRole,
  accountName,
  onRoleChange,
  onNavigate,
  onReset,
  onSignOut,
}: HeaderProps) {
  const activeTab: View = view === 'order' ? 'floor' : view;
  const roles: { id: DashboardRole; label: string }[] = [
    { id: 'superadmin', label: 'Superadmin' },
    { id: 'admin', label: 'Admin' },
    { id: 'kitchen', label: 'Kitchen' },
    { id: 'cashier', label: 'Cashier' },
    { id: 'waiter', label: 'Waiter' },
    { id: 'delivery', label: 'Delivery' },
  ];
  const isManager = accountRole === 'superadmin' || accountRole === 'admin';
  const visibleRoles =
    accountRole === 'superadmin'
      ? roles
      : accountRole === 'admin'
        ? roles.filter((entry) => entry.id !== 'superadmin')
        : roles.filter((entry) => entry.id === accountRole);
  const accountDetails: Record<DashboardRole, { name: string; title: string; initials: string }> = {
    superadmin: { name: 'Superadmin Owner', title: 'Superadmin · Central', initials: 'SA' },
    admin: { name: 'Restaurant Admin', title: 'Administrator', initials: 'AD' },
    kitchen: { name: 'Kitchen Team', title: 'Kitchen staff', initials: 'KT' },
    cashier: { name: 'Cashier Desk', title: 'Accountant / Cashier', initials: 'CA' },
    waiter: { name: 'Ayesha Khan', title: 'Waiter', initials: 'AK' },
    delivery: { name: 'Delivery Rider', title: 'Delivery staff', initials: 'DR' },
  };
  const account = accountDetails[accountRole];
  const displayName = accountName.trim() || account.name;
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const brandShort = workspace?.shortBrand || 'Gillani Hotel';
  const brandMarks = brandShort
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase() || 'GH';
  const waiterCombinedAlerts = pendingAlertCount + waiterOrderAlertCount;
  const showBellAlert = pendingAlertCount > 0 && ['superadmin', 'admin', 'cashier', 'waiter'].includes(accountRole);
  const showKitchenAlert = kitchenAlertCount > 0 && ['superadmin', 'admin', 'kitchen'].includes(accountRole);
  const showWaiterOrderAlert = waiterOrderAlertCount > 0 && ['superadmin', 'admin', 'waiter'].includes(accountRole);

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            {brandMarks}
          </div>
          <div className="brand-text">
            <h1>{brandShort}</h1>
            <p>{workspace?.tagline || '& Restaurant · Smart Operations'}</p>
          </div>
        </div>

        <div className="header-right">
          {showBellAlert ? (
            <button
              type="button"
              className="status-pill header-alert-pill header-alert-btn"
              onClick={() => {
                if (isManager) {
                  onRoleChange('waiter');
                  onNavigate('floor');
                } else if (accountRole === 'waiter') {
                  onNavigate('floor');
                }
              }}
              aria-label={`${pendingAlertCount} pending waiter bell call${pendingAlertCount === 1 ? '' : 's'}`}
            >
              🔔 {pendingAlertCount} Bell{pendingAlertCount === 1 ? '' : 's'}
            </button>
          ) : null}
          {showKitchenAlert ? (
            <button
              type="button"
              className="status-pill header-alert-pill header-alert-red header-alert-btn"
              onClick={() => {
                if (isManager) {
                  onRoleChange('kitchen');
                }
              }}
              aria-label={`${kitchenAlertCount} new QR kitchen order${kitchenAlertCount === 1 ? '' : 's'}`}
            >
              🍽️ {kitchenAlertCount} New QR
            </button>
          ) : showWaiterOrderAlert ? (
            <button
              type="button"
              className="status-pill header-alert-pill header-alert-red header-alert-btn"
              onClick={() => onNavigate('floor')}
              aria-label={`${waiterOrderAlertCount} unread QR table order alert${waiterOrderAlertCount === 1 ? '' : 's'}`}
            >
              🍽️ {waiterOrderAlertCount} QR Alert{waiterOrderAlertCount === 1 ? '' : 's'}
            </button>
          ) : null}
          {!showBellAlert && !showKitchenAlert && !showWaiterOrderAlert ? (
            activeQrCount > 0 ? (
              <span className="status-pill">
                {activeQrCount} Live QR Order{activeQrCount === 1 ? '' : 's'}
              </span>
            ) : (
              <span className="status-pill">
                {accountRole === 'superadmin' ? 'Central Control' : 'Operations workspace'}
              </span>
            )
          ) : null}
          {onToggleSound ? (
            <button
              type="button"
              className={soundEnabled ? 'sound-toggle-btn is-on' : 'sound-toggle-btn is-muted'}
              onClick={onToggleSound}
              aria-pressed={soundEnabled}
              title={soundEnabled ? 'Mute sound chimes' : 'Enable sound chimes and play test chime'}
            >
              <span aria-hidden="true">{soundEnabled ? '🔊' : '🔇'}</span>
              <span>{soundEnabled ? 'Chimes On' : 'Muted'}</span>
            </button>
          ) : null}
          <div className="waiter-chip">
            <span className="avatar" aria-hidden="true">{initials || account.initials}</span>
            <div>
              <strong>{displayName}</strong>
              <small>{account.title}</small>
            </div>
          </div>
          {isManager ? <button type="button" className="btn btn-ghost-light" onClick={onReset}>Reset data</button> : null}
          <button type="button" className="btn btn-ghost-light" onClick={onSignOut}>Sign out</button>
        </div>
      </div>

      <nav className="app-nav" aria-label="Primary">
        <div className="nav-inner">
          {visibleRoles.map((entry) => {
            const isAlertBadge =
              (entry.id === 'waiter' && waiterCombinedAlerts > 0) ||
              (entry.id === 'kitchen' && kitchenAlertCount > 0);
            const tabCount =
              entry.id === 'waiter' && waiterCombinedAlerts > 0
                ? waiterCombinedAlerts
                : entry.id === 'kitchen' && kitchenAlertCount > 0
                  ? kitchenAlertCount
                  : ['superadmin', 'admin', 'kitchen', 'cashier'].includes(entry.id) && activeQrCount > 0
                    ? activeQrCount
                    : 0;
            return (
              <button
                type="button"
                key={entry.id}
                className={role === entry.id ? 'nav-tab is-active' : 'nav-tab'}
                onClick={() => onRoleChange(entry.id)}
                aria-current={role === entry.id ? 'page' : undefined}
              >
                {entry.label}
                {tabCount > 0 ? (
                  <span className={isAlertBadge ? 'nav-count is-alert' : 'nav-count'}>
                    {tabCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        {role === 'superadmin' && onSuperadminTabChange ? (
          <div className="nav-inner role-subnav">
            <button
              type="button"
              className={superadminTab === 'control' ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onSuperadminTabChange('control')}
            >
              Admins &amp; Access
            </button>
            <button
              type="button"
              className={superadminTab === 'workspace' ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onSuperadminTabChange('workspace')}
            >
              Workspace Controls
            </button>
            <button
              type="button"
              className={superadminTab === 'security' ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onSuperadminTabChange('security')}
            >
              Sessions &amp; Audit
            </button>
          </div>
        ) : null}
        {role === 'admin' && onAdminTabChange ? (
          <div className="nav-inner role-subnav">
            <button
              type="button"
              className={adminTab === 'overview' ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onAdminTabChange('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              className={adminTab === 'qr-codes' ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onAdminTabChange('qr-codes')}
            >
              QR Code Generator
            </button>
          </div>
        ) : null}
        {role === 'waiter' ? (
          <div className="nav-inner role-subnav">
            <button type="button" className={activeTab === 'floor' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('floor')}>
              Floor plan
              {waiterCombinedAlerts > 0 ? (
                <span className="nav-count is-alert">{waiterCombinedAlerts}</span>
              ) : null}
            </button>
            <button type="button" className={activeTab === 'tickets' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('tickets')}>Kitchen tickets <span className="nav-count">{ticketCount}</span></button>
            <button type="button" className={activeTab === 'history' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('history')}>Closed sessions <span className="nav-count">{closedCount}</span></button>
          </div>
        ) : null}
      </nav>
    </header>
  );
}
