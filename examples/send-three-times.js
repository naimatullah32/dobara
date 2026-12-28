// The usual way: try again when something fails. Run it with: node src/cli.js test -- node examples/send-three-times.js
import { invoice, post } from './invoice.js'

for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const answer = await post(invoice)
    console.log(`  the software shows: done, FBR number ${answer.invoiceNumber}`)
    break
  } catch (e) {
    console.log(`  the software shows: attempt ${attempt} failed (${e.cause?.code ?? e.message}), trying again`)
  }
}
