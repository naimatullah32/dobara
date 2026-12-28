// The same invoice with sendOnce. Run it with: node src/cli.js test -- node examples/send-once.js
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sendOnce } from '../src/index.js'
import { invoice, post } from './invoice.js'

const dir = await mkdtemp(join(tmpdir(), 'dobara-'))
for (let attempt = 1; attempt <= 3; attempt++) {
  await sendOnce('INV-204', () => post(invoice), { dir }).catch((e) => console.log(`  attempt ${attempt}: ${e.name}`))
}
