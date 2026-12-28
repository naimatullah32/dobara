import { createServer } from 'node:http'
import { createHash } from 'node:crypto'

const LOSE = ['drop', 'silence', '502']

/**
 * A stand-in for FBR on your own computer. It accepts an invoice, then loses the first reply,
 * which is what a bad connection does. Software that sends again gets a second invoice number.
 */
export async function fakeFbr({ port = 0, lose = 'drop', onInvoice = () => {} } = {}) {
  if (!LOSE.includes(lose)) throw new Error(`--lose must be one of: ${LOSE.join(', ')}`)
  const seen = new Map()
  let last = 0
  const server = createServer((request, response) => {
    const chunks = []
    request.on('data', (c) => chunks.push(c))
    request.on('end', () => {
      const reply = (status, body) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
      const posting = /\/postinvoicedata(_sb)?\/?$/i.test(request.url.split('?')[0])
      const checking = /\/validateinvoicedata(_sb)?\/?$/i.test(request.url.split('?')[0])
      if (request.method !== 'POST' || (!posting && !checking)) return reply(404, { error: 'Only postinvoicedata and validateinvoicedata exist here.' })
      let invoice
      try {
        invoice = JSON.parse(Buffer.concat(chunks).toString())
        if (!invoice || typeof invoice !== 'object') throw new Error()
      } catch {
        return reply(400, { error: 'The body is not JSON.' })
      }
      last = Math.max(Date.now(), last + 1)
      const dated = new Date(last + 5 * 3600e3).toISOString().slice(0, 19).replace('T', ' ')
      const items = Array.isArray(invoice.items) ? invoice.items : [{}]
      const answer = (number) => ({
        ...(number && { invoiceNumber: number }),
        dated,
        validationResponse: {
          statusCode: '00',
          status: 'Valid',
          error: '',
          invoiceStatuses: items.map((_, n) => ({ itemSNo: String(n + 1), statusCode: '00', status: 'Valid', ...(number && { invoiceNo: `${number}-${n + 1}` }), errorCode: '', error: '' }))
        }
      })
      if (checking) return reply(200, answer())
      const number = `${invoice.sellerNTNCNIC || '0000000'}DI${last}`
      const key = createHash('sha256').update(JSON.stringify(invoice)).digest('hex')
      const numbers = [...(seen.get(key) ?? []), number]
      seen.set(key, numbers)
      onInvoice({ number, times: numbers.length, lost: numbers.length === 1, buyer: invoice.buyerBusinessName ?? '' })
      if (numbers.length > 1) return reply(200, answer(number))
      if (lose === 'drop') return request.socket.destroy()
      if (lose === '502') return response.writeHead(502, { 'content-type': 'text/html' }).end('<h1>502 Bad Gateway</h1>')
    })
  })
  await new Promise((done, fail) => server.once('error', fail).listen(port, '127.0.0.1', done))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    invoices: () => [...seen.values()],
    close: () => new Promise((done) => (server.close(done), server.closeAllConnections()))
  }
}
