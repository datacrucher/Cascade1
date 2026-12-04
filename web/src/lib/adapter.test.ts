import { describe, expect, it } from "vitest";
import { parseStageEvent } from "./adapter";

const validEvent = {
  id: 12,
  ts: 1_735_000_000_000,
  stage: "received",
  source: "github",
  sourceId: "0x1234",
};

describe("parseStageEvent", () => {
  it("accepts a complete adapter stage event", () => {
    expect(parseStageEvent(JSON.stringify(validEvent))).toEqual(validEvent);
  });

  it.each(["", "{", "null", "[]", JSON.stringify({ ...validEvent, id: 1.5 }), JSON.stringify({ ...validEvent, stage: "unknown" }), JSON.stringify({ ...validEvent, source: "unknown" })])(
    "rejects malformed or unsupported payload %s",
    (payload) => {
      expect(parseStageEvent(payload)).toBeUndefined();
    },
  );
});
