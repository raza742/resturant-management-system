import { useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CATEGORIES, RESTAURANT, TABLES } from '../data';
import { formatMoney, formatTime, minutesSince } from '../lib';
import { orderTotal, sessionSubtotal } from '../store';
import type { DashboardRole, MenuItem, Order, OrderStatus, Session, StaffAccount, StaffRole } from '../types';

interface WaiterAlert {
  id: string;
  tableId: string;
  message: string;
  status: 'pending' | 'acknowledged';
  requestedAt: number;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
}

interface RoleDashboardProps {
  role: Exclude<DashboardRole, 'waiter' | 'superadmin'>;
  accountRole: DashboardRole;
  active: Record<string, Session>;
  history: Session[];
  staff: StaffAccount[];
  customerSessions: Session[];
  waiterAlerts: WaiterAlert[];
  onAcknowledgeWaiterAlert: (alertId: string) => void;
  customerOrderError: string;
  menuItems: MenuItem[];
  onSaveMenuItem: (details: Partial<MenuItem> & { id?: string }) => Promise<string | null>;
  onRemoveMenuItem: (itemId: string) => void;
  now: number;
  onOpenWaiter: () => void;
  onShowTickets: () => void;
  onShowHistory: () => void;
  onOpenBill: (tableId: string) => void;
  onCreateBill: (tableId: string) => void;
  onPrintTicket: (order: Order) => void;
  onUpdateOrderStatus: (tableId: string, orderId: string, status: OrderStatus) => void;
  onAssignRider: (tableId: string, orderId: string, rider: string) => void;
  canAuthorizePayment?: boolean;
  onAddStaff: (details: { name: string; username: string; password: string; role: StaffRole }) => Promise<string | null>;
  onRemoveStaff: (staffId: string) => void;
  onUpdateCustomerOrderStatus: (orderId: string, status: OrderStatus) => void;
  onConfirmCustomerCashPayment: (sessionId: string) => void;
  onCreateCustomerBill: (sessionId: string) => void;
  onPrintCustomerBill: (session: Session) => void;
  onOpenCustomerTable?: (tableId: string) => void;
  onOpenQrGenerator?: () => void;
  kitchenAlertOrderIds?: string[];
  onDismissKitchenAlerts?: (orderIds: string[]) => void;
}

const roleTitles: Record<Exclude<DashboardRole, 'waiter' | 'superadmin'>, string> = {
  admin: 'Restaurant overview',
  kitchen: 'Kitchen queue',
  cashier: 'Cash counter',
  delivery: 'Delivery dispatch',
};

