import { describe, expect, it } from "vitest";
import {
  PublicError,
  publicErrorMessage,
} from "../../app/services/public-error.server";

describe("public error messages", () => {
  it("shows explicitly safe messages", () => {
    expect(
      publicErrorMessage(new PublicError("Review required"), "Unavailable"),
    ).toBe("Review required");
  });
  it("hides unexpected error details", () => {
    expect(
      publicErrorMessage(
        new Error("Internal connection details"),
        "Unavailable",
      ),
    ).toBe("Unavailable");
    expect(publicErrorMessage(null, "Unavailable")).toBe("Unavailable");
  });
});
