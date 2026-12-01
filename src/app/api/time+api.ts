/** GET /api/time → { now }: the server clock, so every device counts time windows the same way. */
export function GET() {
  return Response.json({ now: Date.now() }, { headers: { 'Cache-Control': 'no-store' } });
}
