const word = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// The first rule that matches a heading wins. Headings of FBR's list, of Annexure-C and of common sales registers.
const HEADINGS = [
  ['fbr', /\b(fbr|irn|usin|fiscal)\b.*\b(no|number|invoice|id|irn)\b|^(irn|fbr invoice)$|transaction number/],
  ['date', /^(invoice |document |doc |bill )?(date|dated)$|^date of|^posting date/],
  ['status', /status/],
  ['type', /^(invoice|document|doc) type$/],
  ['kind', /^(buyer )?registration type$|^buyer type$/],
  ['buyer', /\b(ntn|cnic|strn)\b|registration (no|number)|^buyer reg|^reg(istration)? no/],
  ['name', /^(buyer|customer|party|client|purchaser)( business)?( name)?$|^name( of (buyer|purchaser))?$/],
  ['number', /^(invoice|inv|document|doc|bill|voucher)( ref(erence)?)?( no| number| num|)$|^(your )?ref(erence)? no$/],
  ['hs', /\bhs\b|^hs ?code/],
  ['quantity', /^(qty|quantity)/],
  ['tax', /^(total )?(sales tax|gst|st|output tax)( amount| applicable| payable| charged)?$|sales tax fed|fed in st/],
  ['value', /exclu|^(taxable|sales?) (value|amount)$|^value( of (sales?|supply))?$|^(net |total |invoice )?amount( pkr)?$|^net value$/]
]
// Names that stand for nobody in particular.
const NOBODY = /^$|^(n ?a|nil|none|cash( sales?)?|counter( sales?)?|walk ?in.*|unregistered.*|general|customer|consumer)$/
const FBR_NUMBER = /^([0-9A-Z]{7}|\d{13})DI(\d{13})(?:-\d+)?$/i
const HOUR = 3600e3
const PAKISTAN = 5 * HOUR // no daylight saving time

/** FBR's invoice number holds the moment FBR accepted the invoice: 7000007DI1747119701593 is 13 May 2025, 12:01:41. */
export function acceptedAt(number) {
  const ms = Number(FBR_NUMBER.exec(String(number).trim())?.[2])
  return ms >= Date.UTC(2024, 0) && ms < Date.UTC(2100, 0) ? ms : undefined
}

/** You can cancel an invoice yourself for 72 hours, but not after the month it was issued in. */
export function cancelUntil(ms) {
  const here = new Date(ms + PAKISTAN)
  const monthEnd = Date.UTC(here.getUTCFullYear(), here.getUTCMonth() + 1) - PAKISTAN
  return Math.min(ms + 72 * HOUR, monthEnd)
}

/** One buyer can be written as 1234567, 1234567-8 or 0123456. A CNIC has 13 digits, with or without dashes. */
export function buyerId(value) {
  const text = String(value ?? '').trim()
  const digits = text.replace(/\D/g, '')
  if (digits.length === 13) return digits
  return text.split('-')[0].replace(/[^0-9a-z]/gi, '').toUpperCase().replace(/^0+/, '')
}

const amount = (v) => {
  if (typeof v === 'number') return v
  const n = Number(String(v).replace(/^\((.*)\)$/, '-$1').replace(/rs\.?|pkr|[,\s]/gi, ''))
  return Number.isFinite(n) ? n : 0
}
const cents = (n) => Math.round(n * 100)
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** The day in Pakistan, as 2026-12-28. */
export const dayOf = (ms) => new Date(ms + PAKISTAN).toISOString().slice(0, 10)

/** Reads Excel dates, 2026-12-28, 28-Dec-2026 and 28/12/2026 (the day first, as in Pakistan). Empty when unclear. */
export function day(v) {
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date(Math.floor(v - 25569) * 86400e3).toISOString().slice(0, 10) : ''
  const text = String(v ?? '').trim().toLowerCase()
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text)
  const [d, m, y] = iso ? [iso[3], iso[2], iso[1]] : (/^(\d{1,2})[-/. ]([a-z]+|\d{1,2})[-/. ,]+(\d{4}|\d{2})\b/.exec(text)?.slice(1) ?? [])
  const month = MONTHS.indexOf(m?.slice(0, 3)) + 1 || Number(m)
  if (!(month >= 1 && month <= 12) || !(d >= 1 && d <= 31)) return ''
  return `${y.length === 2 ? `20${y}` : y}-${String(month).padStart(2, '0')}-${d.padStart(2, '0')}`
}

