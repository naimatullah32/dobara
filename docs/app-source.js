import { readTables } from '../src/table.js'
import { readInvoices } from '../src/invoices.js'
import { check } from '../src/check.js'
import { count, left, moment, rupees, span, toCsv, when, who } from '../src/words.js'

const TEXT = {
  en: {
    title: 'Did the same sale reach FBR twice?',
    intro: 'When the internet drops, your software can send an invoice again although FBR already has it. FBR then counts the sale twice, and so does your sales tax. Add your files to find these invoices while you can still cancel them.',
    fbr: 'List of invoices from FBR', fbrHint: '.xlsx or .csv, with the FBR invoice numbers',
    mine: 'Your own sales register', mineHint: 'Optional, but it settles the unclear ones',
    private: 'Your files stay on this computer. This page has no server.',
    example: 'No file at hand? Try the example files:', exampleFbr: 'FBR list', exampleMine: 'sales register',
    sure: 'Sent twice', sureNote: 'Your register has these sales fewer times than FBR.',
    likely: 'Almost certainly sent twice', likelyNote: 'Same buyer, same lines, seconds or minutes apart.',
    maybe: 'Check these', maybeNote: 'They look the same, but can also be real second sales.',
    unknown: 'At FBR, not in your register', missing: 'In your register, not at FBR',
    keep: 'Keep', extra: 'Extra', later: 'later', earlier: 'earlier', tax: 'Sales tax',
    open: (until, rest) => `Cancel it in FBR's portal before ${until}. ${rest} left.`,
    closed: 'The time to cancel it yourself is over. It needs an application to the Commissioner in IRIS.',
    none: (n) => `No doubles in ${n}`, some: (n) => `${count(n, 'invoice')} reached FBR twice`, look: (n) => `${count(n, 'pair')} to check`,
    much: (x) => `That is ${x} of sales tax too much.`, muchValue: (x) => `That is ${x} of sales too much.`,
    changed: 'Part of it was edited or cancelled before, and FBR does not cancel edited items. Look at it in the portal.', save: 'Save the list', add: 'Add your sales register to know which ones are extra.',
    more: (n) => `and ${n} more in the saved list`,
    note: 'This is a tool, not tax advice. Look at each invoice in FBR\'s portal before you cancel it. Not connected with FBR or PRAL.',
    code: 'dobara on GitHub', rest: 'free and open source.', dev: 'It can also test whether your software sends twice.'
  },
  ur: {
    title: 'Kya ek hi sale FBR ko do baar chali gayi?',
    intro: 'Internet ruk jaye to software invoice dobara bhej deta hai, halanke FBR ke paas wo pehle se hoti hai. Phir FBR us sale ko do baar ginta hai, aur sales tax bhi do baar lagta hai. Apni files daalein aur aisi invoices pakdein, jab tak cancel karne ka waqt baqi hai.',
    fbr: 'FBR se nikali hui invoices ki list', fbrHint: '.xlsx ya .csv, jis mein FBR invoice number ho',
    mine: 'Aap ka apna sales register', mineHint: 'Zaroori nahi, lekin is se baat pakki ho jati hai',
    private: 'Files aap ke computer par hi rehti hain. Is page ka koi server nahi.',
    example: 'File nahi hai? Example files se try karein:', exampleFbr: 'FBR list', exampleMine: 'sales register',
    sure: 'Do baar gayi hai', sureNote: 'Aap ke register mein ye sales FBR se kam baar likhi hain.',
    likely: 'Taqreeban pakka do baar gayi hai', likelyNote: 'Wohi buyer, wohi items, aur chand second ya minute ka farq.',
    maybe: 'Inhein khud check karein', maybeNote: 'Dekhne mein ek jaisi hain, lekin asli doosri sale bhi ho sakti hai.',
    unknown: 'FBR ke paas hai, aap ke register mein nahi', missing: 'Aap ke register mein hai, FBR ke paas nahi',
    keep: 'Rakhein', extra: 'Extra', later: 'baad', earlier: 'pehle', tax: 'Sales tax',
    open: (until, rest) => `FBR portal mein ${until} se pehle cancel karein. ${rest} baqi.`,
    closed: 'Khud cancel karne ka waqt guzar gaya. Ab IRIS mein Commissioner ko application deni hogi.',
    none: () => 'Koi double invoice nahi mili', some: (n) => `${n} invoice FBR ko do baar gayi`, look: (n) => `${n} jode check karne hain`,
    much: (x) => `Yani ${x} sales tax zyada.`, muchValue: (x) => `Yani ${x} ki sale zyada.`,
    changed: 'Is ka kuch hissa pehle edit ya cancel ho chuka hai, aur FBR edit ki hui cheez cancel nahi karta. Portal mein dekh lein.', save: 'List save karein', add: 'Apna sales register bhi daalein, taake pata chale kaunsi extra hai.',
    more: (n) => `aur ${n} save ki hui list mein`,
    note: 'Ye sirf ek tool hai, tax ka mashwara nahi. Cancel karne se pehle har invoice FBR portal mein khud dekh lein. FBR ya PRAL se is ka koi taalluq nahi.',
    code: 'GitHub par dobara', rest: 'free aur open source.', dev: 'Ye aap ke software ko bhi test kar sakta hai ke wo do baar bhejta hai ya nahi.'
  }
}
const $ = (id) => document.getElementById(id)
const files = {}
let language = 'en'
try {
  language = localStorage.getItem('language') === 'ur' ? 'ur' : 'en'
} catch {}

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children.filter((c) => c !== undefined && c !== false))
  return e
}

