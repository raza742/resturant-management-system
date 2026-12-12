import { QRCodeSVG } from 'qrcode.react';
import { RESTAURANT } from '../data';
import { formatAmount, formatMoney, formatStamp, orderRef } from '../lib';
import type { Order, PrintDoc, QrCardStyle, Session, TableMeta } from '../types';

export function PrintArea({ doc }: { doc: PrintDoc | null }) {
  return (
    <div id="print-area" aria-hidden="true">
      <PrintDocContent doc={doc} />
    </div>
  );
}

export function PrintDocContent({ doc }: { doc: PrintDoc | null }) {
  if (!doc) return null;
  if (doc.kind === 'ticket') return <TicketSheet order={doc.order} />;
  if (doc.kind === 'bill') return <BillSheet session={doc.session} />;
  return (
    <QrSheet
      tables={doc.tables}
      baseUrl={doc.baseUrl}
      style={doc.style}
      caption={doc.caption}
      includeUrl={doc.includeUrl}
    />
  );
}

export function TicketSheet({ order }: { order: Order }) {
  const itemCount = order.lines.reduce((sum, line) => sum + line.qty, 0);
  const locationLabel = order.tableId.startsWith('WEB') ? 'Online Delivery' : `Table ${order.tableId}`;

  return (
    <div className="print-doc">
      <h1>{RESTAURANT.name}</h1>
      <p className="print-center print-title">KITCHEN TICKET</p>
      <hr />
      <div className="print-row">
        <span>Destination</span>
        <strong>{locationLabel}</strong>
      </div>
      <div className="print-row">
        <span>Order</span>
        <strong>{orderRef(order.number)}</strong>
      </div>
      <div className="print-row">
        <span>Status</span>
        <span>{order.status}</span>
      </div>
      <div className="print-row">
        <span>Time</span>
        <span>{formatStamp(order.createdAt)}</span>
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
      <p className="print-center print-small">{RESTAURANT.name}</p>
    </div>
  );
}

export function BillSheet({ session }: { session: Session }) {
  const bill = session.bill;
  if (!bill) return null;
  const payment = session.payment;
  const isDelivery = session.serviceType === 'delivery';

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
        <span>{isDelivery ? 'Service' : 'Table'}</span>
        <strong>{isDelivery ? 'Delivery' : bill.tableId}</strong>
      </div>
      {session.customerName ? (
        <div className="print-row">
          <span>Guest</span>
          <span>{session.customerName}</span>
        </div>
      ) : null}
      {session.customerPhone ? (
        <div className="print-row">
          <span>Phone</span>
          <span>{session.customerPhone}</span>
        </div>
      ) : null}
      {isDelivery && session.deliveryAddress ? (
        <p className="print-note">Address: {session.deliveryAddress}</p>
      ) : null}
      <div className="print-row">
        <span>Orders</span>
        <span>{bill.orderNumbers.map((number) => `#${number}`).join(', ')}</span>
      </div>
      <div className="print-row">
        <span>Opened</span>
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
        <span>Service charge {RESTAURANT.serviceChargePct}%</span>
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
      <p className="print-center print-small">{RESTAURANT.name}</p>
    </div>
  );
}

export function QrSheet({
  tables,
  baseUrl,
  style,
  caption,
  includeUrl,
}: {
  tables: TableMeta[];
  baseUrl: string;
  style: QrCardStyle;
  caption: string;
  includeUrl: boolean;
}) {
  return (
    <div className={style === 'tent' ? 'print-qr-sheet is-tent' : 'print-qr-sheet is-sticker'}>
      {tables.map((table) => {
        const url = `${baseUrl}/order?table=${encodeURIComponent(table.id)}`;
        return (
          <article className="print-qr-card" key={table.id}>
            <div className="print-qr-head">
              <p className="print-qr-brand">{RESTAURANT.name}</p>
              <h2>Table {table.id}</h2>
              <span>
                {table.zone} · {table.seats} seats
              </span>
            </div>
            <div className="print-qr-code">
              <QRCodeSVG
                value={url}
                size={style === 'tent' ? 188 : 148}
                level="M"
                bgColor="#ffffff"
                fgColor="#000000"
                includeMargin
              />
            </div>
            <div className="print-qr-foot">
              <strong>Scan to Order &amp; Call Waiter</strong>
              <p>{caption}</p>
              {includeUrl ? <small>{url}</small> : null}
            </div>
          </article>
        );
      })}
    </div>
  );
}

function billRefText(number: number): string {
  return `BILL-${number}`;
}
