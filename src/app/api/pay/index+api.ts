import { handlePay } from '@/server/payments';

export function POST(request: Request) {
  return handlePay(request);
}
