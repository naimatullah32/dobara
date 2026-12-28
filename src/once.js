import { createHash } from 'node:crypto'
import { mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/** FBR may or may not have the invoice. Look in FBR's list, then call settle() or clear(). */
export class NotSure extends Error {
  constructor(id, cause) {
    super(`Invoice ${id} was sent, but no clear answer came back. FBR may have it. Don't send it again before you have looked in FBR's list.`, { cause })
    this.name = 'NotSure'
    this.id = id
  }
}

// A wrong or expired token: FBR did not look at the invoice.
const refused = (x) => [x?.status, x?.statusCode, x?.response?.status].includes(401)
const place = (dir, id) => join(dir, `${createHash('sha256').update(String(id)).digest('hex').slice(0, 32)}.json`)
// The request can't have reached FBR: no address, or nobody listening there.
const NEVER_LEFT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
const neverLeft = (e) => NEVER_LEFT.has(e?.code) || NEVER_LEFT.has(e?.cause?.code) || Boolean(e?.cause?.errors?.length && e.cause.errors.every((x) => NEVER_LEFT.has(x.code)))

async function save(file, data) {
  const draft = `${file}.${process.pid}.tmp`
  await writeFile(draft, JSON.stringify(data))
  await rename(draft, file)
}

/**
 * Sends one invoice at most once. `id` is your own invoice number, `send` posts it and returns FBR's answer.
 * A second call gives back the first answer, or throws NotSure when nobody knows what happened to the first.
 */
export async function sendOnce(id, send, { dir = '.dobara' } = {}) {
  await mkdir(dir, { recursive: true })
  const file = place(dir, id)
  let mark
  try {
    mark = await open(file, 'wx') // Only one process can create the file, so only one can send.
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
    const old = JSON.parse((await readFile(file, 'utf8')) || '{}')
    if (old.state === 'sent') return old.answer
    throw new NotSure(id)
  }
  try {
    await mark.writeFile(JSON.stringify({ id, state: 'sending', since: new Date().toISOString() }))
    await mark.sync() // Written down before the invoice leaves, so a crash can't hide it.
  } finally {
    await mark.close()
  }
  let answer
  try {
    answer = await send()
  } catch (e) {
    if (!neverLeft(e) && !refused(e)) throw new NotSure(id, e)
    await rm(file)
    throw e
  }
  if (answer?.invoiceNumber) {
    await save(file, { id, state: 'sent', answer })
    return answer
  }
  if (!refused(answer) && !answer?.validationResponse?.statusCode) throw new NotSure(id)
  await rm(file) // FBR said no and gave no number. Correct the invoice and send it again.
  return answer
}

/** You found the invoice in FBR's list. */
export const settle = (id, invoiceNumber, { dir = '.dobara' } = {}) => save(place(dir, id), { id, state: 'sent', answer: { invoiceNumber } })

/** You looked, and FBR does not have it. It can be sent again. */
export const clear = (id, { dir = '.dobara' } = {}) => rm(place(dir, id), { force: true })

/** Invoices that someone still has to look up. */
export async function unsure({ dir = '.dobara' } = {}) {
  const names = await readdir(dir).catch(() => [])
  const all = await Promise.all(names.filter((n) => n.endsWith('.json')).map(async (n) => JSON.parse((await readFile(join(dir, n), 'utf8')) || '{}')))
  return all.filter((x) => x.state === 'sending')
}
