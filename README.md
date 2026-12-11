# Gillani Hotel and Restaurant Operations Demo

## Local setup

Requirements: Node.js 22.13 or newer.

Run `npm run dev` and open `http://127.0.0.1:3000`. On the first local run, create the Admin username and password on the setup screen. There is no shared/default password. Use at least 6 characters.

After signing in, use **Team access** to create each employee with a unique username, password (at least 6 characters) and role. Staff sign in with those credentials and receive only their assigned dashboard. Remove an employee from the same Admin panel to revoke their account and sessions.

Authentication users and sessions are stored in the ignored `data/restaurant.sqlite` database. Passwords are stored as salted scrypt hashes. Session cookies are HttpOnly and SameSite=Strict; production cookies also require HTTPS.

## Customer QR and online ordering

The Admin dashboard's **Dine-in QR ordering** section generates a separate QR code for each table. Customers can also open `/order` for delivery. Each order gets a private tracking link, a 30-minute ETA countdown, and its own kitchen ticket. Customers can add more items after requesting a bill; each add-on is a new ticket and the consolidated bill total updates until payment is recorded.

Customer sessions, kitchen tickets, and consolidated bills are stored in SQLite. A customer tracking link is a private bearer link: anyone with that link can view that one order, so customers should not share it. Staff dashboards refresh QR and online orders every five seconds. Cashiers can prepare/print the consolidated bill and record cash collection.

For table QR codes to work on phones, the restaurant computer and phones must be on the same trusted Wi-Fi. First create the Admin account using the default loopback setup. Then restart the app from PowerShell with the restaurant computer's LAN IP:

```powershell
$env:APP_HOST = '0.0.0.0'
$env:VITE_PUBLIC_APP_URL = 'http://192.168.1.50:3000'
$env:__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS = '192.168.1.50'
npm run dev
```

Replace `192.168.1.50` with the restaurant computer's LAN IP and allow the app through Windows Firewall only on the private network. Keep `VITE_PUBLIC_APP_URL` set to the URL customers can open. `CUSTOMER_ORDER_ETA_MINUTES` can change the initial estimate (5–180 minutes; defaults to 30).

Cash collection is available. The JazzCash button is intentionally not treated as a successful payment yet: a live merchant checkout and signed payment confirmation need to be configured before real payments can be accepted. Do not mark an online payment paid manually.

## Production boundary

First-Admin setup is allowed without a setup token only in non-production mode while the API binds to loopback. A production deployment must set `NODE_ENV=production` and `ADMIN_SETUP_TOKEN` to a private value of at least 24 characters before first setup. Do not commit secrets or the `data` directory.

This remains a prototype: the legacy waiter POS, carts, and bills are still stored in browser local storage; only customer QR/online orders and staff accounts are in SQLite. The customer tracking link is private but is not a substitute for a customer account. Do not deploy as a production POS until all restaurant data/actions are server-backed, JazzCash is fully integrated and verified, and HTTPS, backups, and recovery are in place.