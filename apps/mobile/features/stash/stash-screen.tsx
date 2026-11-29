import { useEffect, useRef, useState, type RefObject } from 'react'
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import Animated, {
  Easing,
  FadeInDown,
  FadeOutDown,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Image } from 'expo-image'
import * as Haptics from 'expo-haptics'
import Clipboard from '@react-native-clipboard/clipboard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PublicKey, VersionedTransaction } from '@solana/web3.js'
import { useMobileWallet } from '@wallet-ui/react-native-web3js'
import { requestPinWidget, requestWidgetUpdate } from 'react-native-android-widget'
import { colors, font } from '@/constants/theme'
import { listPayments, type Payment } from '@/lib/payments'
import {
  STOCKS,
  buildRuleTransaction,
  buildStashTransaction,
  buildWithdrawTransaction,
  fetchRule,
  formatUsd,
  readBalances,
  ruleAmount,
  stashedSignatures,
  type Rule,
} from '@/lib/stash'
import { preparePaymentAlerts, usePaymentAlerts } from '@/features/stash/use-payment-alerts'
import { renderStashWidget } from '@/features/widget/stash-widget'
import {
  WIDGET_NAMES,
  makeSnapshot,
  nextToStash,
  ruleSentence,
  stockNames,
  writeSnapshot,
} from '@/features/widget/widget-data'
import { GenieSheet, useOrigin, type Origin, type ViewRef } from '@/features/stash/genie-sheet'
import { formatError } from '@/utils/format-error'
import { ellipsify } from '@/utils/ellipsify'

