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

export function StashWidget({ data, width, height }: { data: WidgetSnapshot } & Size) {
  const waiting = !!data.owner && !!data.pending
  const bg = waiting ? colors.orange : colors.navy
  const art = waiting ? outlineWhite : outlineOrange
  const artW = Math.round(Math.max(width, height) * 0.95)
  const sub = waiting ? 'rgba(255, 255, 255, 0.85)' : colors.onNavyMuted

  const headline = !data.owner ? 'Invest a slice' : waiting ? `Stash ${data.pending!.slice}` : data.stashed
  const line = !data.owner
    ? 'Open Stash to connect a wallet'
    : waiting
      ? 'Tap to confirm'
      : data.rule
        ? `stashed. ${data.rule}`
        : 'stashed. Open Stash to set your rule'

  return (
    <OverlapWidget
      clickAction="OPEN_APP"
      style={{
        height: 'match_parent',
        width: 'match_parent',
        backgroundColor: bg,
        borderRadius: 28,
        overflow: 'hidden',
      }}
    >
      <ImageWidget
        image={art}
        imageWidth={artW}
        imageHeight={Math.round(artW * ratio)}
        style={{
          marginLeft: Math.round(width * 0.5),
          marginTop: Math.round(waiting ? -artW * 0.35 : height * 0.35),
          rotation: waiting ? -14 : 18,
        }}
      />
      <FlexWidget
        style={{
          height: 'match_parent',
          width: 'match_parent',
          padding: 18,
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'center' }}>
          <ImageWidget
            image={waiting ? outlineWhite : splat}
            imageWidth={16}
            imageHeight={16}
            style={{ marginRight: 6 }}
          />
          <TextWidget
            text={waiting ? `You got paid ${data.pending!.amount}` : 'Stash'}
            style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.onNavy }}
          />
        </FlexWidget>
        <FlexWidget style={{ flexDirection: 'column' }}>
          <TextWidget
            text={headline}
            style={{ fontFamily: 'Inter_300Light', fontSize: 36, color: colors.onNavy, letterSpacing: -0.04 }}
            maxLines={1}
          />
          <TextWidget
            text={line}
            style={{ fontFamily: 'Inter_400Regular', fontSize: 12, color: sub, marginTop: 4 }}
            maxLines={1}
            truncate="END"
          />
        </FlexWidget>
      </FlexWidget>
    </OverlapWidget>
  )
}

export function StashSmallWidget({ data, width, height }: { data: WidgetSnapshot } & Size) {
  const side = Math.round(Math.min(width, height) * 0.86)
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
          style={{ fontFamily: 'Inter_300Light', fontSize: 24, color: colors.onNavy }}
        />
        <TextWidget
          text={!data.owner ? 'tap to start' : data.pending ? `stash ${data.pending.slice}` : 'stashed'}
          style={{
            fontFamily: 'Inter_500Medium',
            fontSize: 11,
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