function columns(row) {
  const found = {}
  row.forEach((cell, i) => {
    const heading = word(cell)
    if (!heading || heading.length > 60) return
    const field = HEADINGS.find(([name, rule]) => !(name in found) && rule.test(heading))?.[0]
    if (field) found[field] = i
  })
  return found
}

/** Finds the row with the headings, reads the lines below it and puts lines of one invoice together. */
export function readInvoices(tables, { fbr = false } = {}) {
  let best
  tables.forEach((rows) =>
    rows.slice(0, 30).forEach((row, i) => {
      const found = columns(row)
      const score = Object.keys(found).length
      if (('tax' in found || ('value' in found && 'fbr' in found)) && score >= 3 && score > (best?.score ?? 0)) best = { rows, i, found, score }
    })
  )
  if (!best) throw new Error('No headings found. The file needs a row with headings such as Buyer NTN, Value of Sales and Sales Tax.')
  const { rows, found } = best
  const below = rows.slice(best.i + 1)

  // FBR's number can stand under any heading, so look at the numbers themselves.
  const width = Math.max(...below.map((r) => r.length), 0)
  let numbers = 0
  for (let c = 0; c < width; c++) {
    const count = below.filter((r) => acceptedAt(r[c] ?? '')).length
    if (count > numbers) [numbers, found.fbr] = [count, c]
  }
  if (!numbers) delete found.fbr
  if (found.number === found.fbr) delete found.number
  if (fbr && !numbers) throw new Error('No FBR invoice numbers found. They look like 7000007DI1747119701593. Is this the list from FBR?')

  const get = (row, field) => (field in found ? (row[found[field]] ?? '') : '')
  const invoices = new Map()
  let ignored = 0
  below.forEach((row, i) => {
    const number = String(get(row, 'fbr')).trim()
    const own = String(get(row, 'number')).trim()
    const has = acceptedAt(number)
    if (fbr ? !has : !own && !has && !get(row, 'buyer') && !get(row, 'name')) return
    if (!fbr && /^(grand )?total/i.test(String(row.find((x) => x !== '') ?? ''))) return
    const status = String(get(row, 'status'))
    // PRAL's manual also has Partially Cancelled and Partially Edited & Cancelled. Those invoices still count.
    if (/cancel|delet|reject|invalid|fail/i.test(status) && !/partial/i.test(status)) return void ignored++
    const base = has ? number.toUpperCase().replace(/-\d+$/, '') : ''
    const key = fbr ? base : own ? `own ${own}` : base || `row ${i}`
    if (!invoices.has(key)) {
      invoices.set(key, {
        fbr: base,
        own,
        at: has,
        date: day(get(row, 'date')),
        type: word(get(row, 'type')),
        buyer: buyerId(get(row, 'buyer')),
        name: String(get(row, 'name')).trim(),
        // A buyer who can be told apart from others: by number, or by name if the file has no numbers.
        known: !/^un/i.test(String(get(row, 'kind')).trim()) && ('buyer' in found ? Boolean(buyerId(get(row, 'buyer'))) : !NOBODY.test(word(get(row, 'name')))),
        changed: false,
        value: 0,
        tax: 0,
        lines: [],
        row: best.i + i + 2
      })
    }
    const invoice = invoices.get(key)
    if (/edit|partial/i.test(status)) invoice.changed = true
    const value = cents(amount(get(row, 'value')))
    const tax = cents(amount(get(row, 'tax')))
    invoice.value += value
    invoice.tax += tax
    invoice.lines.push([String(get(row, 'hs')).replace(/\D/g, ''), amount(get(row, 'quantity')), value, tax].join('/'))
  })
  return { invoices: [...invoices.values()], ignored, taxed: 'tax' in found, columns: Object.keys(found) }
}
