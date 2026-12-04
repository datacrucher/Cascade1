/**
 * Fetch and decode a JSON API response with consistent HTTP and payload errors.
 * Keeps UI components focused on request state instead of repeating response checks.
 */
export async function fetchJson<T>(input: RequestInfo | URL, init?: RequestInit): Promise<T> {
  const response = await fetch(input, init);
  const payload: unknown = await response.json().catch(() => undefined);

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
        ? payload.error
        : `Request failed (${response.status})`;
    throw new Error(message);
  }

  if (payload === undefined) {
    throw new Error("The server returned an invalid JSON response.");
  }

  return payload as T;
}
