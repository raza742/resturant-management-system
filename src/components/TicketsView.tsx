import { formatDate, formatMoney, formatTime, orderRef } from '../lib';
import { orderTotal } from '../store';
import type { Order } from '../types';

interface TicketRow {
  order: Order;
  closed: boolean;
}

interface TicketsViewProps {
  tickets: TicketRow[];
  onPrint: (order: Order) => void;
  onShowFloor: () => void;
}

export function TicketsView({ tickets, onPrint, onShowFloor }: TicketsViewProps) {
  const openCount = tickets.filter((ticket) => !ticket.closed).length;

  return (
    <div className="tickets-view">
      <section className="page-intro">
        <div>
          <p className="eyebrow">Kitchen · printed paper only</p>
          <h2>Kitchen tickets</h2>
          <p className="lead">
            One ticket is generated for every order sent from a table. Print it and hand it to the
            kitchen — there is no kitchen screen.
          </p>
        </div>
        <div className="intro-actions">
          <span className="ticket-summary">
            <strong>{openCount}</strong> open · <strong>{tickets.length - openCount}</strong> from
            closed tables
          </span>
        </div>
      </section>

      {tickets.length === 0 ? (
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
          {tickets.map(({ order, closed }) => (
            <article key={order.id} className="ticket-paper">
              <div className="ticket-paper-head">
                <span>Kitchen ticket</span>
                <strong>{orderRef(order.number)}</strong>
              </div>
              <div className="ticket-paper-meta">
                <span>Table {order.tableId}</span>
                <span>{formatTime(order.createdAt)}</span>
              </div>
              <div className="ticket-paper-meta">
                <span>{formatDate(order.createdAt)}</span>
                <span className={closed ? 'ticket-state closed' : 'ticket-state open'}>
                  {closed ? 'Table closed' : 'In kitchen'}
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
                <span>Server: Ayesha K.</span>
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
