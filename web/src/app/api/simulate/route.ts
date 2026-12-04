// Server-side proxy to the adapter's POST /simulate so DEMO_SECRET never reaches the browser.
const ADAPTER_URL = process.env.ADAPTER_URL || process.env.NEXT_PUBLIC_ADAPTER_URL || "http://localhost:8787";
const DEMO_SECRET = process.env.DEMO_SECRET || (process.env.NEXT_PUBLIC_CHAIN === "sepolia" ? "" : "anvil-demo");

export async function POST(req: Request) {
  if (!DEMO_SECRET) return Response.json({ ok: false, error: "DEMO_SECRET is not set for the web app" }, { status: 503 });
  const body = (await req.text()) || "{}";
  try {
    const res = await fetch(`${ADAPTER_URL}/simulate`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-demo-secret": DEMO_SECRET },
      body,
      cache: "no-store",
    });
    return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
  } catch (err) {
    return Response.json({ ok: false, error: `adapter unreachable at ${ADAPTER_URL}: ${(err as Error).message}` }, { status: 502 });
  }
}
