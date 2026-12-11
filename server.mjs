import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR || join(ROOT, 'data');
const API_HOST = process.env.APP_HOST || process.env.API_HOST || '127.0.0.1';
mkdirSync(DATA_DIR, { recursive: true });

const database = new DatabaseSync(join(DATA_DIR, 'restaurant.sqlite'));
database.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'kitchen', 'customer', 'cashier', 'waiter', 'delivery')),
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
`);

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
const loginAttempts = new Map();
const genericLoginError = 'Username or password is incorrect.';
const customerOrderEtaMinutes = Math.floor(Math.max(5, Math.min(180, Number(process.env.CUSTOMER_ORDER_ETA_MINUTES) || 30)));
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

function setSessionCookie(response, token) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_MS / 1000}${secure}`,
  );
}

function clearSessionCookie(response) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  response.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure}`);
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
  const order = {
    id: randomBytes(16).toString('hex'),
    session_id: sessionId,
    number,
    created_at: createdAt,
    eta_minutes: customerOrderEtaMinutes,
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
  const service = Math.round(subtotal * 0.05);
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

function createSession(user, response) {
  const token = randomBytes(32).toString('base64url');
  database.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash(token), user.id, Date.now() + SESSION_TTL_MS);
  setSessionCookie(response, token);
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

async function handleRequest(request, response) {
  const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
  const method = request.method ?? 'GET';

  if (method === 'GET' && url.pathname === '/api/health') {
    return sendJson(response, 200, { ok: true });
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
    if (user.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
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
      return sendJson(response, 201, { item });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  const staffMenuItemMatch = url.pathname.match(/^\/api\/staff\/menu\/([a-z0-9-]+)$/);
  if (staffMenuItemMatch && ['PATCH', 'DELETE'].includes(method)) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
    const id = staffMenuItemMatch[1];
    if (method === 'DELETE') {
      const result = database.prepare('UPDATE menu_items SET is_active = 0, updated_at = ? WHERE id = ?').run(Date.now(), id);
      if (!result.changes) return sendJson(response, 404, { error: 'Menu item not found.' });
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
      return sendJson(response, 200, { item });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'GET' && url.pathname === '/api/auth/status') {
    const adminCount = database.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND is_active = 1").get().count;
    const setupTokenRequired = (process.env.ADMIN_SETUP_TOKEN ?? '').length >= 24;
    return sendJson(response, 200, {
      setupRequired: adminCount === 0,
      setupEnabled: setupTokenRequired || process.env.NODE_ENV !== 'production' && ['127.0.0.1', '::1', 'localhost'].includes(API_HOST),
      setupTokenRequired,
    });
  }

  if (method === 'POST' && url.pathname === '/api/auth/setup') {
    const input = await readJson(request);
    const adminExists = database.prepare("SELECT 1 FROM users WHERE role = 'admin' AND is_active = 1 LIMIT 1").get();
    if (adminExists) return sendJson(response, 409, { error: 'Initial setup is already complete.' });
    if (!setupTokenMatches(input.setupToken)) return sendJson(response, 403, { error: 'Setup token is invalid or not configured on the server.' });
    try {
      const admin = createUser({ ...input, role: 'admin' });
      createSession(admin, response);
      return sendJson(response, 201, { user: publicUser(admin) });
    } catch (error) {
      if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return sendJson(response, 409, { error: 'That username is already taken.' });
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'POST' && url.pathname === '/api/auth/login') {
    const input = await readJson(request);
    const attemptKey = `${request.socket.remoteAddress ?? 'unknown'}:${String(input.username ?? '').toLowerCase()}`;
    if (!allowLoginAttempt(attemptKey)) return sendJson(response, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
    const user = database.prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
      .get(String(input.username ?? '').trim().toLowerCase());
    const candidateHash = scryptSync(String(input.password ?? ''), user?.password_salt ?? 'invalid-user-salt', 64);
    const expectedHash = Buffer.from(user?.password_hash ?? '0'.repeat(128), 'hex');
    const valid = expectedHash.length === candidateHash.length && timingSafeEqual(candidateHash, expectedHash);
    if (!user || !valid) return sendJson(response, 401, { error: genericLoginError });
    loginAttempts.delete(attemptKey);
    createSession(user, response);
    return sendJson(response, 200, { user: publicUser(user) });
  }

  if (method === 'GET' && url.pathname === '/api/auth/session') {
    const user = getSessionUser(request);
    return sendJson(response, 200, { user: user ? publicUser(user) : null });
  }

  if (method === 'POST' && url.pathname === '/api/auth/logout') {
    const token = cookieValue(request, SESSION_COOKIE);
    if (token) database.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    clearSessionCookie(response);
    return sendJson(response, 200, { ok: true });
  }

  if (method === 'POST' && url.pathname === '/api/customer/call-waiter') {
    try {
      const input = await readJson(request);
      const tableId = String(input.tableId ?? '').trim().toUpperCase();
      if (!/^T(?:[1-9]|10)$/.test(tableId)) return sendJson(response, 400, { error: 'Choose a valid table.' });
      const existing = database.prepare(`
        SELECT id FROM waiter_alerts
        WHERE table_id = ? AND status = 'pending'
        ORDER BY requested_at DESC LIMIT 1
      `).get(tableId);
      if (existing) {
        return sendJson(response, 200, { alert: database.prepare('SELECT * FROM waiter_alerts WHERE id = ?').get(existing.id), repeated: true });
      }
      const id = randomBytes(16).toString('hex');
      const requestedAt = Date.now();
      database.prepare(`
        INSERT INTO waiter_alerts (id, table_id, message, status, requested_at)
        VALUES (?, ?, 'Customer needs assistance', 'pending', ?)
      `).run(id, tableId, requestedAt);
      return sendJson(response, 201, { alert: database.prepare('SELECT * FROM waiter_alerts WHERE id = ?').get(id), repeated: false });
    } catch (error) {
      return sendJson(response, 400, { error: error.message });
    }
  }

  if (method === 'GET' && url.pathname === '/api/staff/waiter-alerts') {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (!['admin', 'cashier', 'waiter'].includes(user.role)) return sendJson(response, 403, { error: 'Staff access required.' });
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
    if (!['admin', 'cashier', 'waiter'].includes(user.role)) return sendJson(response, 403, { error: 'Staff access required.' });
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
      const input = customerSessionInput(await readJson(request));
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
        eta_minutes: customerOrderEtaMinutes,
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
    if (!['admin', 'kitchen', 'cashier', 'waiter', 'delivery'].includes(user.role)) {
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
    if (user.role !== 'admin' && user.role !== 'cashier') return sendJson(response, 403, { error: 'Cashier access required.' });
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
    if (user.role !== 'admin' && user.role !== 'cashier') return sendJson(response, 403, { error: 'Cashier access required.' });
    const session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(staffCustomerOrderMatch[1]);
    if (!session) return sendJson(response, 404, { error: 'Customer order not found.' });
    if (session.payment_status === 'paid') return sendJson(response, 409, { error: 'This bill is already paid.' });
    if (!session.bill_requested_at) return sendJson(response, 409, { error: 'The customer has not requested a bill yet.' });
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
    const kitchenTransitions = {
      Confirmed: 'Preparing',
      Preparing: 'Ready',
    };
    const deliveryTransitions = {
      Ready: 'Out for Delivery',
      'Out for Delivery': 'Delivered',
    };
    if (user.role === 'admin') {
      if (input.status === 'Out for Delivery' && order.service_type !== 'delivery') {
        return sendJson(response, 400, { error: 'Only delivery orders can be dispatched.' });
      }
    } else if (user.role === 'kitchen') {
      if (kitchenTransitions[order.status] !== input.status) return sendJson(response, 403, { error: 'Kitchen staff can only advance active preparation tickets.' });
    } else if (user.role === 'delivery') {
      if (order.service_type !== 'delivery' || deliveryTransitions[order.status] !== input.status) {
        return sendJson(response, 403, { error: 'Delivery staff can only update delivery handoff status.' });
      }
    } else {
      return sendJson(response, 403, { error: 'Kitchen or delivery access required.' });
    }
    database.prepare('UPDATE customer_orders SET status = ? WHERE id = ?').run(input.status, order.id);
    const session = database.prepare('SELECT * FROM customer_sessions WHERE id = ?').get(order.session_id);
    return sendJson(response, 200, { session: publicCustomerSession(session) });
  }

  if (url.pathname === '/api/staff' && (method === 'GET' || method === 'POST')) {
    const user = getSessionUser(request);
    if (!user) return sendJson(response, 401, { error: 'Sign in required.' });
    if (user.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
    if (method === 'GET') {
      const staff = database.prepare("SELECT id, username, name, role, created_at AS createdAt FROM users WHERE role != 'admin' AND is_active = 1 ORDER BY created_at").all();
      return sendJson(response, 200, { staff });
    }
    const input = await readJson(request);
    if (!staffRoles.has(input.role)) return sendJson(response, 400, { error: 'Choose a valid staff role.' });
    try {
      const created = createUser({ ...input, username: input.username, role: input.role });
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
    if (user.role !== 'admin') return sendJson(response, 403, { error: 'Admin access required.' });
    const result = database.prepare("DELETE FROM users WHERE id = ? AND role != 'admin'").run(removeMatch[1]);
    if (!result.changes) return sendJson(response, 404, { error: 'Staff account not found.' });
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
