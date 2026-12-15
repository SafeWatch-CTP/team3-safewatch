import { describe, expect, it } from "vitest";
import { issueField } from "../../apps/web/app/api/v1/contacts/validation-field";

// ADR-0024: which body key, if any, a validation error names. The issue type
// comes from the helper's signature: the root package does not depend on zod.
type Issue = NonNullable<Parameters<typeof issueField>[0]>;
function issue(path: (string | number)[]): Issue {
  return { code: "custom", path, message: "m" } as Issue;
}

describe("issueField", () => {
  it("names the top-level body key of a nested issue", () => {
    expect(issueField(issue(["phoneNumber"]))).toBe("phoneNumber");
    expect(issueField(issue(["address", "street"]))).toBe("address");
  });

  it("names nothing for the body as a whole or an array index", () => {
    expect(issueField(issue([]))).toBeUndefined();
    expect(issueField(issue([0]))).toBeUndefined();
    expect(issueField(undefined)).toBeUndefined();
  });

  it("names nothing for a key that came from the URL, not the body", () => {
    expect(issueField(issue(["id"]), ["id"])).toBeUndefined();
  });
});
