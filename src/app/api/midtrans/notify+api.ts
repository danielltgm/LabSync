import { handleMidtransNotify } from '@/server/payments';

export function POST(request: Request) {
  return handleMidtransNotify(request);
}
