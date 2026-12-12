import { formatDate, formatMoney, formatTime, orderRef } from '../lib';
import { orderTotal } from '../store';
import type { Order, Session } from '../types';

interface TicketRow {
  order: Order;
  closed: boolean;
  source?: 'Floor' | 'QR Guest' | 'Online Delivery';
}

interface TicketsViewProps {
  tickets: TicketRow[];
  customerSessions?: Session[];
  onPrint: (order: Order) => void;
  onShowFloor: () => void;
}

export function TicketsView({ tickets, customerSessions = [], onPrint, onShowFloor }: TicketsViewProps) {
  const combinedTickets: TicketRow[] = [
    ...tickets.map((entry) => ({ ...entry, source: entry.source ?? ('Floor' as const) })),
    ...customerSessions.flatMap((session) =>
      session.orders.map((order) => ({
        order,
        closed: Boolean(session.payment),
        source: session.serviceType === 'delivery' ? ('Online Delivery' as const) : ('QR Guest' as const),
      })),
    ),
  ].sort((a, b) => b.order.createdAt - a.order.createdAt);

  const openCount = combinedTickets.filter((ticket) => !ticket.closed).length;

  return (
    <div className="tickets-view">
      <section className="page-intro">
        <div>
          <p className="eyebrow">Kitchen · live tickets &amp; reprints</p>
          <h2>Kitchen tickets</h2>
          <p className="lead">
            Every floor order and QR guest order generates a kitchen ticket with live status updates
            and instant print or download support.
          </p>
        </div>
        <div className="intro-actions">
          <span className="ticket-summary">
            <strong>{openCount}</strong> open · <strong>{combinedTickets.length - openCount}</strong>{' '}
            from closed tables
          </span>
        </div>
      </section>

      {combinedTickets.length === 0 ? (
        <div className="empty-state empty-large">
          <span aria-hidden="true">🎫</span>
          <p>No kitchen tickets yet</p>
          <small>Open a table, add dishes and send the order to the kitchen.</small>
          <button type="button" className="btn btn-primary" onClick={onShowFloor}>
            Go to the floor plan
          </button>
        </div>
      ) : (
        <div className="ticket-grid">
          {combinedTickets.map(({ order, closed, source }) => (
            <article key={order.id} className="ticket-paper">
              <div className="ticket-paper-head">
                <span>{source ?? 'Kitchen ticket'}</span>
                <strong>{orderRef(order.number)}</strong>
              </div>
              <div className="ticket-paper-meta">
                <span>{order.tableId.startsWith('WEB') ? 'Delivery' : `Table ${order.tableId}`}</span>
                <span>{formatTime(order.createdAt)}</span>
              </div>
              <div className="ticket-paper-meta">
                <span>{formatDate(order.createdAt)}</span>
                <span className={closed ? 'ticket-state closed' : 'ticket-state open'}>
                  {closed ? 'Settled' : order.status}
                </span>
              </div>

              <ul className="ticket-lines">
                {order.lines.map((line, index) => (
                  <li key={`${order.id}-${index}`}>
                    <div className="ticket-line">
                      <strong>
                        {line.qty} × {line.name}
                      </strong>
                      <span>{formatMoney(line.price * line.qty)}</span>
                    </div>
                    {line.note ? <p className="ticket-note">→ {line.note}</p> : null}
                  </li>
                ))}
              </ul>

              {order.note ? <p className="ticket-order-note">Order note: {order.note}</p> : null}

              <div className="ticket-paper-foot">
                <span>Status: {order.status}</span>
                <span>{formatMoney(orderTotal(order))}</span>
              </div>

              <button
                type="button"
                className="btn btn-primary btn-wide"
                onClick={() => onPrint(order)}
              >
                Print ticket
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
