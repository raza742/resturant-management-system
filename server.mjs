import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || join(ROOT, 'data');
const API_HOST = process.env.API_HOST || '127.0.0.1';
mkdirSync(DATA_DIR, { recursive: true });

const database = new DatabaseSync(join(DATA_DIR, 'restaurant.sqlite'));
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'kitchen', 'customer', 'cashier', 'waiter', 'delivery')),
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS customer_sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    service_type TEXT NOT NULL CHECK (service_type IN ('dine-in', 'delivery')),
    table_id TEXT NOT NULL,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    delivery_address TEXT NOT NULL,
    eta_minutes INTEGER NOT NULL,
    bill_requested_at INTEGER,
    bill_number INTEGER UNIQUE,
    payment_method TEXT CHECK (payment_method IN ('Cash', 'JazzCash')),
    payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
    payment_reference TEXT,
    paid_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS waiter_alerts (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT 'Customer needs assistance',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'acknowledged')),
    requested_at INTEGER NOT NULL,
    acknowledged_at INTEGER,
    acknowledged_by TEXT
  );
  CREATE TABLE IF NOT EXISTS customer_orders (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES customer_sessions(id) ON DELETE CASCADE,
    number INTEGER NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    eta_minutes INTEGER NOT NULL,
    lines_json TEXT NOT NULL,
    note TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('Confirmed', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered', 'Served'))
  );
  CREATE TABLE IF NOT EXISTS sequences (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS menu_items (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    price INTEGER NOT NULL,
    description TEXT NOT NULL,
    image TEXT NOT NULL,
    emoji TEXT NOT NULL,
    tag TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS floor_state (
    id TEXT PRIMARY KEY,
    state_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS workspace_settings (
    id TEXT PRIMARY KEY,
    settings_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL DEFAULT '',
    actor_name TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  );
`);

const existingUsersSchema = database
  .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
  .get()?.sql;
if (existingUsersSchema && !existingUsersSchema.includes("'superadmin'")) {
  database.exec(`
    PRAGMA foreign_keys = OFF;
    BEGIN TRANSACTION;
    CREATE TABLE users_migrated (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'kitchen', 'customer', 'cashier', 'waiter', 'delivery')),
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );
    INSERT INTO users_migrated (id, username, name, role, password_salt, password_hash, is_active, created_at)
    SELECT id, username, name, role, password_salt, password_hash, is_active, created_at FROM users;
    DROP TABLE users;
    ALTER TABLE users_migrated RENAME TO users;
    COMMIT;
    PRAGMA foreign_keys = ON;
  `);
}

const menuCategoryIds = {
  Burgers: new Set(['zinger', 'beef-cheese', 'chicken-patty', 'double-decker']),
  Pizza: new Set(['fajita-pizza', 'tikka-pizza', 'sicilian', 'crown-crust']),
  BBQ: new Set(['seekh', 'bihari', 'malai', 'tikka-leg']),
  Drinks: new Set(['lime-soda', 'mint-margarita', 'soft-drink', 'kashmiri-chai']),
  Desserts: new Set(['lava-cake', 'gulab-jamun', 'cheesecake', 'falooda']),
};

function categoryForMenuId(id) {
  for (const [category, ids] of Object.entries(menuCategoryIds)) {
    if (ids.has(id)) return category;
  }
  return 'Drinks';
}

const seedMenu = database.prepare('SELECT COUNT(*) AS count FROM menu_items').get();
if (seedMenu.count === 0) {
  const seedCatalog = JSON.parse(readFileSync(join(ROOT, 'src', 'menuCatalog.json'), 'utf8'));
  const insertMenu = database.prepare(`
    INSERT INTO menu_items (id, name, category, price, description, image, emoji, tag, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `);
  for (const [id, item] of Object.entries(seedCatalog)) {
    const now = Date.now();
    const category = categoryForMenuId(id);
    const emoji = category === 'Burgers' ? '🍔' : category === 'Pizza' ? '🍕' : category === 'BBQ' ? '🍢' : category === 'Drinks' ? '🥤' : '🍰';
    insertMenu.run(id, item.name, category, item.price, 'Prepared fresh by Gillani Hotel and Restaurant.', `/menu/${id}.jpg`, emoji, null, now, now);
  }
}

const SESSION_COOKIE = 'royal_taste_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const staffRoles = new Set(['kitchen', 'cashier', 'waiter', 'delivery']);
const allWorkspaceRoles = new Set(['superadmin', 'admin', 'kitchen', 'cashier', 'waiter', 'delivery']);
const customerOrderEtaMinutes = Math.floor(Math.max(5, Math.min(180, Number(process.env.CUSTOMER_ORDER_ETA_MINUTES) || 30)));

const DEFAULT_WORKSPACE_SETTINGS = {
  restaurantName: 'Gillani Hotel and Restaurant',
  shortBrand: 'Gillani Hotel',
  tagline: 'Hotel & Restaurant Smart Operations',
  address: 'Main Boulevard, Gulberg III, Lahore',
  phone: '042-3577 8899',
  ntn: '8842-1190',
  serviceChargePct: 5,
  defaultEtaMinutes: customerOrderEtaMinutes,
  qrOrderingEnabled: true,
  deliveryOrderingEnabled: true,
  waiterBellEnabled: true,
};

function getWorkspaceSettings() {
  const row = database.prepare("SELECT settings_json, updated_at, updated_by FROM workspace_settings WHERE id = 'main'").get();
  if (row) {
    try {
      const parsed = JSON.parse(row.settings_json);
      return {
        ...DEFAULT_WORKSPACE_SETTINGS,
        ...parsed,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by || '',
      };
    } catch {
      /* Fall back to defaults */
    }
  }
  const now = Date.now();
  database
    .prepare("INSERT OR REPLACE INTO workspace_settings (id, settings_json, updated_at, updated_by) VALUES ('main', ?, ?, 'system')")
    .run(JSON.stringify(DEFAULT_WORKSPACE_SETTINGS), now);
  return { ...DEFAULT_WORKSPACE_SETTINGS, updatedAt: now, updatedBy: 'system' };
}

function saveWorkspaceSettings(input, actorName = 'Superadmin') {
  const current = getWorkspaceSettings();
  const restaurantName = String(input.restaurantName ?? current.restaurantName).trim();
  const shortBrand = String(input.shortBrand ?? current.shortBrand).trim();
  const tagline = String(input.tagline ?? current.tagline).trim();
  const address = String(input.address ?? current.address).trim();
  const phone = String(input.phone ?? current.phone).trim();
  const ntn = String(input.ntn ?? current.ntn).trim();
  const serviceChargePct = Number(input.serviceChargePct ?? current.serviceChargePct);
  const defaultEtaMinutes = Number(input.defaultEtaMinutes ?? current.defaultEtaMinutes);

  if (restaurantName.length < 2 || restaurantName.length > 80) throw new Error('Restaurant name must be 2–80 characters.');
  if (shortBrand.length < 2 || shortBrand.length > 40) throw new Error('Short brand title must be 2–40 characters.');
  if (tagline.length < 2 || tagline.length > 80) throw new Error('Tagline must be 2–80 characters.');
  if (address.length < 2 || address.length > 160) throw new Error('Address must be 2–160 characters.');
  if (phone.length < 3 || phone.length > 40) throw new Error('Phone number must be 3–40 characters.');
  if (ntn.length < 2 || ntn.length > 40) throw new Error('NTN / Tax ID must be 2–40 characters.');
  if (!Number.isInteger(serviceChargePct) || serviceChargePct < 0 || serviceChargePct > 25) {
    throw new Error('Service charge must be a whole percentage between 0% and 25%.');
  }
  if (!Number.isInteger(defaultEtaMinutes) || defaultEtaMinutes < 5 || defaultEtaMinutes > 180) {
    throw new Error('Default preparation ETA must be between 5 and 180 minutes.');
  }

  const next = {
    restaurantName,
    shortBrand,
    tagline,
    address,
    phone,
    ntn,
    serviceChargePct,
    defaultEtaMinutes,
    qrOrderingEnabled: input.qrOrderingEnabled !== undefined ? Boolean(input.qrOrderingEnabled) : current.qrOrderingEnabled,
    deliveryOrderingEnabled: input.deliveryOrderingEnabled !== undefined ? Boolean(input.deliveryOrderingEnabled) : current.deliveryOrderingEnabled,
    waiterBellEnabled: input.waiterBellEnabled !== undefined ? Boolean(input.waiterBellEnabled) : current.waiterBellEnabled,
  };
  const now = Date.now();
  database
    .prepare("INSERT OR REPLACE INTO workspace_settings (id, settings_json, updated_at, updated_by) VALUES ('main', ?, ?, ?)")
    .run(JSON.stringify(next), now, actorName);
  return { ...next, updatedAt: now, updatedBy: actorName };
}

function recordAudit(user, action, target = '', details = '') {
  try {
    database.prepare(`
      INSERT INTO audit_logs (id, actor_id, actor_name, actor_role, action, target, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomBytes(16).toString('hex'),
      user?.id ?? '',
      String(user?.name ?? 'System').slice(0, 80),
      String(user?.role ?? 'system').slice(0, 32),
      String(action).slice(0, 64),
      String(target).slice(0, 120),
      String(details).slice(0, 240),
      Date.now(),
    );
  } catch {
    /* Non-fatal audit write */
  }
}

function isManagerRole(role) {
  return role === 'superadmin' || role === 'admin';
}

function createInitialFloorState() {
  const now = Date.now();
  const getMenu = (id, fallbackName, fallbackPrice) =>
    database.prepare('SELECT id, name, price FROM menu_items WHERE id = ?').get(id) ?? {
      id,
      name: fallbackName,
      price: fallbackPrice,
    };
  const pizza = getMenu('fajita-pizza', 'Chicken Fajita Pizza', 1250);
  const drink = getMenu('mint-margarita', 'Mint Margarita', 290);
  const dessert = getMenu('gulab-jamun', 'Hot Gulab Jamun (4 pcs)', 320);
  const sessionId = 'sess-t4-initial';

  return {
    active: {
      T4: {
        id: sessionId,
        tableId: 'T4',
        openedAt: now - 24 * 60 * 1000,
        serviceType: 'dine-in',
        orders: [
          {
            id: 'ord-initial-1042',
            number: 1042,
            tableId: 'T4',
            sessionId,
            createdAt: now - 14 * 60 * 1000,
            status: 'Preparing',
            note: 'Serve the drinks first, please.',
            lines: [
              { itemId: pizza.id, name: pizza.name, price: pizza.price, qty: 1, note: 'Extra green chillies' },
              { itemId: drink.id, name: drink.name, price: drink.price, qty: 2, note: '' },
              { itemId: dessert.id, name: dessert.name, price: dessert.price, qty: 2, note: '' },
            ],
          },
        ],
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

function getFloorState() {
  const row = database.prepare("SELECT state_json FROM floor_state WHERE id = 'main'").get();
  if (row) {
    try {
      return JSON.parse(row.state_json);
    } catch {
      /* Fall back to fresh initial state */
    }
  }
  const initial = createInitialFloorState();
  database
    .prepare("INSERT OR REPLACE INTO floor_state (id, state_json, updated_at) VALUES ('main', ?, ?)")
    .run(JSON.stringify(initial), Date.now());
  return initial;
}

function saveFloorState(nextState) {
  database
    .prepare("INSERT OR REPLACE INTO floor_state (id, state_json, updated_at) VALUES ('main', ?, ?)")
    .run(JSON.stringify(nextState), Date.now());
  return nextState;
}

function buildServerBill(session, number) {
  const grouped = new Map();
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
        grouped.set(key, { name: line.name, price: line.price, qty: line.qty, note: line.note || '' });
      }
    }
  }
  const lines = [...grouped.values()];
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const servicePct = getWorkspaceSettings().serviceChargePct;
  const service = Math.round(subtotal * (servicePct / 100));
  return {
    id: `bill-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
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
const loginAttempts = new Map();
const genericLoginError = 'Username or password is incorrect.';
const customerTableIds = new Set(Array.from({ length: 10 }, (_, index) => `T${index + 1}`));
const menuCatalog = new Map(Object.entries(JSON.parse(readFileSync(join(ROOT, 'src', 'menuCatalog.json'), 'utf8'))));

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    ...headers,
  });
  response.end(JSON.stringify(value));
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2_097_152) {
        reject(new Error('Request is too large.'));
        request.destroy();
      }
    });
    request.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('Invalid JSON body.'));
      }
    });
    request.on('error', reject);
  });
}

function cookieValue(request, name) {
  const cookies = request.headers.cookie?.split(';') ?? [];
  for (const cookie of cookies) {
    const [key, ...value] = cookie.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return '';
}

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function isHttpsRequest(request) {
  const proto = String(request?.headers?.['x-forwarded-proto'] ?? '');
  const origin = String(request?.headers?.origin ?? '');
  return process.env.NODE_ENV === 'production' || proto.includes('https') || origin.startsWith('https://');
}

function setSessionCookie(request, response, token) {
  const https = isHttpsRequest(request);
  const attrs = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; ${attrs}; Path=/; Max-Age=${SESSION_TTL_MS / 1000}`,
  );
}

function clearSessionCookie(request, response) {
  const https = isHttpsRequest(request);
  const attrs = https ? 'SameSite=None; Secure' : 'SameSite=Lax';
  response.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; ${attrs}; Path=/; Max-Age=0`);
}

function publicUser(user) {
  return { id: user.id, username: user.username, name: user.name, role: user.role };
}

function createUser({ username, name, role, password }) {
  const normalizedUsername = String(username ?? '').trim().toLowerCase();
  const cleanName = String(name ?? '').trim();
  if (!/^[a-z0-9._-]{3,32}$/.test(normalizedUsername)) {
    throw new Error('Username must be 3–32 characters using letters, numbers, dot, dash or underscore.');
  }
  if (cleanName.length < 2 || cleanName.length > 80) throw new Error('Enter a name between 2 and 80 characters.');
  if (typeof password !== 'string' || password.length < 6 || password.length > 256) {
    throw new Error('Password must be at least 6 characters.');
  }
  const salt = randomBytes(16).toString('hex');
  const passwordHash = scryptSync(password, salt, 64).toString('hex');
  const user = {
    id: randomBytes(16).toString('hex'),
    username: normalizedUsername,
    name: cleanName,
    role,
    password_salt: salt,
    password_hash: passwordHash,
    is_active: 1,
    created_at: Date.now(),
  };
  database.prepare(`
    INSERT INTO users (id, username, name, role, password_salt, password_hash, is_active, created_at)
    VALUES (@id, @username, @name, @role, @password_salt, @password_hash, @is_active, @created_at)
  `).run(user);
  return user;
}

function validateCustomerLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > 30) {
    throw new Error('Choose between 1 and 30 menu items.');
  }
  return lines.map((line) => {
    const item = database.prepare('SELECT id, name, price FROM menu_items WHERE id = ? AND is_active = 1').get(line?.itemId);
    if (!item || !Number.isInteger(line.qty) || line.qty < 1 || line.qty > 99) {
      throw new Error('One or more order items are invalid.');
    }
    if (typeof line.note !== 'string' || line.note.length > 200) {
      throw new Error('Special instructions must be 200 characters or fewer.');
    }
    return { itemId: line.itemId, name: item.name, price: item.price, qty: line.qty, note: line.note.trim() };
  });
}

function nextSequence(name, initialValue) {
  database.prepare('INSERT OR IGNORE INTO sequences (name, value) VALUES (?, ?)').run(name, initialValue);
  const next = database.prepare('SELECT value FROM sequences WHERE name = ?').get(name).value + 1;
  database.prepare('UPDATE sequences SET value = ? WHERE name = ?').run(next, name);
  return next;
}

function createCustomerOrder(sessionId, lines, note) {
  const number = nextSequence('customer_order', 7000);
  const createdAt = Date.now();
  const etaMinutes = getWorkspaceSettings().defaultEtaMinutes;
  const order = {
    id: randomBytes(16).toString('hex'),
    session_id: sessionId,
    number,
    created_at: createdAt,
    eta_minutes: etaMinutes,
    lines_json: JSON.stringify(lines),
    note,
    status: 'Confirmed',
  };
  database.prepare(`
    INSERT INTO customer_orders (id, session_id, number, created_at, eta_minutes, lines_json, note, status)
    VALUES (@id, @session_id, @number, @created_at, @eta_minutes, @lines_json, @note, @status)
  `).run(order);
  return order;
}

function customerBill(session, orders) {
  if (!session.bill_requested_at || !session.bill_number) return undefined;
  const grouped = new Map();
  for (const order of orders) {
    for (const line of order.lines) {
      const key = `${line.itemId}|${line.price}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += line.qty;
        if (line.note && !existing.note.split(' · ').includes(line.note)) {
          existing.note = existing.note ? `${existing.note} · ${line.note}` : line.note;
        }
      } else {
        grouped.set(key, { name: line.name, price: line.price, qty: line.qty, note: line.note });
      }
    }
  }
  const lines = [...grouped.values()];
  const subtotal = lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const servicePct = getWorkspaceSettings().serviceChargePct;
  const service = Math.round(subtotal * (servicePct / 100));
  return {
    id: `customer-bill-${session.id}`,
    number: session.bill_number,
    sessionId: session.id,
    tableId: session.table_id,
    createdAt: session.bill_requested_at,
    lines,
    subtotal,
    service,
    total: subtotal + service,
    itemCount: lines.reduce((sum, line) => sum + line.qty, 0),
    orderNumbers: orders.map((order) => order.number),
  };
}

