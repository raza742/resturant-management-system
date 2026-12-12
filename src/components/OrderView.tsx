import { useState, type Dispatch } from 'react';
import { CATEGORIES, MENU } from '../data';
import { formatMoney, formatTime, minutesSince, orderRef } from '../lib';
import { orderTotal, sessionItemCount, sessionSubtotal } from '../store';
import type { Action, CartLine, MenuItem, Order, OrderStatus, Session, TableMeta } from '../types';
import { CartPanel } from './CartPanel';

interface WaiterAlertItem {
  id: string;
  tableId: string;
  message: string;
  status: 'pending' | 'acknowledged';
  requestedAt: number;
}

interface OrderViewProps {
  table: TableMeta;
  session: Session;
  customerSessions?: Session[];
  waiterAlerts?: WaiterAlertItem[];
  waiterAlertOrders?: { session: Session; order: Order }[];
  onAcknowledgeWaiterAlert?: (alertId: string) => void;
  onDismissWaiterOrderAlerts?: (orderIds: string[]) => void;
  onUpdateCustomerOrderStatus?: (orderId: string, status: OrderStatus) => void;
  cart: CartLine[];
  cartNote: string;
  dispatch: Dispatch<Action>;
  now: number;
  onBack: () => void;
  onAdd: (item: MenuItem) => void;
  onSubmit: () => void;
  onRequestBill: () => void;
  onViewBill: () => void;
  onCancelBill: () => void;
  onPrintTicket: (order: Order) => void;
  onUpdateFloorOrderStatus?: (orderId: string, status: OrderStatus) => void;
  onShowTickets: () => void;
}

