/*
 * Android / iOS: the model ships inside the app bundle and runs on the phone, offline. The label
 * goes to the server with the action (see `withDeviceSentiment`), so Vercel never has to run it.
 */
import { sentimentOf } from './index';

export const deviceSentiment: ((text: string) => ReturnType<typeof sentimentOf>) | null = sentimentOf;
