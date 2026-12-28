#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { findDoubles } from './index.js'
import { fakeFbr } from './fake.js'
import { LEVEL, action, count, headline, rupees, span, toCsv, when, who } from './words.js'

const HELP = `dobara finds sales that reached FBR twice

  dobara check fbr.xlsx                    look for doubles in the list from FBR
  dobara check fbr.xlsx --mine sales.xlsx  compare it with your own sales register
  dobara test                              does your software send twice? Starts a stand-in for FBR
  dobara test -- npm test                  the same, around a command. Its address is in FBR_BASE_URL

check  --csv file   save the findings       --json      print them as JSON
       --days 3     how far apart two invoices can be to count as a pair
test   --port 8788  --lose drop|silence|502  how the first reply gets lost

Exit code 1 means a double was found.`

const fail = (message) => {
  console.error(message)
  process.exit(2)
}

async function runCheck(file, options) {
  const read = (name) => readFile(name).catch(() => fail(`Can't read ${name}`))
  const now = options.now ? Date.parse(options.now) : Date.now()
  const days = Number(options.days ?? 3)
  if (!(days > 0)) fail('--days must be a number above 0')
  const found = findDoubles({ fbr: await read(file), mine: options.mine && (await read(options.mine)), now, days })
  if (options.csv) await writeFile(options.csv, toCsv(found))
  if (options.json) console.log(JSON.stringify(found, null, 2))
  else print(found, now, options)
  process.exitCode = found.doubles.some((d) => d.level !== 'maybe') ? 1 : 0
}

function print(found, now, options) {
  console.log(headline(found))
  let level
  for (const d of found.doubles.slice(0, 50)) {
    if (d.level !== level) console.log(`\n${LEVEL[(level = d.level)]}`)
    console.log(`\n  ${who(d.extra)}, ${found.taxed ? `sales tax ${rupees(d.extra.tax)}` : rupees(d.extra.value)}`)
    console.log(`    keep   ${d.keep.fbr}  ${when(d.keep.at)}`)
    console.log(`    extra  ${d.extra.fbr}  ${when(d.extra.at)}, ${span(d.gap)} ${d.extra.at < d.keep.at ? 'earlier' : 'later'}`)
    console.log(`    ${action(d, now)}`)
  }
  if (found.doubles.length > 50) console.log(`\n  and ${found.doubles.length - 50} more`)
  if (found.compared) {
    const sum = (list) => rupees(list.reduce((n, i) => n + i.tax, 0))
    if (found.unknown.length) console.log(`\n${count(found.unknown.length, 'invoice')} at FBR not in your register, sales tax ${sum(found.unknown)}`)
    if (found.missing.length) console.log(`\n${count(found.missing.length, 'sale')} in your register not at FBR, sales tax ${sum(found.missing)}`)
  } else if (found.doubles.length) console.log('\nAdd --mine with your sales register to be sure which ones are extra.')
  if (options.csv) console.log(`\nSaved as ${options.csv}`)
}

async function runTest(command, options) {
  const fbr = await fakeFbr({
    port: Number(options.port ?? (command.length ? 0 : 8788)),
    lose: options.lose,
    onInvoice: ({ number, times, lost, buyer }) =>
      console.log(`  ${lost ? 'accepted' : 'ACCEPTED AGAIN'}  ${number}  ${buyer}${lost ? '  (reply lost)' : `  (${times} times now)`}`)
  })
  const finish = async () => {
    const all = fbr.invoices()
    const twice = all.filter((n) => n.length > 1)
    await fbr.close()
    if (!all.length) fail(`\nNo invoice came in. Does your software send to ${fbr.url}?`)
    console.log(
      twice.length
        ? `\nYour software sends twice. ${count(twice.length, 'sale')} became ${count(twice.reduce((n, x) => n + x.length, 0), 'invoice')} at FBR.`
        : `\nGood. ${count(all.length, 'invoice')} came in, each one once.`
    )
    process.exit(twice.length ? 1 : 0)
  }
  console.log(`A stand-in for FBR runs at ${fbr.url}\nNothing goes to the real FBR.\n`)
  if (!command.length) {
    console.log('Use this address in your software in place of https://gw.fbr.gov.pk, then send one test invoice.\nWait until your software gives up, then press Ctrl+C.\n')
    process.once('SIGINT', finish)
    return
  }
  const env = { ...process.env, FBR_BASE_URL: fbr.url }
  const child = spawn(command[0], command.slice(1), { stdio: 'inherit', env, shell: process.platform === 'win32' })
  child.once('error', () => fail(`Can't start ${command[0]}`))
  child.once('exit', finish)
}

const args = process.argv.slice(2)
const split = args.indexOf('--')
const command = split < 0 ? [] : args.slice(split + 1)
let parsed
try {
  parsed = parseArgs({
    args: split < 0 ? args : args.slice(0, split),
    allowPositionals: true,
    options: {
      mine: { type: 'string' }, csv: { type: 'string' }, days: { type: 'string' }, now: { type: 'string' }, json: { type: 'boolean' },
      port: { type: 'string' }, lose: { type: 'string' }, help: { type: 'boolean', short: 'h' }
    }
  })
} catch (e) {
  fail(e.message)
}
const [what, file] = parsed.positionals
try {
  if (parsed.values.help || !what) console.log(HELP)
  else if (what === 'check' && file) await runCheck(file, parsed.values)
  else if (what === 'test') await runTest(command, parsed.values)
  else fail(HELP)
} catch (e) {
  fail(e.message)
}