function publicCustomerSession(session, { includePayment = true } = {}) {
  const orders = database.prepare('SELECT * FROM customer_orders WHERE session_id = ? ORDER BY created_at').all(session.id)
    .map((order) => ({
      id: order.id,
      number: order.number,
      tableId: session.table_id,
      sessionId: session.id,
      createdAt: order.created_at,
      etaMinutes: order.eta_minutes,
      lines: JSON.parse(order.lines_json),
      note: order.note,
      status: order.status,
    }));
  const bill = customerBill(session, orders);
  const paidAt = session.paid_at ?? undefined;
  const payment = includePayment && paidAt && bill ? {
    method: session.payment_method,
    paidAt,
    amount: bill.total,
    reference: session.payment_reference,
  } : undefined;
  return {
    id: session.id,
    tableId: session.table_id,
    openedAt: session.created_at,
    orders,
    bill,
    payment,
    closedAt: paidAt,
    serviceType: session.service_type,
    customerName: session.customer_name,
    customerPhone: session.customer_phone,
    deliveryAddress: session.delivery_address,
    paymentChoice: session.payment_method,
  };
}

function findCustomerSession(token) {
  if (typeof token !== 'string' || token.length !== 43) return null;
  return database.prepare('SELECT * FROM customer_sessions WHERE token_hash = ?').get(tokenHash(token)) ?? null;
}

function customerSessionInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Order details are invalid.');
  }
  const serviceType = input.serviceType;
  if (serviceType !== 'dine-in' && serviceType !== 'delivery') {
    throw new Error('Choose dine-in or delivery.');
  }
  const tableId = serviceType === 'dine-in' ? String(input.tableId ?? '').trim().toUpperCase() : 'WEB';
  if (serviceType === 'dine-in' && !customerTableIds.has(tableId)) {
    throw new Error('Choose a valid restaurant table.');
  }
  const name = String(input.name ?? '').trim();
  const phone = String(input.phone ?? '').trim();
  const address = String(input.address ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new Error('Enter a name between 2 and 80 characters.');
  if (phone.length > 24 || address.length > 240
    || serviceType === 'delivery' && (phone.length < 7 || address.length < 5)
    || serviceType === 'dine-in' && (phone.length > 0 && phone.length < 7 || address.length > 0 && address.length < 5)) {
    throw new Error('Enter a valid phone number and delivery address.');
  }
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > 300) throw new Error('Order instructions must be 300 characters or fewer.');
  return { serviceType, tableId, name, phone, address, note, lines: validateCustomerLines(input.lines) };
}

function createSession(user, request, response) {
  const token = randomBytes(32).toString('base64url');
  database.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash(token), user.id, Date.now() + SESSION_TTL_MS);
  setSessionCookie(request, response, token);
}

function getSessionUser(request) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return null;
  const hash = tokenHash(token);
  const row = database.prepare(`
    SELECT users.id, users.username, users.name, users.role, sessions.expires_at
    FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND users.is_active = 1
  `).get(hash);
  if (!row) return null;
  if (row.expires_at <= Date.now()) {
    database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return row;
}

