import { billRef, formatMoney, formatStamp } from '../lib';
import type { Session } from '../types';

interface HistoryViewProps {
  sessions: Session[];
  onPrint: (session: Session) => void;
  onShowFloor: () => void;
}

export function HistoryView({ sessions, onPrint, onShowFloor }: HistoryViewProps) {
  return (
    <div className="history-view">
      <section className="page-intro">
        <div>
          <p className="eyebrow">Cash counter · printed paper only</p>
          <h2>Closed sessions</h2>
          <p className="lead">
            Every closed table keeps its one consolidated bill, ready to reprint for the cash
            counter.
          </p>
        </div>
        <div className="intro-actions">
          <span className="ticket-summary">
            <strong>{sessions.length}</strong> settled ·{' '}
            {formatMoney(sessions.reduce((sum, session) => sum + (session.payment?.amount ?? 0), 0))}{' '}
            collected
          </span>
        </div>
      </section>

      {sessions.length === 0 ? (
        <div className="empty-state empty-large">
          <span aria-hidden="true">🧾</span>
          <p>No closed sessions yet</p>
          <small>Request a bill and confirm a demo payment to close a table.</small>
          <button type="button" className="btn btn-primary" onClick={onShowFloor}>
            Go to the floor plan
          </button>
        </div>
      ) : (
        <ul className="history-list">
          {sessions.map((session) => {
            const bill = session.bill;
            if (!bill) return null;
            return (
              <li key={session.id} className="history-card">
                <div className="history-main">
                  <div className="history-title">
                    <span className="table-badge small">{session.tableId}</span>
                    <div>
                      <h3>{billRef(bill.number)}</h3>
                      <p>{formatStamp(session.closedAt ?? bill.createdAt)}</p>
                    </div>
                  </div>
                  <div className="history-meta">
                    <span>
                      {bill.orderNumbers.length} order{bill.orderNumbers.length === 1 ? '' : 's'} ·{' '}
                      {bill.itemCount} items
                    </span>
                    <span className="paid-chip">
                      Paid · {session.payment?.method} · {session.payment?.reference}
                    </span>
                  </div>
                </div>
                <div className="history-amount">
                  <small>Total</small>
                  <strong>{formatMoney(bill.total)}</strong>
                  <button type="button" className="link-btn" onClick={() => onPrint(session)}>
                    Print bill
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
