import { useState } from 'react';
import { RESTAURANT } from '../data';
import { billRef, formatAmount, formatMoney, formatStamp, formatTime } from '../lib';
import type { PaymentMethod, Session } from '../types';
import { Modal } from './Modal';

const METHODS: { id: PaymentMethod; icon: string; hint: string }[] = [
  { id: 'Cash', icon: '💵', hint: 'Cash counter' },
  { id: 'Card', icon: '💳', hint: 'Debit / credit' },
  { id: 'JazzCash', icon: '📱', hint: 'Mobile wallet' },
  { id: 'EasyPaisa', icon: '📲', hint: 'Mobile wallet' },
];

interface BillModalProps {
  session: Session;
  canAuthorizePayment?: boolean;
  onClose: () => void;
  onConfirm: (method: PaymentMethod) => void;
  onPrint: () => void;
}

export function BillModal({ session, canAuthorizePayment = false, onClose, onConfirm, onPrint }: BillModalProps) {
  const [method, setMethod] = useState<PaymentMethod>('Cash');
  const bill = session.bill;
  if (!bill) return null;

  const payment = session.payment;

  return (
    <Modal
      wide
      title={`${billRef(bill.number)} · Table ${bill.tableId}`}
      subtitle={payment ? 'Paid receipt' : 'Consolidated customer bill'}
      onClose={onClose}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-outline" onClick={onPrint}>
            Print customer bill
          </button>
          {payment ? (
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Done
            </button>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Close
            </button>
          )}
        </div>
      }
    >
      <div className="bill-body">
        <div className="bill-sheet">
          <div className="bill-restaurant">
            <h3>{RESTAURANT.name}</h3>
            <p>
              {RESTAURANT.address} · {RESTAURANT.phone}
            </p>
            <p>NTN {RESTAURANT.ntn} · Customer invoice</p>
          </div>

          <dl className="bill-meta">
            <div>
              <dt>Table</dt>
              <dd>{bill.tableId}</dd>
            </div>
            <div>
              <dt>Orders</dt>
              <dd>{bill.orderNumbers.map((number) => `#${number}`).join(', ')}</dd>
            </div>
            <div>
              <dt>Seated</dt>
              <dd>{formatTime(session.openedAt)}</dd>
            </div>
            <div>
              <dt>Bill time</dt>
              <dd>{formatTime(bill.createdAt)}</dd>
            </div>
          </dl>

          <table className="bill-table">
            <thead>
              <tr>
                <th>Qty</th>
                <th>Item</th>
                <th className="right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {bill.lines.map((line, index) => (
                <tr key={`${line.name}-${index}`}>
                  <td>{line.qty}</td>
                  <td>
                    {line.name}
                    {line.note ? <span className="bill-line-note">{line.note}</span> : null}
                  </td>
                  <td className="right">{formatAmount(line.price * line.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="bill-totals">
            <div>
              <span>Subtotal ({bill.itemCount} items)</span>
              <strong>{formatMoney(bill.subtotal)}</strong>
            </div>
            <div>
              <span>Service charge ({RESTAURANT.serviceChargePct}%)</span>
              <strong>{formatMoney(bill.service)}</strong>
            </div>
            <div className="grand">
              <span>Total payable</span>
              <strong>{formatMoney(bill.total)}</strong>
            </div>
          </div>

          <p className="bill-fineprint">
            One consolidated bill for all {bill.orderNumbers.length} orders on this table session.
            Requested {formatStamp(bill.createdAt)}.
          </p>
        </div>

        {payment ? (
          <section className="paid-banner">
            <span className="paid-stamp">PAID</span>
            <h3>{formatMoney(payment.amount)} received</h3>
            <p>
              {payment.method} · {formatTime(payment.paidAt)} · Ref {payment.reference}
            </p>
            <p className="micro">
              Payment confirmed. Table {bill.tableId} is now available for new guests.
            </p>
          </section>
        ) : canAuthorizePayment ? (
          <section className="pay-box">
            <h3>Confirm payment</h3>
            <p>
              Collect {formatMoney(bill.total)} and confirm the payment method used.
              Online payment processing is not configured.
            </p>

            <div className="pay-methods" role="radiogroup" aria-label="Payment method">
              {METHODS.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={method === entry.id}
                  className={method === entry.id ? 'pay-method is-selected' : 'pay-method'}
                  onClick={() => setMethod(entry.id)}
                >
                  <span aria-hidden="true">{entry.icon}</span>
                  <strong>{entry.id}</strong>
                  <small>{entry.hint}</small>
                </button>
              ))}
            </div>

            <button
              type="button"
              className="btn btn-primary btn-wide"
              onClick={() => onConfirm(method)}
            >
              Confirm {method.toLowerCase()} payment received
            </button>
            <p className="micro">
              The table closes and becomes available only after this confirmation. The bill is
              stored once and is never counted twice.
            </p>
          </section>
        ) : (
          <section className="pay-box pay-box-locked">
            <span className="cashier-lock-tag">Cashier Authorization Only</span>
            <h3>Awaiting cashier settlement</h3>
            <p>
              This bill of <strong>{formatMoney(bill.total)}</strong> is ready to collect. Only a
              signed-in <strong>Cashier</strong> can authorize and confirm payment — waiters and
              admins cannot settle bills.
            </p>
            <p className="micro">
              You can print this consolidated customer bill above and send the guest or slip to the
              cash counter.
            </p>
          </section>
        )}
      </div>
    </Modal>
  );
}
