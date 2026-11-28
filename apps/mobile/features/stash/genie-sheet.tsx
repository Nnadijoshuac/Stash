/**
 * A bottom sheet that comes out of the button that opened it, like a window
 * leaving the Mac dock: it starts as the button's own shape, stretches down
 * and widens into the sheet, and folds back into the button when it closes.
 * Tap outside, or swipe it up or down, to send it back.
 */
import { useCallback, useEffect, useRef, useState, type ComponentRef, type ReactNode, type RefObject } from 'react'
import { Dimensions, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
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

// The rounded top runs past the bottom of the screen so only the top corners show.
const TUCK = 40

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
  const { width: W, height: H } = Dimensions.get('window')
  const [mounted, setMounted] = useState(open)
  const p = useSharedValue(0)
  const drag = useSharedValue(0)
  const sheetH = useSharedValue(H * 0.6)
  const closing = useRef(false)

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

  useEffect(() => {
    if (open) {
      closing.current = false
      drag.value = 0
      setMounted(true)
      p.value = withSpring(1, { damping: 20, stiffness: 160, mass: 0.9 })
    } else if (mounted && !closing.current) {
      fold()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const finish = useCallback(() => {
    setMounted(false)
    closing.current = false
  }, [])

  function fold() {
    closing.current = true
    drag.value = withTiming(0, { duration: 260 })
    p.value = withTiming(0, { duration: 300, easing: Easing.in(Easing.cubic) }, (done) => {
      if (done) runOnJS(finish)()
    })
  }

  function requestClose() {
    if (closing.current) return
    fold()
    onClose()
  }

  const requestCloseRef = useRef(requestClose)
  requestCloseRef.current = requestClose
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        drag.value = g.dy
      },
      onPanResponderRelease: (_, g) => {
        if (Math.abs(g.dy) > 90 || Math.abs(g.vy) > 0.9) requestCloseRef.current()
        else drag.value = withSpring(0, { damping: 18 })
      },
    }),
  ).current

  const sheetStyle = useAnimatedStyle(() => {
    const h = sheetH.value
    const cy = H + TUCK - h / 2
    // Height comes out first, width catches up: the dock "pour".
    const sx = interpolate(p.value, [0, 0.55, 1], [ow.value / W, 0.5, 1], 'clamp')
    const sy = interpolate(p.value, [0, 0.4, 1], [oh.value / h, 0.75, 1], 'clamp')
    const t = 1 - p.value
    return {
      opacity: interpolate(p.value, [0, 0.12], [0, 1], 'clamp'),
      borderRadius: interpolate(p.value, [0, 1], [h / 2, 32]),
      transform: [
        { translateX: (ox.value - W / 2) * t },
        { translateY: (oy.value - cy) * Math.pow(t, 1.3) + drag.value },
        { scaleX: sx },
        { scaleY: sy },
      ],
    }
  })
  const contentStyle = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0.55, 1], [0, 1], 'clamp') }))
  const scrimStyle = useAnimatedStyle(() => ({ opacity: p.value * 0.45 }))

  if (!mounted) return null
  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={requestClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, scrimStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={requestClose} />
      </Animated.View>
      <Animated.View
        {...pan.panHandlers}
        onLayout={(e) => {
          sheetH.value = e.nativeEvent.layout.height
        }}
        style={[s.sheet, { paddingBottom: insets.bottom + 20 + TUCK }, sheetStyle]}
      >
        <Animated.View style={[{ gap: 14 }, contentStyle]}>
          <View style={s.grabber} />
          <Text style={s.title}>{title}</Text>
          {children}
        </Animated.View>
      </Animated.View>
    </Modal>
  )
}

const s = StyleSheet.create({
  scrim: { backgroundColor: '#11141c' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: -TUCK,
    backgroundColor: colors.bg,
    borderRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 10,
    overflow: 'hidden',
  },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: '#dfe1e7', marginBottom: 4 },
  title: { fontFamily: font.regular, fontSize: 26, letterSpacing: -0.8, color: colors.text },
})
