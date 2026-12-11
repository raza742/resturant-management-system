import { RESTAURANT } from '../data';
import { formatAmount, formatMoney, formatStamp, orderRef } from '../lib';
import type { Order, PrintDoc, Session } from '../types';

export function PrintArea({ doc }: { doc: PrintDoc | null }) {
  return (
    <div id="print-area" aria-hidden="true">
      {doc?.kind === 'ticket' ? <TicketSheet order={doc.order} /> : null}
      {doc?.kind === 'bill' ? <BillSheet session={doc.session} /> : null}
    </div>
  );
}

function TicketSheet({ order }: { order: Order }) {
  const itemCount = order.lines.reduce((sum, line) => sum + line.qty, 0);

  return (
    <div className="print-doc">
      <h1>{RESTAURANT.name}</h1>
      <p className="print-center print-title">KITCHEN TICKET</p>
      <hr />
      <div className="print-row">
        <span>Table</span>
        <strong>{order.tableId}</strong>
      </div>
      <div className="print-row">
        <span>Order</span>
        <strong>{orderRef(order.number)}</strong>
      </div>
      <div className="print-row">
        <span>Time</span>
        <span>{formatStamp(order.createdAt)}</span>
      </div>
      <div className="print-row">
        <span>Server</span>
        <span>Ayesha K.</span>
      </div>
      <hr />
      {order.lines.map((line, index) => (
        <div className="print-item" key={`${order.id}-${index}`}>
          <div className="print-row">
            <strong>
              {line.qty} × {line.name}
            </strong>
          </div>
          {line.note ? <p className="print-note">→ {line.note}</p> : null}
        </div>
      ))}
      <hr />
      {order.note ? <p className="print-note">ORDER NOTE: {order.note}</p> : null}
      <div className="print-row">
        <span>Total items</span>
        <span>{itemCount}</span>
      </div>
      <p className="print-center print-stamp">*** KITCHEN COPY ***</p>
      <p className="print-center print-small">Demo prototype · not a real ticket</p>
    </div>
  );
}

function BillSheet({ session }: { session: Session }) {
  const bill = session.bill;
  if (!bill) return null;
  const payment = session.payment;

  return (
    <div className="print-doc">
      <h1>{RESTAURANT.name}</h1>
      <p className="print-center print-small">{RESTAURANT.address}</p>
      <p className="print-center print-small">{RESTAURANT.phone} · NTN {RESTAURANT.ntn}</p>
      <hr />
      <p className="print-center print-title">CUSTOMER BILL</p>
      <div className="print-row">
        <span>Bill no.</span>
        <strong>{billRefText(bill.number)}</strong>
      </div>
      <div className="print-row">
        <span>Table</span>
        <span>{bill.tableId}</span>
      </div>
      <div className="print-row">
        <span>Orders</span>
        <span>{bill.orderNumbers.map((number) => `#${number}`).join(', ')}</span>
      </div>
      <div className="print-row">
        <span>Seated</span>
        <span>{formatStamp(session.openedAt)}</span>
      </div>
      <div className="print-row">
        <span>Billed</span>
        <span>{formatStamp(bill.createdAt)}</span>
      </div>
      <hr />
      {bill.lines.map((line, index) => (
        <div className="print-item" key={`${line.name}-${index}`}>
          <div className="print-row">
            <span>
              {line.qty} × {line.name}
            </span>
            <span>{formatAmount(line.price * line.qty)}</span>
          </div>
          {line.note ? <p className="print-note">({line.note})</p> : null}
        </div>
      ))}
      <hr />
      <div className="print-row">
        <span>Subtotal ({bill.itemCount} items)</span>
        <span>{formatAmount(bill.subtotal)}</span>
      </div>
      <div className="print-row">
        <span>Service charge 5%</span>
        <span>{formatAmount(bill.service)}</span>
      </div>
      <div className="print-row print-grand">
        <span>TOTAL</span>
        <strong>{formatMoney(bill.total)}</strong>
      </div>
      <hr />
      {payment ? (
        <>
          <p className="print-center print-stamp">PAID — {payment.method.toUpperCase()}</p>
          <div className="print-row">
            <span>Paid at</span>
            <span>{formatStamp(payment.paidAt)}</span>
          </div>
          <div className="print-row">
            <span>Reference</span>
            <span>{payment.reference}</span>
          </div>
        </>
      ) : (
        <p className="print-center print-stamp">PAYMENT PENDING</p>
      )}
      <hr />
      <p className="print-center">Thank you for dining with us.</p>
      <p className="print-center print-small">Demo prototype · not a real invoice</p>
    </div>
  );
}

function billRefText(number: number): string {
  return `BILL-${number}`;
}
