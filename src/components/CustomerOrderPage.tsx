import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { CATEGORIES, MENU, RESTAURANT, TABLES } from '../data';
import { formatMoney, formatTime } from '../lib';
import type { MenuItem, Order, OrderLine, Session, WorkspaceSettings } from '../types';

interface CustomerOrderPageProps {
  tableId: string;
  menuItems?: MenuItem[];
  workspace?: WorkspaceSettings;
  onOpenStaffLogin?: () => void;
}

interface BasketEntry {
  qty: number;
  note: string;
}

function normalizeTableId(raw: string): string {
  const cleaned = raw.trim().toUpperCase();
  if (/^(?:[1-9]|10)$/.test(cleaned)) return `T${cleaned}`;
  return /^T(?:[1-9]|10)$/.test(cleaned) ? cleaned : '';
}

function trackingTokenFromUrl(tableId: string) {
  const hashToken = new URLSearchParams(window.location.hash.slice(1)).get('token') ?? '';
  if (hashToken) return hashToken;
  if (tableId) {
    try {
      return window.sessionStorage.getItem(`gillani_qr_token_${tableId}`) ?? '';
    } catch {
      return '';
    }
  }
  return '';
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

const DEFAULT_SEED_DESC = 'Prepared fresh by Gillani Hotel and Restaurant.';

interface CustomerWaiterAlert {
  id: string;
  tableId: string;
  message: string;
  status: 'pending' | 'acknowledged';
  requestedAt: number;
  acknowledgedAt?: number;
  acknowledgedBy?: string;
}

export function CustomerOrderPage({ tableId, menuItems, workspace, onOpenStaffLogin }: CustomerOrderPageProps) {
  const normalizedUrlTable = normalizeTableId(tableId);
  const hasUrlTable = normalizedUrlTable.length > 0;
  const [serviceMode, setServiceMode] = useState<'dine-in' | 'delivery'>(
    hasUrlTable ? 'dine-in' : 'delivery',
  );
  const [selectedTable, setSelectedTable] = useState(hasUrlTable ? normalizedUrlTable : 'T1');
  const [token, setToken] = useState(() => trackingTokenFromUrl(normalizedUrlTable));
  const [session, setSession] = useState<Session | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [basket, setBasket] = useState<Record<string, BasketEntry>>({});
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<(typeof CATEGORIES)[number] | 'All' | 'Hot Deals'>('Hot Deals');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [waiterCalling, setWaiterCalling] = useState(false);
  const [waiterAlert, setWaiterAlert] = useState<CustomerWaiterAlert | null>(null);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const [quickViewItem, setQuickViewItem] = useState<MenuItem | null>(null);
  const [quickQty, setQuickQty] = useState(1);
  const [quickNote, setQuickNote] = useState('');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (normalizedUrlTable) {
      setServiceMode('dine-in');
      setSelectedTable(normalizedUrlTable);
      const nextToken = trackingTokenFromUrl(normalizedUrlTable);
      if (nextToken && nextToken !== token) {
        setToken(nextToken);
      }
    }
  }, [normalizedUrlTable]);

  const activeTableId = session
    ? session.tableId
    : serviceMode === 'dine-in'
      ? selectedTable
      : '';
  const isDineIn = session ? session.serviceType === 'dine-in' : serviceMode === 'dine-in';
  const activeTableMeta = useMemo(
    () => TABLES.find((entry) => entry.id === activeTableId) ?? null,
    [activeTableId],
  );
  const waiterNotified = waiterAlert?.status === 'pending';
  const waiterAcknowledged = waiterAlert?.status === 'acknowledged';

  const catalog = useMemo(() => {
    const source = menuItems && menuItems.length > 0 ? menuItems : MENU;
    const localMap = new Map(MENU.map((entry) => [entry.id, entry]));
    return source.map((item) => {
      const fallback = localMap.get(item.id);
      return {
        ...item,
        desc:
          item.desc && item.desc !== DEFAULT_SEED_DESC
            ? item.desc
            : (fallback?.desc ?? item.desc ?? DEFAULT_SEED_DESC),
        tag: item.tag ?? fallback?.tag,
        emoji: item.emoji || fallback?.emoji || '🍽️',
      };
    });
  }, [menuItems]);

  const basketLines: OrderLine[] = useMemo(
    () =>
      catalog.flatMap((item) => {
        const entry = basket[item.id];
        if (!entry || entry.qty <= 0) return [];
        return [
          {
            itemId: item.id,
            name: item.name,
            price: item.price,
            qty: entry.qty,
            note: entry.note.trim(),
          },
        ];
      }),
    [basket, catalog],
  );

  const basketTotal = basketLines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const basketCount = basketLines.reduce((sum, line) => sum + line.qty, 0);

  const visibleMenu = useMemo(
    () =>
      catalog
        .filter((item) => {
          const matchesQuery = `${item.name} ${item.category} ${item.desc}`
            .toLowerCase()
            .includes(query.toLowerCase());
          const matchesCategory =
            category === 'All' || category === 'Hot Deals' || item.category === category;
          const matchesDeal =
            category !== 'Hot Deals' ||
            ['fajita-pizza', 'tikka-pizza', 'sicilian', 'crown-crust', 'double-decker', 'zinger', 'bihari', 'mint-margarita'].includes(
              item.id,
            );
          return matchesQuery && matchesCategory && matchesDeal;
        })
        .slice(0, category === 'Hot Deals' && !query.trim() ? 8 : undefined),
    [catalog, category, query],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!quickToast) return undefined;
    const timer = window.setTimeout(() => setQuickToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [quickToast]);

  useEffect(() => {
    if (!cartBump) return undefined;
    const timer = window.setTimeout(() => setCartBump(false), 420);
    return () => window.clearTimeout(timer);
  }, [cartBump]);

  useEffect(() => {
    if (!cartDrawerOpen && !quickViewItem) {
      document.body.classList.remove('modal-open');
      return;
    }
    document.body.classList.add('modal-open');
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCartDrawerOpen(false);
        setQuickViewItem(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('modal-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [cartDrawerOpen, quickViewItem]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    const hashHasToken = Boolean(new URLSearchParams(window.location.hash.slice(1)).get('token'));
    let previousStatuses = new Map<string, string>();
    let initialized = false;
    const load = async () => {
      try {
        const result = await customerRequest<{ session: Session }>(
          `/api/customer/sessions/${encodeURIComponent(token)}`,
        );
        if (!active) return;
        if (result.session.payment && !hashHasToken && normalizedUrlTable) {
          try {
            window.sessionStorage.removeItem(`gillani_qr_token_${normalizedUrlTable}`);
          } catch {
            // ignore storage failure
          }
          setToken('');
          setSession(null);
          return;
        }
        if (initialized) {
          for (const order of result.session.orders) {
            const prev = previousStatuses.get(order.id);
            if (prev && prev !== order.status) {
              setQuickToast(`Kitchen update: Order #${order.number} is now ${order.status}`);
            }
          }
        }
        previousStatuses = new Map(result.session.orders.map((order) => [order.id, order.status]));
        initialized = true;
        setSession(result.session);
        setError('');
      } catch (requestError) {
        if (active) {
          setError(
            requestError instanceof Error ? requestError.message : 'Could not load this order.',
          );
        }
      }
    };
    void load();
    const refresh = window.setInterval(() => void load(), 2500);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [token, normalizedUrlTable]);

  useEffect(() => {
    if (!isDineIn || !activeTableId) {
      setWaiterAlert(null);
      return undefined;
    }
    let active = true;
    let lastStatus: string | null = null;
    const pollWaiterAlert = async () => {
      try {
        const result = await customerRequest<{ alert: CustomerWaiterAlert | null }>(
          `/api/customer/call-waiter?tableId=${encodeURIComponent(activeTableId)}`,
        );
        if (!active) return;
        if (lastStatus === 'pending' && result.alert?.status === 'acknowledged') {
          setQuickToast(
            result.alert.acknowledgedBy
              ? `Waiter ${result.alert.acknowledgedBy} acknowledged your call for Table ${activeTableId}`
              : `A waiter is on the way to Table ${activeTableId}`,
          );
        }
        lastStatus = result.alert?.status ?? null;
        setWaiterAlert(result.alert);
      } catch {
        // ignore transient polling failure
      }
    };
    void pollWaiterAlert();
    const timer = window.setInterval(() => void pollWaiterAlert(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isDineIn, activeTableId]);

  const updateSession = (updated: Session) => {
    setSession(updated);
    setError('');
  };

  const adjustBasket = (item: MenuItem, delta: number, customNote?: string) => {
    setBasket((current) => {
      const prev = current[item.id] ?? { qty: 0, note: '' };
      const nextQty = Math.max(0, Math.min(99, prev.qty + delta));
      if (nextQty === 0) {
        const copy = { ...current };
        delete copy[item.id];
        return copy;
      }
      return {
        ...current,
        [item.id]: {
          qty: nextQty,
          note: customNote !== undefined ? customNote : prev.note,
        },
      };
    });
    if (delta > 0) {
      setCartBump(true);
      setQuickToast(`Added ${item.name} to your order`);
    }
  };

  const openQuickView = (item: MenuItem) => {
    const existing = basket[item.id];
    setQuickViewItem(item);
    setQuickQty(1);
    setQuickNote(existing?.note ?? '');
  };

  const addFromQuickView = () => {
    if (!quickViewItem) return;
    adjustBasket(quickViewItem, quickQty, quickNote);
    setQuickViewItem(null);
  };

  const placeFirstOrder = async () => {
    setBusy(true);
    setError('');
    const resolvedName = name.trim() || (isDineIn ? `Table ${activeTableId} Guest` : '');
    try {
      const result = await customerRequest<{ token: string; session: Session }>(
        '/api/customer/sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            serviceType: isDineIn ? 'dine-in' : 'delivery',
            tableId: isDineIn ? activeTableId : '',
            name: resolvedName,
            phone,
            address,
            note,
            lines: basketLines,
          }),
        },
      );
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}#token=${result.token}`,
      );
      if (isDineIn && activeTableId) {
        try {
          window.sessionStorage.setItem(`gillani_qr_token_${activeTableId}`, result.token);
        } catch {
          // ignore storage failure
        }
      }
      setToken(result.token);
      setSession(result.session);
      setBasket({});
      setNote('');
      setCartDrawerOpen(false);
      setQuickToast(
        isDineIn
          ? `Order sent to kitchen for Table ${activeTableId}!`
          : 'Order sent to the kitchen!',
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Could not place this order.',
      );
    } finally {
      setBusy(false);
    }
  };

  const addToOrder = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(
        `/api/customer/sessions/${encodeURIComponent(token)}/orders`,
        {
          method: 'POST',
          body: JSON.stringify({ lines: basketLines, note }),
        },
      );
      updateSession(result.session);
      setBasket({});
      setNote('');
      setCartDrawerOpen(false);
      setQuickToast('Items added to your active order');
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Could not add these items.',
      );
    } finally {
      setBusy(false);
    }
  };

  const requestBill = async () => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(
        `/api/customer/sessions/${encodeURIComponent(token)}/bill`,
        { method: 'POST' },
      );
      updateSession(result.session);
      setQuickToast('Consolidated bill prepared');
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Could not request the bill.',
      );
    } finally {
      setBusy(false);
    }
  };

  const choosePayment = async (method: 'Cash' | 'JazzCash') => {
    if (!token) return;
    setBusy(true);
    setError('');
    try {
      const result = await customerRequest<{ session: Session }>(
        `/api/customer/sessions/${encodeURIComponent(token)}/payment-choice`,
        {
          method: 'POST',
          body: JSON.stringify({ method }),
        },
      );
      updateSession(result.session);
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Could not choose this payment method.',
      );
    } finally {
      setBusy(false);
    }
  };

  const callWaiter = async () => {
    if (!isDineIn || !activeTableId) return;
    setWaiterCalling(true);
    setError('');
    try {
      const result = await customerRequest<{ alert: CustomerWaiterAlert; repeated: boolean }>(
        '/api/customer/call-waiter',
        {
          method: 'POST',
          body: JSON.stringify({ tableId: activeTableId }),
        },
      );
      setWaiterAlert(result.alert);
      setQuickToast(
        result.repeated
          ? `Waiter already alerted for Table ${activeTableId} — help is on the way`
          : `Bell rung! Waiter, cashier & admin notified for Table ${activeTableId}`,
      );
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not call a waiter.');
    } finally {
      window.setTimeout(() => setWaiterCalling(false), 1200);
    }
  };

  const startNewTableOrder = () => {
    if (normalizedUrlTable) {
      try {
        window.sessionStorage.removeItem(`gillani_qr_token_${normalizedUrlTable}`);
      } catch {
        // ignore storage failure
      }
    }
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    setToken('');
    setSession(null);
    setBasket({});
    setNote('');
    setError('');
  };

  const handleHeroMove = (event: MouseEvent<HTMLElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    event.currentTarget.style.setProperty('--hx', `${x * 24}px`);
    event.currentTarget.style.setProperty('--hy', `${y * 18}px`);
    event.currentTarget.style.setProperty('--hero-rx', `${-y * 4.5}deg`);
    event.currentTarget.style.setProperty('--hero-ry', `${x * 5.5}deg`);
  };

  const handleHeroLeave = (event: MouseEvent<HTMLElement>) => {
    event.currentTarget.style.setProperty('--hx', '0px');
    event.currentTarget.style.setProperty('--hy', '0px');
    event.currentTarget.style.setProperty('--hero-rx', '0deg');
    event.currentTarget.style.setProperty('--hero-ry', '0deg');
  };

  const handleCardMove = (event: MouseEvent<HTMLElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    event.currentTarget.style.setProperty('--rx', `${(0.5 - y) * 9}deg`);
    event.currentTarget.style.setProperty('--ry', `${(x - 0.5) * 10}deg`);
    event.currentTarget.style.setProperty('--spot-x', `${x * 100}%`);
    event.currentTarget.style.setProperty('--spot-y', `${y * 100}%`);
  };

  const handleCardLeave = (event: MouseEvent<HTMLElement>) => {
    event.currentTarget.style.setProperty('--rx', '0deg');
    event.currentTarget.style.setProperty('--ry', '0deg');
  };

  const trackingLink = token
    ? `${window.location.origin}${window.location.pathname}${window.location.search}#token=${token}`
    : '';

  const activeChannelPaused =
    !session &&
    (isDineIn
      ? workspace?.qrOrderingEnabled === false
      : workspace?.deliveryOrderingEnabled === false);
  const bellPaused = workspace?.waiterBellEnabled === false;

  const checkoutDisabled =
    busy ||
    activeChannelPaused ||
    basketLines.length === 0 ||
    (!session && !isDineIn && (!name.trim() || !phone.trim() || !address.trim())) ||
    Boolean(session?.payment);

  const renderCheckoutForm = (compact = false) => (
    <div className={compact ? 'cart-drawer-checkout' : 'customer-order-checkout'}>
      {!session && !isDineIn ? (
        <div className={compact ? 'customer-checkout-details is-stacked' : 'customer-checkout-details'}>
          <label>
            Your name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoComplete="name"
              placeholder="e.g. Hamza Ali"
            />
          </label>
          <label>
            Phone
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
              placeholder="0300 1234567"
            />
          </label>
          <label>
            Delivery address
            <input
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              autoComplete="street-address"
              placeholder="House, street, sector in Lahore"
            />
          </label>
        </div>
      ) : null}

      {!session && isDineIn ? (
        <label className="customer-name-field">
          Guest name for Table {activeTableId} (optional)
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="name"
            placeholder={`Defaults to Table ${activeTableId} Guest`}
          />
        </label>
      ) : null}

      {basketLines.length > 0 ? (
        <label className="customer-name-field">
          Kitchen note (optional)
          <input
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            placeholder="Spice level, allergies, or serving instructions"
          />
        </label>
      ) : null}

      <div className="customer-order-total">
        <span>
          {basketCount > 0
            ? `${basketCount} item${basketCount === 1 ? '' : 's'} · ${session ? 'Add-on total' : 'Order total'}`
            : 'Choose dishes from the menu'}
        </span>
        <strong>{formatMoney(basketTotal)}</strong>
      </div>

      {activeChannelPaused ? (
        <p className="customer-order-error" role="status">
          {isDineIn
            ? 'Dine-in QR ordering is temporarily paused by management.'
            : 'Online delivery ordering is temporarily paused by management.'}
        </p>
      ) : null}

      {error ? (
        <p className="customer-order-error" role="alert">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        className="btn btn-primary btn-wide customer-submit-btn"
        disabled={checkoutDisabled}
        onClick={() => void (session ? addToOrder() : placeFirstOrder())}
      >
        {busy
          ? 'Sending to kitchen…'
          : session
            ? `Add ${basketCount} item${basketCount === 1 ? '' : 's'} to this order`
            : `Place order · ${formatMoney(basketTotal)}`}
      </button>

      {session?.bill && !session.payment ? (
        <small className="customer-bill-update-note">
          Adding items creates a separate kitchen ticket and automatically updates this same bill
          total.
        </small>
      ) : null}
    </div>
  );

  return (
    <div className="customer-order-page">
      <header className="customer-order-header reference-header">
        <button
          type="button"
          className="reference-location"
          onClick={() => document.getElementById('customer-menu-search')?.focus()}
        >
          <span className="reference-pin" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.1">
              <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10Z" />
              <circle cx="12" cy="11" r="2.2" />
            </svg>
          </span>
          <span>
            <small>{isDineIn ? (hasUrlTable ? 'QR Recognized' : 'Dining at') : 'Delivering to'}</small>
            <strong>
              {isDineIn
                ? `Table ${activeTableId}${activeTableMeta ? ` · ${activeTableMeta.zone}` : ''}`
                : 'Gulberg III & Lahore'}
            </strong>
          </span>
        </button>

        <div className="reference-brand">
          <strong>{(workspace?.shortBrand || RESTAURANT.shortBrand).toUpperCase()}</strong>
          <small>{workspace?.restaurantName || RESTAURANT.name}</small>
        </div>

        <div className="customer-header-actions">
          {onOpenStaffLogin && !hasUrlTable && !token ? (
            <button
              type="button"
              className="customer-staff-link"
              onClick={onOpenStaffLogin}
            >
              Staff portal
            </button>
          ) : null}

          {isDineIn && !bellPaused ? (
            <button
              type="button"
              className={`reference-waiter has-label ${waiterCalling ? 'is-ringing' : ''} ${waiterNotified ? 'is-notified' : ''} ${waiterAcknowledged ? 'is-acked' : ''}`}
              aria-label={`Call a waiter for Table ${activeTableId}`}
              title={`Ring bell to call a waiter to Table ${activeTableId}`}
              disabled={waiterCalling}
              onClick={() => void callWaiter()}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  d="M18 16H6l1.2-1.6V10a4.8 4.8 0 0 1 3.8-4.7V4a1 1 0 0 1 2 0v1.3A4.8 4.8 0 0 1 16.8 10v4.4L18 16Zm-7.2 3h2.4a1.2 1.2 0 0 1-2.4 0Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span className="waiter-bell-label">
                {waiterNotified ? 'Waiter Called' : waiterAcknowledged ? 'On the way' : 'Call Waiter'}
              </span>
            </button>
          ) : null}

          <button
            type="button"
            className={`reference-cart ${cartBump ? 'is-bumping' : ''}`}
            aria-label={`Open cart with ${basketCount} items`}
            onClick={() => setCartDrawerOpen(true)}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M6 7h12l-1 13H7L6 7Z" />
              <path d="M9 7a3 3 0 0 1 6 0" />
            </svg>
            <span>Cart</span>
            <strong>{basketCount}</strong>
          </button>
        </div>
      </header>

      <section
        className="customer-deals-hero"
        onMouseMove={handleHeroMove}
        onMouseLeave={handleHeroLeave}
      >
        <div className="hero-3d-stage">
          <div className="hero-ambient-glow" aria-hidden="true" />

          <div className="hero-plate hero-plate-left" aria-hidden="true">
            <img src="/menu/zinger.jpg" alt="" referrerPolicy="no-referrer" />
            <span>Royal Zinger</span>
          </div>

          <div className="hero-plate hero-plate-right" aria-hidden="true">
            <img src="/menu/fajita-pizza.jpg" alt="" referrerPolicy="no-referrer" />
            <span>Fajita Pizza</span>
          </div>

          <div className="hero-plate hero-plate-accent" aria-hidden="true">
            <img src="/menu/bihari.jpg" alt="" referrerPolicy="no-referrer" />
            <span>Charcoal BBQ</span>
          </div>

          <div className="customer-deals-copy">
            <span className="hero-kicker">
              {isDineIn
                ? `${hasUrlTable ? 'QR Table Verified · ' : ''}Table ${activeTableId}${activeTableMeta ? ` (${activeTableMeta.zone} · ${activeTableMeta.seats} seats)` : ''}`
                : 'Freshly Grilled · Fast Delivery'}
            </span>
            <h1>Flame-Grilled &amp; Freshly Baked</h1>
            <p>
              {isDineIn
                ? `Welcome to Table ${activeTableId}. Browse the live menu, send dishes straight to the kitchen, track preparation in real time, or ring the bell for a waiter.`
                : 'Handcrafted burgers, charcoal BBQ, and stone-baked pizzas served warm to your table or doorstep.'}
            </p>

            <div className="hero-actions-row">
              <button
                type="button"
                className="btn btn-primary hero-explore-btn"
                onClick={() =>
                  document.getElementById('customer-menu-toolbar')?.scrollIntoView({ behavior: 'smooth' })
                }
              >
                Explore Menu
                <span aria-hidden="true">↓</span>
              </button>

              {isDineIn && !bellPaused ? (
                <button
                  type="button"
                  className={`btn btn-outline hero-waiter-btn ${waiterCalling ? 'is-ringing' : ''} ${waiterNotified ? 'is-notified' : ''}`}
                  disabled={waiterCalling}
                  onClick={() => void callWaiter()}
                >
                  <span aria-hidden="true">🔔</span>
                  {waiterNotified
                    ? `Waiter called for Table ${activeTableId}`
                    : waiterAcknowledged
                      ? `Waiter on the way${waiterAlert?.acknowledgedBy ? ` (${waiterAlert.acknowledgedBy})` : ''}`
                      : `Call Waiter · Table ${activeTableId}`}
                </button>
              ) : null}

              {!hasUrlTable && !session ? (
                <div className="service-mode-switch" role="group" aria-label="Service mode">
                  <button
                    type="button"
                    className={serviceMode === 'delivery' ? 'is-active' : ''}
                    onClick={() => setServiceMode('delivery')}
                  >
                    Delivery
                  </button>
                  <button
                    type="button"
                    className={serviceMode === 'dine-in' ? 'is-active' : ''}
                    onClick={() => setServiceMode('dine-in')}
                  >
                    Dine-In Table
                  </button>
                  {serviceMode === 'dine-in' ? (
                    <select
                      aria-label="Choose table number"
                      value={selectedTable}
                      onChange={(event) => setSelectedTable(event.target.value)}
                    >
                      {TABLES.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.id} · {entry.zone}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {session ? (
        <section className="customer-tracking-card">
          <div className="customer-tracking-head">
            <div>
              <small>ORDER NUMBER</small>
              <h2>#{session.orders[0]?.number}</h2>
            </div>
            <span className="customer-order-badge">
              {session.serviceType === 'dine-in' ? `Table ${session.tableId}` : 'Delivery'}
            </span>
          </div>
          {session.serviceType === 'delivery' ? (
            <p className="customer-delivery-destination">
              {session.customerName} · {session.deliveryAddress}
            </p>
          ) : null}

          <div className="customer-ticket-list">
            {session.orders.map((order) => (
              <OrderTrackingCard key={order.id} order={order} serviceType={session.serviceType ?? 'dine-in'} now={now} />
            ))}
          </div>

          {session.bill ? (
            <section className="customer-bill-summary">
              <h3>Combined bill · #{session.bill.number}</h3>
              {session.bill.lines.map((line, index) => (
                <div className="customer-bill-line" key={`${line.name}-${index}`}>
                  <span>
                    {line.qty} × {line.name}
                  </span>
                  <strong>{formatMoney(line.qty * line.price)}</strong>
                </div>
              ))}
              <div className="customer-bill-line">
                <span>Subtotal</span>
                <strong>{formatMoney(session.bill.subtotal)}</strong>
              </div>
              <div className="customer-bill-line">
                <span>Service charge ({workspace?.serviceChargePct ?? RESTAURANT.serviceChargePct}%)</span>
                <strong>{formatMoney(session.bill.service)}</strong>
              </div>
              <div className="customer-bill-total">
                <span>Total payable</span>
                <strong>{formatMoney(session.bill.total)}</strong>
              </div>
              {session.payment ? (
                <p className="customer-payment-note">
                  Paid by {session.payment.method} · Ref {session.payment.reference}
                </p>
              ) : (
                <div className="customer-payment-actions">
                  {session.paymentChoice === 'Cash' ? (
                    <p className="customer-payment-note">
                      {session.serviceType === 'delivery'
                        ? 'Cash on delivery selected. Pay when your order arrives.'
                        : 'Cash selected. Please pay the cashier when they bring your bill.'}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => void choosePayment('Cash')}
                    disabled={busy}
                  >
                    {session.serviceType === 'delivery'
                      ? 'Cash on delivery'
                      : 'Pay cash to cashier'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void choosePayment('JazzCash')}
                    disabled={busy}
                  >
                    Pay with JazzCash
                  </button>
                </div>
              )}
            </section>
          ) : (
            <button
              type="button"
              className="btn btn-outline btn-wide"
              onClick={() => void requestBill()}
              disabled={busy}
            >
              Request one combined bill
            </button>
          )}
          {session.payment ? (
            <div className="customer-paid-footer">
              <p className="customer-payment-note">
                Payment received. This private tracking link will continue to show your receipt.
              </p>
              {isDineIn ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={startNewTableOrder}>
                  Start new order for Table {activeTableId}
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="customer-private-link">
            <small>Private tracking link — save it to return to this order.</small>
            <a href={trackingLink}>{trackingLink}</a>
          </div>
        </section>
      ) : null}

      {!token || (session && !session.payment) ? (
        <section className="customer-menu-section" id="customer-menu-toolbar">
          <div className="customer-menu-toolbar reference-toolbar">
            <div className="customer-category-list" aria-label="Menu categories">
              {(['Hot Deals', 'All', 'Pizza', 'BBQ', 'Burgers', 'Drinks', 'Desserts'] as const).map(
                (entry) => (
                  <button
                    type="button"
                    key={entry}
                    className={category === entry ? 'is-active' : ''}
                    onClick={() => setCategory(entry)}
                  >
                    {entry}
                  </button>
                ),
              )}
            </div>
            <label className="customer-search-box reference-search" htmlFor="customer-menu-search">
              <span aria-hidden="true">⌕</span>
              <input
                id="customer-menu-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search burgers, pizza, BBQ..."
              />
            </label>
          </div>

          {visibleMenu.length === 0 ? (
            <div className="empty-state">
              <p>No dishes match “{query}”.</p>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setQuery('');
                  setCategory('All');
                }}
              >
                Show full menu
              </button>
            </div>
          ) : (
            <div className="customer-menu-grid">
              {visibleMenu.map((item) => {
                const qty = basket[item.id]?.qty ?? 0;
                const isBroken = brokenImages[item.id];
                return (
                  <article
                    className={`customer-menu-card ${qty > 0 ? 'is-selected' : ''}`}
                    key={item.id}
                    onMouseMove={handleCardMove}
                    onMouseLeave={handleCardLeave}
                  >
                    <button
                      type="button"
                      className={`customer-menu-image-wrap tint-${item.category.toLowerCase()}`}
                      onClick={() => openQuickView(item)}
                      aria-label={`Inspect ${item.name}`}
                    >
                      {!isBroken ? (
                        <img
                          src={item.image}
                          alt={item.name}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setBrokenImages((prev) => ({ ...prev, [item.id]: true }))
                          }
                        />
                      ) : (
                        <div className="dish-fallback">
                          <span aria-hidden="true">{item.emoji}</span>
                          <small>{item.category}</small>
                        </div>
                      )}
                      {category === 'Hot Deals' ? (
                        <span className="customer-save-badge">Chef&apos;s Pick</span>
                      ) : item.tag ? (
                        <span>{item.tag}</span>
                      ) : null}
                      <span className="quick-view-hint">Quick view</span>
                    </button>

                    <div
                      className="reference-card-info"
                      onClick={() => openQuickView(item)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          openQuickView(item);
                        }
                      }}
                    >
                      <small>{item.category}</small>
                      <h3>{item.name}</h3>
                      <p>{item.desc}</p>
                    </div>

                    <div className="reference-card-foot">
                      <div>
                        {category === 'Hot Deals' ? (
                          <s>{formatMoney(Math.round(item.price * 1.15))}</s>
                        ) : null}
                        <strong>{formatMoney(item.price)}</strong>
                      </div>
                      {qty > 0 ? (
                        <div className="reference-stepper">
                          <button
                            type="button"
                            aria-label={`Remove one ${item.name}`}
                            onClick={() => adjustBasket(item, -1)}
                          >
                            −
                          </button>
                          <span>{qty}</span>
                          <button
                            type="button"
                            aria-label={`Add one ${item.name}`}
                            onClick={() => adjustBasket(item, 1)}
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="reference-add"
                          aria-label={`Add one ${item.name}`}
                          onClick={() => adjustBasket(item, 1)}
                        >
                          +
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {renderCheckoutForm(false)}
        </section>
      ) : null}

      {!session && error ? (
        <p className="customer-order-error" role="alert">
          {error}
        </p>
      ) : null}

      {basketCount > 0 && !cartDrawerOpen ? (
        <button
          type="button"
          className="floating-cart-dock"
          onClick={() => setCartDrawerOpen(true)}
        >
          <span className="floating-cart-meta">
            <strong>
              {basketCount} dish{basketCount === 1 ? '' : 'es'} selected
            </strong>
            <small>{formatMoney(basketTotal)} · Tap to review &amp; place order</small>
          </span>
          <span className="floating-cart-cta">View Cart →</span>
        </button>
      ) : null}

      {quickToast ? (
        <div className="customer-quick-toast" role="status">
          <span aria-hidden="true">✓</span> {quickToast}
        </div>
      ) : null}

      {quickViewItem ? (
        <div
          className="modal-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setQuickViewItem(null);
          }}
        >
          <div
            className="modal dish-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dish-modal-title"
          >
            <div className="dish-modal-media">
              {!brokenImages[quickViewItem.id] ? (
                <img
                  src={quickViewItem.image}
                  alt={quickViewItem.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setBrokenImages((prev) => ({ ...prev, [quickViewItem.id]: true }))
                  }
                />
              ) : (
                <div className={`dish-fallback large tint-${quickViewItem.category.toLowerCase()}`}>
                  <span>{quickViewItem.emoji}</span>
                </div>
              )}
              <button
                type="button"
                className="dish-modal-close"
                aria-label="Close dish preview"
                onClick={() => setQuickViewItem(null)}
              >
                ✕
              </button>
            </div>
            <div className="dish-modal-body">
              <div className="dish-modal-head">
                <div>
                  <span className="eyebrow">{quickViewItem.category}</span>
                  <h2 id="dish-modal-title">{quickViewItem.name}</h2>
                </div>
                <strong className="dish-modal-price">
                  {formatMoney(quickViewItem.price)}
                </strong>
              </div>
              <p className="dish-modal-desc">{quickViewItem.desc}</p>

              <label className="dish-note-label">
                Special preparation note (optional)
                <input
                  value={quickNote}
                  onChange={(event) => setQuickNote(event.target.value)}
                  maxLength={200}
                  placeholder="e.g. Extra crispy, mint sauce on the side"
                />
              </label>

              <div className="dish-modal-footer">
                <div className="customer-menu-stepper">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setQuickQty((q) => Math.max(1, q - 1))}
                  >
                    −
                  </button>
                  <span>{quickQty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setQuickQty((q) => Math.min(20, q + 1))}
                  >
                    +
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={addFromQuickView}
                >
                  Add to order · {formatMoney(quickViewItem.price * quickQty)}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {cartDrawerOpen ? (
        <div
          className="cart-drawer-backdrop"
          role="presentation"
          onClick={(event) => {
            if (event.target === event.currentTarget) setCartDrawerOpen(false);
          }}
        >
          <aside className="cart-drawer" role="dialog" aria-modal="true" aria-label="Your order cart">
            <header className="cart-drawer-head">
              <div>
                <span className="eyebrow">
                  {isDineIn ? `Table ${activeTableId}` : 'Delivery order'}
                </span>
                <h2>Your Basket ({basketCount})</h2>
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close cart"
                onClick={() => setCartDrawerOpen(false)}
              >
                ✕
              </button>
            </header>

            <div className="cart-drawer-body">
              {basketLines.length === 0 ? (
                <div className="cart-drawer-empty">
                  <span>🍽️</span>
                  <strong>Your basket is empty</strong>
                  <p>Tap + on any dish or open quick view to customize your order.</p>
                </div>
              ) : (
                <ul className="cart-drawer-list">
                  {basketLines.map((line) => {
                    const item = catalog.find((entry) => entry.id === line.itemId);
                    if (!item) return null;
                    return (
                      <li className="cart-drawer-item" key={line.itemId}>
                        <img
                          src={item.image}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                        />
                        <div className="cart-drawer-item-info">
                          <strong>{line.name}</strong>
                          <small>{formatMoney(line.price)} each</small>
                          {line.note ? <span className="cart-drawer-note">Note: {line.note}</span> : null}
                        </div>
                        <div className="reference-stepper">
                          <button
                            type="button"
                            aria-label={`Remove one ${line.name}`}
                            onClick={() => adjustBasket(item, -1)}
                          >
                            −
                          </button>
                          <span>{line.qty}</span>
                          <button
                            type="button"
                            aria-label={`Add one ${line.name}`}
                            onClick={() => adjustBasket(item, 1)}
                          >
                            +
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {basketLines.length > 0 ? renderCheckoutForm(true) : null}
          </aside>
        </div>
      ) : null}
    </div>
  );
}

function OrderTrackingCard({
  order,
  serviceType,
  now,
}: {
  order: Order;
  serviceType: 'dine-in' | 'delivery';
  now: number;
}) {
  const stages =
    serviceType === 'delivery'
      ? ['Confirmed', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered']
      : ['Confirmed', 'Preparing', 'Ready', 'Served'];

  const activeIndex = Math.max(0, stages.indexOf(order.status));
  const progressPercent = Math.round(((activeIndex + 1) / stages.length) * 100);
  const remaining = Math.max(0, order.createdAt + (order.etaMinutes ?? 30) * 60_000 - now);
  const isComplete = !['Confirmed', 'Preparing'].includes(order.status);
  const statusNarrative =
    order.status === 'Confirmed'
      ? 'Order received — queued in the kitchen'
      : order.status === 'Preparing'
        ? 'Chef is cooking your dishes fresh right now'
        : order.status === 'Ready'
          ? serviceType === 'dine-in'
            ? 'Your food is Ready! Waiter is bringing it to your table'
            : 'Packed and Ready for delivery dispatch'
          : order.status === 'Out for Delivery'
            ? 'Rider is on the way to your address'
            : order.status === 'Served'
              ? 'Served to your table — enjoy your meal!'
              : 'Delivered — enjoy your meal!';

  const etaLabel =
    order.status === 'Ready'
      ? 'Ready now'
      : order.status === 'Out for Delivery'
        ? 'On the way'
        : order.status === 'Delivered'
          ? 'Delivered'
          : order.status === 'Served'
            ? 'Served'
            : `${Math.floor(remaining / 60_000)}:${String(Math.floor(remaining / 1000) % 60).padStart(2, '0')}`;

  return (
    <article className="customer-ticket">
      <div className="customer-ticket-heading">
        <strong>Kitchen ticket #{order.number}</strong>
        <span
          className={`customer-order-status status-${order.status.toLowerCase().replace(/\s/g, '-')}`}
        >
          {order.status}
        </span>
      </div>

      <p className="customer-ticket-narrative">{statusNarrative}</p>

      <div className="tracking-progress" aria-label={`Order progress: ${order.status}`}>
        <div className="tracking-progress-track">
          <div
            className="tracking-progress-fill"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <div className="tracking-steps">
          {stages.map((stage, index) => (
            <span
              key={stage}
              className={index <= activeIndex ? 'is-reached' : ''}
            >
              {stage}
            </span>
          ))}
        </div>
      </div>

      <p>{order.lines.map((line) => `${line.qty} × ${line.name}${line.note ? ` (${line.note})` : ''}`).join(' · ')}</p>
      {order.note ? <small>Note: {order.note}</small> : null}
      <div className="customer-eta" aria-live="polite">
        <span>{isComplete ? 'Order update' : 'Estimated time remaining'}</span>
        <strong>{etaLabel}</strong>
      </div>
      <small>
        Sent {formatTime(order.createdAt)} · estimated {order.etaMinutes ?? 30} min
      </small>
    </article>
  );
}
