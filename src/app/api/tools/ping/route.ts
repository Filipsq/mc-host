// An empty answer for the ping test: the browser times a few of these to estimate
// how far the player is from our machines.
export const dynamic = "force-dynamic";

export function GET() {
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
