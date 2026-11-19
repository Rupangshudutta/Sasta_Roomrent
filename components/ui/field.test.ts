import { describe, expect, it } from "vitest";

import { sanitizeTelInput } from "./field";

function typeInto(value: string, caret = value.length) {
  const input = {
    value,
    selectionStart: caret,
    setSelectionRange(start: number) {
      this.selectionStart = start;
    },
  };
  sanitizeTelInput({ currentTarget: input as unknown as HTMLInputElement });
  return input;
}

describe("sanitizeTelInput", () => {
  it("strips letters and symbols from phone input", () => {
    expect(typeInto("eeeefdszvzbvz").value).toBe("");
    expect(typeInto("98a76b5 43c210").value).toBe("98765 43210");
  });

  it("keeps the formats people type: +91, spaces, dashes, leading 0", () => {
    expect(typeInto("+91 98765-43210").value).toBe("+91 98765-43210");
    expect(typeInto("09876543210").value).toBe("09876543210");
  });

  it("cleans a pasted value before capping its length, so no digits are lost", () => {
    expect(typeInto("+91 98a76b5-43c210").value).toBe("+91 98765-43210");
    expect(typeInto("+91 (987) 654-3210").value).toBe("+91 987 654-3210");
  });

  it("caps the cleaned value at 16 characters", () => {
    expect(typeInto("1234567890123456789").value).toBe("1234567890123456");
  });

  it("keeps the caret where the user was typing", () => {
    const input = typeInto("98x765", 3);
    expect(input.value).toBe("98765");
    expect(input.selectionStart).toBe(2);
  });
});
