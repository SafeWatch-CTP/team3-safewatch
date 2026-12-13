import { describe, expect, it } from "vitest";
import type { listEmergencyContacts } from "@project/domain";
import {
  initials,
  ORBIT_RADIUS,
  ORBIT_SEATS,
  orbitSeats,
} from "../../apps/web/app/contacts/orbit-seats";

type Contact = Awaited<ReturnType<typeof listEmergencyContacts>>[number];

const person = (id: string, firstName = "Avery", lastName = "Stone"): Contact => ({
  id,
  firstName,
  lastName,
  phoneNumber: "5551234567",
  email: null,
  relationship: null,
  isPrimary: false,
});

const people = (count: number) =>
  Array.from({ length: count }, (_, i) => person(`contact-${i}`));

// Where each person sits around the ring: docs/specs/contact-management.md
describe("orbitSeats", () => {
  it("puts a single contact at twelve o'clock, directly above the center", () => {
    const [seat] = orbitSeats([person("a")]);

    expect(seat.x).toBe(0);
    expect(seat.y).toBe(-ORBIT_RADIUS);
  });

  it("gives every seated contact its own spot", () => {
    const seats = orbitSeats(people(3));

    expect(new Set(seats.map((seat) => `${seat.x},${seat.y}`)).size).toBe(3);
  });

  it("keeps every contact the same distance out, none drifting off the ring", () => {
    for (const seat of orbitSeats(people(3))) {
      expect(Math.hypot(seat.x, seat.y)).toBeCloseTo(ORBIT_RADIUS, 0);
    }
  });

  it("seats at most ORBIT_SEATS, however many contacts there are", () => {
    expect(orbitSeats(people(5))).toHaveLength(ORBIT_SEATS);
    expect(orbitSeats(people(20))).toHaveLength(ORBIT_SEATS);
  });

  it("keeps every seated person inside the box the component draws", () => {
    // The box is 320 x 296. A person's own box is 80 wide, and their face is
    // 56 across: the panel scrolls, so a face over the top edge gets clipped.
    for (const seat of orbitSeats(people(3))) {
      expect(Math.abs(seat.x) + 40).toBeLessThanOrEqual(320 / 2);
      expect(Math.abs(seat.y) + 28).toBeLessThanOrEqual(296 / 2);
    }
  });

  it("leaves the 'You' marker room to sit in the middle, untouched", () => {
    // The marker is 72 square with a 6px halo, so nothing may come within 42
    // of the center. A name and relation hang ~58 below the person's point.
    for (const seat of orbitSeats(people(3))) {
      const reach = seat.y < 0 ? Math.abs(seat.y) - 58 : Math.abs(seat.x) - 28;
      expect(reach).toBeGreaterThanOrEqual(42);
    }
  });

  it("seats them in the order the list gives, primary first", () => {
    const seats = orbitSeats([person("a", "Alex"), person("b", "Dare"), person("c", "Cheryl")]);

    expect(seats.map((seat) => seat.contact.firstName)).toEqual(["Alex", "Dare", "Cheryl"]);
  });

  it("has nothing to draw for an empty circle", () => {
    expect(orbitSeats([])).toEqual([]);
  });
});

describe("initials", () => {
  it("takes the first letter of each name", () => {
    expect(initials(person("a", "Alex", "Chalif"))).toBe("AC");
  });

  it("does not throw on a name it cannot read two letters from", () => {
    expect(initials(person("a", "", ""))).toBe("");
  });
});
