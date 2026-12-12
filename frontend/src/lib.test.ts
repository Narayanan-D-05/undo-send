import { describe, expect, it } from "vitest";

import { countdown, explain, formatQuantity, formatUnit, lookalikeOf, parseQuantity } from "./lib.js";

describe("amounts", () => {
  it("parses ADA to lovelace and back", () => {
    expect(parseQuantity("lovelace", "2.5")).toBe(2_500_000n);
    expect(formatQuantity("lovelace", 1_234_500_000n)).toBe("1,234.5");
  });

  it("refuses zero, junk and too many decimals", () => {
    for (const text of ["0", "-1", "1e3", "1.0000001", ""]) {
      expect(parseQuantity("lovelace", text)).toBeNull();
    }
    expect(parseQuantity("ff".repeat(28) + "41", "1.5")).toBeNull();
  });

  it("names a token from its asset name", () => {
    expect(formatUnit("ff".repeat(28) + "745553444d")).toBe("tUSDM");
  });

  it("counts down", () => {
    expect(countdown(492_000)).toBe("08:12");
    expect(countdown(6 * 86_400_000)).toBe("6d 0h");
    expect(countdown(-5)).toBe("00:00");
  });
});

describe("look-alike addresses", () => {
  const real = "addr_test1qp3nvt9u63fwhkktlpdv8aq5g7gudgqlpea08edd0hhnx9mqg9c";

  it("flags the same start or end with a different middle", () => {
    const poisoned = "addr_test1qp3nvzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz7j5x";
    expect(lookalikeOf(poisoned, [real])).toBe(real);
    expect(lookalikeOf("addr_test1qzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzmqg9c", [real])).toBe(real);
  });

  it("does not flag the address itself or an unrelated one", () => {
    expect(lookalikeOf(real, [real])).toBeNull();
    expect(lookalikeOf("addr_test1qrydf6gjsjzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz29vy7", [real])).toBeNull();
  });
});

describe("errors", () => {
  it("says in words that the contract refused", () => {
    expect(explain(new Error('refused: {"error":["ConwayUtxowFailure (ValidationTagMismatch)"]}'))).toMatch(
      /contract did not approve/,
    );
  });

  it("keeps other messages short", () => {
    expect(explain(new Error("x".repeat(900)))).toHaveLength(240);
  });
});
