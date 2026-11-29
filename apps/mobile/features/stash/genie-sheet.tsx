/**
 * A bottom sheet that pours out of the button that opened it, the way a window
 * leaves the Mac dock. The shape is a funnel: narrow where it touches the
 * button, full width at the far end, with curved sides between. Over the
 * opening the narrow neck slides back up into the button until the whole shape
 * is the sheet. Closing runs the same path backwards.
 *
 * The outline is one SVG path rebuilt every frame on the UI thread (a worklet),
 * so the JS thread does no work while it moves. The swipe is also handled on
 * the UI thread, which is why a hard flick reads as well as a slow drag.
 *
 * No Modal: a Modal is a second Android window, and opening one made the screen
 * flash dark for a frame after the animation. The sheet is drawn over the
 * screen it belongs to instead.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { BackHandler, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native'
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { colors, font } from '@/constants/theme'

export type Origin = { x: number; y: number; w: number; h: number }

export type ViewRef = ComponentRef<typeof View>

/** Measures a view on screen so a sheet can grow out of it. */
export function useOrigin(): [RefObject<ViewRef | null>, () => Promise<Origin | null>] {
  const ref = useRef<ViewRef>(null)
  const measure = useCallback(
    () =>
      new Promise<Origin | null>((resolve) => {
        if (!ref.current) return resolve(null)
        ref.current.measureInWindow((x, y, w, h) => resolve({ x, y, w, h }))
      }),
    [],
  )
  return [ref, measure]
}

const AnimatedPath = Animated.createAnimatedComponent(Path)

// The rounded top runs past the bottom of the screen so only the top corners show.
const TUCK = 40
const RADIUS = 32
// Points per side of the outline. 32 is smooth at phone sizes and cheap to build.
const STEPS = 32
// How long the curved part of the funnel is, as a share of the shape's height.
const BEND = 0.9
// Width of the funnel where it meets the button.
const NECK = 64

const OPEN = { duration: 620, easing: Easing.bezier(0.55, 0, 0.25, 1) }
const CLOSE = { duration: 480, easing: Easing.bezier(0.5, 0, 0.3, 1) }