export function RoleDashboard({
  role,
  accountRole,
  active,
  history,
  staff,
  customerSessions,
  waiterAlerts,
  onAcknowledgeWaiterAlert,
  customerOrderError,
  menuItems,
  onSaveMenuItem,
  onRemoveMenuItem,
  now,
  onOpenWaiter,
  onShowTickets,
  onShowHistory,
  onOpenBill,
  onCreateBill,
  onPrintTicket,
  onUpdateOrderStatus,
  onAssignRider,
  canAuthorizePayment = false,
  onAddStaff,
  onRemoveStaff,
  onUpdateCustomerOrderStatus,
  onConfirmCustomerCashPayment,
  onCreateCustomerBill,
  onPrintCustomerBill,
  onOpenCustomerTable,
  onOpenQrGenerator,
  kitchenAlertOrderIds = [],
  onDismissKitchenAlerts,
}: RoleDashboardProps) {
  const [staffName, setStaffName] = useState('');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('waiter');
  const [staffError, setStaffError] = useState('');
  const [showTableQrs, setShowTableQrs] = useState(false);
  const [editingMenuId, setEditingMenuId] = useState<string | null>(null);
  const [menuName, setMenuName] = useState('');
  const [menuCategory, setMenuCategory] = useState<MenuItem['category']>('Burgers');
  const [menuPrice, setMenuPrice] = useState('');
  const [menuDescription, setMenuDescription] = useState('');
  const [menuImage, setMenuImage] = useState('');
  const [menuEmoji, setMenuEmoji] = useState('');
  const [menuTag, setMenuTag] = useState('');
  const [menuError, setMenuError] = useState('');
  const publicAppUrl = (import.meta.env.VITE_PUBLIC_APP_URL || window.location.origin).replace(/\/$/, '');
  const sessions = Object.values(active);
  const unpaidQrSessions = customerSessions.filter((entry) => !entry.payment);
  const paidQrSessions = customerSessions.filter((entry) => Boolean(entry.payment));
  const openOrders = [
    ...sessions.flatMap((session) => session.orders),
    ...unpaidQrSessions.flatMap((session) => session.orders),
  ];
  const deliverySessions = sessions.filter((session) => session.serviceType === 'delivery');
  const deliveryStaff = staff.filter((member) => member.role === 'delivery');
  const dineInSessions = sessions.filter((session) => session.serviceType !== 'delivery');
  const pendingBills = sessions.filter((session) => session.bill);
  const sales =
    history.reduce((sum, session) => sum + (session.payment?.amount ?? 0), 0) +
    paidQrSessions.reduce((sum, session) => sum + (session.payment?.amount ?? 0), 0);

  const resetMenuForm = () => {
    setEditingMenuId(null);
    setMenuName('');
    setMenuCategory('Burgers');
    setMenuPrice('');
    setMenuDescription('');
    setMenuImage('');
    setMenuEmoji('');
    setMenuTag('');
    setMenuError('');
  };

  const editMenuItem = (item: MenuItem) => {
    setEditingMenuId(item.id);
    setMenuName(item.name);
    setMenuCategory(item.category);
    setMenuPrice(String(item.price));
    setMenuDescription(item.desc);
    setMenuImage(item.image);
    setMenuEmoji(item.emoji);
    setMenuTag(item.tag ?? '');
    setMenuError('');
  };

  const submitMenuItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const price = Number(menuPrice);
    if (!menuName.trim() || !menuDescription.trim() || !menuImage.trim()) {
      setMenuError('Name, description and image are required.');
      return;
    }
    const error = await onSaveMenuItem({
      id: editingMenuId ?? undefined,
      name: menuName,
      category: menuCategory,
      price,
      desc: menuDescription,
      image: menuImage,
      emoji: menuEmoji,
      tag: menuTag,
    });
    if (error) setMenuError(error);
    else resetMenuForm();
  };

  const uploadMenuImage = (file?: File) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setMenuError('Choose a JPG, PNG or WebP image.');
      return;
    }
    if (file.size > 900_000) {
      setMenuError('Image must be smaller than 900 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setMenuImage(String(reader.result ?? ''));
    reader.readAsDataURL(file);
  };

  const submitStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (staff.some((member) => member.username.toLowerCase() === staffUsername.trim().toLowerCase())) {
      setStaffError('Username already exists.');
      return;
    }
    const error = await onAddStaff({ name: staffName, username: staffUsername, password: staffPassword, role: staffRole });
    if (!error) {
      setStaffName('');
      setStaffUsername('');
      setStaffPassword('');
      setStaffRole('waiter');
      setStaffError('');
    } else {
      setStaffError(error);
    }
  };

  return (
    <div className={`role-dashboard role-${role}`}>
      <section className="page-intro role-intro">
        <div>
          <p className="eyebrow">{RESTAURANT.name} · Shared operations</p>
          <h2>{roleTitles[role]}</h2>
          <p className="lead">{roleCopy[role]}</p>
        </div>
        <span className="status-pill status-pill-dark">Operations</span>
      </section>

      {role === 'admin' ? (
        <>
          {waiterAlerts.some((alert) => alert.status === 'pending') ? (
            <section className="role-section waiter-call-panel">
              <SectionHeading title="🔔 Waiter calls" />
              <div className="waiter-alert-list">
                {waiterAlerts
                  .filter((alert) => alert.status === 'pending')
                  .map((alert) => (
                    <article className="waiter-alert-card" key={alert.id}>
                      <div>
                        <span className="eyebrow">
                          Table {alert.tableId} · {formatTime(alert.requestedAt)}
                        </span>
                        <h3>{alert.message}</h3>
                        <small>{minutesSince(alert.requestedAt, now)} min ago</small>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onAcknowledgeWaiterAlert(alert.id)}
                      >
                        Acknowledge
                      </button>
                    </article>
                  ))}
              </div>
            </section>
          ) : null}
          <div className="stat-grid">
            <Stat
              label="Active tables"
              value={`${dineInSessions.length + unpaidQrSessions.filter((s) => s.serviceType === 'dine-in').length}`}
              detail="Floor + live QR tables"
            />
            <Stat label="Kitchen orders" value={`${openOrders.length}`} detail="Floor & QR active tickets" />
            <Stat
              label="Sales collected"
              value={formatMoney(sales)}
              detail={`${history.length + paidQrSessions.length} settled sessions`}
            />
            <Stat
              label="Bills to collect"
              value={`${pendingBills.length + unpaidQrSessions.length}`}
              detail="Waiting at the counter"
            />
          </div>
          <CustomerOrderOperations
            role="admin"
            sessions={customerSessions}
            now={now}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
            kitchenAlertOrderIds={kitchenAlertOrderIds}
            onDismissKitchenAlerts={onDismissKitchenAlerts}
          />
          <section className="role-section menu-management">
            <SectionHeading title="Menu management" />
            <p className="role-muted">Edit dish details, upload or link a picture, and add new items. Changes appear across the QR menu and other dashboards.</p>
            <form className="menu-manager-form" onSubmit={submitMenuItem}>
              <label>Item name<input value={menuName} onChange={(event) => setMenuName(event.target.value)} maxLength={80} required /></label>
              <label>Category<select value={menuCategory} onChange={(event) => setMenuCategory(event.target.value as MenuItem['category'])}>{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></label>
              <label>Price (PKR)<input type="number" min="1" max="999999" value={menuPrice} onChange={(event) => setMenuPrice(event.target.value)} required /></label>
              <label>Description<textarea value={menuDescription} onChange={(event) => setMenuDescription(event.target.value)} maxLength={300} rows={3} required /></label>
              <label>Image URL or uploaded image<input value={menuImage.startsWith('data:image/') ? '' : menuImage} onChange={(event) => setMenuImage(event.target.value)} placeholder="https://... or /menu/item.jpg" /></label>
              <label>Upload picture<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => uploadMenuImage(event.target.files?.[0])} /></label>
              <label>Emoji<input value={menuEmoji} onChange={(event) => setMenuEmoji(event.target.value)} maxLength={8} placeholder="🍔" /></label>
              <label>Badge (optional)<input value={menuTag} onChange={(event) => setMenuTag(event.target.value)} maxLength={30} placeholder="Bestseller" /></label>
              {menuImage ? <div className="menu-manager-preview"><img src={menuImage} alt="Menu item preview" /></div> : null}
              {menuError ? <small className="staff-error" role="alert">{menuError}</small> : null}
              <div className="menu-manager-actions">
                <button className="btn btn-primary" type="submit">{editingMenuId ? 'Save changes' : 'Add menu item'}</button>
                {editingMenuId ? <button className="btn btn-outline" type="button" onClick={resetMenuForm}>Cancel edit</button> : null}
              </div>
            </form>
            <div className="menu-manager-list">
              {menuItems.map((item) => (
                <article className="menu-manager-row" key={item.id}>
                  <img src={item.image} alt="" />
                  <div><strong>{item.name}</strong><small>{item.category} · {formatMoney(item.price)}</small></div>
                  <div className="menu-manager-row-actions">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => editMenuItem(item)}>Edit</button>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => onRemoveMenuItem(item.id)}>Remove</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <section className="role-section table-qr-section">
            <SectionHeading
              title="Dine-in QR ordering"
              action={onOpenQrGenerator ? 'Open Printable QR Studio' : undefined}
              onAction={onOpenQrGenerator}
            />
            <p className="role-muted">Display, download PNG/SVG, or print table QR standees so guests can scan, recognize their table automatically, place orders, track kitchen progress, and call a waiter.</p>
            <div className="qr-quick-actions">
              {onOpenQrGenerator ? (
                <button type="button" className="btn btn-primary" onClick={onOpenQrGenerator}>
                  Open QR Code Generator &amp; Print View
                </button>
              ) : null}
              <button type="button" className="btn btn-outline" onClick={() => setShowTableQrs((visible) => !visible)}>
                {showTableQrs ? 'Hide quick preview' : 'Quick preview (T1–T10)'}
              </button>
            </div>
            {showTableQrs ? <div className="table-qr-grid">{TABLES.map((table) => {
              const url = `${publicAppUrl}/order?table=${encodeURIComponent(table.id)}`;
              return (
                <article className="table-qr-card" key={table.id}>
                  <QRCodeSVG value={url} size={148} includeMargin />
                  <strong>Table {table.id} · {table.zone}</strong>
                  <small>{table.seats} seats</small>
                  {onOpenCustomerTable ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => onOpenCustomerTable(table.id)}
                    >
                      Open {table.id} Guest Menu →
                    </button>
                  ) : (
                    <a href={url}>{url}</a>
                  )}
                </article>
              );
            })}</div> : null}
          </section>
          <section className="role-section">
            <SectionHeading title="Live floor activity" action="Open waiter workspace" onAction={onOpenWaiter} />
            <SessionList sessions={dineInSessions} now={now} onOpen={onOpenWaiter} />
          </section>
          <section className="role-section staff-management">
            <SectionHeading title="Team access" />
            <form className="staff-form" onSubmit={submitStaff}>
              <label>Full name<input value={staffName} onChange={(event) => setStaffName(event.target.value)} minLength={2} maxLength={80} required /></label>
              <label>Username<input value={staffUsername} onChange={(event) => setStaffUsername(event.target.value.replace(/\s/g, '').toLowerCase())} minLength={3} maxLength={32} required /></label>
              <label>Temporary password<input type="password" value={staffPassword} onChange={(event) => setStaffPassword(event.target.value)} minLength={6} autoComplete="new-password" required /><small>At least 6 characters.</small></label>
              <label>Dashboard<select value={staffRole} onChange={(event) => setStaffRole(event.target.value as StaffRole)}><option value="waiter">Waiter</option><option value="kitchen">Kitchen</option><option value="cashier">Accountant / Cashier</option><option value="delivery">Delivery</option></select></label>
              <button className="btn btn-primary" type="submit">Add staff account</button>
              {staffError ? <small className="staff-error" role="alert">{staffError}</small> : null}
            </form>
            <div className="staff-list" aria-label="Staff accounts">
              {staff.length ? staff.map((member) => <div className="staff-row" key={member.id}><span className="staff-avatar" aria-hidden="true">{member.name.slice(0, 1).toUpperCase()}</span><span className="staff-name"><strong>{member.name}</strong><small>@{member.username}</small></span><span className="staff-role-label">{staffRoleNames[member.role]}</span><button className="btn btn-outline btn-sm" type="button" onClick={() => onRemoveStaff(member.id)} aria-label={`Remove ${member.name}`}>Remove</button></div>) : <p className="role-muted">No staff accounts added yet.</p>}
            </div>
          </section>
        </>
      ) : null}

      {role === 'kitchen' ? (
        <KitchenWorkspace
          accountRole={accountRole}
          floorSessions={sessions}
          floorHistory={history}
          customerSessions={customerSessions}
          now={now}
          error={customerOrderError}
          onUpdateFloorStatus={onUpdateOrderStatus}
          onUpdateCustomerStatus={onUpdateCustomerOrderStatus}
          onPrintTicket={onPrintTicket}
          onShowTickets={onShowTickets}
          kitchenAlertOrderIds={kitchenAlertOrderIds}
          onDismissKitchenAlerts={onDismissKitchenAlerts}
        />
      ) : null}

      {role === 'cashier' ? (
        <>
          <CustomerOrderOperations
            role="cashier"
            sessions={customerSessions}
            now={now}
            error={customerOrderError}
            canAuthorizePayment={canAuthorizePayment}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
          />
          <div className="stat-grid">
            <Stat
              label="Awaiting payment"
              value={`${pendingBills.length + unpaidQrSessions.length}`}
              detail="Floor & QR table bills"
            />
            <Stat
              label="Collected today"
              value={formatMoney(sales)}
              detail={`${history.length + paidQrSessions.length} completed payments`}
            />
          </div>
          <section className="role-section"><SectionHeading title="Bills awaiting payment" action={accountRole === 'admin' || accountRole === 'superadmin' ? 'Payment history' : undefined} onAction={accountRole === 'admin' || accountRole === 'superadmin' ? onShowHistory : undefined} />{pendingBills.length ? <div className="role-order-list">{pendingBills.map((session) => <article className="role-order cashier-order" key={session.id}><div><span className="eyebrow">Table {session.tableId}</span><h3>{session.bill ? formatMoney(session.bill.total) : 'Bill pending'}</h3><p>{session.orders.length} orders · {session.bill?.itemCount ?? 0} items</p></div><button className="btn btn-primary" type="button" onClick={() => onOpenBill(session.tableId)}>{canAuthorizePayment ? 'Review & authorize' : 'View bill'}</button></article>)}</div> : <EmptyState title="No floor bills waiting" detail="Floor bills requested by waiters will appear here." action={accountRole === 'admin' || accountRole === 'superadmin' ? 'Open floor workspace' : undefined} onAction={accountRole === 'admin' || accountRole === 'superadmin' ? onOpenWaiter : undefined} />}</section>
          {sessions.filter((session) => !session.bill && session.orders.length).length ? <section className="role-section"><SectionHeading title="Ready to bill" />{sessions.filter((session) => !session.bill && session.orders.length).map((session) => <div className="role-ready-row" key={session.id}><span>Table {session.tableId}<small>{session.orders.length} orders · {formatMoney(sessionSubtotal(session))}</small></span><button className="btn btn-outline" type="button" onClick={() => onCreateBill(session.tableId)}>Prepare bill</button></div>)}</section> : null}
        </>
      ) : null}

      {role === 'delivery' ? (
        <>
          <CustomerOrderOperations
            role="delivery"
            sessions={customerSessions}
            now={now}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
          />
          <div className="stat-grid"><Stat label="Active dispatches" value={`${deliverySessions.filter((session) => session.orders.some((order) => order.status === 'Out for Delivery')).length}`} detail="Orders currently with riders" /><Stat label="Available riders" value={`${deliveryStaff.length}`} detail="Staff accounts assigned to delivery" /></div>
          <section className="role-section"><SectionHeading title="Dispatch queue" />{deliverySessions.length ? <div className="role-order-list">{deliverySessions.flatMap((session) => session.orders.map((order) => <article className="role-order" key={order.id}><div className="role-order-head"><div><span className="eyebrow">Order #{order.number} · {order.status}</span><h3>{session.customerName}</h3></div><time>{session.customerPhone}</time></div><p>{session.deliveryAddress}</p><ul>{order.lines.map((line) => <li key={line.itemId}><strong>{line.qty} × {line.name}</strong></li>)}</ul>{order.status === 'Ready' ? <label className="rider-select">Assign rider<select value={order.rider ?? ''} onChange={(event) => onAssignRider(session.tableId, order.id, event.target.value)}><option value="">{deliveryStaff.length ? 'Choose rider' : 'No delivery staff added'}</option>{deliveryStaff.map((member) => <option key={member.id} value={member.name}>{member.name}</option>)}</select></label> : null}{order.rider ? <p className="role-note">Rider: {order.rider}</p> : null}{order.status === 'Ready' ? <button className="btn btn-primary" type="button" disabled={!order.rider} onClick={() => onUpdateOrderStatus(session.tableId, order.id, 'Out for Delivery')}>Dispatch order</button> : null}{order.status === 'Out for Delivery' ? <button className="btn btn-primary" type="button" onClick={() => onUpdateOrderStatus(session.tableId, order.id, 'Delivered')}>Mark delivered</button> : null}{order.status === 'Delivered' ? <p className="paid-chip">Delivered · awaiting cashier settlement</p> : null}</article>))}</div> : <EmptyState title="No delivery orders yet" detail="Orders placed from the guest menu will appear here." />}</section>
        </>
      ) : null}
    </div>
  );
}

const roleCopy: Record<Exclude<DashboardRole, 'waiter' | 'superadmin'>, string> = {
  admin: 'A quick view of active service, kitchen workload and settled sales.',
  kitchen: 'Orders sent by the floor team, ready to print for the kitchen line.',
  cashier: 'Review requested bills, authorize customer payments and check settled sessions.',
  delivery: 'Assign riders, dispatch ready orders and confirm delivery handoff.',
};

const staffRoleNames: Record<StaffRole, string> = {
  kitchen: 'Kitchen',
  cashier: 'Accountant / Cashier',
  waiter: 'Waiter',
  delivery: 'Delivery',
};

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <article className="stat-card"><small>{label}</small><strong>{value}</strong><p>{detail}</p></article>;
}

function SectionHeading({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return <div className="role-section-heading"><h3>{title}</h3>{action && onAction ? <button className="link-btn" type="button" onClick={onAction}>{action}</button> : null}</div>;
}

function SessionList({ sessions, now, onOpen }: { sessions: Session[]; now: number; onOpen: () => void }) {
  return sessions.length ? <div className="role-session-list">{sessions.map((session) => <button type="button" key={session.id} onClick={onOpen}><span><strong>Table {session.tableId}</strong><small>{session.orders.length} orders · opened {Math.max(0, Math.floor((now - session.openedAt) / 60000))} min ago</small></span><strong>{formatMoney(sessionSubtotal(session))}</strong></button>)}</div> : <EmptyState title="No active tables" detail="Open the waiter workspace to seat guests." action="Open waiter workspace" onAction={onOpen} />;
}

function EmptyState({ title, detail, action, onAction }: { title: string; detail: string; action?: string; onAction?: () => void }) {
  return <div className="role-empty"><h3>{title}</h3><p>{detail}</p>{action && onAction ? <button className="btn btn-outline" type="button" onClick={onAction}>{action}</button> : null}</div>;
}

function liveSessionBillPreview(session: Session) {
  if (session.bill) return session.bill;
  const subtotal = session.orders.reduce((sum, order) => sum + orderTotal(order), 0);
  const service = Math.round(subtotal * 0.05);
  const grouped = new Map<string, { name: string; price: number; qty: number; note: string }>();
  for (const order of session.orders) {
    for (const line of order.lines) {
      const key = `${line.itemId}|${line.price}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += line.qty;
        if (line.note && !existing.note.includes(line.note)) {
          existing.note = existing.note ? `${existing.note} · ${line.note}` : line.note;
        }
      } else {
        grouped.set(key, { name: line.name, price: line.price, qty: line.qty, note: line.note });
      }
    }
  }
  const lines = [...grouped.values()];
  return {
    id: `preview-${session.id}`,
    number: 0,
    sessionId: session.id,
    tableId: session.tableId,
    createdAt: session.openedAt,
    lines,
    subtotal,
    service,
    total: subtotal + service,
    itemCount: lines.reduce((sum, line) => sum + line.qty, 0),
    orderNumbers: session.orders.map((order) => order.number),
  };
}

type KitchenFilter = 'active' | 'Confirmed' | 'Preparing' | 'Ready' | 'all';

interface UnifiedKitchenEntry {
  key: string;
  source: 'floor' | 'qr' | 'delivery';
  sourceLabel: string;
  session: Session;
  order: Order;
}

function KitchenWorkspace({
  accountRole,
  floorSessions,
  floorHistory,
  customerSessions,
  now,
  error,
  onUpdateFloorStatus,
  onUpdateCustomerStatus,
  onPrintTicket,
  onShowTickets,
  kitchenAlertOrderIds = [],
  onDismissKitchenAlerts,
}: {
  accountRole: DashboardRole;
  floorSessions: Session[];
  floorHistory: Session[];
  customerSessions: Session[];
  now: number;
  error: string;
  onUpdateFloorStatus: (tableId: string, orderId: string, status: OrderStatus) => void;
  onUpdateCustomerStatus: (orderId: string, status: OrderStatus) => void;
  onPrintTicket: (order: Order) => void;
  onShowTickets: () => void;
  kitchenAlertOrderIds?: string[];
  onDismissKitchenAlerts?: (orderIds: string[]) => void;
}) {
  const [filter, setFilter] = useState<KitchenFilter>('active');
  const [checkedLines, setCheckedLines] = useState<Record<string, boolean>>({});

  const unpaidCustomerSessions = customerSessions.filter((session) => !session.payment);
  const paidCustomerSessions = customerSessions.filter((session) => Boolean(session.payment));

  const allEntries: UnifiedKitchenEntry[] = [
    ...floorSessions.flatMap((session) =>
      session.orders.map((order) => ({
        key: `floor-${order.id}`,
        source: session.serviceType === 'delivery' ? ('delivery' as const) : ('floor' as const),
        sourceLabel:
          session.serviceType === 'delivery'
            ? `Delivery · ${session.customerName ?? 'Guest'}`
            : `Table ${session.tableId} · Floor Waiter`,
        session,
        order,
      })),
    ),
    ...unpaidCustomerSessions.flatMap((session) =>
      session.orders.map((order) => ({
        key: `qr-${order.id}`,
        source: session.serviceType === 'delivery' ? ('delivery' as const) : ('qr' as const),
        sourceLabel:
          session.serviceType === 'delivery'
            ? `Delivery · ${session.customerName ?? 'Online Guest'}`
            : `Table ${session.tableId} · QR Guest`,
        session,
        order,
      })),
    ),
  ].sort((a, b) => a.order.createdAt - b.order.createdAt);

  const confirmedCount = allEntries.filter((entry) => entry.order.status === 'Confirmed').length;
  const preparingCount = allEntries.filter((entry) => entry.order.status === 'Preparing').length;
  const readyCount = allEntries.filter((entry) => entry.order.status === 'Ready').length;
  const completedCount =
    allEntries.filter((entry) => ['Served', 'Out for Delivery', 'Delivered'].includes(entry.order.status)).length +
    floorHistory.reduce((sum, s) => sum + s.orders.length, 0) +
    paidCustomerSessions.reduce((sum, s) => sum + s.orders.length, 0);

  const filteredEntries = allEntries.filter((entry) => {
    if (filter === 'active') return entry.order.status === 'Confirmed' || entry.order.status === 'Preparing';
    if (filter === 'all') return true;
    return entry.order.status === filter;
  });

  const alertOrderSet = new Set(kitchenAlertOrderIds);
  const unreadAlerts = allEntries.filter(
    (entry) => entry.order.status === 'Confirmed' && alertOrderSet.has(entry.order.id),
  );

  const changeStatus = (entry: UnifiedKitchenEntry, nextStatus: OrderStatus) => {
    if (entry.source === 'floor') {
      onUpdateFloorStatus(entry.order.tableId, entry.order.id, nextStatus);
    } else {
      onUpdateCustomerStatus(entry.order.id, nextStatus);
    }
    if (alertOrderSet.has(entry.order.id) && onDismissKitchenAlerts) {
      onDismissKitchenAlerts([entry.order.id]);
    }
  };

  const toggleLine = (lineKey: string) => {
    setCheckedLines((current) => ({ ...current, [lineKey]: !current[lineKey] }));
  };

  return (
    <>
      <div className="stat-grid">
        <Stat label="New / Confirmed" value={`${confirmedCount}`} detail="Waiting to start cooking" />
        <Stat label="Preparing" value={`${preparingCount}`} detail="Currently on the line" />
        <Stat label="Ready for pickup" value={`${readyCount}`} detail="Waiting for waiter / rider" />
        <Stat label="Completed today" value={`${completedCount}`} detail="Served & settled orders" />
      </div>

      {unreadAlerts.length > 0 ? (
        <div className="persistent-alert-banner is-kitchen" role="region" aria-label="New kitchen order alerts">
          <div className="persistent-alert-head">
            <div className="persistent-alert-title-group">
              <span className="persistent-alert-badge badge-pulse-red">
                🍽️ {unreadAlerts.length} NEW ORDER{unreadAlerts.length === 1 ? '' : 'S'}
              </span>
              <strong>New orders waiting for kitchen confirmation</strong>
            </div>
            {onDismissKitchenAlerts ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => onDismissKitchenAlerts(unreadAlerts.map((entry) => entry.order.id))}
              >
                Clear all alerts
              </button>
            ) : null}
          </div>
          <div className="persistent-alert-chips">
            {unreadAlerts.map((entry) => (
              <div className="persistent-alert-chip" key={entry.key}>
                <span>
                  <strong>{entry.sourceLabel}</strong> · #{entry.order.number} ·{' '}
                  {formatTime(entry.order.createdAt)}
                </span>
                <div className="persistent-alert-chip-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => changeStatus(entry, 'Preparing')}
                  >
                    Start
                  </button>
                  {onDismissKitchenAlerts ? (
                    <button
                      type="button"
                      className="chip-dismiss-btn"
                      aria-label={`Dismiss alert for ticket #${entry.order.number}`}
                      onClick={() => onDismissKitchenAlerts([entry.order.id])}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="customer-order-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="role-toolbar kitchen-toolbar">
        <div className="qr-filter-group" role="tablist" aria-label="Kitchen ticket stage filter">
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'active'}
            className={filter === 'active' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
            onClick={() => setFilter('active')}
          >
            Active Queue ({confirmedCount + preparingCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'Confirmed'}
            className={filter === 'Confirmed' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
            onClick={() => setFilter('Confirmed')}
          >
            New ({confirmedCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'Preparing'}
            className={filter === 'Preparing' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
            onClick={() => setFilter('Preparing')}
          >
            Preparing ({preparingCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'Ready'}
            className={filter === 'Ready' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
            onClick={() => setFilter('Ready')}
          >
            Ready ({readyCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === 'all'}
            className={filter === 'all' ? 'qr-seg-btn is-active' : 'qr-seg-btn'}
            onClick={() => setFilter('all')}
          >
            All Active ({allEntries.length})
          </button>
        </div>

        {accountRole === 'admin' || accountRole === 'superadmin' ? (
          <button type="button" className="btn btn-outline btn-sm" onClick={onShowTickets}>
            Full ticket history
          </button>
        ) : null}
      </div>

      {filteredEntries.length ? (
        <div className="kitchen-kds-grid">
          {filteredEntries.map((entry) => {
            const { order, sourceLabel } = entry;
            const isUnread = alertOrderSet.has(order.id) && order.status === 'Confirmed';
            const elapsed = minutesSince(order.createdAt, now);
            return (
              <article
                className={
                  isUnread
                    ? 'role-order customer-kitchen-ticket is-unread-alert'
                    : 'role-order customer-kitchen-ticket'
                }
                key={entry.key}
              >
                <div className="role-order-head">
                  <div>
                    <span className="eyebrow">
                      {sourceLabel} · {formatTime(order.createdAt)} ({elapsed} min ago)
                    </span>
                    <h3>Ticket #{order.number}</h3>
                  </div>
                  <div className="ticket-badge-group">
                    {isUnread ? (
                      <span className="persistent-alert-badge badge-pulse-red">NEW ORDER</span>
                    ) : null}
                    <span className="order-status">{order.status}</span>
                  </div>
                </div>

                <ul className="kitchen-prep-lines">
                  {order.lines.map((line, index) => {
                    const lineKey = `${entry.key}-${index}`;
                    const checked = Boolean(checkedLines[lineKey]);
                    return (
                      <li key={lineKey} className={checked ? 'is-plated' : ''}>
                        <label className="kitchen-prep-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleLine(lineKey)}
                          />
                          <span>
                            <strong>
                              {line.qty} × {line.name}
                            </strong>
                            {line.note ? <small>{line.note}</small> : null}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>

                {order.note ? <p className="role-note">Order note: {order.note}</p> : null}

                <div className="customer-operation-actions">
                  {order.status === 'Confirmed' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => changeStatus(entry, 'Preparing')}
                      >
                        Start preparing
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => changeStatus(entry, 'Ready')}
                      >
                        Mark ready
                      </button>
                    </>
                  ) : null}
                  {order.status === 'Preparing' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => changeStatus(entry, 'Ready')}
                      >
                        Mark ready
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => changeStatus(entry, 'Confirmed')}
                      >
                        ← Back to New
                      </button>
                    </>
                  ) : null}
                  {order.status === 'Ready' ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => changeStatus(entry, 'Preparing')}
                      >
                        ← Reopen preparing
                      </button>
                      {(accountRole === 'admin' || accountRole === 'superadmin') && entry.session.serviceType !== 'delivery' ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => changeStatus(entry, 'Served')}
                        >
                          Mark served
                        </button>
                      ) : null}
                    </>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onPrintTicket(order)}
                  >
                    Print ticket
                  </button>
                  {isUnread && onDismissKitchenAlerts ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onDismissKitchenAlerts([order.id])}
                    >
                      Mark seen
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          title={filter === 'active' ? 'Kitchen queue is clear' : 'No tickets in this stage'}
          detail="New floor waiter orders and QR guest orders will appear here automatically."
          action={filter !== 'all' && allEntries.length > 0 ? 'Show all active orders' : undefined}
          onAction={filter !== 'all' && allEntries.length > 0 ? () => setFilter('all') : undefined}
        />
      )}
    </>
  );
}

function CustomerOrderOperations({
  role,
  sessions,
  now,
  error,
  canAuthorizePayment = false,
  onUpdateStatus,
  onCreateBill,
  onConfirmCash,
  onPrintBill,
  onPrintTicket,
  kitchenAlertOrderIds = [],
  onDismissKitchenAlerts,
}: {
  role: 'admin' | 'kitchen' | 'cashier' | 'delivery';
  sessions: Session[];
  now: number;
  error: string;
  canAuthorizePayment?: boolean;
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
  onCreateBill: (sessionId: string) => void;
  onConfirmCash: (sessionId: string) => void;
  onPrintBill: (session: Session) => void;
  onPrintTicket: (order: Order) => void;
  kitchenAlertOrderIds?: string[];
  onDismissKitchenAlerts?: (orderIds: string[]) => void;
}) {
  const pendingSessions = sessions.filter((session) => !session.payment);
  const kitchenTickets = pendingSessions.flatMap((session) =>
    session.orders
      .filter((order) => order.status === 'Confirmed' || order.status === 'Preparing')
      .map((order) => ({ session, order })),
  );
  const alertOrderSet = new Set(kitchenAlertOrderIds);
  const unreadKitchenAlerts = kitchenTickets.filter(({ order }) => alertOrderSet.has(order.id));
  const readyDineInTickets = pendingSessions.flatMap((session) =>
    session.serviceType === 'dine-in'
      ? session.orders
          .filter((order) => order.status === 'Ready')
          .map((order) => ({ session, order }))
      : [],
  );
  const deliveryTickets = pendingSessions.flatMap((session) =>
    session.serviceType === 'delivery'
      ? session.orders
          .filter((order) => order.status === 'Ready' || order.status === 'Out for Delivery')
          .map((order) => ({ session, order }))
      : [],
  );
  const title =
    role === 'kitchen'
      ? 'QR & online kitchen tickets'
      : role === 'cashier'
        ? 'QR & table customer bills'
        : role === 'delivery'
          ? 'Online delivery handoffs'
          : 'Live QR & online orders';

  return (
    <section className="role-section customer-operations">
      <SectionHeading title={title} />
      {role === 'kitchen' && unreadKitchenAlerts.length > 0 ? (
        <div className="persistent-alert-banner is-kitchen" role="region" aria-label="New QR order alerts">
          <div className="persistent-alert-head">
            <div className="persistent-alert-title-group">
              <span className="persistent-alert-badge badge-pulse-red">
                🍽️ {unreadKitchenAlerts.length} NEW QR ORDER{unreadKitchenAlerts.length === 1 ? '' : 'S'}
              </span>
              <strong>New table orders waiting for kitchen confirmation</strong>
            </div>
            {onDismissKitchenAlerts ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  onDismissKitchenAlerts(unreadKitchenAlerts.map((entry) => entry.order.id))
                }
              >
                Clear all alerts
              </button>
            ) : null}
          </div>
          <div className="persistent-alert-chips">
            {unreadKitchenAlerts.map(({ session, order }) => (
              <div className="persistent-alert-chip" key={order.id}>
                <span>
                  <strong>
                    {session.serviceType === 'dine-in'
                      ? `Table ${session.tableId}`
                      : `Delivery`}
                  </strong>{' '}
                  · #{order.number} · {formatTime(order.createdAt)}
                </span>
                <div className="persistent-alert-chip-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onUpdateStatus(order.id, 'Preparing')}
                  >
                    Start
                  </button>
                  {onDismissKitchenAlerts ? (
                    <button
                      type="button"
                      className="chip-dismiss-btn"
                      aria-label={`Dismiss alert for ticket #${order.number}`}
                      onClick={() => onDismissKitchenAlerts([order.id])}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
      {error ? (
        <p className="customer-order-error" role="alert">
          {error}
        </p>
      ) : null}

      {role === 'cashier' ? (
        pendingSessions.length ? (
          <div className="role-order-list">
            {pendingSessions.map((session) => {
              const billPreview = liveSessionBillPreview(session);
              return (
                <article className="role-order cashier-bill-card" key={session.id}>
                  <div className="role-order-head">
                    <div>
                      <span className="eyebrow">
                        {session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'} ·{' '}
                        {session.customerName} · {formatTime(session.openedAt)}
                      </span>
                      <h3>
                        {formatMoney(billPreview.total)}
                        {session.bill ? ` · Bill #${session.bill.number}` : ' · Running Bill'}
                      </h3>
                      <p>
                        {session.orders.length} ticket{session.orders.length === 1 ? '' : 's'} (
                        {session.orders.map((order) => `#${order.number}`).join(', ')}) ·{' '}
                        {billPreview.itemCount} items · {minutesSince(session.openedAt, now)} min ago
                      </p>
                    </div>
                    <span className="order-status">
                      {session.bill
                        ? session.paymentChoice ?? 'Bill Ready'
                        : 'Live Order'}
                    </span>
                  </div>

                  <ul className="cashier-bill-lines">
                    {billPreview.lines.map((line, index) => (
                      <li key={`${session.id}-line-${index}`}>
                        <span>
                          <strong>{line.qty} × {line.name}</strong>
                          {line.note ? <small>{line.note}</small> : null}
                        </span>
                        <span>{formatMoney(line.qty * line.price)}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="cashier-bill-breakdown">
                    <span>Subtotal: {formatMoney(billPreview.subtotal)}</span>
                    <span>Service (5%): {formatMoney(billPreview.service)}</span>
                    <strong>Total: {formatMoney(billPreview.total)}</strong>
                  </div>

                  <div className="customer-operation-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => onPrintBill(session)}
                    >
                      {session.bill ? `Print customer bill (#${session.bill.number})` : 'Issue & Print bill'}
                    </button>
                    {!session.bill ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => onCreateBill(session.id)}
                      >
                        Issue official bill
                      </button>
                    ) : null}
                    {canAuthorizePayment ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => onConfirmCash(session.id)}
                      >
                        Authorize &amp; collect cash ({formatMoney(billPreview.total)})
                      </button>
                    ) : (
                      <span className="cashier-lock-tag">
                        Cashier login required to authorize payment
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="role-muted">No unpaid QR or online customer bills right now.</p>
        )
      ) : role === 'kitchen' ? (
        <>
          {kitchenTickets.length ? (
            kitchenTickets.map(({ session, order }) => {
              const isUnreadAlert = alertOrderSet.has(order.id);
              return (
                <article
                  className={
                    isUnreadAlert
                      ? 'role-order customer-kitchen-ticket is-unread-alert'
                      : 'role-order customer-kitchen-ticket'
                  }
                  key={order.id}
                >
                  <div className="role-order-head">
                    <div>
                      <span className="eyebrow">
                        {session.serviceType === 'dine-in'
                          ? `Table ${session.tableId}`
                          : `Delivery · ${session.customerName}`}{' '}
                        · Received {formatTime(order.createdAt)} ({minutesSince(order.createdAt, now)} min ago)
                      </span>
                      <h3>Kitchen ticket #{order.number}</h3>
                    </div>
                    <div className="ticket-badge-group">
                      {isUnreadAlert ? (
                        <span className="persistent-alert-badge badge-pulse-red">NEW QR ORDER</span>
                      ) : null}
                      <span className="order-status">{order.status}</span>
                    </div>
                  </div>
                  <ul>
                    {order.lines.map((line, index) => (
                      <li key={`${order.id}-${index}`}>
                        <strong>
                          {line.qty} × {line.name}
                        </strong>
                        {line.note ? <small>{line.note}</small> : null}
                      </li>
                    ))}
                  </ul>
                  {order.note ? <p className="role-note">Order note: {order.note}</p> : null}
                  <div className="customer-operation-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => onPrintTicket(order)}
                    >
                      Print kitchen ticket
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        onUpdateStatus(order.id, order.status === 'Confirmed' ? 'Preparing' : 'Ready')
                      }
                    >
                      {order.status === 'Confirmed' ? 'Start preparing' : 'Mark ready'}
                    </button>
                    {isUnreadAlert && onDismissKitchenAlerts ? (
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => onDismissKitchenAlerts([order.id])}
                      >
                        Mark seen
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })
          ) : (
            <p className="role-muted">No customer tickets waiting in the kitchen.</p>
          )}
          {readyDineInTickets.length > 0 ? (
            <div className="kitchen-ready-strip">
              <h4>Ready for waiter pickup</h4>
              {readyDineInTickets.map(({ session, order }) => (
                <div className="role-ready-row" key={order.id}>
                  <span>
                    <strong>Table {session.tableId}</strong> · Ticket #{order.number}
                    <small>
                      Ready · {formatTime(order.createdAt)} ·{' '}
                      {order.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}
                    </small>
                  </span>
                  <span className="order-status">Waiting for waiter</span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : role === 'delivery' ? (
        deliveryTickets.length ? (
          deliveryTickets.map(({ session, order }) => (
            <article className="role-order" key={order.id}>
              <div className="role-order-head">
                <div>
                  <span className="eyebrow">
                    Delivery · {session.customerName} · {formatTime(order.createdAt)}
                  </span>
                  <h3>Order #{order.number}</h3>
                </div>
                <span className="order-status">{order.status}</span>
              </div>
              <p>
                {session.customerPhone} · {session.deliveryAddress}
              </p>
              <div className="customer-operation-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    onUpdateStatus(
                      order.id,
                      order.status === 'Ready' ? 'Out for Delivery' : 'Delivered',
                    )
                  }
                >
                  {order.status === 'Ready' ? 'Dispatch order' : 'Mark delivered'}
                </button>
              </div>
            </article>
          ))
        ) : (
          <p className="role-muted">No customer deliveries ready for handoff.</p>
        )
      ) : pendingSessions.length ? (
        <div className="role-order-list">
          {pendingSessions.map((session) => {
            const billPreview = liveSessionBillPreview(session);
            return (
              <article className="role-order admin-qr-order-card" key={session.id}>
                <div className="role-order-head">
                  <div>
                    <span className="eyebrow">
                      {session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'} ·{' '}
                      {session.customerName} · {formatTime(session.openedAt)} (
                      {minutesSince(session.openedAt, now)} min ago)
                    </span>
                    <h3>
                      {session.orders.length} ticket{session.orders.length === 1 ? '' : 's'} · Bill{' '}
                      {formatMoney(billPreview.total)}
                    </h3>
                  </div>
                  <span className="order-status">
                    {session.orders[session.orders.length - 1]?.status}
                  </span>
                </div>

                <ul>
                  {session.orders.map((order) => {
                    const nextStatus: OrderStatus | null =
                      order.status === 'Confirmed'
                        ? 'Preparing'
                        : order.status === 'Preparing'
                          ? 'Ready'
                          : order.status === 'Ready' && session.serviceType === 'dine-in'
                            ? 'Served'
                            : null;
                    const nextLabel =
                      nextStatus === 'Preparing'
                        ? 'Start preparing'
                        : nextStatus === 'Ready'
                          ? 'Mark ready'
                          : nextStatus === 'Served'
                            ? 'Mark served'
                            : null;
                    return (
                      <li key={order.id} className="qr-order-ticket-row">
                        <div className="qr-order-ticket-line">
                          <span>
                            <strong>#{order.number}</strong> ({order.status}) ·{' '}
                            {formatTime(order.createdAt)} —{' '}
                            {order.lines.map((line) => `${line.qty}× ${line.name}`).join(', ')}
                          </span>
                          <div className="qr-inline-actions">
                            {nextStatus && nextLabel ? (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => onUpdateStatus(order.id, nextStatus)}
                              >
                                {nextLabel}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => onPrintTicket(order)}
                            >
                              Print #{order.number}
                            </button>
                          </div>
                        </div>
                        {order.note ? <small>Note: {order.note}</small> : null}
                      </li>
                    );
                  })}
                </ul>

                <div className="cashier-bill-breakdown">
                  <span>Subtotal: {formatMoney(billPreview.subtotal)}</span>
                  <span>Service (5%): {formatMoney(billPreview.service)}</span>
                  <strong>Total: {formatMoney(billPreview.total)}</strong>
                </div>

                <div className="customer-operation-actions">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => onPrintBill(session)}
                  >
                    {session.bill ? `Print bill #${session.bill.number}` : 'Issue & Print bill'}
                  </button>
                  {!session.bill ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => onCreateBill(session.id)}
                    >
                      Issue bill
                    </button>
                  ) : null}
                  <span className="cashier-lock-tag">
                    Awaiting Cashier payment authorization
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <p className="role-muted">No active QR or online customer orders.</p>
      )}
    </section>
  );
}