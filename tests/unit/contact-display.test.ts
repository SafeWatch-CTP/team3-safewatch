import { describe, expect, it } from "vitest";
import {
  maskPhone,
  maskedPhoneLabel,
  PHONE_MASK,
  relationshipLabel,
} from "../../apps/web/app/contacts/contact-display";

// How a contact reads on screen: docs/specs/contact-management.md
describe("maskPhone", () => {
  it("shows the last four digits and hides the rest", () => {
    expect(maskPhone("9142134759")).toBe(`${PHONE_MASK} 4759`);
  });

  it("hides the rest however the number was typed", () => {
    for (const typed of ["914-213-4759", "(914) 213 4759", "+1 914 213 4759"]) {
      expect(maskPhone(typed)).toBe(`${PHONE_MASK} 4759`);
    }
  });

  it("never leaks a digit it cannot put behind four dots", () => {
    for (const short of ["123", "12", "", "x"]) {
      expect(maskPhone(short)).toBe(PHONE_MASK);
    }
  });

  it("keeps the leading digits out of what it returns", () => {
    expect(maskPhone("9142134759")).not.toContain("914");
    expect(maskPhone("9142134759")).not.toContain("213");
  });
});

describe("maskedPhoneLabel", () => {
  it("says the last four rather than spelling out the mask", () => {
    expect(maskedPhoneLabel("914-213-4759")).toBe("Phone number ending in 4759");
  });

  it("says nothing it does not have", () => {
    expect(maskedPhoneLabel("12")).toBe("Phone number hidden");
  });
});

describe("relationshipLabel", () => {
  it("turns a stored enum member into a word", () => {
    expect(relationshipLabel("FRIEND")).toBe("Friend");
    expect(relationshipLabel("SPOUSE")).toBe("Spouse");
  });

  it("leaves a word that is already one alone", () => {
    expect(relationshipLabel("Parent")).toBe("Parent");
  });
});
