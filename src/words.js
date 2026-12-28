const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
const short = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
export const rupees = (paisa) => `Rs ${(paisa / 100).toLocaleString('en-US', { minimumFractionDigits: paisa % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
export const when = (ms) => time.format(ms)
export const moment = (ms) => short.format(ms)
const count = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
export function span(ms) {
  const s = Math.round(ms / 1000)
  return s < 100 ? count(s, 'second') : s < 5400 ? count(Math.round(s / 60), 'minute') : s < 172800 ? count(Math.round(s / 3600), 'hour') : count(Math.round(s / 86400), 'day')
}
// Rounded down, so it never promises time that isn't there.
export const left = (ms) => (ms < 7200e3 ? count(Math.floor(ms / 60e3), 'minute') : count(Math.floor(ms / 3600e3), 'hour'))
export const LEVEL = {
  sure: 'Sent twice. Your register has this sale fewer times than FBR.',
  likely: 'Almost certainly sent twice. Same buyer, same lines, minutes apart.',
  maybe: 'Check these. They can also be real second sales.'
}
export const who = (i) => i.name || i.buyer || 'Buyer without a name'
export const action = (d, now) =>
  d.extra.changed ? 'Part of it was edited or cancelled before, and FBR does not cancel edited items. Look at it in the portal.' : d.open ? `Cancel it yourself before ${moment(d.until)} (${left(d.until - now)} left).` : 'Too late to cancel yourself. It needs an application to the Commissioner in IRIS.'
export { count }
export function headline({ doubles, tax, value, taxed, total }) {
  const real = doubles.filter((d) => d.level !== 'maybe').length
  if (real) return `${count(real, 'invoice')} reached FBR twice, ${taxed ? `${rupees(tax)} of sales tax` : `${rupees(value)} of sales`} too much`
  if (doubles.length) return `${count(doubles.length, 'pair')} to check`
  return `No doubles in ${count(total, 'invoice')}`
}
export function toCsv({ doubles, unknown, missing }) {
  // A cell that starts with = + - @ would run as a formula in Excel.
  const cell = (v) => `"${String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1").replaceAll('"', '""')}"`
  const line = (what, i, d) => [what, i.fbr, i.own, d?.keep.fbr, i.name, i.buyer, i.date, (i.value / 100).toFixed(2), (i.tax / 100).toFixed(2), d ? when(d.until) : ''].map(cell).join(',')
  return `\ufeff${[
    ['Finding', 'FBR invoice number', 'Your invoice number', 'Same sale as', 'Buyer', 'Buyer NTN/CNIC', 'Date', 'Value', 'Sales tax', 'Cancel yourself until'].map(cell).join(','),
    ...doubles.map((d) => line({ sure: 'Sent twice', likely: 'Almost certainly sent twice', maybe: 'Check' }[d.level], d.extra, d)),
    ...unknown.map((i) => line('At FBR, not in your register', i)),
    ...missing.map((i) => line('In your register, not at FBR', i))
  ].join('\r\n')}\r\n`
}
