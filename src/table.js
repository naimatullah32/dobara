import { unzipSync, strFromU8 } from 'fflate'

const entity = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const plain = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (entity[name] ?? all)
  )
const texts = (xml) =>
  plain([...xml.replace(/<(?:\w+:)?rPh[\s>][\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((m) => m[1]).join(''))
const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]

function columnOf(name) {
  let n = 0
  for (const c of name.toUpperCase()) if (c >= 'A' && c <= 'Z') n = n * 26 + c.charCodeAt(0) - 64
  return n - 1
}

/** Every sheet of an .xlsx file as rows of text and numbers. */
function sheets(bytes) {
  const files = unzipSync(bytes, { filter: (f) => /sharedStrings\.xml$|worksheets\/[^/]+\.xml$/i.test(f.name) })
  const names = Object.keys(files)
  const strings = names.find((n) => /sharedStrings\.xml$/i.test(n))
  const shared = strings ? [...strFromU8(files[strings]).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) => texts(m[1] ?? '')) : []
  return names
    .filter((n) => /worksheets\//i.test(n))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((n) => {
      const rows = []
      for (const [, body] of strFromU8(files[n]).matchAll(/<(?:\w+:)?row(?:\s[^>]*[^/])?>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
        const row = []
        for (const [, tag, inner = ''] of body.matchAll(/<(?:\w+:)?c(?=[\s/>])([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
          const at = attr(tag, 'r')
          const column = at ? columnOf(at) : row.length
          const type = attr(tag, 't')
          const v = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(inner)?.[1]
          row[column] = type === 's' ? (shared[Number(v)] ?? '') : type === 'inlineStr' ? texts(inner) : v === undefined ? '' : type && type !== 'n' ? plain(v) : Number(v)
        }
        rows.push(Array.from(row, (x) => x ?? ''))
      }
      return rows
    })
}

function csv(text) {
  const head = text.slice(0, 5000)
  const separator = [',', ';', '\t'].reduce((a, b) => (head.split(b).length > head.split(a).length ? b : a))
  const rows = [[]]
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') cell += text[++i]
      else quoted = false
    } else if (c === '"' && !cell) quoted = true
    else if (c === separator || c === '\n') {
      rows.at(-1).push(cell.replace(/\r$/, ''))
      cell = ''
      if (c === '\n') rows.push([])
    } else cell += c
  }
  rows.at(-1).push(cell)
  return rows
}

/** Reads an .xlsx or .csv file into a list of sheets, each a list of rows. */
export function readTables(bytes) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an old .xls file or has a password. Open it in Excel and save it as .xlsx without a password.')
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return sheets(bytes)
  const text = bytes[0] === 0xff && bytes[1] === 0xfe ? new TextDecoder('utf-16le').decode(bytes) : new TextDecoder().decode(bytes)
  if (/^\s*<(?:!doctype|html|table|\?xml)/i.test(text)) throw new Error('This is a web page saved as an Excel file. Open it in Excel and save it as .xlsx.')
  return [csv(text)]
}
