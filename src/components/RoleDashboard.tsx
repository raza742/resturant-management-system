import { useState, type FormEvent } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CATEGORIES, MENU, TABLES } from '../data';
import { formatMoney, formatTime } from '../lib';
import { sessionSubtotal } from '../store';
import type { DashboardRole, MenuItem, Order, OrderLine, OrderStatus, Session, StaffAccount, StaffRole } from '../types';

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
  role: Exclude<DashboardRole, 'waiter'>;
  accountRole: DashboardRole;
  active: Record<string, Session>;
  history: Session[];
  tickets: Order[];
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
  onPlaceDeliveryOrder: (details: { name: string; phone: string; address: string; paymentChoice: 'Cash on Delivery' | 'Online'; lines: OrderLine[] }) => void;
  onAddStaff: (details: { name: string; username: string; password: string; role: StaffRole }) => Promise<string | null>;
  onRemoveStaff: (staffId: string) => void;
  onUpdateCustomerOrderStatus: (orderId: string, status: OrderStatus) => void;
  onConfirmCustomerCashPayment: (sessionId: string) => void;
  onCreateCustomerBill: (sessionId: string) => void;
  onPrintCustomerBill: (session: Session) => void;
}

const roleTitles: Record<Exclude<DashboardRole, 'waiter'>, string> = {
  admin: 'Restaurant overview',
  kitchen: 'Kitchen queue',
  customer: 'Explore the menu',
  cashier: 'Cash counter',
  delivery: 'Delivery dispatch',
};

