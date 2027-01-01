import { describe, expect, it } from "vitest";
import { applicationProfileFields } from "../../app/services/form-fields";

describe("application profile fields", () => {
  it("labels and orders submitted fields while omitting empty values", () => {
    const fields = applicationProfileFields({
      email: "buyer@example.test",
      business: "Harbor Vale",
      firstName: "Morgan",
      additionalLocations: [],
      phone: "",
      consent: true,
    });
    expect(fields.map((field) => field.label)).toEqual([
      "Registered legal name",
      "First name",
      "Business email",
    ]);
  });
  it("formats additional locations for review", () => {
    const fields = applicationProfileFields({
      additionalLocations: [{ name: "Branch", city: "Austin" }],
    });
    expect(fields[0].value).toBe("Name: Branch · City: Austin");
  });
});
