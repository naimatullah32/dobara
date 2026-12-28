import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { strToU8, zipSync } from 'fflate'
import { NotSure, acceptedAt, cancelUntil, clear, fakeFbr, findDoubles, sendOnce, settle, unsure } from '../src/index.js'
import { buyerId, day } from '../src/invoices.js'
import { toCsv } from '../src/words.js'

const root = fileURLToPath(new URL('..', import.meta.url))
const at = (text) => Date.parse(`${text}+05:00`)
const number = (text) => `1234567DI${at(text)}`
const HEAD = 'Invoice No,Invoice Date,Buyer Registration No,Buyer Name,HS Code,Quantity,Value of Sales Excluding Sales Tax,Sales Tax/ FED in ST Mode'
const row = (when, buyer = '7654321', value = 1000, tax = 180, line = 1, name = 'Al Noor') => `${number(when)}-${line},${when.slice(0, 10)},${buyer},${name},0101.2100,2,"${value.toLocaleString('en-US')}",${tax}`
const list = (...rows) => strToU8([HEAD, ...rows].join('\n'))
const register = (...rows) => strToU8(['Invoice No,Date,NTN,Customer Name,Taxable Amount,Sales Tax', ...rows].join('\n'))
const now = at('2026-12-11T09:00:00')
const levels = (r) => r.doubles.map((d) => d.level)

test('the number from the FBR specification holds the time in its answer', () => {
  assert.equal(acceptedAt('7000007DI1747119701593'), at('2025-05-13T12:01:41.593'))
  assert.equal(acceptedAt('7000007DI1747119701593-2'), at('2025-05-13T12:01:41.593'))
  assert.equal(acceptedAt('INV-204'), undefined)
})

test('72 hours to cancel, but not past the end of the month', () => {
  assert.equal(cancelUntil(at('2026-12-10T16:00:00')), at('2026-12-13T16:00:00'))
  assert.equal(cancelUntil(at('2026-08-31T16:00:00')), at('2026-09-01T00:00:00'))
  assert.equal(cancelUntil(at('2026-12-31T23:59:00')), at('2027-01-01T00:00:00'))
})

test('a buyer is the same buyer however the number is written', () => {
  assert.equal(buyerId('0123456'), buyerId(123456))
  assert.equal(buyerId('1234567-8'), '1234567')
  assert.equal(buyerId('42101-1234567-1'), '4210112345671')
})

test('dates', () => {
  for (const x of ['2026-12-28', '28-Dec-2026', '28/12/2026', '28 December 2026', 46384]) assert.equal(day(x), '2026-12-28')
  assert.equal(day('soon'), '')
})

test('a resend within seconds is found without a register', () => {
  const r = findDoubles({ fbr: list(row('2026-12-10T10:00:00'), row('2026-12-10T10:00:31')), now })
  assert.deepEqual(levels(r), ['likely'])
  assert.equal(r.doubles[0].extra.fbr, number('2026-12-10T10:00:31'))
  assert.equal(r.doubles[0].open, true)
  assert.equal(r.tax, 18000)
})

test('the same sale hours later is only something to check', () => {
  assert.deepEqual(levels(findDoubles({ fbr: list(row('2026-12-10T10:00:00'), row('2026-12-10T15:00:00')), now })), ['maybe'])
  assert.deepEqual(levels(findDoubles({ fbr: list(row('2026-12-01T10:00:00'), row('2026-12-10T15:00:00')), now })), [])
})

test('the register decides between a double and a second sale', () => {
  const fbr = list(row('2026-12-10T10:00:00'), row('2026-12-10T10:02:00'))
  const one = findDoubles({ fbr, mine: register('INV-1,2026-12-10,7654321-0,Al Noor,1000,180'), now })
  assert.deepEqual(levels(one), ['sure'])
  assert.equal(one.doubles[0].extra.fbr, number('2026-12-10T10:02:00'))
  const two = findDoubles({ fbr, mine: register('INV-1,2026-12-10,7654321-0,Al Noor,1000,180', 'INV-2,2026-12-10,7654321-0,Al Noor,1000,180'), now })
  assert.deepEqual([two.doubles, two.unknown, two.missing], [[], [], []])
})

test('the copy whose FBR number is in the register is kept', () => {
  const mine = strToU8(`Invoice No,FBR Invoice No,Date,NTN,Customer,Taxable Amount,Sales Tax\nINV-1,${number('2026-12-10T10:00:31')},2026-12-10,7654321,Al Noor,1000,180`)
  const r = findDoubles({ fbr: list(row('2026-12-10T10:00:00'), row('2026-12-10T10:00:31')), mine, now })
  assert.equal(r.doubles[0].keep.fbr, number('2026-12-10T10:00:31'))
  assert.equal(r.doubles[0].extra.fbr, number('2026-12-10T10:00:00'))
})