const SHARES = [1000, 2000, 3000, 5000]
const splat = require('@/assets/images/splat.png')
const outlineOrange = require('@/assets/brand/splat-outline-orange.png')
const explorer = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`
const rise = (i: number) =>
  FadeInDown.delay(60 + i * 80)
    .duration(520)
    .easing(Easing.bezier(0.2, 0.8, 0.2, 1))

type Toast = { text: string; ok: boolean; sig?: string }

export function StashScreen() {
  // A wallet restored from storage comes back with its address as a string,
  // not a PublicKey, so Home wraps it again (new PublicKey takes either).
  const { account } = useMobileWallet()
  return (
    <SafeAreaView style={s.screen} edges={['top', 'bottom']}>
      {account ? <Home owner={new PublicKey(account.address)} /> : <Welcome />}
    </SafeAreaView>
  )
}

function Welcome() {
  const { connect } = useMobileWallet()
  const tilt = useSharedValue(0)
  useEffect(() => {
    tilt.value = withRepeat(withSequence(withTiming(10, { duration: 2000 }), withTiming(0, { duration: 2000 })), -1)
  }, [tilt])
  const wobble = useAnimatedStyle(() => ({ transform: [{ rotate: `${tilt.value}deg` }] }))

  return (
    <View style={s.welcome}>
      <View style={s.brandRow}>
        <Image source={splat} style={{ width: 22, height: 22 }} />
        <Text style={s.brandName}>Stash</Text>
      </View>
      <View style={{ alignItems: 'center', gap: 18 }}>
        <Animated.View entering={rise(0)} style={s.titleRow}>
          <Text style={s.welcomeTitle}>Invest a </Text>
          <Animated.View entering={ZoomIn.delay(250).springify().damping(9)}>
            <Animated.View style={wobble}>
              <Image source={splat} style={{ width: 44, height: 44 }} />
            </Animated.View>
          </Animated.View>
          <Text style={s.welcomeTitle}> slice</Text>
        </Animated.View>
        <Animated.Text entering={rise(1)} style={[s.welcomeTitle, { marginTop: -18 }]}>
          of every payment
        </Animated.Text>
        <Animated.Text entering={rise(2)} style={s.welcomeBody}>
          When you get paid, Stash tells you. One tap puts your share into stocks.
        </Animated.Text>
      </View>
      <Animated.View entering={rise(3)} style={{ alignSelf: 'stretch', gap: 14 }}>
        <Button title="Connect wallet" onPress={async () => void (await connect())} />
        <Text style={s.fine}>Solana devnet. Test money only.</Text>
      </Animated.View>
    </View>
  )
}

function Home({ owner }: { owner: PublicKey }) {
  const { connection, disconnect, signAndSendTransactions } = useMobileWallet()
  const queryClient = useQueryClient()
  const key = owner.toBase58()
  const [toast, setToast] = useState<Toast | null>(null)
  const [ruleOpen, setRuleOpen] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [ruleOrigin, setRuleOrigin] = useState<Origin | null>(null)
  const [accountOrigin, setAccountOrigin] = useState<Origin | null>(null)
  const [accountRef, measureAccount] = useOrigin()
  const [ruleTileRef, measureRuleTile] = useOrigin()
  const [ruleCardRef, measureRuleCard] = useOrigin()
  const [setRuleRef, measureSetRule] = useOrigin()

  // Each sheet grows out of the button that opened it.
  async function openRule(measure: () => Promise<Origin | null>) {
    setRuleOrigin(await measure())
    setRuleOpen(true)
  }
  async function openAccount() {
    setAccountOrigin(await measureAccount())
    setAccountOpen(true)
  }

  useEffect(() => {
    void preparePaymentAlerts()
  }, [])

  const rule = useQuery({ queryKey: ['rule', key], queryFn: () => fetchRule(connection, owner) })
  const balances = useQuery({
    queryKey: ['balances', key],
    queryFn: () => readBalances(connection, owner),
    refetchInterval: 15_000,
  })
  const payments = useQuery({
    queryKey: ['payments', key],
    queryFn: async () => {
      const list = await listPayments(connection, owner)
      return {
        list,
        stashed: await stashedSignatures(
          connection,
          owner,
          list.map((p) => p.signature),
        ),
      }
    },
    refetchInterval: 15_000,
  })
  usePaymentAlerts(payments.data?.list, payments.data?.stashed, rule.data ?? null)

  // Keep the home screen widgets in step with what the app sees.
  useEffect(() => {
    if (Platform.OS !== 'android' || !balances.data || !payments.data || rule.isLoading) return
    const snap = makeSnapshot(
      key,
      balances.data.stashed,
      balances.data.wallet,
      payments.data.list,
      payments.data.stashed,
      rule.data ?? null,
    )
    void writeSnapshot(snap)
      .then(() =>
        Promise.all(
          WIDGET_NAMES.map((name) =>
            requestWidgetUpdate({ widgetName: name, renderWidget: (info) => renderStashWidget(name, snap, info) }),
          ),
        ),
      )
      .catch((e) => console.warn('Widget update failed', e))
  }, [key, balances.data, payments.data, rule.data, rule.isLoading])

  const say = (t: Toast) => setToast(t)
  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    say({ text: formatError(e), ok: false })
  }

  async function send(
    transaction: VersionedTransaction,
    minContextSlot: number,
    blockhash: string,
    lastValidBlockHeight: number,
  ) {
    const sig = await signAndSendTransactions(transaction, minContextSlot)
    const result = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, 'confirmed')
    if (result.value.err) throw new Error(`Solana refused it: ${JSON.stringify(result.value.err)}`)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
    return sig
  }

  const refreshAll = () => queryClient.invalidateQueries()

  async function saveRule(next: Rule) {
    const built = await buildRuleTransaction(connection, owner, next)
    const sig = await send(built.transaction, built.minContextSlot, built.blockhash, built.lastValidBlockHeight)
    setRuleOpen(false)
    say({ text: 'Rule saved', ok: true, sig })
    await refreshAll()
  }

  async function stash(p: Payment) {
    if (!rule.data) throw new Error('Set your rule first.')
    const built = await buildStashTransaction(connection, owner, p, rule.data)
    const sig = await send(built.transaction, built.minContextSlot, built.blockhash, built.lastValidBlockHeight)
    say({ text: `Stashed ${formatUsd(built.stashUsdc)}`, ok: true, sig })
    await refreshAll()
  }

  async function withdraw(amount: bigint) {
    const built = await buildWithdrawTransaction(connection, owner, amount)
    const sig = await send(built.transaction, built.minContextSlot, built.blockhash, built.lastValidBlockHeight)
    say({ text: `Moved ${formatUsd(amount)} back to your wallet`, ok: true, sig })
    await refreshAll()
  }

  function copyAddress() {
    Clipboard.setString(key)
    void Haptics.selectionAsync()
    say({ text: 'Address copied', ok: true })
  }

  const list = payments.data?.list ?? []
  const done = payments.data?.stashed ?? new Set<string>()
  const next = nextToStash(list, done, rule.data ?? null)
  const stashedUnits = balances.data?.stashed ?? 0n
  const shownStash = useCountUp(balances.data ? stashedUnits : null)
  const lowSol = balances.data !== undefined && balances.data.sol < 5_000_000

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        contentContainerStyle={s.homeScroll}
        // Only scrolls when the activity list is longer than the screen.
        overScrollMode="never"
        refreshControl={
          <RefreshControl
            refreshing={balances.isRefetching && !balances.isLoading}
            onRefresh={() => void refreshAll()}
            colors={[colors.orange]}
          />
        }
      >
        <View style={s.topBar}>
          <View ref={accountRef} collapsable={false}>
            <Pressable
              style={({ pressed }) => [s.accountPill, pressed && s.pressed]}
              onPress={() => void openAccount()}
            >
              <Image source={splat} style={s.avatar} />
              <View>
                <Text style={s.accountText}>{ellipsify(key, 4, '…')}</Text>
                <Text style={s.accountNet}>Solana devnet</Text>
              </View>
              <Text style={s.caret}>⌄</Text>
            </Pressable>
          </View>
        </View>

        <Animated.View entering={rise(0)} style={s.hero}>
          <Text style={s.heroLabel}>Stashed so far</Text>
          <Text style={s.heroValue} adjustsFontSizeToFit numberOfLines={1}>
            {shownStash}
          </Text>
          <Text style={s.heroSub}>
            {balances.data ? `${formatUsd(balances.data.wallet)} in your wallet` : 'Reading your wallet…'}
          </Text>
        </Animated.View>

        <Animated.View entering={rise(1)} style={s.actions}>
          <RoundAction glyph="↓" label="Receive" onPress={copyAddress} />
          <View ref={ruleTileRef} collapsable={false}>
            <RoundAction glyph="%" label="Rule" onPress={() => void openRule(measureRuleTile)} />
          </View>
          <RoundAction
            glyph="↑"
            label="Move back"
            disabled={stashedUnits === 0n}
            onPress={() => withdraw(stashedUnits).catch(fail)}
          />
        </Animated.View>

        {lowSol ? (
          <Pressable
            style={s.banner}
            onPress={() => Linking.openURL(`https://faucet.solana.com/?walletAddress=${key}`)}
          >
            <Text style={s.bannerText}>Your wallet needs a little devnet SOL for fees.</Text>
            <Text style={s.bannerLink}>Get SOL</Text>
          </Pressable>
        ) : null}

        <Animated.View entering={rise(2)}>
          <NextStep
            loading={rule.isLoading || payments.isLoading}
            rule={rule.data ?? null}
            next={next}
            onSetRule={() => void openRule(measureSetRule)}
            setRuleRef={setRuleRef}
            onStash={() => (next ? stash(next).catch(fail) : Promise.resolve())}
            onCopy={copyAddress}
          />
        </Animated.View>

        {rule.data ? (
          <Animated.View entering={rise(3)} ref={ruleCardRef} collapsable={false}>
            <Pressable
              style={({ pressed }) => [s.ruleCard, pressed && s.pressed]}
              onPress={() => void openRule(measureRuleCard)}
            >
              <View style={{ flex: 1 }}>
                <Text style={s.ruleEyebrow}>Your rule</Text>
                <Text style={s.ruleText}>{ruleSentence(rule.data)}</Text>
              </View>
              <View style={s.editPill}>
                <Text style={s.editText}>Edit</Text>
              </View>
            </Pressable>
          </Animated.View>
        ) : null}

        <Animated.Text entering={rise(4)} style={s.sectionTitle}>
          Activity
        </Animated.Text>
        {payments.isLoading ? (
          <ActivityIndicator color={colors.muted} style={{ marginTop: 16 }} />
        ) : list.length === 0 ? (
          <Text style={s.empty}>No payments yet.</Text>
        ) : (
          list.map((p, i) => (
            <Animated.View key={p.signature} entering={rise(4 + Math.min(i, 4))}>
              <ActivityRow payment={p} stashed={done.has(p.signature)} rule={rule.data ?? null} />
            </Animated.View>
          ))
        )}
      </ScrollView>

      <ToastView toast={toast} onDone={() => setToast(null)} />

      <RuleSheet
        open={ruleOpen}
        origin={ruleOrigin}
        saved={rule.data ?? null}
        onClose={() => setRuleOpen(false)}
        onSave={(r) => saveRule(r).catch(fail)}
      />

      <GenieSheet open={accountOpen} origin={accountOrigin} onClose={() => setAccountOpen(false)} title="Wallet">
        <Text style={s.address} selectable>
          {key}
        </Text>
        <SheetRow
          label="Copy address"
          onPress={() => {
            copyAddress()
            setAccountOpen(false)
          }}
        />
        {Platform.OS === 'android' ? (
          <SheetRow
            label="Add Stash to your home screen"
            onPress={() => {
              setAccountOpen(false)
              void requestPinWidget({ widgetName: 'Stash' }).catch(() =>
                say({ text: 'Long-press your home screen, tap Widgets, then pick Stash.', ok: true }),
              )
            }}
          />
        ) : null}
        <SheetRow
          label="View on explorer"
          onPress={() => Linking.openURL(`https://explorer.solana.com/address/${key}?cluster=devnet`)}
        />
        <SheetRow
          label="Disconnect"
          danger
          onPress={() => {
            setAccountOpen(false)
            void disconnect()
          }}
        />
      </GenieSheet>
    </View>
  )
}

