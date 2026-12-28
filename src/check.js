import { cancelUntil, dayOf } from './invoices.js'

const MINUTE = 60e3
const near = (a, b, most) => Math.abs(a - b) <= most
const same = (i) => [i.type, i.buyer || i.name.toLowerCase(), ...i.lines.toSorted()].join('|')

/** Pairs each invoice of the register with one invoice at FBR. `exact` are those paired by FBR's number. */
function pair(atFbr, mine) {
  const pairs = new Map()
  const exact = new Set()
  const byNumber = new Map(atFbr.map((i) => [i.fbr, i]))
  const open = mine.filter((m) => {
    const hit = m.fbr && byNumber.get(m.fbr)
    if (!hit || pairs.has(hit)) return true
    pairs.set(hit, m)
    exact.add(hit)
  })
  const byTax = new Map()
  for (const i of atFbr) {
    const rupee = Math.round(i.tax / 100)
    byTax.set(rupee, [...(byTax.get(rupee) ?? []), i])
  }
  const look = (rule) => (m) => {
    const rupee = Math.round(m.tax / 100)
    const hit = [rupee, rupee - 1, rupee + 1]
      .flatMap((r) => byTax.get(r) ?? [])
      .find((i) => !pairs.has(i) && near(i.tax, m.tax, 100) && near(i.value, m.value, 600) && (!i.buyer || !m.buyer || i.buyer === m.buyer) && rule(i, m))
    if (!hit) return true
    pairs.set(hit, m)
  }
  // The same day first. Shops also send a whole week at once, so the day can't be a must.
  const left = open.filter(look((i, m) => m.date && dayOf(i.at) === m.date)).filter(look(() => true))
  return { pairs, exact, left }
}

/**
 * Looks for sales that reached FBR more than once.
 * sure:   a registered buyer, and the register has the sale fewer times than FBR
 * likely: same registered buyer and same lines within minutes, as a resend after a lost reply looks
 * maybe:  same buyer and same lines within `days`. It can also be a real second sale.
 * Walk-in customers buy the same thing all day, so without a register they count only within minutes.
 */
export function check(atFbr, mine, { now = Date.now(), days = 3, minutes = 3 } = {}) {
  const { pairs, exact, left } = mine ? pair(atFbr, mine) : { pairs: new Map(), exact: new Set(), left: [] }
  const groups = new Map()
  for (const i of atFbr.toSorted((a, b) => a.at - b.at)) {
    const key = same(i)
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  const doubles = []
  const flagged = new Set()
  const add = (level, keep, extra) => {
    const until = cancelUntil(extra.at)
    flagged.add(extra)
    doubles.push({ level, keep, extra, gap: Math.abs(extra.at - keep.at), until, open: until > now })
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue
    if (mine) {
      const known = group.filter((i) => pairs.has(i)).length
      if (known) {
        const { keep, extra } = split(group, group.length - known, pairs, exact)
        for (const i of extra) add(i.buyer && !i.unregistered ? 'sure' : 'maybe', nearest(keep, i), i)
        continue
      }
    }
    for (let n = 1; n < group.length; n++) {
      const gap = group[n].at - group[n - 1].at
      const buyer = group[n].buyer && !group[n].unregistered
      const quick = gap <= minutes * MINUTE
      if (quick || (buyer && gap <= days * 1440 * MINUTE)) add(buyer && quick ? 'likely' : 'maybe', group[n - 1], group[n])
    }
  }
  const order = { sure: 0, likely: 1, maybe: 2 }
  doubles.sort((a, b) => order[a.level] - order[b.level] || b.open - a.open || (a.open ? a.until - b.until : b.extra.tax - a.extra.tax))
  const settled = new Set(doubles.map((d) => d.keep))
  const unknown = mine ? atFbr.filter((i) => !pairs.has(i) && !flagged.has(i) && !settled.has(i)) : []
  const tax = doubles.filter((d) => d.level !== 'maybe').reduce((n, d) => n + d.extra.tax, 0)
  return { total: atFbr.length, doubles, unknown, missing: left, tax, compared: Boolean(mine) }
}

/**
 * Which of these equal invoices are the extra ones? Not one whose number the register has. Rather one from
 * a day with more invoices than sales, rather one that came right after another, and rather the newest,
 * because it can be cancelled the longest.
 */
function split(group, extras, pairs, exact) {
  const keep = [...group]
  const extra = []
  const over = new Map()
  const move = (day, n) => over.set(day, (over.get(day) ?? 0) + n)
  for (const i of group) {
    move(dayOf(i.at), 1)
    if (pairs.has(i)) move(pairs.get(i).date || dayOf(i.at), -1)
  }
  while (extra.length < extras) {
    let best
    keep.forEach((i, n) => {
      if (exact.has(i)) return
      const gap = n ? i.at - keep[n - 1].at : Infinity
      const rank = [over.get(dayOf(i.at)) > 0 ? 0 : 1, gap, -i.at]
      const d = best ? rank.map((x, k) => (x === best.rank[k] ? 0 : x - best.rank[k])).find((x) => x) : -1
      if (d < 0) best = { n, rank }
    })
    if (!best) break
    const [i] = keep.splice(best.n, 1)
    move(dayOf(i.at), -1)
    extra.push(i)
  }
  return { keep, extra }
}

const nearest = (list, i) => list.reduce((a, b) => (Math.abs(b.at - i.at) < Math.abs(a.at - i.at) ? b : a))
