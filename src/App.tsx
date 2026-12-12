import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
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
import { PrintPreviewModal } from './components/PrintPreviewModal';
import { QrGeneratorView } from './components/QrGeneratorView';
import { RoleDashboard } from './components/RoleDashboard';
import { TicketsView } from './components/TicketsView';
import { TABLES, setMenuCatalog } from './data';
import { formatMoney, formatTime } from './lib';
import {
  attachAudioUnlockListeners,
  isSoundEnabled,
  playNewOrderChime,
  playReadyChime,
  playWaiterBellChime,
  setSoundEnabled as persistSoundEnabled,
  unlockAndTestChime,
} from './sound';
import { cartSubtotal, loadState, reducer, saveState } from './store';
import type {
  Action,
  AdminTab,
  AppState,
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
  const [adminTab, setAdminTab] = useState<AdminTab>('overview');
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
  const [soundEnabled, setSoundEnabled] = useState(() => isSoundEnabled());
  const [dismissedKitchenOrderIds, setDismissedKitchenOrderIds] = useState<string[]>([]);
  const [dismissedWaiterOrderIds, setDismissedWaiterOrderIds] = useState<string[]>([]);
  const [routeLocation, setRouteLocation] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search,
  }));

  useEffect(() => {
    attachAudioUnlockListeners();
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRouteLocation({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateRoute = (nextPath: string) => {
    const targetUrl = new URL(nextPath, window.location.origin);
    window.history.pushState(null, '', `${targetUrl.pathname}${targetUrl.search}${targetUrl.hash}`);
    setRouteLocation({
      pathname: targetUrl.pathname,
      search: targetUrl.search,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const isCustomerRoute = routeLocation.pathname === '/order' || routeLocation.pathname === '/track';
  const customerTableId = new URLSearchParams(routeLocation.search).get('table') ?? '';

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
        if (result.user && ['admin', 'kitchen', 'cashier', 'waiter', 'delivery'].includes(result.user.role)) {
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

  const seenOrderStatusRef = useRef<Map<string, string>>(new Map());
  const seenAlertIdsRef = useRef<Set<string>>(new Set());
  const staffFeedInitializedRef = useRef(false);

  useEffect(() => {
    if (!accountRole) {
      staffFeedInitializedRef.current = false;
      seenOrderStatusRef.current = new Map();
      seenAlertIdsRef.current = new Set();
      return undefined;
    }
    let active = true;
    const refreshStaffData = async () => {
      try {
        const [sessionsResult, floorResult] = await Promise.all([
          apiRequest<{ sessions: Session[] }>('/api/staff/customer-orders'),
          apiRequest<{ state: AppState }>('/api/staff/floor-state'),
        ]);
        let alerts: WaiterAlert[] = [];
        if (['admin', 'cashier', 'waiter'].includes(accountRole)) {
          const alertsResult = await apiRequest<{ alerts: WaiterAlert[] }>('/api/staff/waiter-alerts');
          alerts = alertsResult.alerts;
        }
        if (!active) return;

        const nextOrderStatus = new Map<string, string>();
        const newOrderNotices: string[] = [];
        const readyDineInNotices: string[] = [];
        for (const sess of sessionsResult.sessions) {
          if (sess.payment) continue;
          const placeLabel = sess.serviceType === 'dine-in' ? `Table ${sess.tableId}` : `Delivery (${sess.customerName ?? 'Guest'})`;
          for (const ord of sess.orders) {
            nextOrderStatus.set(ord.id, ord.status);
            if (staffFeedInitializedRef.current) {
              const prevStatus = seenOrderStatusRef.current.get(ord.id);
              if (!prevStatus) {
                newOrderNotices.push(`New QR order #${ord.number} from ${placeLabel} at ${formatTime(ord.createdAt)}`);
              } else if (prevStatus !== 'Ready' && ord.status === 'Ready' && sess.serviceType === 'dine-in') {
                readyDineInNotices.push(`Order #${ord.number} for ${placeLabel} is Ready to serve`);
              }
            }
          }
        }
        for (const sess of Object.values(floorResult.state.active)) {
          const placeLabel = `Table ${sess.tableId}`;
          for (const ord of sess.orders) {
            nextOrderStatus.set(ord.id, ord.status);
            if (staffFeedInitializedRef.current) {
              const prevStatus = seenOrderStatusRef.current.get(ord.id);
              if (!prevStatus) {
                newOrderNotices.push(`New floor order #${ord.number} from ${placeLabel} at ${formatTime(ord.createdAt)}`);
              } else if (prevStatus !== 'Ready' && ord.status === 'Ready') {
                readyDineInNotices.push(`Floor order #${ord.number} for ${placeLabel} is Ready to serve`);
              }
            }
          }
        }

        const nextAlertIds = new Set<string>();
        const newAlertNotices: string[] = [];
        for (const alert of alerts) {
          if (alert.status === 'pending') {
            nextAlertIds.add(alert.id);
            if (staffFeedInitializedRef.current && !seenAlertIdsRef.current.has(alert.id)) {
              newAlertNotices.push(`Waiter call from Table ${alert.tableId} at ${formatTime(alert.requestedAt)}`);
            }
          }
        }

        if (staffFeedInitializedRef.current) {
          const hasNewCall = newAlertNotices.length > 0 && ['admin', 'cashier', 'waiter'].includes(accountRole);
          const hasNewOrder = newOrderNotices.length > 0 && ['admin', 'kitchen', 'cashier', 'waiter'].includes(accountRole);
          const hasReadyOrder = readyDineInNotices.length > 0 && ['admin', 'waiter'].includes(accountRole);

          if (hasNewCall) {
            playWaiterBellChime();
            setToast(newAlertNotices[0]);
          } else if (hasNewOrder) {
            playNewOrderChime();
            setToast(newOrderNotices[0]);
          } else if (hasReadyOrder) {
            playReadyChime();
            setToast(readyDineInNotices[0]);
          }
        }

        seenOrderStatusRef.current = nextOrderStatus;
        seenAlertIdsRef.current = nextAlertIds;
        staffFeedInitializedRef.current = true;

        dispatch({ type: 'SYNC_STATE', state: floorResult.state });
        setCustomerSessions(sessionsResult.sessions);
        setWaiterAlerts(alerts);
        setCustomerOrderError('');
      } catch (error) {
        if (active) setCustomerOrderError(error instanceof Error ? error.message : 'Customer orders could not be loaded.');
      }
    };
    void refreshStaffData();
    const interval = window.setInterval(() => void refreshStaffData(), 2500);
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

  const syncFloorAction = async (action: Action) => {
    dispatch(action);
    try {
      const result = await apiRequest<{ state: AppState }>('/api/staff/floor-action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      dispatch({ type: 'SYNC_STATE', state: result.state });
      return result.state;
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not save action.');
      return null;
    }
  };

  const openTable = (id: string) => {
    if (!state.active[id]) {
      void syncFloorAction({ type: 'OPEN_TABLE', tableId: id });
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
    const lines = cart.map((line) => ({
      itemId: line.itemId,
      qty: line.qty,
      note: line.note.trim(),
    }));
    const note = cartNote.trim();
    void syncFloorAction({ type: 'SUBMIT_ORDER', tableId, lines, note });
    setCartOpen(false);
    setToast(
      `Order ORD-${nextNumber} sent to kitchen · ${count} item${count === 1 ? '' : 's'} — now live in Kitchen`,
    );
  };

  const requestBill = () => {
    if (!tableId || !session) return;
    void syncFloorAction({ type: 'CREATE_BILL', tableId });
    setBillTable(tableId);
  };

  const cancelBill = () => {
    if (!tableId) return;
    void syncFloorAction({ type: 'VOID_BILL', tableId });
    setToast('Bill request cancelled — ordering reopened for this table');
  };

  const confirmPayment = (method: PaymentMethod) => {
    if (!billTable) return;
    if (accountRole !== 'cashier') {
      setToast('Only Cashier can authorize bill payments.');
      return;
    }
    void syncFloorAction({ type: 'CONFIRM_PAYMENT', tableId: billTable, method });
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
    if (accountRole !== 'cashier') {
      setToast('Only Cashier can authorize bill payments.');
      return;
    }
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
    void syncFloorAction({ type: 'RESET' });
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
    setAdminTab('overview');
    setTableId(null);
    setBillTable(null);
    setCartOpen(false);
    setDismissedKitchenOrderIds([]);
    setDismissedWaiterOrderIds([]);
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
  const printCustomerBill = async (entry: Session) => {
    if (entry.bill) {
      setPrintDoc({ kind: 'bill', session: entry });
      return;
    }
    try {
      const result = await apiRequest<{ session: Session }>(`/api/staff/customer-orders/${entry.id}/bill`, {
        method: 'POST',
      });
      setCustomerSessions((current) => current.map((item) => (item.id === result.session.id ? result.session : item)));
      setPrintDoc({ kind: 'bill', session: result.session });
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not prepare printable bill.');
    }
  };

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    persistSoundEnabled(next);
    if (next) {
      void unlockAndTestChime();
      setToast('Sound chimes enabled for QR orders & waiter bells');
    } else {
      setToast('Sound chimes muted');
    }
  };

  const dismissKitchenOrderAlerts = (orderIds: string[]) => {
    setDismissedKitchenOrderIds((current) => Array.from(new Set([...current, ...orderIds])));
  };

  const dismissWaiterOrderAlerts = (orderIds: string[]) => {
    setDismissedWaiterOrderIds((current) => Array.from(new Set([...current, ...orderIds])));
  };

  const kitchenAlertOrders = useMemo(() => {
    const dismissed = new Set(dismissedKitchenOrderIds);
    const qrAlerts = customerSessions
      .filter((entry) => !entry.payment)
      .flatMap((entry) =>
        entry.orders
          .filter((order) => order.status === 'Confirmed' && !dismissed.has(order.id))
          .map((order) => ({ session: entry, order })),
      );
    const floorAlerts = Object.values(state.active).flatMap((entry) =>
      entry.orders
        .filter((order) => order.status === 'Confirmed' && !dismissed.has(order.id))
        .map((order) => ({ session: entry, order })),
    );
    return [...qrAlerts, ...floorAlerts];
  }, [customerSessions, state.active, dismissedKitchenOrderIds]);

  const waiterAlertOrders = useMemo(() => {
    const dismissed = new Set(dismissedWaiterOrderIds);
    return customerSessions
      .filter((entry) => !entry.payment && entry.serviceType === 'dine-in')
      .flatMap((entry) =>
        entry.orders
          .filter(
            (order) =>
              (order.status === 'Confirmed' || order.status === 'Ready') &&
              !dismissed.has(order.id),
          )
          .map((order) => ({ session: entry, order })),
      );
  }, [customerSessions, dismissedWaiterOrderIds]);

  const pendingWaiterAlertCount = waiterAlerts.filter((alert) => alert.status === 'pending').length;
  const activeQrOrderCount = customerSessions
    .filter((entry) => !entry.payment)
    .reduce((sum, entry) => sum + entry.orders.length, 0);

  return (
    <>
      <div className={isCustomerRoute ? 'app customer-app' : role ? 'app' : 'app auth-app'}>
        {!isCustomerRoute && role && accountRole ? <Header
          view={view}
          adminTab={adminTab}
          onAdminTabChange={setAdminTab}
          ticketCount={tickets.length}
          closedCount={state.history.length}
          pendingAlertCount={pendingWaiterAlertCount}
          activeQrCount={activeQrOrderCount}
          kitchenAlertCount={kitchenAlertOrders.length}
          waiterOrderAlertCount={waiterAlertOrders.length}
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          role={role}
          accountRole={accountRole}
          accountName={accountName}
          onRoleChange={(next) => {
            setRole(next);
            if (next === 'admin') setAdminTab('overview');
          }}
          onNavigate={navigate}
          onReset={() => setResetOpen(true)}
          onSignOut={signOut}
        /> : null}

        <main className="page">
          {isCustomerRoute ? (
            <CustomerOrderPage
              tableId={customerTableId}
              menuItems={menuItems}
              onOpenStaffLogin={() => navigateRoute('/')}
            />
          ) : null}
          {!isCustomerRoute && authLoading ? <div className="login-view"><p>Checking secure sign-in…</p></div> : null}
          {!isCustomerRoute && !authLoading && !role ? (
            <LoginView
              setupRequired={setupRequired}
              setupEnabled={setupEnabled}
              setupTokenRequired={setupTokenRequired}
              busy={authBusy}
              error={authError}
              onLogin={signIn}
              onSetup={setupAdmin}
              onOpenCustomerMenu={() => navigateRoute('/order')}
            />
          ) : null}

          {!isCustomerRoute && role === 'admin' && accountRole === 'admin' && adminTab === 'qr-codes' ? (
            <QrGeneratorView
              onPrintQr={(payload) => setPrintDoc({ kind: 'qr', ...payload })}
              onOpenCustomerTable={(targetTable) => navigateRoute(`/order?table=${encodeURIComponent(targetTable)}`)}
              onBackToOverview={() => setAdminTab('overview')}
              onNotify={(message) => setToast(message)}
            />
          ) : null}

          {!isCustomerRoute && role && accountRole && role !== 'waiter' && !(role === 'admin' && adminTab === 'qr-codes') ? (
            <RoleDashboard
              role={role}
              accountRole={accountRole}
              active={state.active}
              history={state.history}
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
              onCreateBill={(id) => { if (accountRole === 'admin' || accountRole === 'cashier') { void syncFloorAction({ type: 'CREATE_BILL', tableId: id }); setBillTable(id); } }}
              onPrintTicket={printTicket}
              onUpdateOrderStatus={(id, orderId, status) => { if (accountRole === 'admin' || accountRole === 'kitchen') void syncFloorAction({ type: 'UPDATE_ORDER_STATUS', tableId: id, orderId, status }); }}
              onAssignRider={(id, orderId, rider) => { if (accountRole === 'admin' || accountRole === 'delivery') void syncFloorAction({ type: 'SET_ORDER_RIDER', tableId: id, orderId, rider }); }}
              canAuthorizePayment={accountRole === 'cashier'}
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
              onPrintCustomerBill={(entry) => void printCustomerBill(entry)}
              onOpenCustomerTable={(targetTable) => navigateRoute(`/order?table=${encodeURIComponent(targetTable)}`)}
              onOpenQrGenerator={() => {
                setAdminTab('qr-codes');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              kitchenAlertOrderIds={kitchenAlertOrders.map((entry) => entry.order.id)}
              onDismissKitchenAlerts={dismissKitchenOrderAlerts}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'floor' ? (
            <FloorView
              active={state.active}
              history={state.history}
              customerSessions={customerSessions}
              waiterAlerts={waiterAlerts}
              waiterAlertOrderIds={waiterAlertOrders.map((entry) => entry.order.id)}
              onDismissWaiterOrderAlerts={dismissWaiterOrderAlerts}
              onAcknowledgeWaiterAlert={acknowledgeWaiterAlert}
              onUpdateCustomerOrderStatus={(orderId, status) => void updateCustomerOrderStatus(orderId, status)}
              now={now}
              onOpen={openTable}
              onShowTickets={() => setView('tickets')}
            />
          ) : null}

          {!isCustomerRoute && role === 'waiter' && view === 'order' && session && table ? (
            <OrderView
              table={table}
              session={session}
              customerSessions={customerSessions.filter(
                (entry) => entry.serviceType === 'dine-in' && entry.tableId === table.id && !entry.payment,
              )}
              waiterAlerts={waiterAlerts}
              waiterAlertOrders={waiterAlertOrders}
              onAcknowledgeWaiterAlert={acknowledgeWaiterAlert}
              onDismissWaiterOrderAlerts={dismissWaiterOrderAlerts}
              onUpdateCustomerOrderStatus={(orderId, status) => void updateCustomerOrderStatus(orderId, status)}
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
              onUpdateFloorOrderStatus={(orderId, status) =>
                void syncFloorAction({ type: 'UPDATE_ORDER_STATUS', tableId: table.id, orderId, status })
              }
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
              customerSessions={customerSessions}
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
            <strong>Operations workspace</strong> — floor orders, kitchen status, QR tickets, and
            billing records sync via SQLite.
          </p>
          <p>Gillani Hotel and Restaurant · Gulberg III, Lahore</p>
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
          canAuthorizePayment={accountRole === 'cashier'}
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

      {printDoc ? (
        <PrintPreviewModal
          doc={printDoc}
          onClose={() => setPrintDoc(null)}
          onNotify={(message) => setToast(message)}
        />
      ) : null}

      <PrintArea doc={printDoc} />
    </>
  );
}