test('walk-in customers are never called sure', () => {
  const fbr = list(row('2026-12-10T10:00:00', '', 60, 11, 1, 'Walk-in'), row('2026-12-10T10:00:20', '', 60, 11, 1, 'Walk-in'), row('2026-12-10T12:00:00', '', 60, 11, 1, 'Walk-in'))
  assert.deepEqual(levels(findDoubles({ fbr, now })), ['maybe'])
  assert.deepEqual(levels(findDoubles({ fbr, mine: register('1,2026-12-10,,Walk-in,60,11', '2,2026-12-10,,Walk-in,60,11'), now })), ['maybe'])
})

test('lines of one invoice belong together, and one different line makes another sale', () => {
  const a = [row('2026-12-10T10:00:00'), row('2026-12-10T10:00:00', '7654321', 500, 90, 2)]
  const same = findDoubles({ fbr: list(...a, row('2026-12-10T10:00:30', '7654321', 500, 90, 1), row('2026-12-10T10:00:30', '7654321', 1000, 180, 2)), now })
  assert.equal(same.total, 2)
  assert.equal(same.doubles[0].extra.tax, 27000)
  assert.equal(findDoubles({ fbr: list(...a, row('2026-12-10T10:00:30')), now }).doubles.length, 0)
})

test('sales missing on one side, and cancelled invoices', () => {
  const fbr = strToU8(`${HEAD},Status\n${row('2026-12-10T10:00:00')},Valid\n${row('2026-12-10T10:00:20')},Cancelled\n${row('2026-12-10T11:00:00', '1111111', 70, 12.6)},Valid`)
  const r = findDoubles({ fbr, mine: register('INV-1,2026-12-10,7654321,Al Noor,1000,180', 'INV-2,2026-12-10,2222222,Habib,5000,900', 'Total,,,,6000,1080'), now })
  assert.deepEqual([r.doubles.length, r.ignored, r.unknown.length, r.missing.map((m) => m.own)], [0, 1, 1, ['INV-2']])
})

test('reads .xlsx, with a title above the headings', () => {
  const cell = (ref, v) => (typeof v === 'number' ? `<c r="${ref}" t="n"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`)
  const line = (n, values) => `<row r="${n}">${values.map((v, i) => cell(`${'ABCDEFGH'[i]}${n}`, v)).join('')}</row>`
  const data = (n, when) => line(n, [`${number(when)}-1`, 46366, '7654321', 'A &amp; B', '0101', 2, 1000, 180])
  const fbr = zipSync({ 'xl/worksheets/sheet1.xml': strToU8(`<worksheet><sheetData>${line(1, ['Domestic Invoices'])}${line(3, HEAD.split(','))}${data(4, '2026-12-10T10:00:00')}${data(5, '2026-12-10T10:00:09')}</sheetData></worksheet>`) })
  const r = findDoubles({ fbr, now })
  assert.deepEqual(levels(r), ['likely'])
  assert.deepEqual([r.doubles[0].extra.name, r.doubles[0].extra.date], ['A & B', '2026-12-10'])
})

test('the table of the search page in PRAL\'s manual: one amount, no sales tax, no buyer number', () => {
  const line = (when, buyer, value) => `${number(when)}-1,Sale Invoice,10-Dec-2026,${buyer},${value},YES,Pending validation`
  const fbr = strToU8(['FBR Invoice No.,Invoice Type,Invoice Date,Buyer,"Amount, PKR",Status,Claimed', line('2026-12-10T10:00:00', 'Company 8', 1180), line('2026-12-10T10:00:30', 'Company 8', 1180), line('2026-12-10T11:00:00', 'NA', 1000), line('2026-12-10T11:00:30', 'NA', 1000)].join('\n'))
  const r = findDoubles({ fbr, now })
  assert.deepEqual([levels(r), r.taxed, r.value], [['likely', 'maybe'], false, 118000])
  const both = findDoubles({ fbr, mine: register('INV-1,2026-12-10,7654321,Company 8,1000,180', 'INV-2,2026-12-10,,Cash,847.46,152.54', 'INV-3,2026-12-10,,Cash,847.46,152.54'), now })
  assert.deepEqual([levels(both), both.unknown, both.missing], [['sure'], [], []])
})

test('the statuses of PRAL\'s manual', () => {
  const two = (status) => findDoubles({ fbr: strToU8(`${HEAD},Status\n${row('2026-12-10T10:00:00')},Valid\n${row('2026-12-10T10:00:20')},${status}`), mine: register('INV-1,2026-12-10,7654321,Al Noor,1000,180'), now })
  assert.equal(two('Cancelled').doubles.length, 0)
  for (const status of ['Edited', 'Partially Edited', 'Partially Cancelled', 'Partially Edited & Cancelled']) {
    // FBR does not cancel edited items, so the untouched copy is the one to cancel.
    assert.equal(two(status).doubles[0].extra.fbr, number('2026-12-10T10:00:00'), status)
  }
})

