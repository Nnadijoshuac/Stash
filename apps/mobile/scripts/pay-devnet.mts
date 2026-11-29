/**
 * Plays the client: pays a wallet $2 of devnet USDC (and 0.02 devnet SOL if it
 * is short on fees), the same way /api/pay on the live site does. Used to film
 * the demo: run it, and the phone shows "You got paid".
 *
 *   npx tsx scripts/pay-devnet.mts <wallet address>
 *
 * Needs keys/demo-payer.json (devnet only, gitignored) with devnet USDC.
 */
import { readFileSync } from 'node:fs'
import bs58 from 'bs58'

const payerFile = new URL('../../../keys/demo-payer.json', import.meta.url)
process.env.DEMO_PAYER_SECRET = bs58.encode(Uint8Array.from(JSON.parse(readFileSync(payerFile, 'utf8'))))
const { default: pay } = await import('../web/pay')

const owner = process.argv[2]
if (!owner) {
  console.error('Usage: npx tsx scripts/pay-devnet.mts <wallet address>')
  process.exit(1)
}
await pay(
  { method: 'POST', body: { owner } },
  {
    status(code: number) {
      process.exitCode = code === 200 ? 0 : 1
      return this
    },
    json(body: unknown) {
      console.log(JSON.stringify(body))
    },
  },
)