function setupTokenMatches(candidate) {
  const expected = process.env.ADMIN_SETUP_TOKEN ?? '';
  if (expected.length < 24) return process.env.NODE_ENV !== 'production' && ['127.0.0.1', '::1', 'localhost'].includes(API_HOST);
  if (typeof candidate !== 'string') return false;
  const actualBytes = Buffer.from(candidate);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

function allowLoginAttempt(key) {
  const now = Date.now();
  const recent = (loginAttempts.get(key) ?? []).filter((time) => now - time < 15 * 60 * 1000);
  if (recent.length >= 8) return false;
  recent.push(now);
  loginAttempts.set(key, recent);
  return true;
}

function isSameOriginMutation(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  const host = String(request.headers['x-forwarded-host'] ?? request.headers.host ?? '').split(',')[0].trim();
  if (!host) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

async function handleRequest(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  const method = request.method ?? 'GET';

  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && (url.pathname.startsWith('/api/staff') || url.pathname.startsWith('/api/superadmin') || url.pathname === '/api/auth/change-password')) {
    if (!isSameOriginMutation(request)) {
      return sendJson(response, 403, { error: 'Cross-origin request rejected.' });
    }
  }

  if (method === 'GET' && url.pathname === '/api/health') {
    return sendJson(response, 200, { ok: true });
  }

  if (method === 'GET' && url.pathname === '/api/workspace') {
    return sendJson(response, 200, { workspace: getWorkspaceSettings() });
  }

  if (method === 'GET' && url.pathname === '/api/menu') {
    const items = database.prepare(`
      SELECT id, name, category, price, description AS desc, image, emoji, tag
      FROM menu_items WHERE is_active = 1 ORDER BY created_at, name
    `).all();
    return sendJson(response, 200, { items });
  }

  if (url.pathname === '/api/staff/menu' && ['GET', 'POST'].includes(method)) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!isManagerRole(user.role)) return sendJson(response, 403, { error: 'Admin or Superadmin access required.' });
    if (method === 'GET') {
      const items = database.prepare(`
        SELECT id, name, category, price, description AS desc, image, emoji, tag, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
        FROM menu_items ORDER BY created_at, name
      `).all();
      return sendJson(response, 200, { items });
    }
    try {
      const input = await readJson(request);
      const name = String(input.name ?? '').trim();
      const category = String(input.category ?? '').trim();
      const price = Number(input.price);
      const description = String(input.description ?? input.desc ?? '').trim();
      const image = String(input.image ?? '').trim();
      if (name.length < 2 || name.length > 80) throw new Error('Item name must be 2–80 characters.');
      if (!['Burgers', 'Pizza', 'BBQ', 'Drinks', 'Desserts'].includes(category)) throw new Error('Choose a valid category.');
      if (!Number.isInteger(price) || price < 1 || price > 999999) throw new Error('Enter a valid price.');
      if (description.length > 300) throw new Error('Description must be 300 characters or fewer.');
      if (!image || image.length > 2_000_000) throw new Error('Add an image URL or upload an image.');
      if (!/^([/]|https?:\/\/|data:image\/(png|jpeg|jpg|webp);base64,)/i.test(image)) throw new Error('Use an image URL or uploaded image.');
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'menu-item';
      let id = slug;
      let suffix = 2;
      while (database.prepare('SELECT 1 FROM menu_items WHERE id = ?').get(id)) id = `${slug}-${suffix++}`;
      const now = Date.now();
      database.prepare(`
        INSERT INTO menu_items (id, name, category, price, description, image, emoji, tag, is_active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      `).run(id, name, category, price, description, image, String(input.emoji ?? '').slice(0, 8) || '🍽️', input.tag ? String(input.tag).trim().slice(0, 30) : null, now, now);
      const item = database.prepare(`SELECT id, name, category, price, description AS desc, image, emoji, tag, is_active AS isActive FROM menu_items WHERE id = ?`).get(id);
      recordAudit(user, 'ADD_MENU_ITEM', name, `${category} · PKR ${price}`);
      return sendJson(response, 201, { item });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  const staffMenuItemMatch = url.pathname.match(/^\/api\/staff\/menu\/([a-z0-9-]+)$/);
  if (staffMenuItemMatch && ['PATCH', 'DELETE'].includes(method)) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!isManagerRole(user.role)) return sendJson(response, 403, { error: 'Admin or Superadmin access required.' });
    const id = staffMenuItemMatch[1];
    if (method === 'DELETE') {
      const result = database.prepare('UPDATE menu_items SET is_active = 0, updated_at = ? WHERE id = ?').run(Date.now(), id);
      if (!result.changes) return sendJson(response, 404, { error: 'Menu item not found.' });
      recordAudit(user, 'REMOVE_MENU_ITEM', id);
      return sendJson(response, 200, { ok: true });
    }
    try {
      const input = await readJson(request);
      const existing = database.prepare('SELECT * FROM menu_items WHERE id = ?').get(id);
      if (!existing) return sendJson(response, 404, { error: 'Menu item not found.' });
      const name = String(input.name ?? existing.name).trim();
      const category = String(input.category ?? existing.category).trim();
      const price = Number(input.price ?? existing.price);
      const description = String(input.description ?? input.desc ?? existing.description).trim();
      const image = String(input.image ?? existing.image).trim();
      if (name.length < 2 || name.length > 80) throw new Error('Item name must be 2–80 characters.');
      if (!['Burgers', 'Pizza', 'BBQ', 'Drinks', 'Desserts'].includes(category)) throw new Error('Choose a valid category.');
      if (!Number.isInteger(price) || price < 1 || price > 999999) throw new Error('Enter a valid price.');
      if (description.length > 300) throw new Error('Description must be 300 characters or fewer.');
      if (!image || image.length > 2_000_000) throw new Error('Add an image URL or upload an image.');
      database.prepare(`
        UPDATE menu_items SET name=?, category=?, price=?, description=?, image=?, emoji=?, tag=?, is_active=?, updated_at=? WHERE id=?
      `).run(name, category, price, description, image, String(input.emoji ?? existing.emoji).slice(0, 8), input.tag ? String(input.tag).trim().slice(0, 30) : null, input.isActive === false ? 0 : 1, Date.now(), id);
      const item = database.prepare(`SELECT id, name, category, price, description AS desc, image, emoji, tag, is_active AS isActive FROM menu_items WHERE id = ?`).get(id);
      recordAudit(user, 'UPDATE_MENU_ITEM', name, `${category} · PKR ${price}`);
      return sendJson(response, 200, { item });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'GET' && url.pathname === '/api/auth/status') {
    const ownerCount = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role IN ('superadmin', 'admin') AND is_active = 1").get().count;
    const superadminCount = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'superadmin' AND is_active = 1").get().count;
    const setupTokenRequired = (process.env.ADMIN_SETUP_TOKEN ?? '').length >= 24;
    return sendJson(response, 200, {
      setupRequired: ownerCount === 0,
      hasSuperadmin: superadminCount > 0,
      setupEnabled: setupTokenRequired || process.env.NODE_ENV !== 'production' && ['127.0.0.1', '::1', 'localhost'].includes(API_HOST),
      setupTokenRequired,
    });
  }

  if (method === 'POST' && url.pathname === '/api/auth/setup') {
    const input = await readJson(request);
    const ownerExists = database.prepare("SELECT 1 FROM users WHERE role IN ('superadmin', 'admin') AND is_active = 1 LIMIT 1").get();
    if (ownerExists) return sendJson(response, 409, { error: 'Initial setup is already complete.' });
    if (!setupTokenMatches(input.setupToken)) return sendJson(response, 403, { error: 'Setup token is invalid or not configured on the server.' });
    try {
      const superadmin = createUser({ ...input, role: 'superadmin' });
      createSession(superadmin, request, response);
      recordAudit(superadmin, 'BOOTSTRAP_SUPERADMIN', `@${superadmin.username}`, 'Created centralized Superadmin owner account');
      return sendJson(response, 201, { user: publicUser(superadmin) });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return sendJson(response, 409, { error: 'That username is already taken.' });
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'POST' && url.pathname === '/api/auth/claim-superadmin') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'admin') return sendJson(response, 403, { error: 'Only an existing Admin can claim initial Superadmin ownership.' });
    const superadminExists = database.prepare("SELECT 1 FROM users WHERE role = 'superadmin' AND is_active = 1 LIMIT 1").get();
    if (superadminExists) return sendJson(response, 409, { error: 'A Superadmin account already exists.' });
    database.prepare("UPDATE users SET role = 'superadmin' WHERE id = ?").run(user.id);
    const updated = database.prepare('SELECT id, username, name, role FROM users WHERE id = ?').get(user.id);
    recordAudit(updated, 'CLAIM_SUPERADMIN', `@${updated.username}`, 'Upgraded initial Admin to centralized Superadmin');
    return sendJson(response, 200, { user: publicUser(updated) });
  }

  if (method === 'POST' && url.pathname === '/api/auth/login') {
    const input = await readJson(request);
    const attemptKey = `${request.socket.remoteAddress ?? 'unknown'}:${String(input.username ?? '').toLowerCase()}`;
    if (!allowLoginAttempt(attemptKey)) return sendJson(response, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const user = database.prepare('SELECT * FROM users WHERE username = ?')
      .get(String(input.username ?? '').trim().toLowerCase());
    const candidateHash = scryptSync(String(input.password ?? ''), user?.password_salt ?? 'invalid-user-salt', 64);
    const expectedHash = Buffer.from(user?.password_hash ?? '0'.repeat(128), 'hex');
    const valid = expectedHash.length === candidateHash.length && timingSafeEqual(candidateHash, expectedHash);
    if (!user || !valid) return sendJson(response, 401, { error: genericLoginError });
    if (!user.is_active) {
      return sendJson(response, 403, { error: 'This account is suspended. Contact the Superadmin.' });
    }
    if (!allWorkspaceRoles.has(user.role)) {
      return sendJson(response, 403, { error: 'This account does not have access to the staff portal.' });
    }
    loginAttempts.delete(attemptKey);
    createSession(user, request, response);
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (method === 'GET' && url.pathname === '/api/auth/session') {
    const user = getSessionUser(request);
    if (user && !allWorkspaceRoles.has(user.role)) {
      clearSessionCookie(request, response);
      return sendJson(response, 200, { user: null });
    }
    return sendJson(response, 200, { user: user ? publicUser(user) : null });
  }

  if (method === 'POST' && url.pathname === '/api/auth/change-password') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    try {
      const input = await readJson(request);
      const fullUser = database.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(user.id);
      if (!fullUser) return sendJson(response, 401, { error: 'Account unavailable.' });
      const candidateHash = scryptSync(String(input.currentPassword ?? ''), fullUser.password_salt, 64);
      const expectedHash = Buffer.from(fullUser.password_hash, 'hex');
      if (expectedHash.length !== candidateHash.length || !timingSafeEqual(candidateHash, expectedHash)) {
        return sendJson(response, 401, { error: 'Current password is incorrect.' });
      }
      const nextPassword = String(input.newPassword ?? '');
      if (nextPassword.length < 6 || nextPassword.length > 256) {
        return sendJson(response, 400, { error: 'New password must be at least 6 characters.' });
      }
      const nextSalt = randomBytes(16).toString('hex');
      const nextHash = scryptSync(nextPassword, nextSalt, 64).toString('hex');
      database.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(nextSalt, nextHash, user.id);
      const currentTokenHash = tokenHash(cookieValue(request, SESSION_COOKIE));
      database.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(user.id, currentTokenHash);
      recordAudit(user, 'CHANGE_OWN_PASSWORD', `@${user.username}`);
      return sendJson(response, 200, { ok: true });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'POST' && url.pathname === '/api/auth/logout') {
    const token = cookieValue(request, SESSION_COOKIE);
    if (token) database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    clearSessionCookie(request, response);
    return sendJson(response, 200, { ok: true });
  }

  if (method === 'GET' && url.pathname === '/api/customer/call-waiter') {
    const rawTable = String(url.searchParams.get('tableId') ?? '').trim().toUpperCase();
    const tableId = /^[1-9]$|^10$/.test(rawTable) ? `T${rawTable}` : rawTable;
    if (!/^T(?:[1-9]|10)$/.test(tableId)) return sendJson(response, 400, { error: 'Choose a valid table.' });
    const alert = database.prepare(`
      SELECT id, table_id AS tableId, message, status, requested_at AS requestedAt,
             acknowledged_at AS acknowledgedAt, acknowledged_by AS acknowledgedBy
      FROM waiter_alerts
      WHERE table_id = ? AND requested_at > ?
      ORDER BY requested_at DESC LIMIT 1
    `).get(tableId, Date.now() - 15 * 60 * 1000) ?? null;
    return sendJson(response, 200, { alert });
  }

  if (method === 'POST' && url.pathname === '/api/customer/call-waiter') {
    try {
      const workspace = getWorkspaceSettings();
      if (!workspace.waiterBellEnabled) {
        return sendJson(response, 403, { error: 'Table waiter call bell is currently paused by management.' });
      }
      const input = await readJson(request);
      const rawTable = String(input.tableId ?? '').trim().toUpperCase();
      const tableId = /^[1-9]$|^10$/.test(rawTable) ? `T${rawTable}` : rawTable;
      if (!/^T(?:[1-9]|10)$/.test(tableId)) return sendJson(response, 400, { error: 'Choose a valid table.' });
      const customNote = typeof input.message === 'string' ? input.message.trim().slice(0, 120) : '';
      const message = customNote || `Guest at Table ${tableId} is calling for a waiter`;
      const existing = database.prepare(`
        SELECT id, table_id AS tableId, message, status, requested_at AS requestedAt,
               acknowledged_at AS acknowledgedAt, acknowledged_by AS acknowledgedBy
        FROM waiter_alerts
        WHERE table_id = ? AND status = 'pending'
        ORDER BY requested_at DESC LIMIT 1
      `).get(tableId);
      if (existing) {
        return sendJson(response, 200, { alert: existing, repeated: true });
      }
      const id = randomBytes(16).toString('hex');
      const requestedAt = Date.now();
      database.prepare(`
        INSERT INTO waiter_alerts (id, table_id, message, status, requested_at)
        VALUES (?, ?, ?, 'pending', ?)
      `).run(id, tableId, message, requestedAt);
      const created = database.prepare(`
        SELECT id, table_id AS tableId, message, status, requested_at AS requestedAt,
               acknowledged_at AS acknowledgedAt, acknowledged_by AS acknowledgedBy
        FROM waiter_alerts WHERE id = ?
      `).get(id);
      return sendJson(response, 201, { alert: created, repeated: false });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'GET' && url.pathname === '/api/staff/waiter-alerts') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!['superadmin', 'admin', 'cashier', 'waiter'].includes(user.role)) return sendJson(response, 403, { error: 'Staff access required.' });
    const alerts = database.prepare(`
      SELECT id, table_id AS tableId, message, status, requested_at AS requestedAt,
             acknowledged_at AS acknowledgedAt, acknowledged_by AS acknowledgedBy
      FROM waiter_alerts
      WHERE status = 'pending' OR acknowledged_at > ?
      ORDER BY requested_at DESC LIMIT 100
    `).all(Date.now() - 12 * 60 * 60 * 1000);
    return sendJson(response, 200, { alerts });
  }

  const waiterAlertMatch = url.pathname.match(/^\/api\/staff\/waiter-alerts\/([a-f0-9]{32})\/acknowledge$/);
  if (waiterAlertMatch && method === 'POST') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!['superadmin', 'admin', 'cashier', 'waiter'].includes(user.role)) return sendJson(response, 403, { error: 'Staff access required.' });
    const result = database.prepare(`
      UPDATE waiter_alerts SET status = 'acknowledged', acknowledged_at = ?, acknowledged_by = ?
      WHERE id = ? AND status = 'pending'
    `).run(Date.now(), user.name, waiterAlertMatch[1]);
    if (!result.changes) return sendJson(response, 404, { error: 'Waiter alert not found or already acknowledged.' });
    const alert = database.prepare(`
      SELECT id, table_id AS tableId, message, status, requested_at AS requestedAt,
             acknowledged_at AS acknowledgedAt, acknowledged_by AS acknowledgedBy
      FROM waiter_alerts WHERE id = ?
    `).get(waiterAlertMatch[1]);
    return sendJson(response, 200, { alert });
  }

  if (method === 'POST' && url.pathname === '/api/customer/sessions') {
    try {
      const workspace = getWorkspaceSettings();
      const input = customerSessionInput(await readJson(request));
      if (input.serviceType === 'dine-in' && !workspace.qrOrderingEnabled) {
        return sendJson(response, 403, { error: 'Dine-in QR ordering is temporarily paused by management.' });
      }
      if (input.serviceType === 'delivery' && !workspace.deliveryOrderingEnabled) {
        return sendJson(response, 403, { error: 'Online delivery ordering is temporarily paused by management.' });
      }
      const sessionId = randomBytes(16).toString('hex');
      const token = randomBytes(32).toString('base64url');
      const session = {
        id: sessionId,
        token_hash: tokenHash(token),
        service_type: input.serviceType,
        table_id: input.tableId,
        customer_name: input.name,
        customer_phone: input.phone,
        delivery_address: input.address,
        eta_minutes: workspace.defaultEtaMinutes,
        bill_requested_at: null,
        bill_number: null,
        payment_method: null,
        payment_status: 'unpaid',
        payment_reference: null,
        paid_at: null,
        created_at: Date.now(),
      };
      database.prepare(`
        INSERT INTO customer_sessions (
          id, token_hash, service_type, table_id, customer_name, customer_phone, delivery_address,
          eta_minutes, bill_requested_at, bill_number, payment_method, payment_status,
          payment_reference, paid_at, created_at
        ) VALUES (
          @id, @token_hash, @service_type, @table_id, @customer_name, @customer_phone, @delivery_address,
          @eta_minutes, @bill_requested_at, @bill_number, @payment_method, @payment_status,
          @payment_reference, @paid_at, @created_at
        )
      `).run(session);
      createCustomerOrder(sessionId, input.lines, input.note);
      return sendJson(response, 201, {
        token,
        session: publicCustomerSession(session),
      }, { 'Referrer-Policy': 'no-referrer' });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  const customerSessionMatch = url.pathname.match(/^\/api\/customer\/sessions\/([A-Za-z0-9_-]+)(?:\/(orders|bill|payment-choice))?$/);
  if (customerSessionMatch) {
    const [, trackingToken, action] = customerSessionMatch;
    const session = findCustomerSession(trackingToken);
    if (!session) return sendJson(response, 404, { error: 'Order not found. Check the private tracking link.' }, { 'Referrer-Policy': 'no-referrer' });

    if (method === 'GET' && !action) {
      return sendJson(response, 200, { session: publicCustomerSession(session) }, { 'Referrer-Policy': 'no-referrer' });
    }

    if (method === 'POST' && action === 'orders') {
      if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This order is already paid and closed.' });
      try {
        const input = await readJson(request);
        const latestSession = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
        if (!latestSession || latestSession.payment_status === 'paid') {
          return sendJson(response, 409, { error: 'This order is already paid and closed.' });
        }
        const note = typeof input.note === 'string' ? input.note.trim() : '';
        if (note.length > 300) throw new Error('Order instructions must be 300 characters or fewer.');
        createCustomerOrder(session.id, validateCustomerLines(input.lines), note);
        const updated = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
        return sendJson(response, 201, { session: publicCustomerSession(updated) });
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }
    }

    if (method === 'POST' && action === 'bill') {
      if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This order is already paid.' });
      if (!database.prepare('SELECT 1 FROM customer_orders WHERE session_id = ? LIMIT 1').get(session.id)) {
        return sendJson(response, 409, { error: 'Add an order before requesting the bill.' });
      }
      if (!session.bill_requested_at) {
        const billNumber = nextSequence('customer_bill', 8000);
        database.prepare('UPDATE customer_sessions SET bill_requested_at = ?, bill_number = ? WHERE id = ?')
          .run(Date.now(), billNumber, session.id);
      }
      const updated = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
      return sendJson(response, 200, { session: publicCustomerSession(updated) });
    }

    if (method === 'POST' && action === 'payment-choice') {
      if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This order is already paid.' });
      if (!session.bill_requested_at) return sendJson(response, 409, { error: 'Request the consolidated bill before choosing payment.' });
      const input = await readJson(request);
      const latestSession = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
      if (!latestSession || latestSession.payment_status === 'paid') {
        return sendJson(response, 409, { error: 'This order is already paid.' });
      }
      if (input.method === 'JazzCash') {
        return sendJson(response, 503, {
          error: 'JazzCash checkout is not configured yet. Ask the restaurant to configure its JazzCash merchant account; cash payment is available.',
        });
      }
      if (input.method !== 'Cash') return sendJson(response, 400, { error: 'Choose Cash or JazzCash.' });
      database.prepare("UPDATE customer_sessions SET payment_method = 'Cash' WHERE id = ?").run(session.id);
      const updated = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
      return sendJson(response, 200, { session: publicCustomerSession(updated) });
    }
  }

  if (method === 'GET' && url.pathname === '/api/staff/customer-orders') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!allWorkspaceRoles.has(user.role)) {
      return sendJson(response, 403, { error: 'Staff access required.' });
    }
    const sessions = database.prepare(`
      SELECT * FROM customer_sessions
      WHERE paid_at IS NULL OR paid_at > ?
      ORDER BY created_at DESC LIMIT 150
    `).all(Date.now() - 12 * 60 * 60 * 1000).map((session) => publicCustomerSession(session));
    return sendJson(response, 200, { sessions });
  }

  const staffCustomerOrderMatch = url.pathname.match(/^\/api\/staff\/customer-orders\/([a-f0-9]{32})(?:\/(status|bill|cash-payment))?$/);
  if (staffCustomerOrderMatch && method === 'POST' && staffCustomerOrderMatch[2] === 'bill') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!isManagerRole(user.role) && user.role !== 'cashier') return sendJson(response, 403, { error: 'Cashier, Admin, or Superadmin access required.' });
    const session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(staffCustomerOrderMatch[1]);
    if (!session) return sendJson(response, 404, { error: 'Customer order not found.' });
    if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This order is already paid.' });
    if (!session.bill_requested_at) {
      const billNumber = nextSequence('customer_bill', 8000);
      database.prepare('UPDATE customer_sessions SET bill_requested_at = ?, bill_number = ? WHERE id = ?')
        .run(Date.now(), billNumber, session.id);
    }
    const updated = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
    return sendJson(response, 200, { session: publicCustomerSession(updated) });
  }

  if (staffCustomerOrderMatch && method === 'POST' && staffCustomerOrderMatch[2] === 'cash-payment') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'cashier') return sendJson(response, 403, { error: 'Only Cashier can authorize bill payment.' });
    let session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(staffCustomerOrderMatch[1]);
    if (!session) return sendJson(response, 404, { error: 'Customer order not found.' });
    if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This bill is already paid.' });
    if (!database.prepare('SELECT 1 FROM customer_orders WHERE session_id = ? LIMIT 1').get(session.id)) {
      return sendJson(response, 409, { error: 'No orders found on this session.' });
    }
    if (!session.bill_requested_at) {
      const billNumber = nextSequence('customer_bill', 8000);
      database.prepare('UPDATE customer_sessions SET bill_requested_at = ?, bill_number = ? WHERE id = ?')
        .run(Date.now(), billNumber, session.id);
      session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
    }
    const bill = customerBill(session, publicCustomerSession(session).orders);
    const paidAt = Date.now();
    const reference = `CASH-${randomBytes(4).toString('hex').toUpperCase()}`;
    database.prepare(`
      UPDATE customer_sessions
      SET payment_method = 'Cash', payment_status = 'paid', payment_reference = ?, paid_at = ?
      WHERE id = ?
    `).run(reference, paidAt, session.id);
    const updated = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(session.id);
    return sendJson(response, 200, { session: publicCustomerSession(updated), amount: bill.total });
  }

  if (staffCustomerOrderMatch && method === 'PATCH' && staffCustomerOrderMatch[2] === 'status') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    const input = await readJson(request);
    const statuses = new Set(['Confirmed', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered', 'Served']);
    if (!statuses.has(input.status)) return sendJson(response, 400, { error: 'Choose a valid order status.' });
    const order = database.prepare(`
      SELECT customer_orders.*, customer_sessions.service_type, customer_sessions.payment_status
      FROM customer_orders JOIN customer_sessions ON customer_sessions.id = customer_orders.session_id
      WHERE customer_orders.id = ?
    `).get(staffCustomerOrderMatch[1]);
    if (!order) return sendJson(response, 404, { error: 'Customer ticket not found.' });
    if (order.payment_status === 'paid') return sendJson(response, 409, { error: 'This order is already paid and closed.' });
    const waiterTransitions = {
      Ready: 'Served',
    };
    const deliveryTransitions = {
      Ready: 'Out for Delivery',
      'Out for Delivery': 'Delivered',
    };
    if (isManagerRole(user.role)) {
      if (input.status === 'Out for Delivery' && order.service_type !== 'delivery') {
        return sendJson(response, 400, { error: 'Only delivery orders can be dispatched.' });
      }
    } else if (user.role === 'kitchen') {
      if (!['Confirmed', 'Preparing', 'Ready'].includes(input.status) || !['Confirmed', 'Preparing', 'Ready'].includes(order.status)) {
        return sendJson(response, 403, { error: 'Kitchen staff can only update preparation tickets between Confirmed, Preparing, and Ready.' });
      }
    } else if (user.role === 'waiter') {
      if (order.service_type !== 'dine-in' || waiterTransitions[order.status] !== input.status) {
        return sendJson(response, 403, { error: 'Waiter staff can only mark ready dine-in orders as served.' });
      }
    } else if (user.role === 'delivery') {
      if (order.service_type !== 'delivery' || deliveryTransitions[order.status] !== input.status) {
        return sendJson(response, 403, { error: 'Delivery staff can only update delivery handoff status.' });
      }
    } else {
      return sendJson(response, 403, { error: 'Kitchen, waiter, or delivery access required.' });
    }
    database.prepare('UPDATE customer_orders SET status = ? WHERE id = ?').run(input.status, order.id);
    const session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(order.session_id);
    return sendJson(response, 200, { session: publicCustomerSession(session) });
  }

  if (method === 'GET' && url.pathname === '/api/staff/floor-state') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!allWorkspaceRoles.has(user.role)) {
      return sendJson(response, 403, { error: 'Staff access required.' });
    }
    return sendJson(response, 200, { state: getFloorState() });
  }

  if (method === 'POST' && url.pathname === '/api/staff/floor-action') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!allWorkspaceRoles.has(user.role)) {
      return sendJson(response, 403, { error: 'Staff access required.' });
    }
    try {
      const { action } = await readJson(request);
      if (!action || typeof action.type !== 'string') {
        return sendJson(response, 400, { error: 'Invalid floor action.' });
      }
      const state = getFloorState();
      const tableId = String(action.tableId ?? '').trim().toUpperCase();

      if (action.type === 'OPEN_TABLE') {
        if (!isManagerRole(user.role) && user.role !== 'waiter') {
          return sendJson(response, 403, { error: 'Waiter, Admin, or Superadmin access required.' });
        }
        if (!customerTableIds.has(tableId)) return sendJson(response, 400, { error: 'Invalid table.' });
        if (!state.active[tableId]) {
          state.sessionSeq = (state.sessionSeq ?? 0) + 1;
          state.active[tableId] = {
            id: `sess-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
            tableId,
            openedAt: Date.now(),
            orders: [],
            serviceType: 'dine-in',
          };
          saveFloorState(state);
        }
        return sendJson(response, 200, { state });
      }

      if (action.type === 'SUBMIT_ORDER') {
        if (!isManagerRole(user.role) && user.role !== 'waiter') {
          return sendJson(response, 403, { error: 'Waiter, Admin, or Superadmin access required.' });
        }
        if (!customerTableIds.has(tableId)) return sendJson(response, 400, { error: 'Invalid table.' });
        if (!state.active[tableId]) {
          state.sessionSeq = (state.sessionSeq ?? 0) + 1;
          state.active[tableId] = {
            id: `sess-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
            tableId,
            openedAt: Date.now(),
            orders: [],
            serviceType: 'dine-in',
          };
        }
        const session = state.active[tableId];
        if (session.bill) return sendJson(response, 409, { error: 'Bill is already requested on this table.' });
        const rawLines = Array.isArray(action.lines) ? action.lines : [];
        const lines = rawLines
          .map((line) => {
            const item = database.prepare('SELECT id, name, price FROM menu_items WHERE id = ? AND is_active = 1').get(line?.itemId);
            if (!item || !Number.isInteger(line?.qty) || line.qty < 1 || line.qty > 99) return null;
            return {
              itemId: item.id,
              name: item.name,
              price: item.price,
              qty: line.qty,
              note: typeof line.note === 'string' ? line.note.trim().slice(0, 200) : '',
            };
          })
          .filter(Boolean);
        if (lines.length === 0) return sendJson(response, 400, { error: 'Add at least one valid dish.' });
        const nextNumber = (state.orderSeq ?? 1042) + 1;
        state.orderSeq = nextNumber;
        const order = {
          id: `ord-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
          number: nextNumber,
          tableId,
          sessionId: session.id,
          createdAt: Date.now(),
          lines,
          note: typeof action.note === 'string' ? action.note.trim().slice(0, 300) : '',
          status: 'Confirmed',
        };
        session.orders.push(order);
        saveFloorState(state);
        return sendJson(response, 200, { state, order });
      }

      if (action.type === 'UPDATE_ORDER_STATUS') {
        const validStatuses = new Set(['Confirmed', 'Preparing', 'Ready', 'Out for Delivery', 'Delivered', 'Served']);
        if (!validStatuses.has(action.status)) return sendJson(response, 400, { error: 'Invalid status.' });
        if (!isManagerRole(user.role) && !['kitchen', 'waiter', 'delivery'].includes(user.role)) {
          return sendJson(response, 403, { error: 'Unauthorized to update order status.' });
        }
        if (user.role === 'kitchen' && !['Confirmed', 'Preparing', 'Ready'].includes(action.status)) {
          return sendJson(response, 403, { error: 'Kitchen staff update preparation statuses only.' });
        }
        if (user.role === 'waiter' && action.status !== 'Served') {
          return sendJson(response, 403, { error: 'Waiter can mark ready orders as served.' });
        }
        if (user.role === 'delivery' && !['Out for Delivery', 'Delivered'].includes(action.status)) {
          return sendJson(response, 403, { error: 'Delivery staff update dispatch statuses only.' });
        }
        const session = state.active[tableId];
        if (!session) return sendJson(response, 404, { error: 'Active table session not found.' });
        let updated = false;
        session.orders = session.orders.map((order) => {
          if (order.id === action.orderId) {
            updated = true;
            return { ...order, status: action.status };
          }
          return order;
        });
        if (!updated) return sendJson(response, 404, { error: 'Order not found.' });
        saveFloorState(state);
        return sendJson(response, 200, { state });
      }

      if (action.type === 'SET_ORDER_RIDER') {
        if (!isManagerRole(user.role) && user.role !== 'delivery') {
          return sendJson(response, 403, { error: 'Delivery, Admin, or Superadmin access required.' });
        }
        const session = state.active[tableId];
        if (!session) return sendJson(response, 404, { error: 'Session not found.' });
        session.orders = session.orders.map((order) =>
          order.id === action.orderId ? { ...order, rider: String(action.rider ?? '').slice(0, 80) } : order,
        );
        saveFloorState(state);
        return sendJson(response, 200, { state });
      }

      if (action.type === 'CREATE_BILL') {
        if (!isManagerRole(user.role) && !['cashier', 'waiter'].includes(user.role)) {
          return sendJson(response, 403, { error: 'Staff access required.' });
        }
        const session = state.active[tableId];
        if (!session || !session.orders?.length) {
          return sendJson(response, 409, { error: 'Add an order before requesting a bill.' });
        }
        if (!session.bill) {
          const billNumber = (state.billSeq ?? 5001) + 1;
          state.billSeq = billNumber;
          session.bill = buildServerBill(session, billNumber);
          saveFloorState(state);
        }
        return sendJson(response, 200, { state });
      }

      if (action.type === 'VOID_BILL') {
        if (!isManagerRole(user.role) && !['waiter', 'cashier'].includes(user.role)) {
          return sendJson(response, 403, { error: 'Unauthorized.' });
        }
        const session = state.active[tableId];
        if (session && session.bill && !session.payment) {
          delete session.bill;
          saveFloorState(state);
        }
        return sendJson(response, 200, { state });
      }

      if (action.type === 'CONFIRM_PAYMENT') {
        if (user.role !== 'cashier') {
          return sendJson(response, 403, { error: 'Only Cashier can authorize bill payment.' });
        }
        const session = state.active[tableId];
        if (!session?.bill || session.payment) {
          return sendJson(response, 409, { error: 'No unpaid bill found on this table.' });
        }
        const validMethods = new Set(['Cash', 'Card', 'JazzCash', 'EasyPaisa']);
        const methodName = validMethods.has(action.method) ? action.method : 'Cash';
        const paidAt = Date.now();
        const closed = {
          ...session,
          closedAt: paidAt,
          payment: {
            method: methodName,
            paidAt,
            amount: session.bill.total,
            reference: `PAY-${randomBytes(3).toString('hex').toUpperCase()}`,
          },
        };
        delete state.active[tableId];
        state.history = [closed, ...(state.history ?? [])].slice(0, 200);
        saveFloorState(state);
        return sendJson(response, 200, { state });
      }

      if (action.type === 'RESET') {
        if (!isManagerRole(user.role)) {
          return sendJson(response, 403, { error: 'Admin or Superadmin access required.' });
        }
        const reset = saveFloorState(createInitialFloorState());
        recordAudit(user, 'RESET_FLOOR_DATA', 'Floor State', 'Restored initial floor state');
        return sendJson(response, 200, { state: reset });
      }

      return sendJson(response, 400, { error: 'Unsupported action.' });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'GET' && url.pathname === '/api/superadmin/overview') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'superadmin') return sendJson(response, 403, { error: 'Superadmin access required.' });
    const accounts = database.prepare(`
      SELECT id, username, name, role, is_active AS isActive, created_at AS createdAt
      FROM users
      WHERE role != 'customer'
      ORDER BY CASE role
        WHEN 'superadmin' THEN 1
        WHEN 'admin' THEN 2
        WHEN 'cashier' THEN 3
        WHEN 'kitchen' THEN 4
        WHEN 'waiter' THEN 5
        ELSE 6
      END, created_at DESC
    `).all().map((row) => ({
      ...row,
      isActive: Boolean(row.isActive),
    }));
    const auditLogs = database.prepare(`
      SELECT id, actor_id AS actorId, actor_name AS actorName, actor_role AS actorRole,
             action, target, details, created_at AS createdAt
      FROM audit_logs
      ORDER BY created_at DESC
      LIMIT 60
    `).all();
    const activeSessionCount = database.prepare('SELECT COUNT(*) AS count FROM sessions WHERE expires_at > ?').get(Date.now()).count;
    return sendJson(response, 200, {
      accounts,
      workspace: getWorkspaceSettings(),
      auditLogs,
      activeSessionCount,
    });
  }

  if (url.pathname === '/api/superadmin/workspace' && (method === 'GET' || method === 'PATCH')) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'superadmin') return sendJson(response, 403, { error: 'Superadmin access required.' });
    if (method === 'GET') {
      return sendJson(response, 200, { workspace: getWorkspaceSettings() });
    }
    try {
      const input = await readJson(request);
      const workspace = saveWorkspaceSettings(input, user.name);
      recordAudit(
        user,
        'UPDATE_WORKSPACE',
        workspace.restaurantName,
        `Service ${workspace.serviceChargePct}% · ETA ${workspace.defaultEtaMinutes}m · QR:${workspace.qrOrderingEnabled ? 'ON' : 'OFF'} · Delivery:${workspace.deliveryOrderingEnabled ? 'ON' : 'OFF'} · Bell:${workspace.waiterBellEnabled ? 'ON' : 'OFF'}`,
      );
      return sendJson(response, 200, { workspace });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'POST' && url.pathname === '/api/superadmin/sessions/revoke-all') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'superadmin') return sendJson(response, 403, { error: 'Superadmin access required.' });
    const currentHash = tokenHash(cookieValue(request, SESSION_COOKIE));
    const result = database.prepare('DELETE FROM sessions WHERE token_hash != ?').run(currentHash);
    recordAudit(user, 'REVOKE_ALL_SESSIONS', 'All workspaces', `Ended ${result.changes} active session(s)`);
    return sendJson(response, 200, { revokedCount: result.changes });
  }

  if (method === 'POST' && url.pathname === '/api/superadmin/accounts') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'superadmin') return sendJson(response, 403, { error: 'Superadmin access required.' });
    try {
      const input = await readJson(request);
      if (!allWorkspaceRoles.has(input.role)) {
        return sendJson(response, 400, { error: 'Choose a valid workspace role.' });
      }
      const created = createUser({ ...input, role: input.role });
      recordAudit(user, 'ASSIGN_ACCOUNT', `@${created.username}`, `Role: ${created.role} · ${created.name}`);
      return sendJson(response, 201, {
        account: {
          id: created.id,
          username: created.username,
          name: created.name,
          role: created.role,
          isActive: true,
          createdAt: created.created_at,
        },
      });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return sendJson(response, 409, { error: 'That username is already in use.' });
      return sendJson(response, 400, { error: error.message });
    }
  }

  const superadminAccountMatch = url.pathname.match(/^\/api\/superadmin\/accounts\/([a-f0-9]{32})(?:\/(reset-password))?$/);
  if (superadminAccountMatch) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'superadmin') return sendJson(response, 403, { error: 'Superadmin access required.' });
    const targetId = superadminAccountMatch[1];
    const subAction = superadminAccountMatch[2];
    const target = database.prepare("SELECT * FROM users WHERE id = ? AND role != 'customer'").get(targetId);
    if (!target) return sendJson(response, 404, { error: 'Account not found.' });

    if (method === 'POST' && subAction === 'reset-password') {
      try {
        const input = await readJson(request);
        const password = String(input.password ?? '');
        if (password.length < 6 || password.length > 256) {
          return sendJson(response, 400, { error: 'Password must be at least 6 characters.' });
        }
        const salt = randomBytes(16).toString('hex');
        const hash = scryptSync(password, salt, 64).toString('hex');
        database.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, targetId);
        if (targetId !== user.id) {
          database.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        }
        recordAudit(user, 'RESET_PASSWORD', `@${target.username}`, `Updated credentials for ${target.role}`);
        return sendJson(response, 200, { ok: true });
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }
    }

    if (method === 'PATCH' && !subAction) {
      try {
        const input = await readJson(request);
        const nextName = String(input.name ?? target.name).trim();
        const nextRole = input.role ?? target.role;
        const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : target.is_active;
        if (nextName.length < 2 || nextName.length > 80) {
          return sendJson(response, 400, { error: 'Enter a name between 2 and 80 characters.' });
        }
        if (!allWorkspaceRoles.has(nextRole)) {
          return sendJson(response, 400, { error: 'Choose a valid workspace role.' });
        }
        if (targetId === user.id && (!nextActive || nextRole !== 'superadmin')) {
          return sendJson(response, 400, { error: 'You cannot suspend or demote your own active Superadmin account.' });
        }
        if (target.role === 'superadmin' && (nextRole !== 'superadmin' || !nextActive)) {
          const remaining = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'superadmin' AND is_active = 1 AND id != ?").get(targetId).count;
          if (remaining === 0) {
            return sendJson(response, 409, { error: 'At least one active Superadmin must remain in the system.' });
          }
        }
        database.prepare('UPDATE users SET name = ?, role = ?, is_active = ? WHERE id = ?').run(nextName, nextRole, nextActive, targetId);
        if (!nextActive || nextRole !== target.role) {
          database.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
        }
        const updated = database.prepare('SELECT id, username, name, role, is_active AS isActive, created_at AS createdAt FROM users WHERE id = ?').get(targetId);
        recordAudit(user, 'UPDATE_ACCOUNT', `@${target.username}`, `Role: ${nextRole} · Status: ${nextActive ? 'Active' : 'Suspended'}`);
        return sendJson(response, 200, { account: { ...updated, isActive: Boolean(updated.isActive) } });
      } catch (error) {
        return sendJson(response, 400, { error: error.message });
      }
    }

    if (method === 'DELETE' && !subAction) {
      if (targetId === user.id) {
        return sendJson(response, 400, { error: 'You cannot delete your own active Superadmin account.' });
      }
      if (target.role === 'superadmin') {
        const remaining = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'superadmin' AND is_active = 1 AND id != ?").get(targetId).count;
        if (remaining === 0) {
          return sendJson(response, 409, { error: 'At least one active Superadmin must remain in the system.' });
        }
      }
      database.prepare('DELETE FROM users WHERE id = ?').run(targetId);
      recordAudit(user, 'DELETE_ACCOUNT', `@${target.username}`, `Removed ${target.role} account`);
      return sendJson(response, 200, { ok: true });
    }
  }

  if (url.pathname === '/api/staff' && (method === 'GET' || method === 'POST')) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!isManagerRole(user.role)) return sendJson(response, 403, { error: 'Admin or Superadmin access required.' });
    if (method === 'GET') {
      const staff = database.prepare("SELECT id, username, name, role, created_at AS createdAt FROM users WHERE role NOT IN ('admin', 'superadmin', 'customer') AND is_active = 1 ORDER BY created_at").all();
      return sendJson(response, 200, { staff });
    }
    const input = await readJson(request);
    if (!staffRoles.has(input.role)) return sendJson(response, 400, { error: 'Choose a valid staff role.' });
    try {
      const created = createUser({ ...input, username: input.username, role: input.role });
      recordAudit(user, 'ADD_STAFF', `@${created.username}`, `Role: ${created.role}`);
      return sendJson(response, 201, { staff: { id: created.id, username: created.username, name: created.name, role: created.role, createdAt: created.created_at } });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return sendJson(response, 409, { error: 'That username is already in use.' });
      return sendJson(response, 400, { error: error.message });
    }
  }

  const removeMatch = url.pathname.match(/^\/api\/staff\/([a-f0-9]{32})$/);
  if (method === 'DELETE' && removeMatch) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!isManagerRole(user.role)) return sendJson(response, 403, { error: 'Admin or Superadmin access required.' });
    const target = database.prepare("SELECT username, role FROM users WHERE id = ? AND role NOT IN ('admin', 'superadmin', 'customer')").get(removeMatch[1]);
    if (!target) return sendJson(response, 404, { error: 'Staff account not found.' });
    database.prepare("DELETE FROM users WHERE id = ? AND role NOT IN ('admin', 'superadmin', 'customer')").run(removeMatch[1]);
    recordAudit(user, 'REMOVE_STAFF', `@${target.username}`, `Role: ${target.role}`);
    return sendJson(response, 200, { ok: true });
  }

  return sendJson(response, 404, { error: 'Not found.' });
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    if (!response.headersSent) sendJson(response, 500, { error: 'Request could not be completed.' });
    else response.destroy(error);
  });
});

const port = Number(process.env.API_PORT ?? 3001);
server.listen(port, API_HOST, () => {
  console.log(`Restaurant API listening on http://${API_HOST}:${port}`);
  if (!process.env.ADMIN_SETUP_TOKEN || process.env.ADMIN_SETUP_TOKEN.length < 24) {
    if (process.env.NODE_ENV === 'production' || !['127.0.0.1', '::1', 'localhost'].includes(API_HOST)) {
      console.warn('Admin setup is disabled until ADMIN_SETUP_TOKEN is set to a private value of at least 24 characters.');
    } else {
      console.log('First Admin setup is restricted to this computer. Choose a private password in the browser.');
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    database.close();
    server.close(() => process.exit(0));
  });
}
