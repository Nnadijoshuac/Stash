/**
 * What the home screen widget shows, worked out from the same chain reads as
 * the app. The app saves a fresh copy every time it refreshes; the widget also
 * reads the chain itself when Android asks it to update (every 30 minutes at
 * most), so it stays right while the app is closed.
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import { Connection, PublicKey } from '@solana/web3.js'
import { AppConfig } from '@/constants/app-config'
import { listPayments, type Payment } from '@/lib/payments'
import {
  STOCKS,
  fetchRule,
  formatUsd,
  ruleAmount,
  stashAccountAddress,
  stashedSignatures,
  tokenBalance,
  usdcAccount,
  type Rule,
} from '@/lib/stash'

/** Names match the widgets in app.json's react-native-android-widget plugin. */
export const WIDGET_NAMES = ['Stash', 'StashSmall'] as const
const KEY = 'stash.widget.v1'

export interface WidgetSnapshot {
  owner: string | null
  stashed: string
  wallet: string
  /** The newest payment the rule hasn't stashed yet. */
  pending: { amount: string; slice: string } | null
  rule: string | null
}

export const EMPTY_SNAPSHOT: WidgetSnapshot = { owner: null, stashed: '$0.00', wallet: '$0.00', pending: null, rule: null }

export function stockNames(rule: Rule): string {
  return rule.basket.map((b) => STOCKS.find((s) => s.mint === b.mint)?.tracks ?? 'a stock').join(' and ')
}

export function ruleSentence(rule: Rule): string {
  return `${rule.stashBps / 100}% of every payment into ${stockNames(rule)}`
}

/** The newest payment that hasn't been stashed and would stash something. */
export function nextToStash(payments: Payment[], stashed: Set<string>, rule: Rule | null): Payment | null {
  if (!rule) return null
  return payments.find((p) => !stashed.has(p.signature) && ruleAmount(p.amountUsdc, rule.stashBps) > 0n) ?? null
}

export function makeSnapshot(
  owner: string,
  stashedUnits: bigint,
  walletUnits: bigint,
  payments: Payment[],
  stashed: Set<string>,
  rule: Rule | null,
): WidgetSnapshot {
  const next = nextToStash(payments, stashed, rule)
  return {
    owner,
    stashed: formatUsd(stashedUnits),
    wallet: formatUsd(walletUnits),
    pending: next && rule ? { amount: formatUsd(next.amountUsdc), slice: formatUsd(ruleAmount(next.amountUsdc, rule.stashBps)) } : null,
    rule: rule ? ruleSentence(rule) : null,
  }
}

export async function readSnapshot(): Promise<WidgetSnapshot> {
  try {
    const raw = await AsyncStorage.getItem(KEY)
    return raw ? { ...EMPTY_SNAPSHOT, ...(JSON.parse(raw) as WidgetSnapshot) } : EMPTY_SNAPSHOT
  } catch {
    return EMPTY_SNAPSHOT
  }
}

export async function writeSnapshot(s: WidgetSnapshot) {
  await AsyncStorage.setItem(KEY, JSON.stringify(s))
}

/** Reads the chain for the saved wallet. Used by the widget when the app is closed. */
export async function fetchSnapshot(ownerAddress: string): Promise<WidgetSnapshot> {
  const connection = new Connection(AppConfig.network.url, 'confirmed')
  const owner = new PublicKey(ownerAddress)
  const [rule, wallet, stashedUnits, payments] = await Promise.all([
    fetchRule(connection, owner),
    tokenBalance(connection, usdcAccount(owner)),
    stashAccountAddress(owner).then((a) => tokenBalance(connection, a)),
    listPayments(connection, owner, 10),
  ])
  const done = await stashedSignatures(connection, owner, payments.map((p) => p.signature))
  return makeSnapshot(ownerAddress, stashedUnits, wallet, payments, done, rule)
}
