import { describe, expect, it } from "vitest";
import { identifyEvidence } from "../../app/services/storage.server";
describe("evidence signature validation", () => {
  it("recognizes allowed signatures and rejects active content", () => {
    expect(identifyEvidence(Buffer.from("%PDF-1.7")).mimeType).toBe(
      "application/pdf",
    );
    expect(
      identifyEvidence(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])).mimeType,
    ).toBe("image/png");
    expect(() =>
      identifyEvidence(Buffer.from("<svg onload=alert(1)>")),
    ).toThrow();
  });
});
