import { handlePayFinish } from '@/server/payments';

export function GET(request: Request) {
  return handlePayFinish(request);
}
