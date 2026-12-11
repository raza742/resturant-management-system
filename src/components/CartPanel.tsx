import { useState, type Dispatch } from 'react';
import { MENU } from '../data';
import { billRef, formatMoney } from '../lib';
import type { Action, CartLine, Session } from '../types';

interface CartPanelProps {
  tableId: string;
  cart: CartLine[];
  cartNote: string;
  session: Session | null;
  dispatch: Dispatch<Action>;
  onSubmit: () => void;
  onViewBill: () => void;
  onCancelBill: () => void;
}

export function CartPanel({
  tableId,
  cart,
  cartNote,
  session,
  dispatch,
  onSubmit,
  onViewBill,
  onCancelBill,
}: CartPanelProps) {
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({});
  const count = cart.reduce((sum, line) => sum + line.qty, 0);
  const subtotal = cart.reduce((sum, line) => {
    const item = MENU.find((entry) => entry.id === line.itemId);
    return sum + (item ? item.price * line.qty : 0);
  }, 0);
  const bill = session?.bill;
  const locked = Boolean(bill);

  return (
    <section className="panel cart-panel">
      <header className="panel-head">
        <div>
          <h2>Current order</h2>
          <p>Table {tableId} · starts a new kitchen ticket</p>
        </div>
        <span className="badge">{count} items</span>
      </header>

      {bill ? (
        <div className="notice">
          <strong>Bill {billRef(bill.number)} requested</strong>
          <p>
            Payment is pending. New orders are locked until the bill is settled or the request is
            cancelled.
          </p>
          <div className="notice-actions">
            <button type="button" className="btn btn-outline btn-sm" onClick={onViewBill}>
              View bill
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelBill}>
              Cancel bill request
            </button>
          </div>
        </div>
      ) : null}

      {cart.length === 0 ? (
        <div className="cart-empty">
          <span aria-hidden="true">🧾</span>
          <p>Nothing on this order yet</p>
          <small>Tap a dish from the menu to start the order for Table {tableId}.</small>
        </div>
      ) : (
        <>
          <ul className="cart-lines">
            {cart.map((line) => {
              const item = MENU.find((entry) => entry.id === line.itemId);
              if (!item) return null;
              const noteOpen = openNotes[line.uid] ?? Boolean(line.note);
              return (
                <li key={line.uid} className="cart-line">
                  <div className="cart-line-main">
                    <div className="cart-line-text">
                      <p className="cart-line-name">{item.name}</p>
                      <p className="cart-line-price">
                        {formatMoney(item.price)} each
                      </p>
                    </div>
                    <div className="stepper" aria-label={`Quantity for ${item.name}`}>
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'SET_QTY',
                            tableId,
                            uid: line.uid,
                            qty: line.qty - 1,
                          })
                        }
                        aria-label={`Remove one ${item.name}`}
                      >
                        −
                      </button>
                      <span>{line.qty}</span>
                      <button
                        type="button"
                        onClick={() =>
                          dispatch({
                            type: 'SET_QTY',
                            tableId,
                            uid: line.uid,
                            qty: line.qty + 1,
                          })
                        }
                        aria-label={`Add one ${item.name}`}
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="cart-line-foot">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() =>
                        setOpenNotes((previous) => ({
                          ...previous,
                          [line.uid]: !noteOpen,
                        }))
                      }
                    >
                      {line.note ? 'Edit note' : '+ Special instruction'}
                    </button>
                    <strong>{formatMoney(item.price * line.qty)}</strong>
                  </div>

                  {noteOpen ? (
                    <input
                      className="note-input"
                      value={line.note}
                      placeholder={`e.g. no onions for ${item.name.toLowerCase()}`}
                      aria-label={`Special instruction for ${item.name}`}
                      onChange={(event) =>
                        dispatch({
                          type: 'SET_LINE_NOTE',
                          tableId,
                          uid: line.uid,
                          note: event.target.value,
                        })
                      }
                    />
                  ) : null}

                  <button
                    type="button"
                    className="remove-btn"
                    onClick={() =>
                      dispatch({ type: 'SET_QTY', tableId, uid: line.uid, qty: 0 })
                    }
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>

          <label className="field">
            <span>Special instructions for the kitchen</span>
            <textarea
              rows={2}
              value={cartNote}
              placeholder="e.g. no onions, extra raita, serve drinks first"
              onChange={(event) =>
                dispatch({ type: 'SET_CART_NOTE', tableId, note: event.target.value })
              }
            />
          </label>

          <div className="cart-total">
            <span>Order subtotal</span>
            <strong>{formatMoney(subtotal)}</strong>
          </div>

          <button
            type="button"
            className="btn btn-primary btn-wide"
            onClick={onSubmit}
            disabled={cart.length === 0 || locked}
          >
            Send order to kitchen
          </button>
          <p className="micro">
            Each order sent creates its own numbered kitchen ticket for printing. Service charge is
            added only on the final bill.
          </p>
        </>
      )}
    </section>
  );
}
