export function formatMoney(amount: number): string {
  return `PKR ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function formatAmount(amount: number): string {
  return Math.round(amount).toLocaleString('en-PK');
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatStamp(ts: number): string {
  return `${formatDate(ts)} · ${formatTime(ts)}`;
}

export function minutesSince(ts: number, now: number): number {
  return Math.max(0, Math.floor((now - ts) / 60000));
}

export function orderRef(n: number): string {
  return `ORD-${n}`;
}

export function billRef(n: number): string {
  return `BILL-${n}`;
}
