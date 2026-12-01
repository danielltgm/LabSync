import { useCallback } from 'react';
import { WidgetPreview } from 'react-native-android-widget';

import type { WidgetData } from './data';
import { WIDGETS, type WidgetName } from './labsync-widgets';
import type { WidgetPrefs } from './prefs';

export interface LiveWidgetPreviewProps {
  widget: WidgetName;
  data: WidgetData | null;
  prefs: WidgetPrefs;
  mode: 'light' | 'dark';
  width: number;
  height: number;
  now: number;
  sessionOffset: number;
  onStepOffset: (delta: -1 | 1) => void;
}

/**
 * Pixel-exact Android widget preview using react-native-android-widget's native renderer.
 * Interactive buttons (PREV_SESSION / NEXT_SESSION) work right inside the preview!
 */
export function LiveWidgetPreview({
  widget,
  data,
  prefs,
  mode,
  width,
  height,
  now,
  sessionOffset,
  onStepOffset,
}: LiveWidgetPreviewProps) {
  const renderWidget = useCallback(
    ({ width: w, height: h }: { width: number; height: number }) => {
      const rendered = WIDGETS[widget](data, now, { prefs, width: w, height: h, sessionOffset });
      return mode === 'light' ? rendered.light : rendered.dark;
    },
    [widget, data, now, prefs, mode, sessionOffset],
  );

  const handleClick = useCallback(
    ({ clickAction }: { clickAction: string }) => {
      if (clickAction === 'NEXT_SESSION') onStepOffset(1);
      else if (clickAction === 'PREV_SESSION') onStepOffset(-1);
    },
    [onStepOffset],
  );

  return <WidgetPreview renderWidget={renderWidget} onClick={handleClick} width={width} height={height} />;
}
