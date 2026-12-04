import { describe, expect, it } from "vitest";
import { isHttpUrl } from "./format";

describe("isHttpUrl", () => {
  it("accepts absolute HTTP and HTTPS URLs", () => {
    expect(isHttpUrl("https://github.com/org/repo")).toBe(true);
    expect(isHttpUrl("http://example.com/release")).toBe(true);
  });

  it("rejects non-web protocols and malformed or relative values", () => {
    expect(isHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isHttpUrl("data:text/html,hello")).toBe(false);
    expect(isHttpUrl("simulated://project/1/release")).toBe(false);
    expect(isHttpUrl("/relative/path")).toBe(false);
    expect(isHttpUrl("not a url")).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
  });
});
