import { RESTAURANT, TABLES } from '../data';
import { formatMoney, minutesSince } from '../lib';
import { sessionSubtotal } from '../store';
import type { Session } from '../types';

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
  onAcknowledgeWaiterAlert: (alertId: string) => void;
  now: number;
  onOpen: (tableId: string) => void;
  onShowTickets: () => void;
}

export function FloorView({ active, history, customerSessions, waiterAlerts, onAcknowledgeWaiterAlert, now, onOpen, onShowTickets }: FloorViewProps) {
  const occupiedCount = TABLES.filter((table) => active[table.id]).length;
  const openOrders = Object.values(active).reduce(
    (sum, session) => sum + session.orders.length,
    0,
  );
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
            Seat a table, send orders for the kitchen, and close the session with one consolidated
            bill after payment.
          </p>
        </div>
        <div className="intro-actions">
          <span className="status-pill status-pill-dark">Operations workspace</span>
          <button type="button" className="btn btn-outline" onClick={onShowTickets}>
            View kitchen tickets
          </button>
        </div>
      </section>

      {waiterAlerts.some((alert) => alert.status === 'pending') ? (
        <section className="waiter-call-panel floor-waiter-calls" aria-label="Waiter calls">
          <div className="section-heading"><h3>Waiter calls</h3></div>
          <div className="waiter-alert-list">{waiterAlerts.filter((alert) => alert.status === 'pending').map((alert) => (
            <article className="waiter-alert-card" key={alert.id}><div><span className="eyebrow">Table {alert.tableId}</span><h3>{alert.message}</h3><small>{minutesSince(alert.requestedAt, now)} min ago</small></div><button type="button" className="btn btn-primary" onClick={() => onAcknowledgeWaiterAlert(alert.id)}>Acknowledge</button></article>
          ))}</div>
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
          <p>One printed ticket per order</p>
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

      {customerSessions.some((session) => session.serviceType === 'dine-in') ? (
        <section className="role-section qr-floor-activity" aria-label="QR table orders">
          <div className="section-heading"><h3>QR table orders</h3></div>
          <div className="role-order-list">
            {customerSessions
              .filter((session) => session.serviceType === 'dine-in')
              .map((session) => (
                <article className="role-order" key={session.id}>
                  <div className="role-order-head">
                    <div>
                      <span className="eyebrow">Table {session.tableId}</span>
                      <h3>{session.orders.length} kitchen ticket{session.orders.length === 1 ? '' : 's'}</h3>
                    </div>
                    <span className="order-status">{session.orders[session.orders.length - 1]?.status ?? 'New'}</span>
                  </div>
                  <p>{session.orders.map((order) => `#${order.number}`).join(' · ')}</p>
                  <button type="button" className="btn btn-outline" onClick={() => onOpen(session.tableId)}>
                    Open Table {session.tableId}
                  </button>
                </article>
              ))}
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
          const qrSessions = customerSessions.filter(
            (entry) => entry.serviceType === 'dine-in' && entry.tableId === table.id,
          );
          const qrTicketCount = qrSessions.reduce((sum, entry) => sum + entry.orders.length, 0);
          return (
            <button
              type="button"
              key={table.id}
              className={session ? 'table-card is-occupied' : 'table-card is-free'}
              onClick={() => onOpen(table.id)}
            >
              <div className="table-card-top">
                <div>
                  <span className="table-id">{table.id}</span>
                  <span className="table-zone">
                    {table.seats} seats · {table.zone}
                  </span>
                </div>
                <span className={session ? 'pill occupied' : 'pill available'}>
                  {session ? 'Occupied' : 'Available'}
                </span>
              </div>

              {session ? (
                <div className="table-card-body">
                  <div className="table-row">
                    <span>Seated</span>
                    <strong>{minutesSince(session.openedAt, now)} min ago</strong>
                  </div>
                  <div className="table-row">
                    <span>Orders</span>
                    <strong>{session.orders.length}</strong>
                  </div>
                  <div className="table-row table-total">
                    <span>Running total</span>
                    <strong>{formatMoney(sessionSubtotal(session))}</strong>
                  </div>
                  {bill ? <span className="mini-chip">Bill requested · awaiting payment</span> : null}
                  {qrTicketCount > 0 ? <span className="mini-chip">QR order · {qrTicketCount} ticket{qrTicketCount === 1 ? '' : 's'} · Table {table.id}</span> : null}
                </div>
              ) : (
                <div className="table-card-body">
                  {qrTicketCount > 0 ? <span className="mini-chip">QR order · {qrTicketCount} ticket{qrTicketCount === 1 ? '' : 's'} · Table {table.id}</span> : null}
                  {qrTicketCount === 0 ? (
                    <p className="table-free-copy">
                      Ready for guests. Seating opens a new session and order pad.
                    </p>
                  ) : null}
                </div>
              )}

              <span className="table-cta">
                {session ? (bill ? 'View bill & pay' : 'Open order') : 'Seat guests'}{' '}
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
