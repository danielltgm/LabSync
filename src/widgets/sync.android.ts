import { requestPinWidget, requestWidgetUpdate } from 'react-native-android-widget';

import { loadWidgetData } from './data';
import { WIDGETS, type WidgetName } from './labsync-widgets';
import { loadWidgetPrefs, loadWidgetSessionOffset } from './prefs';

export const WIDGET_PLATFORM_SUPPORTED = true;

/** Redraws every LabSync widget on the home screen from the saved snapshot + user prefs. */
export async function refreshWidgets() {
  const [data, prefs] = await Promise.all([loadWidgetData(), loadWidgetPrefs()]);
  const now = Date.now();
  await Promise.all(
    (Object.keys(WIDGETS) as WidgetName[]).map((name) =>
      requestWidgetUpdate({
        widgetName: name,
        renderWidget: async (widgetInfo) => {
          const offset = name === 'LabSyncNext' ? await loadWidgetSessionOffset(widgetInfo.widgetId) : 0;
          return WIDGETS[name](data, now, {
            prefs,
            width: widgetInfo.width,
            height: widgetInfo.height,
            sessionOffset: offset,
          });
        },
        widgetNotFound: () => undefined,
      }).catch(() => undefined),
    ),
  );
}

/** Prompts the Android launcher to pin a LabSync widget straight onto the home screen. */
export async function pinWidget(widgetName: WidgetName): Promise<boolean> {
  try {
    return await requestPinWidget({ widgetName });
  } catch {
    return false;
  }
}
