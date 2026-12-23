import { describe, expect, it } from "vitest";
import { median } from "./packagePrices";

describe("median", () => {
  it("picks the middle price", () => {
    expect(median([180, 90, 200])).toBe(180);
    expect(median([100, 120])).toBe(110);
    expect(median([])).toBeNull();
  });
});
