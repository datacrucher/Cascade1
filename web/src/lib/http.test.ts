import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "./http";

afterEach(() => vi.unstubAllGlobals());

describe("fetchJson", () => {
  it("returns decoded JSON for successful responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 })));
    await expect(fetchJson<{ ok: boolean }>("/health")).resolves.toEqual({ ok: true });
  });

  it("uses a server error message for unsuccessful responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Adapter unavailable" }), { status: 503 })));
    await expect(fetchJson("/health")).rejects.toThrow("Adapter unavailable");
  });

  it("reports an HTTP status when no server message is provided", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 502 })));
    await expect(fetchJson("/health")).rejects.toThrow("Request failed (502)");
  });

  it("rejects invalid JSON on a successful response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not-json", { status: 200 })));
    await expect(fetchJson("/health")).rejects.toThrow("invalid JSON");
  });
});
