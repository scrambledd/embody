// Written out by hand because browsers disagree on short names ("Sep" or "Sept").
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "Sat, 19 Sep at 13:02", in local time. */
export function formatDate(value) {
  const date = new Date(value);
  const time = [date.getHours(), date.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return `${DAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()].slice(0, 3)} at ${time}`;
}

/** Groups entries, already sorted by date, under "December", or "December 2025" for earlier years. */
export function groupByMonth(entries, now = new Date()) {
  const groups = [];
  for (const entry of entries) {
    const date = new Date(entry.created_at);
    const month = MONTHS[date.getMonth()];
    const label = date.getFullYear() === now.getFullYear() ? month : `${month} ${date.getFullYear()}`;
    if (groups.at(-1)?.label !== label) groups.push({ label, entries: [] });
    groups.at(-1).entries.push(entry);
  }
  return groups;
}
