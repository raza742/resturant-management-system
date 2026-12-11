import { MENU } from './data';
import type {
  Action,
  AppState,
  Bill,
  BillLine,
  Order,
  Session,
} from './types';

const STORAGE_KEY = 'royal-taste-pos/v1';
const SERVICE_RATE = 0.05;

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createInitialState(): AppState {
  const now = Date.now();
  const pizza = MENU.find((item) => item.id === 'fajita-pizza')!;
  const drink = MENU.find((item) => item.id === 'mint-margarita')!;
  const dessert = MENU.find((item) => item.id === 'gulab-jamun')!;
  const sessionId = 'sess-t4-initial';

  const initialOrder: Order = {
    id: 'ord-initial-1042',
    number: 1042,
    tableId: 'T4',
    sessionId,
    createdAt: now - 14 * 60 * 1000,
    status: 'Preparing',
    note: 'Serve the drinks first, please.',
    lines: [
      {
        itemId: pizza.id,
        name: pizza.name,
        price: pizza.price,
        qty: 1,
        note: 'Extra green chillies',
      },
      { itemId: drink.id, name: drink.name, price: drink.price, qty: 2, note: '' },
      { itemId: dessert.id, name: dessert.name, price: dessert.price, qty: 2, note: '' },
    ],
  };

  return {
    active: {
      T4: {
        id: sessionId,
        tableId: 'T4',
        openedAt: now - 24 * 60 * 1000,
        orders: [initialOrder],
        serviceType: 'dine-in',
      },
    },
    history: [],
    carts: {},
    cartNotes: {},
    orderSeq: 1042,
    billSeq: 5001,
    sessionSeq: 1,
  };
}

export function sessionSubtotal(session: Session | null): number {
  if (!session) return 0;
  return session.orders.reduce(
    (sum, order) =>
      sum + order.lines.reduce((lineSum, line) => lineSum + line.price * line.qty, 0),
    0,
  );
}

export function sessionItemCount(session: Session | null): number {
  if (!session) return 0;
  return session.orders.reduce(
    (sum, order) => sum + order.lines.reduce((lineSum, line) => lineSum + line.qty, 0),
    0,
  );
}

export function orderTotal(order: Order): number {
  return order.lines.reduce((sum, line) => sum + line.price * line.qty, 0);
}

export function cartSubtotal(cart: { itemId: string; qty: number }[]): number {
  return cart.reduce((sum, line) => {
    const item = MENU.find((entry) => entry.id === line.itemId);
    return sum + (item ? item.price * line.qty : 0);
  }, 0);
}

