import { registerWidgetTaskHandler } from 'react-native-android-widget';

import { widgetTaskHandler } from './task-handler';

// Android home-screen widgets draw in a headless JS task; it has to be registered at startup.
registerWidgetTaskHandler(widgetTaskHandler);