export function OrderView({
  table,
  session,
  customerSessions = [],
  waiterAlerts = [],
  waiterAlertOrders = [],
  onAcknowledgeWaiterAlert,
  onDismissWaiterOrderAlerts,
  onUpdateCustomerOrderStatus,
  cart,
  cartNote,
  dispatch,
  now,
  onBack,
  onAdd,
  onSubmit,
  onRequestBill,
  onViewBill,
  onCancelBill,
  onPrintTicket,
  onUpdateFloorOrderStatus,
  onShowTickets,
}: OrderViewProps) {
  const [category, setCategory] = useState<'All' | (typeof CATEGORIES)[number]>('All');
  const [query, setQuery] = useState('');

  const normalizedQuery = query.trim().toLowerCase();
  const visibleItems = MENU.filter((item) => {
    const matchesCategory = category === 'All' || item.category === category;
    const matchesQuery =
      normalizedQuery.length === 0 ||
      `${item.name} ${item.desc}`.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });

  const cartQty = cart.reduce<Record<string, number>>((accumulator, line) => {
    accumulator[line.itemId] = (accumulator[line.itemId] ?? 0) + line.qty;
    return accumulator;
  }, {});

  const subtotal = sessionSubtotal(session);
  const itemCount = sessionItemCount(session);
  const bill = session.bill;
  const canRequestBill = session.orders.length > 0 && !bill && cart.length === 0;
  const pendingBellAlerts = waiterAlerts.filter((alert) => alert.status === 'pending');
  const waiterAlertOrderSet = new Set(waiterAlertOrders.map((entry) => entry.order.id));

  return (
    <div className="order-view">
      <div className="order-head">
        <button type="button" className="back-btn" onClick={onBack} aria-label="Back to floor plan">
          ←
        </button>
        <div className="table-badge" aria-hidden="true">
          {table.id}
        </div>
        <div className="order-head-meta">
          <h2>
            Table {table.id} <span className="pill occupied">Occupied</span>
          </h2>
          <p>
            {table.seats} seats · {table.zone} · seated {formatTime(session.openedAt)} (
            {minutesSince(session.openedAt, now)} min) · {session.orders.length} order
            {session.orders.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="order-head-actions">
          <div className="running-total">
            <small>Running total</small>
            <strong>{formatMoney(subtotal)}</strong>
          </div>
          <button type="button" className="btn btn-outline" onClick={onShowTickets}>
            Kitchen tickets
          </button>
          {bill ? (
            <button type="button" className="btn btn-gold" onClick={onViewBill}>
              Awaiting payment
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-gold"
              onClick={onRequestBill}
              disabled={!canRequestBill}
              title={
                cart.length > 0
                  ? 'Send the current order before requesting the bill'
                  : session.orders.length === 0
                    ? 'No orders on this table yet'
                    : 'Combine all orders into one bill'
              }
            >
              Request bill
            </button>
          )}
        </div>
      </div>

      {pendingBellAlerts.length > 0 || waiterAlertOrders.length > 0 ? (
        <section className="orderview-alert-bar" aria-label="Live floor notifications">
          <div className="persistent-alert-head">
            <div className="persistent-alert-title-group">
              {pendingBellAlerts.length > 0 ? (
                <span className="persistent-alert-badge badge-pulse-gold">
                  🔔 {pendingBellAlerts.length} Bell Call{pendingBellAlerts.length === 1 ? '' : 's'}
                </span>
              ) : null}
              {waiterAlertOrders.length > 0 ? (
                <span className="persistent-alert-badge badge-pulse-red">
                  🍽️ {waiterAlertOrders.length} QR Order Alert{waiterAlertOrders.length === 1 ? '' : 's'}
                </span>
              ) : null}
            </div>
            {waiterAlertOrders.length > 0 && onDismissWaiterOrderAlerts ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  onDismissWaiterOrderAlerts(waiterAlertOrders.map((entry) => entry.order.id))
                }
              >
                Clear order alerts
              </button>
            ) : null}
          </div>
          <div className="persistent-alert-chips">
            {pendingBellAlerts.map((alert) => (
              <div className="persistent-alert-chip" key={alert.id}>
                <span>
                  <span className="persistent-alert-badge badge-pulse-gold">BELL</span>{' '}
                  <strong>Table {alert.tableId}</strong> · {formatTime(alert.requestedAt)}
                </span>
                {onAcknowledgeWaiterAlert ? (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => onAcknowledgeWaiterAlert(alert.id)}
                  >
                    Acknowledge
                  </button>
                ) : null}
              </div>
            ))}
            {waiterAlertOrders.map(({ session: qrSession, order }) => (
              <div className="persistent-alert-chip" key={order.id}>
                <span>
                  <span
                    className={
                      order.status === 'Ready'
                        ? 'persistent-alert-badge badge-pulse-green'
                        : 'persistent-alert-badge badge-pulse-red'
                    }
                  >
                    {order.status === 'Ready' ? 'READY' : 'NEW QR'}
                  </span>{' '}
                  <strong>Table {qrSession.tableId}</strong> · #{order.number}
                </span>
                <div className="persistent-alert-chip-actions">
                  {order.status === 'Ready' && onUpdateCustomerOrderStatus ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onUpdateCustomerOrderStatus(order.id, 'Served')}
                    >
                      Mark served
                    </button>
                  ) : null}
                  {onDismissWaiterOrderAlerts ? (
                    <button
                      type="button"
                      className="chip-dismiss-btn"
                      aria-label={`Dismiss alert for Table ${qrSession.tableId} #${order.number}`}
                      onClick={() => onDismissWaiterOrderAlerts([order.id])}
                    >
                      ✕
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="order-layout">
        <section className="menu-section" aria-label="Menu">
          <div className="menu-toolbar">
            <div className="cat-pills" role="tablist" aria-label="Menu categories">
              <button
                type="button"
                role="tab"
                aria-selected={category === 'All'}
                className={category === 'All' ? 'cat-pill is-active' : 'cat-pill'}
                onClick={() => setCategory('All')}
              >
                All dishes <span>{MENU.length}</span>
              </button>
              {CATEGORIES.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  role="tab"
                  aria-selected={category === entry}
                  className={category === entry ? 'cat-pill is-active' : 'cat-pill'}
                  onClick={() => setCategory(entry)}
                >
                  {entry} <span>{MENU.filter((item) => item.category === entry).length}</span>
                </button>
              ))}
            </div>
            <label className="search-field">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={query}
                placeholder="Search the menu"
                aria-label="Search the menu"
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          </div>

          {visibleItems.length === 0 ? (
            <div className="empty-state">
              <p>No dishes match “{query}”.</p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                }}
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="menu-grid">
              {visibleItems.map((item) => {
                const inCart = cartQty[item.id] ?? 0;
                return (
                  <article
                    key={item.id}
                    className="menu-card"
                    onMouseMove={(event) => {
                      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                      const rect = event.currentTarget.getBoundingClientRect();
                      const x = (event.clientX - rect.left) / rect.width;
                      const y = (event.clientY - rect.top) / rect.height;
                      event.currentTarget.style.setProperty('--rx', `${(0.5 - y) * 7}deg`);
                      event.currentTarget.style.setProperty('--ry', `${(x - 0.5) * 8}deg`);
                      event.currentTarget.style.setProperty('--spot-x', `${x * 100}%`);
                      event.currentTarget.style.setProperty('--spot-y', `${y * 100}%`);
                    }}
                    onMouseLeave={(event) => {
                      event.currentTarget.style.setProperty('--rx', '0deg');
                      event.currentTarget.style.setProperty('--ry', '0deg');
                    }}
                  >
                    <div className={`menu-art tint-${item.category.toLowerCase()}`}>
                      <span className="menu-emoji" aria-hidden="true">
                        {item.emoji}
                      </span>
                      <img
                        className="menu-photo"
                        src={item.image}
                        alt=""
                        aria-hidden="true"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={(event) => {
                          event.currentTarget.style.display = 'none';
                        }}
                      />
                      {item.tag ? <span className="menu-tag">{item.tag}</span> : null}
                      {inCart > 0 ? (
                        <span className="menu-in-cart">{inCart} in order</span>
                      ) : null}
                    </div>
                    <div className="menu-body">
                      <h3>{item.name}</h3>
                      <p>{item.desc}</p>
                    </div>
                    <div className="menu-foot">
                      <span className="price">{formatMoney(item.price)}</span>
                      <button
                        type="button"
                        className="add-btn"
                        onClick={() => onAdd(item)}
                        aria-label={`Add ${item.name} to the order`}
                      >
                        <span aria-hidden="true">+</span> Add
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <aside className="order-aside">
          <CartPanel
            tableId={table.id}
            cart={cart}
            cartNote={cartNote}
            session={session}
            dispatch={dispatch}
            onSubmit={onSubmit}
            onViewBill={onViewBill}
            onCancelBill={onCancelBill}
          />

          <section className="panel session-panel">
            <header className="panel-head">
              <div>
                <h2>Orders on {table.id}</h2>
                <p>Every row below has its own printed kitchen ticket.</p>
              </div>
              <span className="badge">{session.orders.length}</span>
            </header>

            {session.orders.length === 0 ? (
              <p className="empty-note">No orders sent yet — build the order and send it to the kitchen.</p>
            ) : (
              <ul className="order-list">
                {session.orders.map((order) => (
                  <li key={order.id} className="order-row">
                    <div className="order-row-top">
                      <strong>
                        {orderRef(order.number)} ·{' '}
                        <span className="order-status-inline">{order.status}</span>
                      </strong>
                      <span>{formatTime(order.createdAt)}</span>
                    </div>
                    <p className="order-row-items">
                      {order.lines.map((line) => `${line.qty}× ${line.name}`).join(' · ')}
                    </p>
                    {order.note ? <p className="order-note">Note: {order.note}</p> : null}
                    <div className="order-row-foot">
                      <span>{formatMoney(orderTotal(order))}</span>
                      <div className="qr-inline-actions">
                        {order.status === 'Ready' && onUpdateFloorOrderStatus ? (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => onUpdateFloorOrderStatus(order.id, 'Served')}
                          >
                            Mark served
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => onPrintTicket(order)}
                        >
                          Print ticket
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {bill ? (
              <div className="session-bill">
                <div>
                  <strong>Consolidated bill requested</strong>
                  <p>
                    {session.orders.length} orders · {itemCount} items · {formatMoney(bill.total)}{' '}
                    including service
                  </p>
                </div>
                <button type="button" className="btn btn-outline btn-sm" onClick={onViewBill}>
                  View bill
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-primary btn-wide"
                onClick={onRequestBill}
                disabled={!canRequestBill}
              >
                Request consolidated bill
              </button>
            )}
            {!bill && cart.length > 0 ? (
              <p className="micro">Send the current order first so it is included on the bill.</p>
            ) : null}
          </section>

          {customerSessions.length > 0 ? (
            <section className="panel session-panel">
              <header className="panel-head">
                <div>
                  <h2>QR guest orders on {table.id}</h2>
                  <p>Placed directly from the table QR menu.</p>
                </div>
                <span className="badge">
                  {customerSessions.reduce((sum, entry) => sum + entry.orders.length, 0)}
                </span>
              </header>
              <ul className="order-list">
                {customerSessions.flatMap((qrSession) =>
                  qrSession.orders.map((order) => {
                    const isAlerted = waiterAlertOrderSet.has(order.id);
                    return (
                      <li
                        key={order.id}
                        className={isAlerted ? 'order-row is-unread-alert' : 'order-row'}
                      >
                        <div className="order-row-top">
                          <strong>
                            {isAlerted ? (
                              <span
                                className={
                                  order.status === 'Ready'
                                    ? 'persistent-alert-badge badge-pulse-green'
                                    : 'persistent-alert-badge badge-pulse-red'
                                }
                              >
                                {order.status === 'Ready' ? 'READY' : 'NEW'}
                              </span>
                            ) : null}{' '}
                            #{order.number} · {order.status}
                          </strong>
                          <span>{formatTime(order.createdAt)}</span>
                        </div>
                        <p className="order-row-items">
                          {order.lines.map((line) => `${line.qty}× ${line.name}`).join(' · ')}
                        </p>
                        {order.note ? <p className="order-note">Note: {order.note}</p> : null}
                        <div className="order-row-foot">
                          <span>{formatMoney(orderTotal(order))}</span>
                          <div className="qr-inline-actions">
                            {order.status === 'Ready' && onUpdateCustomerOrderStatus ? (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => onUpdateCustomerOrderStatus(order.id, 'Served')}
                              >
                                Mark served
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => onPrintTicket(order)}
                              >
                                Print ticket
                              </button>
                            )}
                            {isAlerted && onDismissWaiterOrderAlerts ? (
                              <button
                                type="button"
                                className="link-btn"
                                onClick={() => onDismissWaiterOrderAlerts([order.id])}
                              >
                                Dismiss
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </li>
                    );
                  }),
                )}
              </ul>
            </section>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