export function buildBill(session: Session, number: number): Bill {
  const grouped = new Map<string, BillLine>();

  for (const order of session.orders) {
    for (const line of order.lines) {
      const key = `${line.itemId}|${line.price}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += line.qty;
        if (line.note && !existing.note.split(' · ').includes(line.note)) {
          existing.note = existing.note ? `${existing.note} · ${line.note}` : line.note;
        }
      } else {
        grouped.set(key, {
          name: line.name,
          price: line.price,
          qty: line.qty,
          note: line.note,
        });
      }
    }
  }

  const lines = [...grouped.values()];
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const service = Math.round(subtotal * SERVICE_RATE);

  return {
    id: newId('bill'),
    number,
    sessionId: session.id,
    tableId: session.tableId,
    createdAt: Date.now(),
    lines,
    subtotal,
    service,
    total: subtotal + service,
    itemCount: lines.reduce((sum, line) => sum + line.qty, 0),
    orderNumbers: session.orders.map((order) => order.number),
  };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'OPEN_TABLE': {
      if (state.active[action.tableId]) return state;
      const session: Session = {
        id: newId('sess'),
        tableId: action.tableId,
        openedAt: Date.now(),
        orders: [],
        serviceType: 'dine-in',
      };
      return {
        ...state,
        sessionSeq: state.sessionSeq + 1,
        active: { ...state.active, [action.tableId]: session },
        carts: { ...state.carts, [action.tableId]: [] },
        cartNotes: { ...state.cartNotes, [action.tableId]: '' },
      };
    }

    case 'ADD_ITEM': {
      const cart = state.carts[action.tableId] ?? [];
      const existing = cart.find((line) => line.itemId === action.item.id);
      const next = existing
        ? cart.map((line) =>
            line.uid === existing.uid ? { ...line, qty: Math.min(99, line.qty + 1) } : line,
          )
        : [
            ...cart,
            { uid: newId('line'), itemId: action.item.id, qty: 1, note: '' },
          ];
      return { ...state, carts: { ...state.carts, [action.tableId]: next } };
    }

    case 'SET_QTY': {
      const cart = state.carts[action.tableId] ?? [];
      const next = cart.flatMap((line) => {
        if (line.uid !== action.uid) return [line];
        if (action.qty <= 0) return [];
        return [{ ...line, qty: Math.min(99, action.qty) }];
      });
      return { ...state, carts: { ...state.carts, [action.tableId]: next } };
    }

    case 'SET_LINE_NOTE': {
      const cart = state.carts[action.tableId] ?? [];
      return {
        ...state,
        carts: {
          ...state.carts,
          [action.tableId]: cart.map((line) =>
            line.uid === action.uid ? { ...line, note: action.note } : line,
          ),
        },
      };
    }

    case 'SET_CART_NOTE':
      return {
        ...state,
        cartNotes: { ...state.cartNotes, [action.tableId]: action.note },
      };

    case 'SUBMIT_ORDER': {
      const session = state.active[action.tableId];
      const cart = state.carts[action.tableId] ?? [];
      if (!session || session.bill || cart.length === 0) return state;

      const lines = cart.flatMap((line) => {
        const item = MENU.find((entry) => entry.id === line.itemId);
        if (!item) return [];
        return [
          {
            itemId: item.id,
            name: item.name,
            price: item.price,
            qty: line.qty,
            note: line.note.trim(),
          },
        ];
      });
      if (lines.length === 0) return state;

      const number = state.orderSeq + 1;
      const order: Order = {
        id: newId('ord'),
        number,
        tableId: action.tableId,
        sessionId: session.id,
        createdAt: Date.now(),
        lines,
        note: (state.cartNotes[action.tableId] ?? '').trim(),
        status: 'Confirmed',
      };

      return {
        ...state,
        orderSeq: number,
        active: {
          ...state.active,
          [action.tableId]: { ...session, orders: [...session.orders, order] },
        },
        carts: { ...state.carts, [action.tableId]: [] },
        cartNotes: { ...state.cartNotes, [action.tableId]: '' },
      };
    }

    case 'CREATE_CUSTOMER_ORDER': {
      if (action.lines.length === 0) return state;
      const number = state.orderSeq + 1;
      const tableId = `WEB-${number}`;
      const sessionId = newId('sess');
      const order: Order = {
        id: newId('ord'),
        number,
        tableId,
        sessionId,
        createdAt: Date.now(),
        lines: action.lines,
        note: '',
        status: 'Confirmed',
      };
      const session: Session = {
        id: sessionId,
        tableId,
        openedAt: Date.now(),
        orders: [order],
        serviceType: 'delivery',
        customerName: action.name.trim(),
        customerPhone: action.phone.trim(),
        deliveryAddress: action.address.trim(),
        paymentChoice: action.paymentChoice,
      };
      return {
        ...state,
        orderSeq: number,
        sessionSeq: state.sessionSeq + 1,
        active: { ...state.active, [tableId]: session },
      };
    }

    case 'UPDATE_ORDER_STATUS': {
      const session = state.active[action.tableId];
      if (!session) return state;
      return {
        ...state,
        active: {
          ...state.active,
          [action.tableId]: {
            ...session,
            orders: session.orders.map((order) =>
              order.id === action.orderId ? { ...order, status: action.status } : order,
            ),
          },
        },
      };
    }

    case 'SET_ORDER_RIDER': {
      const session = state.active[action.tableId];
      if (!session) return state;
      return {
        ...state,
        active: {
          ...state.active,
          [action.tableId]: {
            ...session,
            orders: session.orders.map((order) =>
              order.id === action.orderId ? { ...order, rider: action.rider } : order,
            ),
          },
        },
      };
    }

    case 'CREATE_BILL': {
      const session = state.active[action.tableId];
      if (!session || session.orders.length === 0 || session.bill) return state;
      const number = state.billSeq + 1;
      return {
        ...state,
        billSeq: number,
        active: {
          ...state.active,
          [action.tableId]: { ...session, bill: buildBill(session, number) },
        },
      };
    }

    case 'VOID_BILL': {
      const session = state.active[action.tableId];
      if (!session?.bill || session.payment) return state;
      const reopened: Session = {
        id: session.id,
        tableId: session.tableId,
        openedAt: session.openedAt,
        orders: session.orders,
      };
      return {
        ...state,
        active: { ...state.active, [action.tableId]: reopened },
      };
    }

    case 'CONFIRM_PAYMENT': {
      const session = state.active[action.tableId];
      if (!session?.bill || session.payment) return state;

      const paidAt = Date.now();
      const closed: Session = {
        ...session,
        closedAt: paidAt,
        payment: {
          method: action.method,
          paidAt,
          amount: session.bill.total,
          reference: `PAY-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        },
      };

      const active = { ...state.active };
      delete active[action.tableId];

      return {
        ...state,
        active,
        history: [closed, ...state.history],
        carts: { ...state.carts, [action.tableId]: [] },
        cartNotes: { ...state.cartNotes, [action.tableId]: '' },
      };
    }

    case 'RESET':
      return createInitialState();

    default:
      return state;
  }
}

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !parsed.active ||
      !Array.isArray(parsed.history) ||
      typeof parsed.orderSeq !== 'number' ||
      typeof parsed.billSeq !== 'number'
    ) {
      return createInitialState();
    }
    const base = createInitialState();
    return {
      ...base,
      ...parsed,
      active: parsed.active,
      history: parsed.history,
      carts: parsed.carts ?? {},
      cartNotes: parsed.cartNotes ?? {},
    };
  } catch {
    return createInitialState();
  }
}

export function saveState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* Storage may be unavailable; the workspace continues in memory. */
  }
}
