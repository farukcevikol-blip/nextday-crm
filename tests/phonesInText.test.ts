import { describe, expect, it } from "vitest";
import { phonesInText } from "../src/lib/phone";

describe("phonesInText", () => {
  it("finds phone numbers in booking notes", () => {
    expect(phonesInText("Jane Doe, owner, (703) 555-0158\nCall her before any extension")).toEqual(["+17035550158"]);
    expect(phonesInText("call 703-555-0158 or +1 202.555.0111, 2025550111")).toEqual(["+17035550158", "+12025550111"]);
  });
  it("ignores codes, amounts and longer digit runs", () => {
    expect(phonesInText("lockbox 1-4-3-6, 3h given, $330.00, zip 22305-1234")).toEqual([]);
    expect(phonesInText("4111 1111 1111 1111 and 123456789012345")).toEqual([]);
    expect(phonesInText(null)).toEqual([]);
  });
});