/** Counts the shown amount up (or down) to the real one when it changes. */
function useCountUp(units: bigint | null): string {
  const [shown, setShown] = useState<bigint | null>(units)
  const from = useRef<bigint | null>(units)
  useEffect(() => {
    if (units === null) return
    const start = from.current ?? units
    from.current = units
    if (start === units) {
      setShown(units)
      return
    }
    const t0 = Date.now()
    let raf = 0
    const tick = () => {
      const p = Math.min(1, (Date.now() - t0) / 700)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(start + BigInt(Math.round(Number(units - start) * eased)))
      if (p < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [units])
  return shown === null ? '$—' : formatUsd(shown)
}

/** The one card that says what to do now. */
function NextStep({
  loading,
  rule,
  next,
  onSetRule,
  setRuleRef,
  onStash,
  onCopy,
}: {
  setRuleRef: RefObject<ViewRef | null>
  loading: boolean
  rule: Rule | null
  next: Payment | null
  onSetRule: () => void
  onStash: () => Promise<void>
  onCopy: () => void
}) {
  if (loading) return <View style={[s.payCard, { minHeight: 170 }]} />
  if (!rule) {
    return (
      <View style={s.payCard}>
        <Drift />
        <Text style={s.payEyebrow}>Start here</Text>
        <Text style={s.payTitle}>Choose your slice</Text>
        <View ref={setRuleRef} collapsable={false}>
          <Breathing title="Set your rule" onPress={async () => onSetRule()} />
        </View>
      </View>
    )
  }
  if (next) {
    const slice = ruleAmount(next.amountUsdc, rule.stashBps)
    return (
      <View style={s.payCard}>
        <Drift />
        <Text style={s.payEyebrow}>You got paid</Text>
        <Text style={s.payAmount}>{formatUsd(next.amountUsdc)}</Text>
        <Breathing title={`Stash ${formatUsd(slice)} into ${stockNames(rule)}`} onPress={onStash} />
      </View>
    )
  }
  return (
    <View style={s.calmCard}>
      <View style={{ flex: 1 }}>
        <Text style={s.ruleEyebrow2}>All caught up</Text>
        <Text style={s.ruleText}>Waiting for your next payment</Text>
      </View>
      <Pressable style={({ pressed }) => [s.editPill, pressed && s.pressed]} onPress={onCopy}>
        <Text style={s.editText}>Copy address</Text>
      </Pressable>
    </View>
  )
}

/** The splat outline drifting behind the payment card. */
function Drift() {
  const t = useSharedValue(0)
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 4500, easing: Easing.inOut(Easing.sin) }), -1, true)
  }, [t])
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${16 + t.value * 10}deg` }, { scale: 1 + t.value * 0.06 }],
  }))
  return <Animated.Image source={outlineOrange} style={[s.drift, style]} resizeMode="contain" />
}

/** The orange button with a soft glow that breathes. */
function Breathing({ title, onPress }: { title: string; onPress: () => Promise<void> }) {
  const t = useSharedValue(0)
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.sin) }), -1, true)
  }, [t])
  const halo = useAnimatedStyle(() => ({
    opacity: 0.25 + t.value * 0.35,
    transform: [{ scaleX: 1 + t.value * 0.03 }, { scaleY: 1 + t.value * 0.18 }],
  }))
  return (
    <View style={{ marginTop: 18 }}>
      <Animated.View style={[s.halo, halo]} />
      <Button title={title} onPress={onPress} />
    </View>
  )
}

function ActivityRow({ payment, stashed, rule }: { payment: Payment; stashed: boolean; rule: Rule | null }) {
  const slice = rule ? ruleAmount(payment.amountUsdc, rule.stashBps) : 0n
  const when = payment.blockTime
    ? new Date(payment.blockTime * 1000).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Just now'
  return (
    <Pressable
      style={({ pressed }) => [s.activity, pressed && { opacity: 0.6 }]}
      onPress={() => Linking.openURL(explorer(payment.signature))}
    >
      <View style={[s.activityIcon, stashed && { backgroundColor: colors.goodBg }]}>
        <Text style={[s.activityGlyph, stashed && { color: colors.good }]}>{stashed ? '✓' : '↓'}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>Payment</Text>
        <Text style={s.rowSub} numberOfLines={1}>
          {payment.from ? `From ${ellipsify(payment.from, 4, '…')} · ` : ''}
          {when}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={s.rowTitle}>+{formatUsd(payment.amountUsdc)}</Text>
        <Text style={[s.rowSub, stashed && { color: colors.good }]}>
          {stashed ? 'Stashed' : rule && slice > 0n ? `${formatUsd(slice)} to stash` : 'Not stashed'}
        </Text>
      </View>
    </Pressable>
  )
}

function RuleSheet({
  open,
  origin,
  saved,
  onClose,
  onSave,
}: {
  open: boolean
  origin: Origin | null
  saved: Rule | null
  onClose: () => void
  onSave: (r: Rule) => Promise<void>
}) {
  const [share, setShare] = useState(2000)
  const [picked, setPicked] = useState<string[]>([STOCKS[0].mint])

  useEffect(() => {
    if (!open) return
    setShare(saved?.stashBps ?? 2000)
    setPicked(saved ? saved.basket.map((b) => b.mint) : [STOCKS[0].mint])
  }, [open, saved])

  const next: Rule = { stashBps: share, basket: picked.map((mint) => ({ mint, weightBps: 10_000 / picked.length })) }
  const unchanged =
    saved !== null &&
    saved.stashBps === next.stashBps &&
    saved.basket.length === next.basket.length &&
    saved.basket.every((b, i) => b.mint === next.basket[i].mint && b.weightBps === next.basket[i].weightBps)

  function toggle(mint: string) {
    void Haptics.selectionAsync()
    setPicked((cur) => {
      if (cur.includes(mint)) return cur.length > 1 ? cur.filter((m) => m !== mint) : cur
      // Two stocks at most: that's what fits in one transaction with the receipt.
      return cur.length < 2 ? [...cur, mint] : [cur[1], mint]
    })
  }

  return (
    <GenieSheet open={open} origin={origin} onClose={onClose} title="Your rule">
      <Text style={s.sheetLabel}>How much of every payment</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {SHARES.map((bps) => (
          <Pill
            key={bps}
            label={`${bps / 100}%`}
            on={share === bps}
            grow
            onPress={() => {
              void Haptics.selectionAsync()
              setShare(bps)
            }}
          />
        ))}
      </View>

      <Text style={s.sheetLabel}>Into, up to two</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {STOCKS.map((st) => (
          <Pill key={st.mint} label={st.tracks} on={picked.includes(st.mint)} onPress={() => toggle(st.mint)} />
        ))}
      </View>

      <View style={s.previewCard}>
        <Text style={s.ruleEyebrow}>On a $100 payment</Text>
        <Text style={s.previewText}>
          ${share / 100} into {stockNames(next)}
        </Text>
      </View>

      {unchanged ? (
        <View style={[s.button, { backgroundColor: colors.surface }]}>
          <Text style={[s.buttonText, { color: colors.muted }]}>Saved on chain</Text>
        </View>
      ) : (
        <Button title={saved ? 'Update rule' : 'Save rule'} onPress={() => onSave(next)} />
      )}
      <Text style={s.fine}>On devnet the slice goes to a USDC account only your wallet controls.</Text>
    </GenieSheet>
  )
}

function Pill({ label, on, onPress, grow }: { label: string; on: boolean; onPress: () => void; grow?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.pill, grow && { flex: 1 }, on && s.pillOn, pressed && s.pressed]}
    >
      <Text style={[s.pillText, on && { color: colors.onNavy }]}>{label}</Text>
    </Pressable>
  )
}

function SheetRow({ label, onPress, danger }: { label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable style={({ pressed }) => [s.sheetRow, pressed && { backgroundColor: colors.surface }]} onPress={onPress}>
      <Text style={[s.sheetRowText, danger && { color: colors.bad }]}>{label}</Text>
    </Pressable>
  )
}

function RoundAction({
  glyph,
  label,
  onPress,
  disabled,
}: {
  glyph: string
  label: string
  onPress: () => void
  disabled?: boolean
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync()
        onPress()
      }}
      style={({ pressed }) => [s.roundAction, pressed && s.pressed, disabled && { opacity: 0.35 }]}
    >
      <View style={s.roundIcon}>
        <Text style={s.roundGlyph}>{glyph}</Text>
      </View>
      <Text style={s.roundLabel}>{label}</Text>
    </Pressable>
  )
}

function Button({ title, onPress }: { title: string; onPress: () => Promise<void> }) {
  const [busy, setBusy] = useState(false)
  return (
    <Pressable
      disabled={busy}
      onPress={async () => {
        setBusy(true)
        try {
          await onPress()
        } finally {
          setBusy(false)
        }
      }}
      style={({ pressed }) => [
        s.button,
        pressed && { transform: [{ scale: 0.97 }], backgroundColor: colors.orangePress },
      ]}
    >
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={s.buttonText}>{title}</Text>}
    </Pressable>
  )
}

function ToastView({ toast, onDone }: { toast: Toast | null; onDone: () => void }) {
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(onDone, 5000)
    return () => clearTimeout(t)
  }, [toast, onDone])
  if (!toast) return null
  return (
    <Animated.View entering={FadeInDown.springify().damping(14)} exiting={FadeOutDown.duration(180)} style={s.toast}>
      <View style={[s.toastDot, { backgroundColor: toast.ok ? '#2ec08b' : colors.bad }]} />
      <Text style={s.toastText}>{toast.text}</Text>
      {toast.sig ? (
        <Pressable onPress={() => Linking.openURL(explorer(toast.sig!))} hitSlop={10}>
          <Text style={s.toastLink}>View</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  )
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  pressed: { transform: [{ scale: 0.96 }] },

  // Welcome
  welcome: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 20,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandName: { fontFamily: font.regular, fontSize: 17, color: colors.text, letterSpacing: -0.4 },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  welcomeTitle: {
    fontFamily: font.light,
    fontSize: 44,
    lineHeight: 50,
    letterSpacing: -1.8,
    color: colors.text,
    textAlign: 'center',
  },
  welcomeBody: {
    fontFamily: font.regular,
    fontSize: 16,
    lineHeight: 24,
    color: colors.muted,
    textAlign: 'center',
    maxWidth: 290,
  },
  fine: { fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: colors.muted, textAlign: 'center' },

  // Home
  homeScroll: { paddingHorizontal: 20, paddingBottom: 32 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingTop: 8 },
  accountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 100,
    paddingLeft: 5,
    paddingRight: 16,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: colors.line,
  },
  avatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.peach },
  accountText: { fontFamily: font.regular, fontSize: 15, lineHeight: 18, color: colors.text, letterSpacing: -0.3 },
  accountNet: { fontFamily: font.regular, fontSize: 12, lineHeight: 15, color: colors.muted },
  caret: { fontFamily: font.regular, fontSize: 14, color: colors.muted, marginTop: -6 },

  hero: { paddingTop: 36, paddingBottom: 26, alignItems: 'center' },
  heroLabel: { fontFamily: font.regular, fontSize: 15, color: colors.muted, letterSpacing: -0.3 },
  heroValue: { fontFamily: font.light, fontSize: 68, letterSpacing: -2.8, color: colors.text, marginTop: 4 },
  heroSub: { fontFamily: font.regular, fontSize: 15, color: colors.muted, marginTop: 8, letterSpacing: -0.3 },

  actions: { flexDirection: 'row', justifyContent: 'center', gap: 28, marginBottom: 26 },
  roundAction: { alignItems: 'center', gap: 8, minWidth: 64 },
  roundIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roundGlyph: { fontFamily: font.regular, fontSize: 22, color: colors.text },
  roundLabel: { fontFamily: font.regular, fontSize: 13, color: colors.text, letterSpacing: -0.2 },

  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.peach,
    borderRadius: 20,
    padding: 14,
    marginBottom: 12,
  },
  bannerText: { flex: 1, fontFamily: font.regular, fontSize: 13, color: colors.text },
  bannerLink: { fontFamily: font.medium, fontSize: 13, color: colors.orange },

  payCard: { backgroundColor: colors.navy, borderRadius: 32, padding: 24, marginBottom: 12, overflow: 'hidden' },
  // Tucked into the top-right corner, clear of the title on narrow phones too.
  drift: { position: 'absolute', width: 150, height: 143, right: -58, top: -86, opacity: 0.4 },
  payEyebrow: { fontFamily: font.regular, fontSize: 15, color: colors.onNavyMuted, letterSpacing: -0.3 },
  payTitle: { fontFamily: font.light, fontSize: 32, letterSpacing: -1.2, color: colors.onNavy, marginTop: 4 },
  payAmount: { fontFamily: font.light, fontSize: 48, letterSpacing: -1.9, color: colors.onNavy, marginTop: 2 },
  halo: {
    position: 'absolute',
    left: 6,
    right: 6,
    top: 2,
    bottom: 2,
    borderRadius: 100,
    backgroundColor: colors.orange,
  },

  calmCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: 24,
    padding: 16,
    paddingLeft: 20,
    marginBottom: 12,
  },
  ruleCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.peach,
    borderRadius: 24,
    padding: 16,
    paddingLeft: 20,
  },
  ruleEyebrow: { fontFamily: font.regular, fontSize: 13, color: colors.peachText },
  ruleEyebrow2: { fontFamily: font.regular, fontSize: 13, color: colors.muted },
  ruleText: { fontFamily: font.regular, fontSize: 16, color: colors.text, marginTop: 3, letterSpacing: -0.3 },
  editPill: { backgroundColor: colors.card, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 8 },
  editText: { fontFamily: font.regular, fontSize: 14, color: colors.text },

  sectionTitle: { fontFamily: font.regular, fontSize: 15, color: colors.muted, marginTop: 26, marginBottom: 4 },
  empty: { fontFamily: font.regular, fontSize: 14, color: colors.muted, paddingVertical: 16 },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
  activityIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityGlyph: { fontFamily: font.regular, fontSize: 18, color: colors.text },
  rowTitle: { fontFamily: font.regular, fontSize: 16, color: colors.text, letterSpacing: -0.3 },
  rowSub: { fontFamily: font.regular, fontSize: 13, color: colors.muted, marginTop: 2 },

  // Sheets
  sheetLabel: { fontFamily: font.regular, fontSize: 14, color: colors.muted, marginTop: 4 },
  pill: {
    backgroundColor: colors.surface,
    borderRadius: 100,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignItems: 'center',
  },
  pillOn: { backgroundColor: colors.navy },
  pillText: { fontFamily: font.regular, fontSize: 16, color: colors.text, letterSpacing: -0.3 },
  previewCard: {
    backgroundColor: colors.peach,
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 18,
    marginTop: 6,
  },
  previewText: { fontFamily: font.light, fontSize: 30, letterSpacing: -1, color: colors.text, marginTop: 4 },
  address: { fontFamily: font.regular, fontSize: 13, color: colors.muted, lineHeight: 19 },
  sheetRow: { paddingVertical: 16, paddingHorizontal: 4, borderRadius: 12 },
  sheetRowText: { fontFamily: font.regular, fontSize: 17, color: colors.text, letterSpacing: -0.3 },

  // Buttons
  button: {
    backgroundColor: colors.orange,
    borderRadius: 100,
    minHeight: 54,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { fontFamily: font.regular, fontSize: 16, color: '#fff', letterSpacing: -0.3 },

  // Toast
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.navy,
    borderRadius: 100,
    paddingHorizontal: 18,
    paddingVertical: 14,
    elevation: 8,
  },
  toastDot: { width: 8, height: 8, borderRadius: 4 },
  toastText: { flex: 1, fontFamily: font.regular, fontSize: 14, color: colors.onNavy },
  toastLink: { fontFamily: font.medium, fontSize: 14, color: colors.orange },
})
