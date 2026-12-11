import type { DashboardRole, View } from '../types';

interface HeaderProps {
  view: View;
  ticketCount: number;
  closedCount: number;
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
  ticketCount,
  closedCount,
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
    { id: 'admin', label: 'Admin' },
    { id: 'kitchen', label: 'Kitchen' },
    { id: 'customer', label: 'Customer' },
    { id: 'cashier', label: 'Cashier' },
    { id: 'waiter', label: 'Waiter' },
    { id: 'delivery', label: 'Delivery' },
  ];
  const visibleRoles = accountRole === 'admin'
    ? roles
    : roles.filter((entry) => entry.id === accountRole);
  const accountDetails: Record<DashboardRole, { name: string; title: string; initials: string }> = {
    admin: { name: 'Restaurant Admin', title: 'Administrator', initials: 'AD' },
    kitchen: { name: 'Kitchen Team', title: 'Kitchen staff', initials: 'KT' },
    customer: { name: 'Guest Customer', title: 'Customer', initials: 'GC' },
    cashier: { name: 'Cashier Desk', title: 'Accountant / Cashier', initials: 'CA' },
    waiter: { name: 'Ayesha Khan', title: 'Waiter', initials: 'AK' },
    delivery: { name: 'Delivery Rider', title: 'Delivery staff', initials: 'DR' },
  };
  const account = accountDetails[accountRole];
  const displayName = accountName.trim() || account.name;
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();

  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            GH
          </div>
          <div className="brand-text">
            <h1>Gillani Hotel and Restaurant</h1>
            <p>Hotel &amp; Restaurant Smart Operations</p>
          </div>
        </div>

        <div className="header-right">
          <span className="status-pill">Operations workspace</span>
          <div className="waiter-chip">
            <span className="avatar" aria-hidden="true">{initials || account.initials}</span>
            <div>
              <strong>{displayName}</strong>
              <small>{account.title}</small>
            </div>
          </div>
          {accountRole === 'admin' ? <button type="button" className="btn btn-ghost-light" onClick={onReset}>Reset data</button> : null}
          <button type="button" className="btn btn-ghost-light" onClick={onSignOut}>Sign out</button>
        </div>
      </div>

      <nav className="app-nav" aria-label="Primary">
        <div className="nav-inner">
          {visibleRoles.map((entry) => (
            <button
              type="button"
              key={entry.id}
              className={role === entry.id ? 'nav-tab is-active' : 'nav-tab'}
              onClick={() => onRoleChange(entry.id)}
              aria-current={role === entry.id ? 'page' : undefined}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {role === 'waiter' ? (
          <div className="nav-inner role-subnav">
            <button type="button" className={activeTab === 'floor' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('floor')}>Floor plan</button>
            <button type="button" className={activeTab === 'tickets' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('tickets')}>Kitchen tickets <span className="nav-count">{ticketCount}</span></button>
            <button type="button" className={activeTab === 'history' ? 'nav-tab is-active' : 'nav-tab'} onClick={() => onNavigate('history')}>Closed sessions <span className="nav-count">{closedCount}</span></button>
          </div>
        ) : null}
      </nav>
    </header>
  );
}
