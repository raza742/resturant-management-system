export type Category = 'Burgers' | 'Pizza' | 'BBQ' | 'Drinks' | 'Desserts';

export interface MenuItem {
  id: string;
  name: string;
  category: Category;
  price: number;
  desc: string;
  image: string;
  emoji: string;
  tag?: string;
}

export interface TableMeta {
  id: string;
  seats: number;
  zone: string;
}

export interface CartLine {
  uid: string;
  itemId: string;
  qty: number;
  note: string;
}

export interface OrderLine {
  itemId: string;
  name: string;
  price: number;
  qty: number;
  note: string;
}

export interface Order {
  id: string;
  number: number;
  tableId: string;
  sessionId: string;
  createdAt: number;
  lines: OrderLine[];
  note: string;
  status: OrderStatus;
  rider?: string;
  etaMinutes?: number;
}

export type OrderStatus = 'Confirmed' | 'Preparing' | 'Ready' | 'Out for Delivery' | 'Delivered' | 'Served';

export interface BillLine {
  name: string;
  price: number;
  qty: number;
  note: string;
}

export interface Bill {
  id: string;
  number: number;
  sessionId: string;
  tableId: string;
  createdAt: number;
  lines: BillLine[];
  subtotal: number;
  service: number;
  total: number;
  itemCount: number;
  orderNumbers: number[];
}

export type PaymentMethod = 'Cash' | 'Card' | 'JazzCash' | 'EasyPaisa';

export interface Payment {
  method: PaymentMethod;
  paidAt: number;
  amount: number;
  reference: string;
}

export interface Session {
  id: string;
  tableId: string;
  openedAt: number;
  orders: Order[];
  bill?: Bill;
  payment?: Payment;
  closedAt?: number;
  serviceType?: 'dine-in' | 'delivery';
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  paymentChoice?: 'Cash on Delivery' | 'Cash' | 'JazzCash' | 'Online demo';
}

export interface AppState {
  active: Record<string, Session>;
  history: Session[];
  carts: Record<string, CartLine[]>;
  cartNotes: Record<string, string>;
  orderSeq: number;
  billSeq: number;
  sessionSeq: number;
}

export type View = 'floor' | 'order' | 'tickets' | 'history';

export type DashboardRole = 'admin' | 'kitchen' | 'customer' | 'cashier' | 'waiter' | 'delivery';

export type StaffRole = 'kitchen' | 'cashier' | 'waiter' | 'delivery';

export interface StaffAccount {
  id: string;
  name: string;
  username: string;
  role: StaffRole;
  createdAt: number;
}

export type PrintDoc = { kind: 'ticket'; order: Order } | { kind: 'bill'; session: Session };

export type Action =
  | { type: 'OPEN_TABLE'; tableId: string }
  | { type: 'ADD_ITEM'; tableId: string; item: MenuItem }
  | { type: 'SET_QTY'; tableId: string; uid: string; qty: number }
  | { type: 'SET_LINE_NOTE'; tableId: string; uid: string; note: string }
  | { type: 'SET_CART_NOTE'; tableId: string; note: string }
  | { type: 'SUBMIT_ORDER'; tableId: string }
  | { type: 'CREATE_CUSTOMER_ORDER'; name: string; phone: string; address: string; paymentChoice: 'Cash on Delivery' | 'Online demo'; lines: OrderLine[] }
  | { type: 'UPDATE_ORDER_STATUS'; tableId: string; orderId: string; status: OrderStatus }
  | { type: 'SET_ORDER_RIDER'; tableId: string; orderId: string; rider: string }
  | { type: 'CREATE_BILL'; tableId: string }
  | { type: 'VOID_BILL'; tableId: string }
  | { type: 'CONFIRM_PAYMENT'; tableId: string; method: PaymentMethod }
  | { type: 'RESET' };
