import { useEffect, useMemo, useReducer, useState } from 'react';
import { BillModal } from './components/BillModal';
import { CartPanel } from './components/CartPanel';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CustomerOrderPage } from './components/CustomerOrderPage';
import { FloorView } from './components/FloorView';
import { Header } from './components/Header';
import { HistoryView } from './components/HistoryView';
import { LoginView } from './components/LoginView';
import { Modal } from './components/Modal';
import { OrderView } from './components/OrderView';
import { PrintArea } from './components/PrintArea';
import { RoleDashboard } from './components/RoleDashboard';
import { TicketsView } from './components/TicketsView';
import { TABLES, setMenuCatalog } from './data';
import { formatMoney } from './lib';
import { cartSubtotal, loadState, reducer, saveState } from './store';
import type {
  MenuItem,
  Order,
  DashboardRole,
  PaymentMethod,
  PrintDoc,
  Session,
  StaffAccount,
  View,
} from './types';

interface WaiterAlert {
  id: string;
  tableId: string;
  message: string;
  status: 'pending' | 'acknowledged';
  requestedAt: number;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
}

interface AuthUser {
  id: string;
  username: string;
  name: string;
  role: DashboardRole;
}

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'The request could not be completed.');
  return result as T;
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, null, loadState);
  const [view, setView] = useState<View>('floor');
  const [role, setRole] = useState<DashboardRole | null>(null);
  const [accountRole, setAccountRole] = useState<DashboardRole | null>(null);
  const [accountName, setAccountName] = useState('');
  const [staff, setStaff] = useState<StaffAccount[]>([]);
  const [customerSessions, setCustomerSessions] = useState<Session[]>([]);
  const [waiterAlerts, setWaiterAlerts] = useState<WaiterAlert[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [authLoading, setAuthLoading] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [setupEnabled, setSetupEnabled] = useState(false);
  const [setupTokenRequired, setSetupTokenRequired] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');
  const [customerOrderError, setCustomerOrderError] = useState('');
  const [tableId, setTableId] = useState<string | null>(null);
  const [billTable, setBillTable] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [printDoc, setPrintDoc] = useState<PrintDoc | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const isCustomerRoute = window.location.pathname === '/order' || window.location.pathname === '/track';
  const customerTableId = new URLSearchParams(window.location.search).get('table') ?? '';

  useEffect(() => {
    saveState(state);
  }, [state]);

  useEffect(() => {
    const loadMenu = async () => {
      try {
        const result = await apiRequest<{ items: MenuItem[] }>('/api/menu');
        setMenuCatalog(result.items);
        setMenuItems(result.items);
      } catch {
        setMenuItems([]);
      }
    };
    void loadMenu();
  }, []);

  useEffect(() => {
    const restoreSession = async () => {
      try {
        const status = await apiRequest<{ setupRequired: boolean; setupEnabled: boolean; setupTokenRequired: boolean }>('/api/auth/status');
        setSetupRequired(status.setupRequired);
        setSetupEnabled(status.setupEnabled);
        setSetupTokenRequired(status.setupTokenRequired);
        const result = await apiRequest<{ user: AuthUser | null }>('/api/auth/session');
        if (result.user) {
          setAccountRole(result.user.role);
          setAccountName(result.user.name);
          setRole(result.user.role);
          if (result.user.role === 'admin') {
            const staffResult = await apiRequest<{ staff: StaffAccount[] }>('/api/staff');
            setStaff(staffResult.staff);
          }
        }
      } catch {
        setAuthError('Secure sign-in service is unavailable. Start the application with npm run dev.');
      } finally {
        setAuthLoading(false);
      }
    };
    void restoreSession();
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (!accountRole) return undefined;
    let active = true;
    const refreshCustomerSessions = async () => {
      try {
        const sessionsResult = await apiRequest<{ sessions: Session[] }>('/api/staff/customer-orders');
        let alerts: WaiterAlert[] = [];
        if (['admin', 'cashier', 'waiter'].includes(accountRole)) {
          const alertsResult = await apiRequest<{ alerts: WaiterAlert[] }>('/api/staff/waiter-alerts');
          alerts = alertsResult.alerts;
        }
        if (active) {
          setCustomerSessions(sessionsResult.sessions);
          setWaiterAlerts(alerts);
          setCustomerOrderError('');
        }
      } catch (error) {
        if (active) setCustomerOrderError(error instanceof Error ? error.message : 'Customer orders could not be loaded.');
      }
    };
    void refreshCustomerSessions();
    const interval = window.setInterval(() => void refreshCustomerSessions(), 5000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [accountRole]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!printDoc) return;
    const timer = window.setTimeout(() => window.print(), 140);
    const clear = () => setPrintDoc(null);
    window.addEventListener('afterprint', clear);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('afterprint', clear);
    };
  }, [printDoc]);

  const table = tableId ? TABLES.find((entry) => entry.id === tableId) ?? null : null;
  const session = tableId ? state.active[tableId] ?? null : null;
  const cart = tableId ? state.carts[tableId] ?? [] : [];
  const cartNote = tableId ? state.cartNotes[tableId] ?? '' : '';
  const cartCount = cart.reduce((sum, line) => sum + line.qty, 0);

  const billSession = useMemo(() => {
    if (!billTable) return null;
    const active = state.active[billTable];
    if (active) return active;
    return state.history.find((entry) => entry.tableId === billTable) ?? null;
  }, [billTable, state.active, state.history]);

  const tickets = useMemo(() => {
    const rows: { order: Order; closed: boolean }[] = [];
    for (const entry of Object.values(state.active)) {
      for (const order of entry.orders) rows.push({ order, closed: false });
    }
    for (const entry of state.history) {
      for (const order of entry.orders) rows.push({ order, closed: true });
    }
    return rows.sort((a, b) => b.order.createdAt - a.order.createdAt);
  }, [state.active, state.history]);

  const navigate = (next: View) => {
    setRole('waiter');
    setView(next);
    setCartOpen(false);
    if (next === 'floor') setTableId(null);
  };

  const openTable = (id: string) => {
    if (!state.active[id]) {
      dispatch({ type: 'OPEN_TABLE', tableId: id });
      setToast(`Table ${id} seated — take the first order`);
    }
    setTableId(id);
    setView('order');
  };

  const addItem = (item: MenuItem) => {
    if (!tableId) return;
    dispatch({ type: 'ADD_ITEM', tableId, item });
  };

  const submitOrder = () => {
    if (!tableId || !session) return;
    const count = cart.reduce((sum, line) => sum + line.qty, 0);
    if (count === 0) return;
    const nextNumber = state.orderSeq + 1;
    dispatch({ type: 'SUBMIT_ORDER', tableId });
    setCartOpen(false);
    setToast(
      `Order ORD-${nextNumber} sent to kitchen · ${count} item${count === 1 ? '' : 's'} — print its ticket`,
    );
  };

  const requestBill = () => {
    if (!tableId || !session) return;
    dispatch({ type: 'CREATE_BILL', tableId });
    setBillTable(tableId);
  };

  const cancelBill = () => {
    if (!tableId) return;
    dispatch({ type: 'VOID_BILL', tableId });
    setToast('Bill request cancelled — ordering reopened for this table');
  };

  const confirmPayment = (method: PaymentMethod) => {
    if (!billTable) return;
    dispatch({ type: 'CONFIRM_PAYMENT', tableId: billTable, method });
    setToast(`Payment confirmed · table ${billTable} closed and is now available`);
    if (tableId === billTable) {
      setTableId(null);
      setView('floor');
    }
  };

  const updateCustomerOrderStatus = async (orderId: string, status: Order['status']) => {
    try {
      const result = await apiRequest<{ session: Session }>(`/api/staff/customer-orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setCustomerSessions((current) => current.map((entry) => entry.id === result.session.id ? result.session : entry));
      setCustomerOrderError('');
    } catch (error) {
      setCustomerOrderError(error instanceof Error ? error.message : 'Could not update the kitchen ticket.');
    }
  };

  const confirmCustomerCashPayment = async (sessionId: string) => {
    try {
      const result = await apiRequest<{ session: Session; amount: number }>(`/api/staff/customer-orders/${sessionId}/cash-payment`, {
        method: 'POST',
      });
      setCustomerSessions((current) => current.map((entry) => entry.id === result.session.id ? result.session : entry));
      setToast(`Cash payment recorded · ${formatMoney(result.amount)}`);
      setCustomerOrderError('');
    } catch (error) {
      setCustomerOrderError(error instanceof Error ? error.message : 'Could not record cash payment.');
    }
  };

  const saveMenuItem = async (details: Partial<MenuItem> & { id?: string }) => {
    try {
      const path = details.id ? `/api/staff/menu/${encodeURIComponent(details.id)}` : '/api/staff/menu';
      const result = await apiRequest<{ item: MenuItem }>(path, {
        method: details.id ? 'PATCH' : 'POST',
        body: JSON.stringify(details),
      });
      const next = details.id
        ? menuItems.map((item) => item.id === result.item.id ? result.item : item)
        : [...menuItems, result.item];
      setMenuCatalog(next);
      setMenuItems(next);
      setToast(details.id ? 'Menu item updated' : 'New menu item added');
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not save the menu item.';
    }
  };

  const removeMenuItem = async (itemId: string) => {
    try {
      await apiRequest(`/api/staff/menu/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
      const next = menuItems.filter((item) => item.id !== itemId);
      setMenuCatalog(next);
      setMenuItems(next);
      setToast('Menu item removed');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not remove the menu item.');
    }
  };

  const createCustomerBill = async (sessionId: string) => {
    try {
      const result = await apiRequest<{ session: Session }>(`/api/staff/customer-orders/${sessionId}/bill`, {
        method: 'POST',
      });
      setCustomerSessions((current) => current.map((entry) => entry.id === result.session.id ? result.session : entry));
      setCustomerOrderError('');
    } catch (error) {
      setCustomerOrderError(error instanceof Error ? error.message : 'Could not prepare this bill.');
    }
  };

  const resetData = () => {
    dispatch({ type: 'RESET' });
    setResetOpen(false);
    setBillTable(null);
    setTableId(null);
    setView('floor');
    setToast('Data reset — starting records restored');
  };

  const signOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
    setRole(null);
    setAccountRole(null);
    setAccountName('');
    setStaff([]);
    setView('floor');
    setTableId(null);
    setBillTable(null);
    setCartOpen(false);
    }
  };

  const signIn = async (credentials: { username: string; password: string }) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await apiRequest<{ user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setAccountRole(result.user.role);
      setAccountName(result.user.name);
      setRole(result.user.role);
      if (result.user.role === 'admin') {
        const staffResult = await apiRequest<{ staff: StaffAccount[] }>('/api/staff');
        setStaff(staffResult.staff);
      } else {
        setStaff([]);
      }
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Sign in failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const setupAdmin = async (credentials: { setupToken: string; name: string; username: string; password: string }) => {
    setAuthBusy(true);
    setAuthError('');
    try {
      const result = await apiRequest<{ user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify(credentials),
      });
      setSetupRequired(false);
      setAccountRole(result.user.role);
      setAccountName(result.user.name);
      setRole(result.user.role);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Admin setup failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const acknowledgeWaiterAlert = async (alertId: string) => {
    try {
      const result = await apiRequest<{ alert: WaiterAlert }>(`/api/staff/waiter-alerts/${alertId}/acknowledge`, { method: 'POST' });
      setWaiterAlerts((current) => current.map((alert) => alert.id === result.alert.id ? result.alert : alert));
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not acknowledge the waiter call.');
    }
  };

  const printTicket = (order: Order) => setPrintDoc({ kind: 'ticket', order });
  const printBill = (entry: Session) => {
    if (!entry.bill) return;
    setPrintDoc({ kind: 'bill', session: entry });
  };

  return (
    <>
      <div className={isCustomerRoute ? 'app customer-app' : role ? 'app' : 'app auth-app'}>
        {!isCustomerRoute && role && accountRole ? <Header
          view={view}
          ticketCount={tickets.length}
          closedCount={state.history.length}
          role={role}
          accountRole={accountRole}
          accountName={accountName}
          onRoleChange={(next) => setRole(next)}
          onNavigate={navigate}
          onReset={() => setResetOpen(true)}
          onSignOut={signOut}
        /> : null}

        <main className="page">
          {isCustomerRoute ? <CustomerOrderPage tableId={customerTableId} /> : null}
          {!isCustomerRoute && authLoading ? <div className="login-view"><p>Checking secure sign-in…</p></div> : null}
          {!isCustomerRoute && !authLoading && !role ? <LoginView setupRequired={setupRequired} setupEnabled={setupEnabled} setupTokenRequired={setupTokenRequired} busy={authBusy} error={authError} onLogin={signIn} onSetup={setupAdmin} /> : null}

          {!isCustomerRoute && role && accountRole && role !== 'waiter' ? (
            <RoleDashboard
              role={role}
              accountRole={accountRole}
              active={state.active}
              history={state.history}
              tickets={tickets.filter((ticket) => !ticket.closed).map((ticket) => ticket.order)}
              staff={staff}
              customerSessions={customerSessions}
              waiterAlerts={waiterAlerts}
              onAcknowledgeWaiterAlert={acknowledgeWaiterAlert}
              customerOrderError={customerOrderError}
              menuItems={menuItems}
              onSaveMenuItem={saveMenuItem}
              onRemoveMenuItem={removeMenuItem}
              now={now}
              onOpenWaiter={() => { if (accountRole === 'admin') { setRole('waiter'); navigate('floor'); } }}
              onShowTickets={() => { if (accountRole === 'admin') { setRole('waiter'); setView('tickets'); } }}
              onShowHistory={() => { if (accountRole === 'admin') { setRole('waiter'); setView('history'); } }}
              onOpenBill={(id) => { if (accountRole === 'admin' || accountRole === 'cashier') setBillTable(id); }}
              onCreateBill={(id) => { if (accountRole === 'admin' || accountRole === 'cashier') { dispatch({ type: 'CREATE_BILL', tableId: id }); setBillTable(id); } }}
              onPrintTicket={printTicket}
              onUpdateOrderStatus={(id, orderId, status) => { if (accountRole === 'admin' || accountRole === 'kitchen') dispatch({ type: 'UPDATE_ORDER_STATUS', tableId: id, orderId, status }); }}
              onAssignRider={(id, orderId, rider) => { if (accountRole === 'admin' || accountRole === 'delivery') dispatch({ type: 'SET_ORDER_RIDER', tableId: id, orderId, rider }); }}
              onPlaceDeliveryOrder={(details) => {
                if (accountRole !== 'admin' && accountRole !== 'customer') return;
                dispatch({ type: 'CREATE_CUSTOMER_ORDER', ...details });
                setToast(`Delivery order placed · ${state.orderSeq + 1} · ${details.paymentChoice}`);
              }}
              onAddStaff={async (details) => {
                if (accountRole !== 'admin' || role !== 'admin') return 'Admin access required.';
                try {
                  const result = await apiRequest<{ staff: StaffAccount }>('/api/staff', {
                    method: 'POST',
                    body: JSON.stringify(details),
                  });
                  setStaff((current) => [...current, result.staff]);
                  setToast(`${details.name} added as ${details.role}`);
                  return null;
                } catch (error) {
                  return error instanceof Error ? error.message : 'Could not add staff account.';
                }
              }}
              onRemoveStaff={async (staffId) => {
                if (accountRole !== 'admin' || role !== 'admin') return;
                await apiRequest(`/api/staff/${staffId}`, { method: 'DELETE' });
                setStaff((current) => current.filter((member) => member.id !== staffId));
              }}
              onUpdateCustomerOrderStatus={(orderId, status) => void updateCustomerOrderStatus(orderId, status)}
              onConfirmCustomerCashPayment={(sessionId) => void confirmCustomerCashPayment(sessionId)}
              onCreateCustomerBill={(sessionId) => void createCustomerBill(sessionId)}
              onPrintCustomerBill={(entry) => setPrintDoc({ kind: 'bill', session: entry })}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'floor' ? (
            <FloorView
              active={state.active}
              history={state.history}
              customerSessions={customerSessions}
              waiterAlerts={waiterAlerts}
              onAcknowledgeWaiterAlert={acknowledgeWaiterAlert}
              now={now}
              onOpen={openTable}
              onShowTickets={() => setView('tickets')}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'order' && session && table ? (
            <OrderView
              table={table}
              session={session}
              cart={cart}
              cartNote={cartNote}
              dispatch={dispatch}
              now={now}
              onBack={() => navigate('floor')}
              onAdd={addItem}
              onSubmit={submitOrder}
              onRequestBill={requestBill}
              onViewBill={() => setBillTable(table.id)}
              onCancelBill={cancelBill}
              onPrintTicket={printTicket}
              onShowTickets={() => setView('tickets')}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'order' && !session ? (
            <div className="empty-state empty-large">
              <span aria-hidden="true">🍽️</span>
              <p>That table session is closed</p>
              <small>Payment was confirmed, so the table is available again.</small>
              <button type="button" className="btn btn-primary" onClick={() => navigate('floor')}>
                Back to floor plan
              </button>
            </div>
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'tickets' ? (
            <TicketsView
              tickets={tickets}
              onPrint={printTicket}
              onShowFloor={() => navigate('floor')}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'history' ? (
            <HistoryView
              sessions={state.history}
              onPrint={printBill}
              onShowFloor={() => navigate('floor')}
            />
          ) : null}
        </main>

        {!isCustomerRoute ? <footer className="app-foot">
          <p>
            <strong>Operations workspace</strong> — legacy waiter orders remain in browser storage;
            QR/online customer tickets are stored in SQLite. Cash can be recorded, but JazzCash
            checkout is not configured.
          </p>
          <p>Gillani Hotel and Restaurant · Gulberg III, Lahore · sample data</p>
        </footer> : null}

        {!isCustomerRoute && view === 'order' && cartCount > 0 ? (
          <button
            type="button"
            className="mobile-cart-bar"
            onClick={() => setCartOpen(true)}
            aria-label="Review current order"
          >
            <span>
              <strong>{cartCount} items</strong>
              <small>{formatMoney(cartSubtotal(cart))}</small>
            </span>
            <span className="mobile-cart-cta">Review order →</span>
          </button>
        ) : null}
      </div>

      {cartOpen && tableId && table ? (
        <Modal
          title="Current order"
          subtitle={`Table ${tableId} · new kitchen ticket`}
          onClose={() => setCartOpen(false)}
          footer={
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setCartOpen(false)}>
                Keep ordering
              </button>
              <button
                type="button"
                className="btn btn-gold"
                disabled={!session || session.orders.length === 0 || cart.length > 0 || Boolean(session?.bill)}
                onClick={() => {
                  setCartOpen(false);
                  requestBill();
                }}
              >
                Request consolidated bill
              </button>
            </div>
          }
        >
          <CartPanel
            tableId={tableId}
            cart={cart}
            cartNote={cartNote}
            session={session}
            dispatch={dispatch}
            onSubmit={submitOrder}
            onViewBill={() => {
              setCartOpen(false);
              setBillTable(tableId);
            }}
            onCancelBill={cancelBill}
          />
        </Modal>
      ) : null}

      {billSession ? (
        <BillModal
          session={billSession}
          onClose={() => setBillTable(null)}
          onConfirm={confirmPayment}
          onPrint={() => printBill(billSession)}
        />
      ) : null}

      {resetOpen ? (
        <ConfirmDialog onCancel={() => setResetOpen(false)} onConfirm={resetData} />
      ) : null}

      {toast ? (
        <div className="toast" role="status">
          {toast}
        </div>
      ) : null}

      <PrintArea doc={printDoc} />
    </>
  );
}
