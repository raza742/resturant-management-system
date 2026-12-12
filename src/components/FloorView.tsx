import { RESTAURANT, TABLES } from '../data';
import { formatMoney, formatTime, minutesSince } from '../lib';
import { orderTotal, sessionSubtotal } from '../store';
import type { OrderStatus, Session } from '../types';

interface WaiterAlert {
  id: string;
  tableId: string;
  message: string;
  status: 'pending' | 'acknowledged';
  requestedAt: number;
}

interface FloorViewProps {
  active: Record<string, Session>;
  history: Session[];
  customerSessions: Session[];
  waiterAlerts: WaiterAlert[];
  waiterAlertOrderIds?: string[];
  onDismissWaiterOrderAlerts?: (orderIds: string[]) => void;
  onAcknowledgeWaiterAlert: (alertId: string) => void;
  onUpdateCustomerOrderStatus: (orderId: string, status: OrderStatus) => void;
  now: number;
  onOpen: (tableId: string) => void;
  onShowTickets: () => void;
}

export function FloorView({
  active,
  history,
  customerSessions,
  waiterAlerts,
  waiterAlertOrderIds = [],
  onDismissWaiterOrderAlerts,
  onAcknowledgeWaiterAlert,
  onUpdateCustomerOrderStatus,
  now,
  onOpen,
  onShowTickets,
}: FloorViewProps) {
  const activeQrSessions = customerSessions.filter(
    (entry) => entry.serviceType === 'dine-in' && !entry.payment,
  );
  const pendingBellAlerts = waiterAlerts.filter((alert) => alert.status === 'pending');
  const waiterAlertSet = new Set(waiterAlertOrderIds);
  const unreadQrOrderEntries = activeQrSessions.flatMap((qrSession) =>
    qrSession.orders
      .filter((order) => waiterAlertSet.has(order.id))
      .map((order) => ({ session: qrSession, order })),
  );
  const occupiedCount = TABLES.filter(
    (table) => active[table.id] || activeQrSessions.some((entry) => entry.tableId === table.id),
  ).length;
  const openOrders =
    Object.values(active).reduce((sum, session) => sum + session.orders.length, 0) +
    activeQrSessions.reduce((sum, session) => sum + session.orders.length, 0);
  const paidSales = history.reduce((sum, session) => sum + (session.payment?.amount ?? 0), 0);
  const ticketCount = [...Object.values(active), ...history].reduce(
    (sum, session) => sum + session.orders.length,
    0,
  );

  return (
    <div className="floor-view">
      <section className="page-intro">
        <div>
          <p className="eyebrow">Front of house · {RESTAURANT.address}</p>
          <h2>Floor plan</h2>
          <p className="lead">
            Seat a table, track QR guest orders from the kitchen, answer table bell calls, and
            mark ready dishes as served.
          </p>
        </div>
        <div className="intro-actions">
          <span className="status-pill status-pill-dark">Operations workspace</span>
          <button type="button" className="btn btn-outline" onClick={onShowTickets}>
            View kitchen tickets
          </button>
        </div>
      </section>

      {pendingBellAlerts.length > 0 || unreadQrOrderEntries.length > 0 ? (
        <section className="persistent-alert-banner is-waiter" aria-label="Waiter notification center">
          <div className="persistent-alert-head">
            <div className="persistent-alert-title-group">
              {pendingBellAlerts.length > 0 ? (
                <span className="persistent-alert-badge badge-pulse-gold">
                  🔔 {pendingBellAlerts.length} Table Bell{pendingBellAlerts.length === 1 ? '' : 's'}
                </span>
              ) : null}
              {unreadQrOrderEntries.length > 0 ? (
                <span className="persistent-alert-badge badge-pulse-red">
                  🍽️ {unreadQrOrderEntries.length} QR Order Alert{unreadQrOrderEntries.length === 1 ? '' : 's'}
                </span>
              ) : null}
              <strong>Active waiter notifications</strong>
            </div>
            {unreadQrOrderEntries.length > 0 && onDismissWaiterOrderAlerts ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  onDismissWaiterOrderAlerts(unreadQrOrderEntries.map((entry) => entry.order.id))
                }
              >
                Clear order alerts
              </button>
            ) : null}
          </div>
          {unreadQrOrderEntries.length > 0 ? (
            <div className="persistent-alert-chips">
              {unreadQrOrderEntries.map(({ session: qrSession, order }) => (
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
                    <strong>Table {qrSession.tableId}</strong> · #{order.number} · {formatTime(order.createdAt)}
                  </span>
                  <div className="persistent-alert-chip-actions">
                    {order.status === 'Ready' ? (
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
                        className="btn btn-outline btn-sm"
                        onClick={() => onOpen(qrSession.tableId)}
                      >
                        Open {qrSession.tableId}
                      </button>
                    )}
                    {onDismissWaiterOrderAlerts ? (
                      <button
                        type="button"
                        className="chip-dismiss-btn"
                        aria-label={`Dismiss alert for Table ${qrSession.tableId} order #${order.number}`}
                        onClick={() => onDismissWaiterOrderAlerts([order.id])}
                      >
                        ✕
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {pendingBellAlerts.length > 0 ? (
        <section className="waiter-call-panel floor-waiter-calls" aria-label="Waiter calls">
          <div className="section-heading">
            <h3>🔔 Table bell calls</h3>
          </div>
          <div className="waiter-alert-list">
            {pendingBellAlerts.map((alert) => (
              <article className="waiter-alert-card" key={alert.id}>
                <div>
                  <span className="eyebrow">
                    Table {alert.tableId} · {formatTime(alert.requestedAt)}{' '}
                    <span className="persistent-alert-badge badge-pulse-gold">BELL RINGING</span>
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
        <article className="stat-card">
          <small>Tables occupied</small>
          <strong>
            {occupiedCount}
            <span> / {TABLES.length}</span>
          </strong>
          <p>{TABLES.length - occupiedCount} available right now</p>
        </article>
        <article className="stat-card">
          <small>Open kitchen orders</small>
          <strong>{openOrders}</strong>
          <p>Includes live QR table orders</p>
        </article>
        <article className="stat-card">
          <small>Settled sales</small>
          <strong>{formatMoney(paidSales)}</strong>
          <p>{history.length} closed sessions today</p>
        </article>
        <article className="stat-card">
          <small>Kitchen tickets</small>
          <strong>{ticketCount}</strong>
          <p>Reprint any ticket from the tickets tab</p>
        </article>
      </div>

      <div className="flow-strip" aria-label="Service workflow">
        {[
          'Seat a table',
          'Take the order',
          'Send to kitchen',
          'Print the ticket',
          'Request bill',
          'Confirm payment',
        ].map((step, index) => (
          <div className="flow-step" key={step}>
            <span>{index + 1}</span>
            {step}
          </div>
        ))}
      </div>

      {activeQrSessions.length > 0 ? (
        <section className="role-section qr-floor-activity" aria-label="QR table orders">
          <div className="section-heading">
            <h3>Live QR table orders</h3>
          </div>
          <div className="role-order-list">
            {activeQrSessions.map((qrSession) => {
              const qrTotal = qrSession.orders.reduce((sum, order) => sum + orderTotal(order), 0);
              const hasUnread = qrSession.orders.some((order) => waiterAlertSet.has(order.id));
              return (
                <article
                  className={hasUnread ? 'role-order is-unread-alert' : 'role-order'}
                  key={qrSession.id}
                >
                  <div className="role-order-head">
                    <div>
                      <span className="eyebrow">
                        Table {qrSession.tableId} · {qrSession.customerName ?? 'Guest'} ·{' '}
                        {formatTime(qrSession.openedAt)}
                      </span>
                      <h3>
                        {qrSession.orders.length} kitchen ticket
                        {qrSession.orders.length === 1 ? '' : 's'} · {formatMoney(qrTotal)}
                      </h3>
                    </div>
                    <span className="order-status">
                      {qrSession.orders[qrSession.orders.length - 1]?.status ?? 'Confirmed'}
                    </span>
                  </div>
                  <ul>
                    {qrSession.orders.map((order) => {
                      const isAlerted = waiterAlertSet.has(order.id);
                      return (
                        <li
                          key={order.id}
                          className={isAlerted ? 'qr-order-ticket-row is-unread-alert' : 'qr-order-ticket-row'}
                        >
                          <div className="qr-order-ticket-line">
                            <span>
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
                              <strong>#{order.number}</strong> ({order.status}) ·{' '}
                              {formatTime(order.createdAt)} —{' '}
                              {order.lines.map((line) => `${line.qty}× ${line.name}`).join(', ')}
                            </span>
                            <div className="qr-inline-actions">
                              {order.status === 'Ready' ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => onUpdateCustomerOrderStatus(order.id, 'Served')}
                                >
                                  Mark served
                                </button>
                              ) : null}
                              {isAlerted && onDismissWaiterOrderAlerts ? (
                                <button
                                  type="button"
                                  className="btn btn-outline btn-sm"
                                  onClick={() => onDismissWaiterOrderAlerts([order.id])}
                                >
                                  Dismiss
                                </button>
                              ) : null}
                            </div>
                          </div>
                          {order.note ? <small>Note: {order.note}</small> : null}
                        </li>
                      );
                    })}
                  </ul>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => onOpen(qrSession.tableId)}
                  >
                    Open Table {qrSession.tableId}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      <div className="floor-section-head">
        <div>
          <h3>Dining floor</h3>
          <p>Tap any table to open its live session.</p>
        </div>
        <div className="legend">
          <span>
            <i className="dot dot-free" /> Available
          </span>
          <span>
            <i className="dot dot-busy" /> Occupied
          </span>
        </div>
      </div>

      <div className="table-grid">
        {TABLES.map((table) => {
          const session = active[table.id];
          const bill = session?.bill;
          const qrSessions = activeQrSessions.filter((entry) => entry.tableId === table.id);
          const qrOrders = qrSessions.flatMap((entry) => entry.orders);
          const qrTicketCount = qrOrders.length;
          const qrSubtotal = qrOrders.reduce((sum, order) => sum + orderTotal(order), 0);
          const latestQrOrder = qrOrders[qrOrders.length - 1];
          const hasPendingCall = pendingBellAlerts.some((alert) => alert.tableId === table.id);
          const hasReadyFloor = Boolean(session?.orders.some((order) => order.status === 'Ready'));
          const hasReadyQr = qrOrders.some((order) => waiterAlertSet.has(order.id) && order.status === 'Ready');
          const hasNewQr = qrOrders.some((order) => waiterAlertSet.has(order.id) && order.status === 'Confirmed');
          const isOccupied = Boolean(session || qrTicketCount > 0);
          const cardClasses = [
            'table-card',
            isOccupied ? 'is-occupied' : 'is-free',
            hasPendingCall ? 'has-bell-alert' : '',
            hasReadyFloor || hasReadyQr || hasNewQr ? 'has-qr-alert' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              type="button"
              key={table.id}
              className={cardClasses}
              onClick={() => onOpen(table.id)}
            >
              <div className="table-card-top">
                <div>
                  <span className="table-id">{table.id}</span>
                  <span className="table-zone">
                    {table.seats} seats · {table.zone}
                  </span>
                </div>
                <div className="table-pill-stack">
                  {hasPendingCall ? (
                    <span className="persistent-alert-badge badge-pulse-gold">🔔 BELL</span>
                  ) : null}
                  {hasReadyFloor || hasReadyQr ? (
                    <span className="persistent-alert-badge badge-pulse-green">READY</span>
                  ) : hasNewQr ? (
                    <span className="persistent-alert-badge badge-pulse-red">NEW QR</span>
                  ) : null}
                  <span className={isOccupied ? 'pill occupied' : 'pill available'}>
                    {session ? 'Occupied' : qrTicketCount > 0 ? 'QR Active' : 'Available'}
                  </span>
                </div>
              </div>

              {session ? (
                <div className="table-card-body">
                  <div className="table-row">
                    <span>Seated</span>
                    <strong>{minutesSince(session.openedAt, now)} min ago</strong>
                  </div>
                  <div className="table-row">
                    <span>Orders</span>
                    <strong>{session.orders.length + qrTicketCount}</strong>
                  </div>
                  <div className="table-row table-total">
                    <span>Running total</span>
                    <strong>{formatMoney(sessionSubtotal(session) + qrSubtotal)}</strong>
                  </div>
                  {bill ? <span className="mini-chip">Bill requested · awaiting payment</span> : null}
                  {hasPendingCall ? <span className="mini-chip is-bell">🔔 Calling waiter</span> : null}
                  {session.orders.length > 0 ? (
                    <span className="mini-chip">
                      Kitchen · {session.orders[session.orders.length - 1].status}
                    </span>
                  ) : null}
                  {qrTicketCount > 0 ? (
                    <span className="mini-chip">
                      QR · {qrTicketCount} ticket{qrTicketCount === 1 ? '' : 's'} ·{' '}
                      {latestQrOrder?.status ?? 'Confirmed'}
                    </span>
                  ) : null}
                </div>
              ) : qrTicketCount > 0 ? (
                <div className="table-card-body">
                  <div className="table-row">
                    <span>QR ordered</span>
                    <strong>{formatTime(qrSessions[0].openedAt)}</strong>
                  </div>
                  <div className="table-row">
                    <span>Status</span>
                    <strong>{latestQrOrder?.status ?? 'Confirmed'}</strong>
                  </div>
                  <div className="table-row table-total">
                    <span>QR total</span>
                    <strong>{formatMoney(qrSubtotal)}</strong>
                  </div>
                  {hasPendingCall ? <span className="mini-chip is-bell">🔔 Calling waiter</span> : null}
                </div>
              ) : (
                <div className="table-card-body">
                  {hasPendingCall ? <span className="mini-chip is-bell">🔔 Calling waiter</span> : null}
                  <p className="table-free-copy">
                    Ready for guests. Seating opens a new session and order pad.
                  </p>
                </div>
              )}

              <span className="table-cta">
                {session
                  ? bill
                    ? 'View bill & pay'
                    : 'Open order'
                  : qrTicketCount > 0
                    ? 'View QR table'
                    : 'Seat guests'}{' '}
                <span aria-hidden="true">→</span>
              </span>
            </button>
          );
        })}
      </div>

      <p className="floor-note">
        Table T4 starts seated with one printed order, so you can try the bill and payment
        flow immediately.
      </p>
    </div>
  );
}
