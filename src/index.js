import { readTables } from './table.js'
import { readInvoices } from './invoices.js'
import { check } from './check.js'

/** `fbr` is the list from FBR and `mine` your own sales register, both as the bytes of an .xlsx or .csv file. */
export function findDoubles({ fbr, mine, ...options }) {
  const list = readInvoices(readTables(fbr), { fbr: true })
  const own = mine && readInvoices(readTables(mine))
  return { ...check(list.invoices, own?.invoices, options), ignored: list.ignored }
}
export { acceptedAt, cancelUntil } from './invoices.js'
export { sendOnce, settle, clear, unsure, NotSure } from './once.js'
export { fakeFbr } from './fake.js'