test('says what is wrong with a file', () => {
  assert.throws(() => findDoubles({ fbr: strToU8('a,b\n1,2') }), /No headings found/)
  assert.throws(() => findDoubles({ fbr: register('INV-1,2026-12-10,7654321,Al Noor,1000,180') }), /No FBR invoice numbers/)
  assert.throws(() => findDoubles({ fbr: Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0) }), /old \.xls/)
  assert.throws(() => findDoubles({ fbr: strToU8('<html><table>') }), /web page saved/)
})

test('text from the file can not run as a formula in the saved list', () => {
  const r = findDoubles({ fbr: list(row('2026-12-10T10:00:00', '7654321', 1000, 180, 1, '=HYPERLINK(1)'), row('2026-12-10T10:00:09', '7654321', 1000, 180, 1, '=HYPERLINK(1)')), now })
  assert.match(toCsv(r), /"'=HYPERLINK\(1\)"/)
})

const post = (url, signal) => fetch(`${url}/di_data/v1/di/postinvoicedata`, { method: 'POST', body: JSON.stringify({ sellerNTNCNIC: '1234567', items: [{}] }), signal }).then((r) => r.json())

test('sendOnce sends one invoice once, whatever happens', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dobara-'))
  const fbr = await fakeFbr()
  const send = () => post(fbr.url)
  await assert.rejects(sendOnce('INV-1', send, { dir }), NotSure)
  await assert.rejects(sendOnce('INV-1', send, { dir }), NotSure)
  assert.equal(fbr.invoices()[0].length, 1)
  assert.deepEqual((await unsure({ dir })).map((x) => x.id), ['INV-1'])
  await settle('INV-1', fbr.invoices()[0][0], { dir })
  assert.equal((await sendOnce('INV-1', send, { dir })).invoiceNumber, fbr.invoices()[0][0])
  assert.equal(fbr.invoices()[0].length, 1)
  assert.deepEqual(await unsure({ dir }), [])
  await fbr.close()
})

test('sendOnce: many at the same time, a refusal, no connection, an expired token', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dobara-'))
  let sent = 0
  const good = async () => (sent++, await new Promise((r) => setTimeout(r, 30)), { invoiceNumber: 'X' })
  const all = await Promise.allSettled(Array.from({ length: 20 }, () => sendOnce('A', good, { dir })))
  assert.equal(sent, 1)
  assert.equal(all.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal((await sendOnce('A', good, { dir })).invoiceNumber, 'X')
  // These never became an invoice, so the next try is allowed.
  await sendOnce('B', async () => ({ validationResponse: { statusCode: '01' } }), { dir })
  const gone = await fakeFbr()
  await gone.close()
  await assert.rejects(sendOnce('B', () => post(gone.url), { dir }), /fetch failed/)
  await sendOnce('B', async () => ({ status: 401 }), { dir })
  await assert.rejects(sendOnce('B', async () => ({}), { dir }), NotSure)
  await clear('B', { dir })
  assert.equal((await sendOnce('B', good, { dir })).invoiceNumber, 'X')
})

const run = (args) =>
  new Promise((done) => {
    const child = spawn(process.execPath, ['src/cli.js', ...args], { cwd: root })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('exit', (code) => done({ code, out }))
  })

test('dobara test catches software that sends again', async () => {
  for (const lose of ['drop', 'silence', '502']) {
    const twice = await run(['test', '--lose', lose, '--', 'node', 'examples/send-three-times.js'])
    assert.match(twice.out, /1 sale became 2 invoices/)
    assert.equal(twice.code, 1)
  }
  const once = await run(['test', '--', 'node', 'examples/send-once.js'])
  assert.match(once.out, /each one once/)
  assert.equal(once.code, 0)
})

test('dobara check on the example files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dobara-'))
  const csv = join(dir, 'out.csv')
  const { code, out } = await run(['check', 'docs/example-fbr.xlsx', '--mine', 'docs/example-register.xlsx', '--now', '2026-12-28T12:00+05:00', '--csv', csv])
  assert.equal(code, 1)
  assert.match(out, /^3 invoices reached FBR twice, Rs 61,020 of sales tax too much/)
  assert.match(await readFile(csv, 'utf8'), /Sent twice/)
  await writeFile(join(dir, 'bad.csv'), 'nothing')
  assert.equal((await run(['check', join(dir, 'bad.csv')])).code, 2)
  assert.equal((await run(['check', 'no-such-file.xlsx'])).code, 2)
})
