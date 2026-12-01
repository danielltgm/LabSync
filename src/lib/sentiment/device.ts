/*
 * Web (and the server bundle): no model in the bundle, it would add about 280 kB to every page.
 * The server reads the tone instead (`ctx.sentiment` in src/server/act.ts).
 * Android / iOS use device.native.ts.
 */
import type { sentimentOf } from './index';

export const deviceSentiment: ((text: string) => ReturnType<typeof sentimentOf>) | null = null;
