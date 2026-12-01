import { handlePush } from '@/server/push';

export function POST(request: Request) {
  return handlePush(request);
}
