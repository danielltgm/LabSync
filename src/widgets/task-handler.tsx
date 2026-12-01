import type { WidgetTaskHandlerProps } from 'react-native-android-widget';

import { loadWidgetData } from './data';
import { WIDGETS, type WidgetName } from './labsync-widgets';
import { loadWidgetPrefs, loadWidgetSessionOffset, setWidgetSessionOffset } from './prefs';

/**
 * Runs headless when Android asks a widget to draw: placed, resized, every 30 minutes, or tapped
 * with a custom action (PREV_SESSION / NEXT_SESSION). Taps that open the app go straight to their
 * deep link (OPEN_URI) without waking this handler.
 */
export async function widgetTaskHandler(props: WidgetTaskHandlerProps) {
  const name = props.widgetInfo.widgetName as WidgetName;
  const render = WIDGETS[name];
  if (!render) return;

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
    case 'WIDGET_CLICK': {
      const [data, prefs] = await Promise.all([loadWidgetData(), loadWidgetPrefs()]);
      const now = Date.now();
      let offset = 0;

      if (name === 'LabSyncNext') {
        const upcomingCount = data?.sessions.filter((s) => s.endsAt > now).length ?? 0;
        offset = await loadWidgetSessionOffset(props.widgetInfo.widgetId);
        if (props.widgetAction === 'WIDGET_CLICK' && upcomingCount > 1) {
          if (props.clickAction === 'NEXT_SESSION') {
            offset = (offset + 1) % upcomingCount;
            await setWidgetSessionOffset(props.widgetInfo.widgetId, offset);
          } else if (props.clickAction === 'PREV_SESSION') {
            offset = (offset - 1 + upcomingCount) % upcomingCount;
            await setWidgetSessionOffset(props.widgetInfo.widgetId, offset);
          }
        } else if (upcomingCount > 0 && offset >= upcomingCount) {
          offset = 0;
        }
      }

      props.renderWidget(
        render(data, now, {
          prefs,
          width: props.widgetInfo.width,
          height: props.widgetInfo.height,
          sessionOffset: offset,
        }),
      );
      break;
    }
    default:
      break;
  }
}
