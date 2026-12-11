import { useEffect, useMemo, useState } from 'react';
import { CATEGORIES, MENU } from '../data';
import { formatMoney, formatTime } from '../lib';
import type { OrderLine, Session } from '../types';

interface CustomerOrderPageProps {
  tableId: string;
}

function trackingTokenFromUrl() {
  return new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
}

async function customerRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error ?? 'The request could not be completed.');
  return result as T;
}

export function CustomerOrderPage({ tableId }: CustomerOrderPageProps) {
  const [token, setToken] = useState(trackingTokenFromUrl);
  const [session, setSession] = useState<Session | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | 'All' | 'Hot Deals'>('Hot Deals');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [waiterCalling, setWaiterCalling] = useState(false);

  const isDineIn = /^T(?:[1-9]|10)$/.test(tableId);
  const basketLines: OrderLine[] = useMemo(() => MENU.flatMap((item) => {
    const qty = basket[item.id] ?? 0;
    return qty ? [{ itemId: item.id, name: item.name, price: item.price, qty, note: '' }] : [];
  }), [basket]);
  const basketTotal = basketLines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const basketCount = basketLines.reduce((sum, line) => sum + line.qty, 0);
  const visibleMenu = MENU.filter((item) => {
    const matchesQuery = `${item.name} ${item.category} ${item.desc}`.toLowerCase().includes(query.toLowerCase());
    const matchesCategory = category === 'All'
      || category === 'Hot Deals'
      || item.category === category;
    const matchesDeal = category !== 'Hot Deals'
      || ['fajita-pizza', 'tikka-pizza', 'sicilian', 'crown-crust', 'double-decker', 'zinger'].includes(item.id);
    return matchesQuery && matchesCategory && matchesDeal;
  }).slice(0, category === 'Hot Deals' ? 8 : undefined);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const load = async () => {
      try {
        const result = await customerRequest<{ session: Session }>(`/api/customer/sessions/${encodeURIComponent(token)}`);
        if (active) {
          setSession(result.session);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(requestError instanceof Error ? requestError.message : 'Could not load this order.');
      }
    };
    void load();
    const refresh = window.setInterval(() => void load(), 5000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [token]);

  const updateSession = (updated: Session) => {
    setSession(updated);
    setError('');
  };

  const placeFirstOrder = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ token: string; session: Session }>('/api/customer/sessions', {
        method: 'POST',
        body: JSON.stringify({
          serviceType: isDineIn ? 'dine-in' : 'delivery',
          tableId,
          name,
          phone,
          address,
          note,
          lines: basketLines,
        }),
      });
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#token=${result.token}`);
      setToken(result.token);
      setSession(result.session);
      setBasket({});
      setNote('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not place this order.');
    } finally {
      setBusy(false);
    }
  };

  const addToOrder = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(`/api/customer/sessions/${encodeURIComponent(token)}/orders`, {
        method: 'POST',
        body: JSON.stringify({ lines: basketLines, note }),
      });
      updateSession(result.session);
      setBasket({});
      setNote('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not add these items.');
    } finally {
      setBusy(false);
    }
  };

  const requestBill = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(`/api/customer/sessions/${encodeURIComponent(token)}/bill`, { method: 'POST' });
      updateSession(result.session);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not request the bill.');
    } finally {
      setBusy(false);
    }
  };

  const choosePayment = async (method: 'Cash' | 'JazzCash') => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(`/api/customer/sessions/${encodeURIComponent(token)}/payment-choice`, {
        method: 'POST',
        body: JSON.stringify({ method }),
      });
      updateSession(result.session);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not choose this payment method.');
    } finally {
      setBusy(false);
    }
  };

  const callWaiter = async () => {
    if (!isDineIn) return;
    setWaiterCalling(true);
    setError('');
    try {
      await customerRequest<{ alert: { id: string }; repeated: boolean }>('/api/customer/call-waiter', {
        method: 'POST',
        body: JSON.stringify({ tableId }),
      });
      setError('');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not call a waiter.');
    } finally {
      window.setTimeout(() => setWaiterCalling(false), 1400);
    }
  };

  const trackingLink = token ? `${window.location.origin}${window.location.pathname}${window.location.search}#token=${token}` : '';

  return (
    <div className="customer-order-page">
      <header className="customer-order-header reference-header">
        <button type="button" className="reference-location" onClick={() => document.getElementById('customer-menu-search')?.focus()}>
          <span className="reference-pin" aria-hidden="true">⌖</span>
          <span><small>{isDineIn ? 'Dining at' : 'Delivering to'}</small><strong>{isDineIn ? `Table ${tableId}` : 'Your address'}</strong></span>
        </button>
        <div className="reference-brand"><strong>GILLANI</strong><small>Fast Food</small></div>
        {isDineIn ? <button type="button" className="reference-waiter" aria-label="Call a waiter" title="Call a waiter" disabled={waiterCalling} onClick={() => void callWaiter()}><svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true"><path d="M18 16H6l1.2-1.6V10a4.8 4.8 0 0 1 3.8-4.7V4a1 1 0 0 1 2 0v1.3A4.8 4.8 0 0 1 16.8 10v4.4L18 16Zm-7.2 3h2.4a1.2 1.2 0 0 1-2.4 0Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></button> : null}
        <button type="button" className="reference-cart" aria-label={`${basketCount} items in cart`} onClick={() => document.querySelector('.customer-order-checkout')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
          <span>Cart</span><strong>{basketCount}</strong>
        </button>
      </header>

      <section className="customer-deals-hero">
        <img className="customer-deals-dish left" src="/menu/zinger.jpg" alt="" />
        <img className="customer-deals-dish right" src="/menu/fajita-pizza.jpg" alt="" />
        <div className="customer-deals-copy">
          <span>LIMITED OFFERS</span>
          <h1>Delicious Taste</h1>
          <i />
          <p>Taste of Culture of Desi Foods</p>
        </div>
      </section>

      {session ? (
        <section className="customer-tracking-card">
          <div className="customer-tracking-head">
            <div><small>ORDER NUMBER</small><h2>#{session.orders[0]?.number}</h2></div>
            <span className="customer-order-badge">{session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'}</span>
          </div>
          {session.serviceType === 'delivery' ? <p className="customer-delivery-destination">{session.customerName} · {session.deliveryAddress}</p> : null}
          <div className="customer-ticket-list">
            {session.orders.map((order) => {
              const remaining = Math.max(0, order.createdAt + (order.etaMinutes ?? 30) * 60_000 - now);
              const isComplete = !['Confirmed', 'Preparing'].includes(order.status);
              const etaLabel = order.status === 'Ready' ? 'Ready now'
                : order.status === 'Out for Delivery' ? 'On the way'
                  : order.status === 'Delivered' ? 'Delivered'
                    : order.status === 'Served' ? 'Served'
                      : `${Math.floor(remaining / 60_000)}:${String(Math.floor(remaining / 1000) % 60).padStart(2, '0')}`;
              return (
                <article className="customer-ticket" key={order.id}>
                  <div className="customer-ticket-heading">
                    <strong>Kitchen ticket #{order.number}</strong>
                    <span className={`customer-order-status status-${order.status.toLowerCase().replace(/\s/g, '-')}`}>{order.status}</span>
                  </div>
                  <p>{order.lines.map((line) => `${line.qty} × ${line.name}`).join(' · ')}</p>
                  {order.note ? <small>Note: {order.note}</small> : null}
                  <div className="customer-eta" aria-live="polite">
                    <span>{isComplete ? 'Order update' : 'Estimated time remaining'}</span>
                    <strong>{etaLabel}</strong>
                  </div>
                  <small>Sent {formatTime(order.createdAt)} · estimated {order.etaMinutes ?? 30} min</small>
                </article>
              );
            })}
          </div>

          {session.bill ? (
            <section className="customer-bill-summary">
              <h3>Combined bill · #{session.bill.number}</h3>
              {session.bill.lines.map((line, index) => (
                <div className="customer-bill-line" key={`${line.name}-${index}`}><span>{line.qty} × {line.name}</span><strong>{formatMoney(line.qty * line.price)}</strong></div>
              ))}
              <div className="customer-bill-line"><span>Subtotal</span><strong>{formatMoney(session.bill.subtotal)}</strong></div>
              <div className="customer-bill-line"><span>Service charge (5%)</span><strong>{formatMoney(session.bill.service)}</strong></div>
              <div className="customer-bill-total"><span>Total payable</span><strong>{formatMoney(session.bill.total)}</strong></div>
              {session.payment ? <p className="customer-payment-note">Paid by {session.payment.method} · Ref {session.payment.reference}</p> : (
                <div className="customer-payment-actions">
                  {session.paymentChoice === 'Cash' ? <p className="customer-payment-note">{session.serviceType === 'delivery' ? 'Cash on delivery selected. Pay when your order arrives.' : 'Cash selected. Please pay the cashier when they bring your bill.'}</p> : null}
                  <button type="button" className="btn btn-outline" onClick={() => void choosePayment('Cash')} disabled={busy}>{session.serviceType === 'delivery' ? 'Cash on delivery' : 'Pay cash to cashier'}</button>
                  <button type="button" className="btn btn-primary" onClick={() => void choosePayment('JazzCash')} disabled={busy}>Pay with JazzCash</button>
                </div>
              )}
            </section>
          ) : (
            <button type="button" className="btn btn-outline btn-wide" onClick={() => void requestBill()} disabled={busy}>Request one combined bill</button>
          )}
          {session.payment ? <p className="customer-payment-note">Payment received. This private tracking link will continue to show your receipt.</p> : null}
          <div className="customer-private-link"><small>Private tracking link — save it to return to this order.</small><a href={trackingLink}>{trackingLink}</a></div>
        </section>
      ) : null}

      {(!token || (session && !session.payment)) ? (
        <section className="customer-menu-section">
          <div className="customer-menu-toolbar reference-toolbar">
            <div className="customer-category-list" aria-label="Menu categories">
              {(['Hot Deals', 'Pizza', 'BBQ', 'Burgers', 'Drinks', 'Desserts'] as const).map((entry) => (
                <button type="button" key={entry} className={category === entry ? 'is-active' : ''} onClick={() => setCategory(entry)}>{entry}</button>
              ))}
            </div>
            <label className="customer-search-box reference-search" htmlFor="customer-menu-search">
              <span aria-hidden="true">⌕</span>
              <input id="customer-menu-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter menu items..." />
            </label>
          </div>
          <div className="customer-menu-grid">
            {visibleMenu.map((item) => (
              <article
                className={`customer-menu-card ${(basket[item.id] ?? 0) > 0 ? 'is-selected' : ''}`}
                key={item.id}
                onMouseMove={(event) => {
                  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const x = (event.clientX - rect.left) / rect.width;
                  const y = (event.clientY - rect.top) / rect.height;
                  event.currentTarget.style.setProperty('--rx', `${(0.5 - y) * 5}deg`);
                  event.currentTarget.style.setProperty('--ry', `${(x - 0.5) * 6}deg`);
                  event.currentTarget.style.setProperty('--spot-x', `${x * 100}%`);
                  event.currentTarget.style.setProperty('--spot-y', `${y * 100}%`);
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.setProperty('--rx', '0deg');
                  event.currentTarget.style.setProperty('--ry', '0deg');
                }}
              >
                <div className="customer-menu-image-wrap"><img src={item.image} alt={item.name} loading="lazy" />{category === 'Hot Deals' ? <span className="customer-save-badge">Hot Deal</span> : item.tag ? <span>{item.tag}</span> : null}</div>
                <div className="reference-card-info"><h3>{item.name}</h3><p>{item.desc}</p></div>
                <div className="reference-card-foot">
                  <div>
                    {category === 'Hot Deals' ? <s>{formatMoney(Math.round(item.price * 1.2))}</s> : null}
                    <strong>{formatMoney(item.price)}</strong>
                  </div>
                  {(basket[item.id] ?? 0) > 0 ? (
                    <div className="reference-stepper">
                      <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => setBasket((current) => ({ ...current, [item.id]: Math.max(0, (current[item.id] ?? 0) - 1) }))}>−</button>
                      <span>{basket[item.id]}</span>
                    </div>
                  ) : null}
                  <button type="button" className="reference-add" aria-label={`Add one ${item.name}`} onClick={() => setBasket((current) => ({ ...current, [item.id]: Math.min(99, (current[item.id] ?? 0) + 1) }))}>+</button>
                </div>
              </article>
            ))}
          </div>
          <div className="customer-order-checkout">
            {!session && !isDineIn ? (
              <div className="customer-checkout-details">
                <label>Your name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label>
                <label>Phone<input value={phone} onChange={(event) => setPhone(event.target.value)} autoComplete="tel" /></label>
                <label>Delivery address<input value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" /></label>
              </div>
            ) : null}
            {!session && isDineIn ? <label className="customer-name-field">Your name<input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label> : null}
            {basketLines.length ? <label className="customer-name-field">Kitchen note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder="Allergies or serving instructions" /></label> : null}
            <div className="customer-order-total"><span>{basketCount > 0 ? `${basketCount} item${basketCount === 1 ? '' : 's'} · ${session ? 'Add-on total' : 'Order total'}` : 'Choose an item to begin'}</span><strong>{formatMoney(basketTotal)}</strong></div>
            {error ? <p className="customer-order-error" role="alert">{error}</p> : null}
            <button
              type="button"
              className="btn btn-primary btn-wide"
              disabled={busy || basketLines.length === 0 || !name.trim() || (!session && !isDineIn && (!phone.trim() || !address.trim())) || Boolean(session?.payment)}
              onClick={() => void (session ? addToOrder() : placeFirstOrder())}
            >
              {busy ? 'Sending order…' : session ? `Add ${basketCount} item${basketCount === 1 ? '' : 's'} to this order` : `Place order · ${formatMoney(basketTotal)}`}
            </button>
            {session?.bill && !session.payment ? <small className="customer-bill-update-note">Adding items creates a separate kitchen ticket and automatically updates this same bill total.</small> : null}
          </div>
        </section>
      ) : null}
      {!session && error ? <p className="customer-order-error" role="alert">{error}</p> : null}
    </div>
  );
}