export function RoleDashboard({
  role,
  accountRole,
  active,
  history,
  tickets,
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
  onPlaceDeliveryOrder,
  onAddStaff,
  onRemoveStaff,
  onUpdateCustomerOrderStatus,
  onConfirmCustomerCashPayment,
  onCreateCustomerBill,
  onPrintCustomerBill,
}: RoleDashboardProps) {
  const [query, setQuery] = useState('');
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentChoice, setPaymentChoice] = useState<'Cash on Delivery' | 'Online'>('Cash on Delivery');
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
  const openOrders = sessions.flatMap((session) => session.orders);
  const kitchenQueue = tickets.filter((order) => order.status === 'Confirmed' || order.status === 'Preparing');
  const deliverySessions = sessions.filter((session) => session.serviceType === 'delivery');
  const deliveryStaff = staff.filter((member) => member.role === 'delivery');
  const completedDeliveries = history.filter((session) => session.serviceType === 'delivery');
  const dineInSessions = sessions.filter((session) => session.serviceType !== 'delivery');
  const pendingBills = sessions.filter((session) => session.bill);
  const sales = history.reduce((sum, session) => sum + (session.payment?.amount ?? 0), 0);
  const basketLines = MENU.flatMap((item) => {
    const qty = basket[item.id] ?? 0;
    return qty ? [{ itemId: item.id, name: item.name, price: item.price, qty, note: '' }] : [];
  });
  const basketTotal = basketLines.reduce((sum, line) => sum + line.price * line.qty, 0);

  const placeCustomerOrder = () => {
    onPlaceDeliveryOrder({
      name: customerName,
      phone: customerPhone,
      address: deliveryAddress,
      paymentChoice,
      lines: basketLines,
    });
    setBasket({});
  };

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
          <p className="eyebrow">Gillani Hotel and Restaurant · Shared operations</p>
          <h2>{roleTitles[role]}</h2>
          <p className="lead">{roleCopy[role]}</p>
        </div>
        <span className="status-pill status-pill-dark">Operations</span>
      </section>

      {role === 'admin' ? (
        <>
          {waiterAlerts.some((alert) => alert.status === 'pending') ? (
            <section className="role-section waiter-call-panel">
              <SectionHeading title="Waiter calls" />
              <div className="waiter-alert-list">{waiterAlerts.filter((alert) => alert.status === 'pending').map((alert) => (
                <article className="waiter-alert-card" key={alert.id}><div><span className="eyebrow">Table {alert.tableId}</span><h3>{alert.message}</h3><small>{formatTime(alert.requestedAt)}</small></div><button type="button" className="btn btn-primary" onClick={() => onAcknowledgeWaiterAlert(alert.id)}>Acknowledge</button></article>
              ))}</div>
            </section>
          ) : null}
          <div className="stat-grid">
            <Stat label="Active tables" value={`${dineInSessions.length}`} detail="Across the dining floor" />
            <Stat label="Kitchen orders" value={`${openOrders.length}`} detail="Orders in active sessions" />
            <Stat label="Sales collected" value={formatMoney(sales)} detail={`${history.length} settled sessions`} />
            <Stat label="Bills to collect" value={`${pendingBills.length}`} detail="Waiting at the counter" />
          </div>
          <CustomerOrderOperations
            role="admin"
            sessions={customerSessions}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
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
            <SectionHeading title="Dine-in QR ordering" />
            <p className="role-muted">Display or print a table QR so guests can order and track only their own tickets.</p>
            <button type="button" className="btn btn-outline" onClick={() => setShowTableQrs((visible) => !visible)}>
              {showTableQrs ? 'Hide table QR codes' : 'Show table QR codes'}
            </button>
            {showTableQrs ? <div className="table-qr-grid">{TABLES.map((table) => {
              const url = `${publicAppUrl}/order?table=${encodeURIComponent(table.id)}`;
              return <article className="table-qr-card" key={table.id}><QRCodeSVG value={url} size={148} includeMargin /><strong>Table {table.id}</strong><a href={url}>{url}</a></article>;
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
        <>
          <CustomerOrderOperations
            role="kitchen"
            sessions={customerSessions}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
          />
          <div className="role-toolbar"><span><strong>{kitchenQueue.length}</strong> active orders</span>{accountRole === 'admin' ? <button className="btn btn-outline" type="button" onClick={onShowTickets}>Full ticket history</button> : null}</div>
          {kitchenQueue.length ? <div className="role-order-list">{kitchenQueue.map((order) => <article className="role-order" key={order.id}><div className="role-order-head"><div><span className="eyebrow">{order.tableId.startsWith('WEB-') ? 'Delivery' : `Table ${order.tableId}`}</span><h3>Order #{order.number}</h3></div><span className="order-status">{order.status}</span></div><time>{formatTime(order.createdAt)}</time><ul>{order.lines.map((line, index) => <li key={`${order.id}-${index}`}><strong>{line.qty} × {line.name}</strong>{line.note ? <small>{line.note}</small> : null}</li>)}</ul>{order.note ? <p className="role-note">{order.note}</p> : null}<button className="btn btn-primary" type="button" onClick={() => onUpdateOrderStatus(order.tableId, order.id, order.status === 'Confirmed' ? 'Preparing' : 'Ready')}>{order.status === 'Confirmed' ? 'Start preparing' : 'Mark ready'}</button><button className="btn btn-outline" type="button" onClick={() => onPrintTicket(order)}>Print kitchen ticket</button></article>)}</div> : <EmptyState title="Kitchen is clear" detail="New waiter orders will appear here." />}
        </>
      ) : null}

      {role === 'customer' ? (
        <>
          <div className="customer-tools"><label htmlFor="menu-search">Search menu</label><input id="menu-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Try pizza, burger, drinks..." /></div>
          <div className="customer-layout"><div className="customer-menu">{MENU.filter((item) => `${item.name} ${item.category} ${item.desc}`.toLowerCase().includes(query.toLowerCase())).map((item) => <article className="customer-menu-item" key={item.id}><img src={item.image} alt="" /><div><small>{item.category}</small><h3>{item.name}</h3><p>{item.desc}</p><strong>{formatMoney(item.price)}</strong><button className="btn btn-outline" type="button" onClick={() => setBasket((current) => ({ ...current, [item.id]: (current[item.id] ?? 0) + 1 }))}>{basket[item.id] ? `Add another · ${basket[item.id]} in basket` : 'Add to basket'}</button></div></article>)}</div><aside className="customer-checkout"><h3>Your order</h3>{basketLines.length ? <ul className="checkout-lines">{basketLines.map((line) => <li key={line.itemId}><span>{line.qty} × {line.name}<small>{formatMoney(line.price * line.qty)}</small></span><button type="button" aria-label={`Remove one ${line.name}`} onClick={() => setBasket((current) => ({ ...current, [line.itemId]: Math.max(0, (current[line.itemId] ?? 0) - 1) }))}>−</button></li>)}</ul> : <p className="role-muted">Your basket is empty.</p>}<strong className="checkout-total">Total <span>{formatMoney(basketTotal)}</span></strong><label>Full name<input value={customerName} onChange={(event) => setCustomerName(event.target.value)} autoComplete="name" /></label><label>Phone<input value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} autoComplete="tel" /></label><label>Delivery address<input value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} autoComplete="street-address" /></label><label>Payment<select value={paymentChoice} onChange={(event) => setPaymentChoice(event.target.value as 'Cash on Delivery' | 'Online')}><option>Cash on Delivery</option><option>Online</option></select></label><button className="btn btn-primary btn-wide" type="button" disabled={!basketLines.length || !customerName.trim() || !customerPhone.trim() || !deliveryAddress.trim()} onClick={placeCustomerOrder}>Place order</button><small>4 km zone validation and online payments require live location and gateway integrations.</small></aside></div>
          {deliverySessions.length || completedDeliveries.length ? <section className="role-section"><SectionHeading title="Track delivery orders" />{[...deliverySessions, ...completedDeliveries].map((session) => session.orders.map((order) => <div className="role-ready-row" key={order.id}><span>#{order.number} · {order.status}<small>{session.customerName} · {session.deliveryAddress}</small></span><strong>{session.paymentChoice ?? session.payment?.method}</strong></div>))}</section> : null}
        </>
      ) : null}

      {role === 'cashier' ? (
        <>
          {waiterAlerts.some((alert) => alert.status === 'pending') ? (
            <section className="role-section waiter-call-panel"><SectionHeading title="Waiter calls" /><div className="waiter-alert-list">{waiterAlerts.filter((alert) => alert.status === 'pending').map((alert) => <article className="waiter-alert-card" key={alert.id}><div><span className="eyebrow">Table {alert.tableId}</span><h3>{alert.message}</h3><small>{formatTime(alert.requestedAt)}</small></div><button type="button" className="btn btn-primary" onClick={() => onAcknowledgeWaiterAlert(alert.id)}>Acknowledge</button></article>)}</div></section>
          ) : null}
          <CustomerOrderOperations
            role="cashier"
            sessions={customerSessions}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
          />
          <div className="stat-grid"><Stat label="Awaiting payment" value={`${pendingBills.length}`} detail="Bills requested by floor staff" /><Stat label="Collected today" value={formatMoney(sales)} detail={`${history.length} completed payments`} /></div>
          <section className="role-section"><SectionHeading title="Bills awaiting payment" action={accountRole === 'admin' ? 'Payment history' : undefined} onAction={accountRole === 'admin' ? onShowHistory : undefined} />{pendingBills.length ? <div className="role-order-list">{pendingBills.map((session) => <article className="role-order cashier-order" key={session.id}><div><span className="eyebrow">Table {session.tableId}</span><h3>{session.bill ? formatMoney(session.bill.total) : 'Bill pending'}</h3><p>{session.orders.length} orders · {session.bill?.itemCount ?? 0} items</p></div><button className="btn btn-primary" type="button" onClick={() => onOpenBill(session.tableId)}>Review & collect</button></article>)}</div> : <EmptyState title="No bills waiting" detail="Bills requested by floor staff will appear here." action={accountRole === 'admin' ? 'Open floor workspace' : undefined} onAction={accountRole === 'admin' ? onOpenWaiter : undefined} />}</section>
          {sessions.filter((session) => !session.bill && session.orders.length).length ? <section className="role-section"><SectionHeading title="Ready to bill" />{sessions.filter((session) => !session.bill && session.orders.length).map((session) => <div className="role-ready-row" key={session.id}><span>Table {session.tableId}<small>{session.orders.length} orders · {formatMoney(sessionSubtotal(session))}</small></span><button className="btn btn-outline" type="button" onClick={() => onCreateBill(session.tableId)}>Prepare bill</button></div>)}</section> : null}
        </>
      ) : null}

      {role === 'delivery' ? (
        <>
          <CustomerOrderOperations
            role="delivery"
            sessions={customerSessions}
            error={customerOrderError}
            onUpdateStatus={onUpdateCustomerOrderStatus}
            onCreateBill={onCreateCustomerBill}
            onConfirmCash={onConfirmCustomerCashPayment}
            onPrintBill={onPrintCustomerBill}
            onPrintTicket={onPrintTicket}
          />
          <div className="stat-grid"><Stat label="Active dispatches" value={`${deliverySessions.filter((session) => session.orders.some((order) => order.status === 'Out for Delivery')).length}`} detail="Orders currently with riders" /><Stat label="Available riders" value={`${deliveryStaff.length}`} detail="Staff accounts assigned to delivery" /></div>
          <section className="role-section"><SectionHeading title="Dispatch queue" />{deliverySessions.length ? <div className="role-order-list">{deliverySessions.flatMap((session) => session.orders.map((order) => <article className="role-order" key={order.id}><div className="role-order-head"><div><span className="eyebrow">Order #{order.number} · {order.status}</span><h3>{session.customerName}</h3></div><time>{session.customerPhone}</time></div><p>{session.deliveryAddress}</p><ul>{order.lines.map((line) => <li key={line.itemId}><strong>{line.qty} × {line.name}</strong></li>)}</ul>{order.status === 'Ready' ? <label className="rider-select">Assign rider<select value={order.rider ?? ''} onChange={(event) => onAssignRider(session.tableId, order.id, event.target.value)}><option value="">{deliveryStaff.length ? 'Choose rider' : 'No delivery staff added'}</option>{deliveryStaff.map((member) => <option key={member.id} value={member.name}>{member.name}</option>)}</select></label> : null}{order.rider ? <p className="role-note">Rider: {order.rider}</p> : null}{order.status === 'Ready' ? <button className="btn btn-primary" type="button" disabled={!order.rider} onClick={() => onUpdateOrderStatus(session.tableId, order.id, 'Out for Delivery')}>Dispatch order</button> : null}{order.status === 'Out for Delivery' ? <button className="btn btn-primary" type="button" onClick={() => onUpdateOrderStatus(session.tableId, order.id, 'Delivered')}>Mark delivered</button> : null}{order.status === 'Delivered' ? <p className="paid-chip">Delivered · awaiting cashier settlement</p> : null}</article>))}</div> : <EmptyState title="No delivery orders yet" detail="Orders placed from the customer menu will appear here." />}</section>
        </>
      ) : null}
    </div>
  );
}

const roleCopy: Record<Exclude<DashboardRole, 'waiter'>, string> = {
  admin: 'A quick view of active service, kitchen workload and settled sales.',
  kitchen: 'Orders sent by the floor team, ready to print for the kitchen line.',
  customer: 'Choose dishes, place a sample delivery order and follow its kitchen status.',
  cashier: 'Review requested bills, collect simulated payments and check settled sessions.',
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

function CustomerOrderOperations({
  role,
  sessions,
  error,
  onUpdateStatus,
  onCreateBill,
  onConfirmCash,
  onPrintBill,
  onPrintTicket,
}: {
  role: 'admin' | 'kitchen' | 'cashier' | 'delivery';
  sessions: Session[];
  error: string;
  onUpdateStatus: (orderId: string, status: OrderStatus) => void;
  onCreateBill: (sessionId: string) => void;
  onConfirmCash: (sessionId: string) => void;
  onPrintBill: (session: Session) => void;
  onPrintTicket: (order: Order) => void;
}) {
  const pendingSessions = sessions.filter((session) => !session.payment);
  const kitchenTickets = pendingSessions.flatMap((session) => session.orders
    .filter((order) => order.status === 'Confirmed' || order.status === 'Preparing')
    .map((order) => ({ session, order })));
  const deliveryTickets = pendingSessions.flatMap((session) => session.serviceType === 'delivery'
    ? session.orders.filter((order) => order.status === 'Ready' || order.status === 'Out for Delivery').map((order) => ({ session, order }))
    : []);
  const title = role === 'kitchen' ? 'QR & online kitchen tickets'
    : role === 'cashier' ? 'QR & online customer bills'
      : role === 'delivery' ? 'Online delivery handoffs'
        : 'QR & online orders';

  return (
    <section className="role-section customer-operations">
      <SectionHeading title={title} />
      {error ? <p className="customer-order-error" role="alert">{error}</p> : null}
      {role === 'cashier' ? (
        pendingSessions.length ? <div className="role-order-list">{pendingSessions.map((session) => (
          <article className="role-order cashier-order" key={session.id}>
            <div className="role-order-head"><div><span className="eyebrow">{session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'} · {session.customerName}</span><h3>{session.bill ? formatMoney(session.bill.total) : 'Bill not requested yet'}</h3><p>{session.orders.length} kitchen tickets · {session.bill?.itemCount ?? session.orders.reduce((sum, order) => sum + order.lines.reduce((qty, line) => qty + line.qty, 0), 0)} items</p></div><span className="order-status">{session.paymentChoice ?? 'Unpaid'}</span></div>
            <div className="customer-operation-actions">
              {session.bill ? <button type="button" className="btn btn-outline" onClick={() => onPrintBill(session)}>Print customer bill</button> : <button type="button" className="btn btn-outline" onClick={() => onCreateBill(session.id)}>Prepare consolidated bill</button>}
              {session.bill ? <button type="button" className="btn btn-primary" onClick={() => onConfirmCash(session.id)}>Mark cash paid</button> : null}
            </div>
          </article>
        ))}</div> : <p className="role-muted">No unpaid QR or online customer orders.</p>
      ) : role === 'kitchen' ? (
        kitchenTickets.length ? kitchenTickets.map(({ session, order }) => (
            <article className="role-order customer-kitchen-ticket" key={order.id}>
              <div className="role-order-head"><div><span className="eyebrow">{session.serviceType === 'dine-in' ? `Table ${session.tableId}` : `Delivery · ${session.customerName}`}</span><h3>Kitchen ticket #{order.number}</h3></div><span className="order-status">{order.status}</span></div>
              <ul>{order.lines.map((line, index) => <li key={`${order.id}-${index}`}><strong>{line.qty} × {line.name}</strong>{line.note ? <small>{line.note}</small> : null}</li>)}</ul>
              {order.note ? <p className="role-note">{order.note}</p> : null}
              <div className="customer-operation-actions"><button type="button" className="btn btn-outline" onClick={() => onPrintTicket(order)}>Print kitchen ticket</button><button type="button" className="btn btn-primary" onClick={() => onUpdateStatus(order.id, order.status === 'Confirmed' ? 'Preparing' : 'Ready')}>{order.status === 'Confirmed' ? 'Start preparing' : 'Mark ready'}</button></div>
            </article>
          )) : <p className="role-muted">No customer tickets waiting in the kitchen.</p>
      ) : role === 'delivery' ? (
        deliveryTickets.length ? deliveryTickets.map(({ session, order }) => (
            <article className="role-order" key={order.id}>
              <div className="role-order-head"><div><span className="eyebrow">Delivery · {session.customerName}</span><h3>Order #{order.number}</h3></div><span className="order-status">{order.status}</span></div>
              <p>{session.customerPhone} · {session.deliveryAddress}</p>
              <div className="customer-operation-actions"><button type="button" className="btn btn-primary" onClick={() => onUpdateStatus(order.id, order.status === 'Ready' ? 'Out for Delivery' : 'Delivered')}>{order.status === 'Ready' ? 'Dispatch order' : 'Mark delivered'}</button></div>
            </article>
          )) : <p className="role-muted">No customer deliveries ready for handoff.</p>
      ) : (
        pendingSessions.length ? <div className="role-order-list">{pendingSessions.map((session) => (
          <article className="role-order" key={session.id}>
            <div className="role-order-head"><div><span className="eyebrow">{session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'} · {session.customerName}</span><h3>{session.orders.length} kitchen ticket{session.orders.length === 1 ? '' : 's'}</h3></div><span className="order-status">{session.orders[session.orders.length - 1]?.status}</span></div>
            <p>{session.orders.map((order) => `#${order.number}`).join(' · ')}{session.bill ? ` · Bill ${session.bill.number}: ${formatMoney(session.bill.total)}` : ''}</p>
            <div className="customer-operation-actions">{session.orders.map((order) => <button key={order.id} type="button" className="btn btn-outline btn-sm" onClick={() => onPrintTicket(order)}>Print #{order.number}</button>)}{session.bill ? <button type="button" className="btn btn-outline btn-sm" onClick={() => onPrintBill(session)}>Print bill</button> : null}</div>
          </article>
        ))}</div> : <p className="role-muted">No active QR or online customer orders.</p>
      )}
    </section>
  );
}