function translate() {
  const t = TEXT[language]
  document.documentElement.lang = language === 'ur' ? 'ur-Latn' : 'en'
  document.title = `${t.title} dobara`
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t[e.dataset.t]
  for (const b of document.querySelectorAll('[data-language]')) b.setAttribute('aria-pressed', b.dataset.language === language)
  for (const which of ['fbr', 'mine']) if (files[which]) $(`${which}-name`).textContent = files[which].name
  show()
}

function show() {
  const out = $('result')
  out.replaceChildren()
  out.hidden = !files.fbr && !files.mine?.error
  const t = TEXT[language]
  for (const which of ['fbr', 'mine']) if (files[which]?.error) out.append(el('p', { className: 'error', textContent: `${files[which].name}: ${files[which].error}` }))
  if (!files.fbr?.data) return
  const now = Date.now()
  const r = check(files.fbr.data.invoices, files.mine?.data?.invoices, { now })
  const real = r.doubles.filter((d) => d.level !== 'maybe').length
  out.append(el('h2', { textContent: real ? t.some(real) : r.doubles.length ? t.look(r.doubles.length) : t.none(count(r.total, 'invoice')) }))
  if (real) out.append(el('p', { textContent: r.taxed ? t.much(rupees(r.tax)) : t.muchValue(rupees(r.value)) }))
  if (r.doubles.length || r.unknown.length || r.missing.length) {
    const button = el('button', { className: 'button', textContent: t.save })
    button.onclick = () => {
      const url = URL.createObjectURL(new Blob([toCsv(r)], { type: 'text/csv' }))
      el('a', { href: url, download: 'dobara.csv' }).click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }
    out.append(button)
  }
  if (r.doubles.length && !r.compared) out.append(el('p', { className: 'soft', textContent: t.add }))
  for (const level of ['sure', 'likely', 'maybe']) {
    const some = r.doubles.filter((d) => d.level === level)
    if (!some.length) continue
    out.append(el('h3', { textContent: t[level] }), el('p', { className: 'soft', textContent: t[`${level}Note`] }))
    for (const d of some.slice(0, 100)) {
      const line = (label, i, extra) => el('div', { className: 'line' }, el('span', { textContent: label }), el('code', { textContent: i.fbr }), el('span', { textContent: when(i.at) + (extra ? `, ${span(d.gap)} ${i.at < d.keep.at ? t.earlier : t.later}` : '') }))
      out.append(
        el('article', { className: level },
          el('div', { className: 'who' }, el('strong', { textContent: who(d.extra) }), el('span', { textContent: r.taxed ? `${t.tax} ${rupees(d.extra.tax)}` : rupees(d.extra.value) })),
          line(t.keep, d.keep), line(t.extra, d.extra, true),
          el('p', { className: d.open && !d.extra.changed ? 'open' : 'closed', textContent: d.extra.changed ? t.changed : d.open ? t.open(moment(d.until), left(d.until - now)) : t.closed })
        )
      )
    }
    if (some.length > 100) out.append(el('p', { className: 'soft', textContent: t.more(some.length - 100) }))
  }
  for (const [title, some] of [[t.unknown, r.unknown], [t.missing, r.missing]]) {
    if (!some.length) continue
    const list = el('ul')
    for (const i of some.slice(0, 20)) list.append(el('li', { textContent: [i.own || i.fbr, who(i), i.date, rupees(i.tax || i.value)].filter(Boolean).join(', ') }))
    out.append(el('h3', { textContent: title }), list)
    if (some.length > 20) out.append(el('p', { className: 'soft', textContent: t.more(some.length - 20) }))
  }
}

async function take(which, file) {
  if (!file) return
  const entry = (files[which] = { name: file.name })
  $(`${which}-name`).textContent = file.name
  try {
    entry.data = readInvoices(readTables(new Uint8Array(await file.arrayBuffer())), { fbr: which === 'fbr' })
  } catch (e) {
    entry.error = /zip/i.test(e.message) ? 'The file is damaged.' : e.message
  }
  show()
}

for (const which of ['fbr', 'mine']) {
  const box = $(`${which}-box`)
  $(which).addEventListener('change', (e) => take(which, e.target.files[0]))
  for (const type of ['dragenter', 'dragover']) box.addEventListener(type, (e) => (e.preventDefault(), box.classList.add('over')))
  for (const type of ['dragleave', 'drop']) box.addEventListener(type, () => box.classList.remove('over'))
  box.addEventListener('drop', (e) => (e.preventDefault(), take(which, e.dataTransfer.files[0])))
}
for (const b of document.querySelectorAll('[data-language]'))
  b.addEventListener('click', () => {
    language = b.dataset.language
    try {
      localStorage.setItem('language', language)
    } catch {}
    translate()
  })
translate()
