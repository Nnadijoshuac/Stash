/**
 * What one refresh of the home screen costs on the network, before and after
 * the caching in lib/payments.ts and lib/stash.ts. It counts every RPC call
 * and every byte that comes back, for a first load and then three polls,
 * against Solana devnet, for the same wallet.
 *
 *   npx tsx scripts/bench-rpc.mts <wallet address>
 *
 * "before" is the loop the app ran until 28 Nov 2026, written out here: three
 * balance calls, the signature list, every transaction downloaded and parsed
 * again, and the receipt check. "after" is what the app runs now.
 */
import { Connection, PublicKey } from '@solana/web3.js'
import { incoming, listPayments } from '@/lib/payments'
import { readBalances, receiptPda, stashAccountAddress, stashedSignatures, tokenBalance, usdcAccount } from '@/lib/stash'

let calls = 0
let bytes = 0
const counting: typeof fetch = async (input, init) => {
  const r = await fetch(input, init)
  const body = await r.arrayBuffer()
  calls++
  bytes += body.byteLength
  return new Response(body, { status: r.status, headers: r.headers })
}
const connection = new Connection('https://api.devnet.solana.com', { commitment: 'confirmed', fetch: counting })
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function before(owner: PublicKey) {
  await tokenBalance(connection, usdcAccount(owner))
  await tokenBalance(connection, await stashAccountAddress(owner))
  await connection.getBalance(owner, 'confirmed')
  const sigs = await connection.getSignaturesForAddress(usdcAccount(owner), { limit: 15 }, 'confirmed')
  const ok = sigs.filter((s) => !s.err).map((s) => s.signature)
  if (ok.length === 0) return
  const txs = await connection.getParsedTransactions(ok, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
  const list = txs.flatMap((t) => {
    const p = t ? incoming(t, owner.toBase58()) : null
    return p ? [p] : []
  })
  if (list.length) await connection.getMultipleAccountsInfo(list.map((p) => receiptPda(owner, p.signature)), 'confirmed')
}

async function after(owner: PublicKey) {
  await readBalances(connection, owner)
  const list = await listPayments(connection, owner)
  await stashedSignatures(connection, owner, list.map((p) => p.signature))
}

async function measure(name: string, poll: (o: PublicKey) => Promise<void>, owner: PublicKey) {
  calls = 0
  bytes = 0
  await poll(owner)
  const first = { calls, bytes }
  calls = 0
  bytes = 0
  // Spaced out so devnet's rate limit doesn't skew the "before" numbers.
  for (let i = 0; i < 3; i++) {
    await pause(4000)
    await poll(owner)
  }
  const kb = (n: number) => (n / 1024).toFixed(1)
  console.log(
    `${name}: first load ${first.calls} calls, ${kb(first.bytes)} KB; each poll after ${(calls / 3).toFixed(1)} calls, ${kb(bytes / 3)} KB`,
  )
}

const owner = new PublicKey(process.argv[2] ?? 'HJuaTtqyy2jGqKPb4s88L8fiWbJoCFEDWqeTPEwRBYNB')
await measure('before', before, owner)
await pause(8000)
await measure('after ', after, owner)