function clamp01(v: number) {
  'worklet'
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smooth(v: number) {
  'worklet'
  const t = clamp01(v)
  return t * t * (3 - 2 * t)
}

function easeInOut(v: number) {
  'worklet'
  const t = clamp01(v)
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * The outline at progress p (0 = the button, 1 = the open sheet).
 *
 * Along the shape, u runs from 0 at the button's end to 1 at the far end. Each
 * row's width blends from the button's width to the screen's width with a
 * smoothstep centred on c, and c travels from past the far end (all narrow)
 * to before the near end (all wide). The far end stretches out first and the
 * near end lets go of the button last, which is what gives the genie its pour.
 */
function genie(p: number, ox: number, oy: number, ow: number, oh: number, W: number, top1: number, bottom1: number) {
  'worklet'
  const q = clamp01(p)
  const top0 = oy - oh / 2
  const bottom0 = oy + oh / 2
  // Which end of the sheet is far from the button.
  const down = oy < (top1 + bottom1) / 2
  const reach = down ? smooth(q / 0.7) : smooth((q - 0.3) / 0.7)
  const settle = down ? smooth((q - 0.3) / 0.7) : smooth(q / 0.7)
  const top = top0 + (top1 - top0) * (down ? settle : reach)
  const bottom = bottom0 + (bottom1 - bottom0) * (down ? reach : settle)
  const c = 1 + BEND / 2 - (1 + BEND) * easeInOut(q)
  const span = bottom - top
  // The neck pinches in as it leaves the button, so a wide button still pours
  // through a narrow point, like a dock icon.
  const neck = ow + (Math.min(ow, NECK) - ow) * smooth(q / 0.18) * (1 - smooth((q - 0.7) / 0.3))

  // Rows from top to bottom: x of the left and right edge.
  const left: number[] = []
  const right: number[] = []
  const ys: number[] = []
  for (let i = 0; i <= STEPS; i++) {
    const y = top + (span * i) / STEPS
    const fromButton = down ? i / STEPS : 1 - i / STEPS
    const s = smooth((fromButton - c) / BEND + 0.5)
    const half = (neck + (W - neck) * s) / 2
    const cx = ox + (W / 2 - ox) * s
    left.push(cx - half)
    right.push(cx + half)
    ys.push(y)
  }

  const r = Math.min(oh / 2 + (RADIUS - oh / 2) * q, span / 2, (right[0] - left[0]) / 2)
  const rb = Math.min(r, (right[STEPS] - left[STEPS]) / 2)
  // Each rounded corner lands on the first row of the edge outside it, so the
  // curve meets the side wherever the side happens to be heading.
  let k = 1
  while (k < STEPS && ys[k] <= top + r) k++
  let m = STEPS - 1
  while (m > 0 && ys[m] >= bottom - rb) m--
  if (k > m) k = m = STEPS / 2
  const f = (n: number) => n.toFixed(1)
  let d = `M${f(left[k])} ${f(ys[k])} Q${f(left[0])} ${f(top)} ${f(left[0] + r)} ${f(top)}`
  d += ` L${f(right[0] - r)} ${f(top)} Q${f(right[0])} ${f(top)} ${f(right[k])} ${f(ys[k])}`
  for (let i = k + 1; i <= m; i++) d += ` L${f(right[i])} ${f(ys[i])}`
  d += ` Q${f(right[STEPS])} ${f(bottom)} ${f(right[STEPS] - rb)} ${f(bottom)}`
  d += ` L${f(left[STEPS] + rb)} ${f(bottom)} Q${f(left[STEPS])} ${f(bottom)} ${f(left[m])} ${f(ys[m])}`
  for (let i = m - 1; i > k; i--) d += ` L${f(left[i])} ${f(ys[i])}`
  return d + ' Z'
}

export function GenieSheet({
  open,
  origin,
  onClose,
  title,
  children,
}: {
  open: boolean
  origin: Origin | null
  onClose: () => void
  title: string
  children: ReactNode
}) {
  const insets = useSafeAreaInsets()
  const win = Dimensions.get('window')
  // The overlay's own size, measured, so the outline and the content line up exactly.
  const [box, setBox] = useState({ W: win.width, H: win.height })
  const { W, H } = box
  const areaH = useSharedValue(win.height)
  const [mounted, setMounted] = useState(open)
  const p = useSharedValue(0)
  const drag = useSharedValue(0)
  const sheetH = useSharedValue(0)
  const closing = useRef(false)
  const started = useRef(false)

  // Where the sheet folds back to: the button, or a small pill at the top centre.
  const o = origin ?? { x: W / 2 - 60, y: 60, w: 120, h: 44 }
  const ox = useSharedValue(o.x + o.w / 2)
  const oy = useSharedValue(o.y + o.h / 2)
  const ow = useSharedValue(o.w)
  const oh = useSharedValue(o.h)

  useEffect(() => {
    ox.value = o.x + o.w / 2
    oy.value = o.y + o.h / 2
    ow.value = o.w
    oh.value = o.h
  }, [o.x, o.y, o.w, o.h, ox, oy, ow, oh])

  const finish = useCallback(() => {
    setMounted(false)
    closing.current = false
    started.current = false
  }, [])

  const fold = useCallback(() => {
    closing.current = true
    drag.value = withTiming(0, CLOSE)
    p.value = withTiming(0, CLOSE, (done) => {
      if (done) runOnJS(finish)()
    })
  }, [drag, p, finish])

  useEffect(() => {
    if (open) {
      closing.current = false
      started.current = false
      drag.value = 0
      setMounted(true)
      // Reopened while still folding: the content is laid out, so go straight away.
      if (mounted && sheetH.value > 0) {
        started.current = true
        p.value = withTiming(1, OPEN)
      } else p.value = 0
    } else if (mounted && !closing.current) {
      fold()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const requestClose = useCallback(() => {
    if (closing.current) return
    fold()
    onClose()
  }, [fold, onClose])

  // The sheet left by the bottom edge after a flick: nothing left to fold.
  const droppedOut = useCallback(() => {
    closing.current = true
    onClose()
  }, [onClose])

  useEffect(() => {
    if (!mounted) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      requestClose()
      return true
    })
    return () => sub.remove()
  }, [mounted, requestClose])

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    failOffsetX: [-24, 24],
    onUpdate: (e) => {
      'worklet'
      const dy = e.translationY
      // Down follows the finger. Up resists, because the sheet has nowhere to go.
      drag.value = dy > 0 ? dy : -Math.sqrt(-dy) * 6
    },
    onDeactivate: (e) => {
      'worklet'
      const h = sheetH.value
      const v = e.velocityY
      // Where the sheet would come to rest if the flick carried on for 200 ms.
      const projected = e.translationY + v * 0.2
      if (projected > h * 0.35 || v > 1100) {
        const left = Math.max(h + TUCK - drag.value, 1)
        const duration = Math.min(320, Math.max(140, (left / Math.max(v, 900)) * 1000))
        runOnJS(droppedOut)()
        drag.value = withTiming(h + TUCK, { duration, easing: Easing.out(Easing.quad) }, (done) => {
          if (done) {
            p.value = 0
            runOnJS(finish)()
          }
        })
      } else if (projected < -90 || v < -1100) {
        runOnJS(requestClose)()
      } else {
        drag.value = withSpring(0, { velocity: v, damping: 24, stiffness: 280 })
      }
    },
  })

  const pathProps = useAnimatedProps(() => {
    const h = sheetH.value
    return {
      d:
        h > 0
          ? genie(p.value, ox.value, oy.value, ow.value, oh.value, W, areaH.value + TUCK - h, areaH.value + TUCK)
          : '',
    }
  })
  const moveStyle = useAnimatedStyle(() => ({ transform: [{ translateY: drag.value }] }))
  const contentStyle = useAnimatedStyle(() => ({ opacity: smooth((p.value - 0.72) / 0.28) }))
  const scrimStyle = useAnimatedStyle(() => {
    const h = sheetH.value || 1
    return { opacity: p.value * 0.42 * (1 - clamp01(drag.value / h)) }
  })

  if (!mounted) return null
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout
        areaH.value = height
        if (width !== W || height !== H) setBox({ W: width, H: height })
      }}
    >
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, moveStyle]} pointerEvents="box-none">
        <Svg width={W} height={H + TUCK} style={s.outline} pointerEvents="none">
          <AnimatedPath animatedProps={pathProps} fill={colors.bg} />
        </Svg>
        <GestureDetector gesture={pan}>
          <Animated.View
            onLayout={(e) => {
              sheetH.value = e.nativeEvent.layout.height
              // Start only once the sheet's height is known, so the first frame is right.
              if (!started.current && !closing.current) {
                started.current = true
                p.value = withTiming(1, OPEN)
              }
            }}
            style={[s.sheet, { paddingBottom: insets.bottom + 20 + TUCK }, contentStyle]}
          >
            <View style={s.grabber} />
            <Text style={s.title}>{title}</Text>
            {children}
          </Animated.View>
        </GestureDetector>
      </Animated.View>
    </View>
  )
}

const s = StyleSheet.create({
  scrim: { backgroundColor: '#11141c' },
  outline: { position: 'absolute', left: 0, top: 0 },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -TUCK,
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#dfe1e7', marginBottom: 4 },
  title: { fontFamily: font.regular, fontSize: 26, letterSpacing: -0.8, color: colors.text },
})
