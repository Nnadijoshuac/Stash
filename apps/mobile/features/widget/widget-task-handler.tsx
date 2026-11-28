import type { WidgetTaskHandlerProps } from 'react-native-android-widget'
import { renderStashWidget } from './stash-widget'
import { fetchSnapshot, readSnapshot, writeSnapshot } from './widget-data'

/**
 * Android calls this when a widget is added, resized or due an update. It
 * draws the saved copy straight away, then reads the chain and draws again.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  if (props.widgetAction === 'WIDGET_DELETED' || props.widgetAction === 'WIDGET_CLICK') return
  const { widgetName, width, height } = props.widgetInfo
  const saved = await readSnapshot()
  props.renderWidget(renderStashWidget(widgetName, saved, { width, height }))
  if (!saved.owner) return
  try {
    const fresh = await fetchSnapshot(saved.owner)
    await writeSnapshot(fresh)
    props.renderWidget(renderStashWidget(widgetName, fresh, { width, height }))
  } catch (e) {
    // Offline or the RPC is busy: the saved copy stays up.
    console.warn('Widget refresh failed', e)
  }
}
