const MS_PER_DAY = 86_400_000;
const formatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function formatExpiry(value) {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? formatter.format(date) : 'Unknown';
}

export function expiryBucket(value) {
  const expiry = new Date(value);
  if (!Number.isFinite(expiry.getTime())) return 'Unknown';
  const today = new Date();
  const endOfToday = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + 1) - 1;
  if (expiry.getTime() < Date.now()) return 'Expired';
  if (expiry.getTime() <= endOfToday + 30 * MS_PER_DAY) return 'Critical';
  if (expiry.getTime() <= endOfToday + 180 * MS_PER_DAY) return 'Monitor';
  return 'Safe';
}
