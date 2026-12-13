// Where each person sits around the ring. Kept out of the components so
// the placement can be unit tested in node, like _components/sos-arming.ts.
// Behavior: docs/specs/contact-management.md
import type {listEmergencyContacts} from '@project/domain';

// The row shape this screen gets, taken from the query rather than from the
// list component: a logic module should not depend on a component file, and
// the root typecheck cannot parse a .tsx one.
export type Contact = Awaited<ReturnType<typeof listEmergencyContacts>>[number];

// At most three faces orbit; a fourth would crowd the ring at phone width
export const ORBIT_SEATS = 3;

// A seated person is an 80px-wide box whose face is 56px across and whose
// name and relation hang ~58px below the point. That gives this radius four
// clearances, all of which the component has to honor:
//   - the box is at least 2 x (ORBIT_RADIUS x cos 30 + 40) wide, or the
//     people at the sides run out of it;
//   - the box is at least 2 x (ORBIT_RADIUS + 28) tall, or the scrolling
//     panel clips the face at twelve o'clock;
//   - ORBIT_RADIUS - 58 clears half the "You" marker's height, or that
//     person's relation sits on top of it;
//   - ORBIT_RADIUS x cos 30 - 28 clears half its width.
// The component holds every one of those sizes, directly under this.
export const ORBIT_RADIUS = 112;

export type Seat = {contact: Contact; x: number; y: number};

/**
 * The first ORBIT_SEATS contact, placed evenly from twelve o'clock
 * clockwise. One contact sits at the top rather than off to one side.
 */
export function orbitSeats(contacts: Contact[]): Seat[] {
    const shown = contacts.slice(0, ORBIT_SEATS);

    return shown.map((contact, i) => {
        const angle = ((-90 + (360 / shown.length) * i) * Math.PI) / 180;
        return {
            contact,
            x: Math.round(Math.cos(angle) * ORBIT_RADIUS),
            y: Math.round(Math.sin(angle) * ORBIT_RADIUS),
        }
    });
}

export const initials = (c: Contact) => `${c.firstName[0] ?? ""}${c.lastName[0] ?? ""}`;
