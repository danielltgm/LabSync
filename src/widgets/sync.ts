import type { WidgetName } from './labsync-widgets';

export const WIDGET_PLATFORM_SUPPORTED = false;

/** Home-screen widgets exist on Android only (see sync.android.ts). */
export async function refreshWidgets() {}

export async function pinWidget(_widgetName: WidgetName): Promise<boolean> {
  return false;
}
