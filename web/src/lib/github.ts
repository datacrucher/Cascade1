"use client";

import { useQuery } from "@tanstack/react-query";

export interface PrStatus {
  /** not_found: GitHub says this PR doesn't exist (a useful red flag for the approving maintainer). */
  state: "open" | "draft" | "merged" | "closed" | "not_found";
  title?: string;
  number: number;
  author?: string;
  html_url?: string;
}

const PR_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)\/?$/i;

export function parsePrUrl(url: string): { owner: string; repo: string; number: number } | undefined {
  const m = url.trim().match(PR_RE);
  return m ? { owner: m[1], repo: m[2], number: Number(m[3]) } : undefined;
}

/** Live PR status via our /api/github/pr proxy (cached, optional token; avoids the browser's 60 req/h limit). */
export function usePrStatus(prUrl: string) {
  const parsed = parsePrUrl(prUrl);
  return useQuery({
    queryKey: ["pr", prUrl],
    enabled: !!parsed,
    staleTime: 30_000,
    refetchInterval: 60_000,
    retry: 1, // only transient failures (5xx/network) reach here: a missing PR resolves as not_found
    queryFn: async (): Promise<PrStatus> => {
      const res = await fetch(`/api/github/pr?url=${encodeURIComponent(prUrl)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      return json as PrStatus;
    },
  });
}
