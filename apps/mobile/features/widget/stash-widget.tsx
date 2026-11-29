'use no memo'
// The widget library calls these components as plain functions, outside React,
// so the React Compiler must leave this file alone (it would add hooks).
/**
 * Home screen widgets. The wide one is the call to action when a payment is
 * waiting (orange, the whole widget is the button) and a quiet total when
 * you're caught up (navy). The small one frames the total inside the splat.
 * Tapping either opens the app, where the stash itself is signed.
 */
import { FlexWidget, ImageWidget, OverlapWidget, TextWidget } from 'react-native-android-widget'
import { colors } from '@/constants/theme'
import type { WidgetSnapshot } from './widget-data'

const outlineWhite = require('@/assets/brand/splat-outline-white.png')
const outlineOrange = require('@/assets/brand/splat-outline-orange.png')
const splat = require('@/assets/images/splat.png')
// The outline art is 1849 x 1760.
const ratio = 1760 / 1849

type Size = { width: number; height: number }

// Sizes follow the space the launcher gives the widget, so it reads the same at
// 4 x 2, 5 x 2 or stretched taller.
const fit = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)))

export function StashWidget({ data, width, height }: { data: WidgetSnapshot } & Size) {
  const waiting = !!data.owner && !!data.pending
  const bg = waiting ? colors.orange : colors.navy
  const art = waiting ? outlineWhite : outlineOrange
  const sub = waiting ? 'rgba(255, 255, 255, 0.85)' : colors.onNavyMuted
  const pad = fit(Math.min(width, height) * 0.15, 14, 24)
  // A row: text takes whatever room is left, the splat sits on the right at a
  // size set by the height. Launchers report sizes loosely, so nothing here is
  // placed by absolute offsets.
  const artW = fit(Math.min(height * 0.62, width * 0.3), 64, 220)
  const big = fit(Math.min(height * 0.3, width * 0.13), 26, 56)
  const small = fit(big * 0.36, 11, 15)

  const headline = !data.owner ? 'Invest a slice' : waiting ? `Stash ${data.pending!.slice}` : data.stashed
  const line = !data.owner
    ? 'Open Stash to connect a wallet'
    : waiting
      ? 'Tap to confirm'
      : data.rule
        ? data.rule
        : 'stashed so far'

  return (
    <FlexWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: bg,
        borderRadius: 28,
        padding: pad,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <FlexWidget
        style={{ flex: 1, height: 'match_parent', flexDirection: 'column', justifyContent: 'space-between' }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <ImageWidget
            image={waiting ? outlineWhite : splat}
            imageWidth={small + 3}
            imageHeight={small + 3}
            style={{ marginRight: 6 }}
          />
          <TextWidget
            text={waiting ? `You got paid ${data.pending!.amount}` : 'Stash'}
            style={{ fontFamily: 'Inter_400Regular', fontSize: small + 1, color: colors.onNavy }}
          />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget
            text={headline}
            style={{ fontFamily: 'Inter_300Light', fontSize: big, color: colors.onNavy, letterSpacing: -0.04 }}
            maxLines={1}
          />
          <TextWidget
            text={line}
            style={{ fontFamily: 'Inter_400Regular', fontSize: small, color: sub, marginTop: 4 }}
            maxLines={height > 150 ? 3 : 2}
            truncate="END"
          />
        </FlexWidget>
      </FlexWidget>
      <ImageWidget
        image={art}
        imageWidth={artW}
        imageHeight={Math.round(artW * ratio)}
        style={{ marginLeft: 12 }}
      />
    </FlexWidget>
  )
}

export function StashSmallWidget({ data, width, height }: { data: WidgetSnapshot } & Size) {
  const side = Math.round(Math.min(width, height) * 0.86)
  const total = fit(side * 0.2, 18, 40)
  return (
    <OverlapWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: colors.navy,
        borderRadius: 28,
        overflow: 'hidden',
      }}
    >
      <FlexWidget
        style={{ height: 'match_parent', width: 'match_parent', justifyContent: 'center', alignItems: 'center' }}
      >
        <ImageWidget
          image={data.pending ? outlineOrange : outlineWhite}
          imageWidth={side}
          imageHeight={Math.round(side * ratio)}
        />
      </FlexWidget>
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          justifyContent: 'center',
          alignItems: 'center',
          flexDirection: 'column',
        }}
      >
        <TextWidget
          text={data.owner ? data.stashed : 'Stash'}
          style={{ fontFamily: 'Inter_300Light', fontSize: total, color: colors.onNavy }}
          maxLines={1}
        />
        <TextWidget
          text={!data.owner ? 'tap to start' : data.pending ? `stash ${data.pending.slice}` : 'stashed'}
          style={{
            fontFamily: 'Inter_500Medium',
            fontSize: fit(total * 0.46, 10, 16),
            color: data.pending ? colors.orange : colors.onNavyMuted,
          }}
        />
      </FlexWidget>
    </OverlapWidget>
  )
}

/** Picks the widget for whichever kind Android is asking about. */
export function renderStashWidget(name: string, data: WidgetSnapshot, size: Size) {
  return name === 'StashSmall' ? <StashSmallWidget data={data} {...size} /> : <StashWidget data={data} {...size} />
}
