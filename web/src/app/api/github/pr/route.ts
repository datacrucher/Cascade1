// Live GitHub PR status for claims. Server-side so we can cache (30 s) and optionally use GITHUB_TOKEN
// (higher rate limit) without exposing it to the browser.
const PR_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/i;
const cache = new Map<string, { at: number; status: number; body: unknown }>();
const TTL_MS = 30_000;

export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url") ?? "";
  const m = url.trim().match(PR_RE);
  if (!m) return Response.json({ error: "not a GitHub pull request URL" }, { status: 400 });

  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < TTL_MS) return Response.json(hit.body, { status: hit.status });

  const headers: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "cascade-demo" };
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  try {
    const res = await fetch(`https://api.github.com/repos/${m[1]}/${m[2]}/pulls/${m[3]}`, { headers, cache: "no-store" });
    const json = await res.json();
    // A missing PR is a definitive answer (shown to the approving maintainer), not an error: 200 + not_found.
    const body = res.ok
      ? {
          state: json.merged_at ? "merged" : json.state === "closed" ? "closed" : json.draft ? "draft" : "open",
          title: json.title,
          number: json.number,
          author: json.user?.login,
          html_url: json.html_url,
        }
      : res.status === 404
        ? { state: "not_found", number: Number(m[3]) }
        : { error: json.message ?? `GitHub HTTP ${res.status}` };
    const status = res.ok || res.status === 404 ? 200 : 502;
    cache.set(url, { at: Date.now(), status, body });
    return Response.json(body, { status });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
