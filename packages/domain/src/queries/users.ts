import { prisma, GeoCleanupKind, TargetAudience } from "@project/db";
import { log } from "@project/log";
import { removeGeoEntry } from "@project/redis";
import { isUnderMinimumAge, type CompleteUserProfileInput } from "../zod_schemas/users";

export async function updateUser(userId: string,
    data : {
        email?: string,
        phoneNumber?: string,
    },
) {
    return prisma.user.update({
        where: {id: userId},
        data,
        omit: {password: true},
    });
}


export async function findUser(userId: string) {
    try {
        const user = await prisma.user.findUnique({
            where: {id: userId },
            omit : {password: true},
        });
        return user;
    } catch(error) {
        console.log(`Unable to locate an account for ${userId}`, error);
        throw error;
    }
}


export async function deleteUser(userId: string) {
    try {
        const deletedUser = await prisma.user.delete({
            where : { id: userId },
            omit : {password: true},
        });
        return deletedUser;
    } catch(error) {
        console.log(`Unable to delete account for ${userId}`, error);
        throw error;
    }
}

export async function updateProfile(
    userId: string, 
    data : {
        firstName?: string,
        lastName?: string,
        pushToken?: string,
    },
 ) {
    return prisma.profile.update({
            where: { userId },
            data,
        });
    }

export type ProfileCompletion = "saved" | "not_found" | "not_eligible";

/**
 * Saves the session user's name and phone number and records when the
 * date-of-birth question was answered, in one update. An under-13 answer
 * writes nothing. The birth date is compared and dropped: it never reaches
 * the database, so no query, error or trace can carry it.
 */
export async function completeUserProfile(
        userId: string,
        input: CompleteUserProfileInput,
): Promise<ProfileCompletion> {
        if (isUnderMinimumAge(input.birthDate)) return "not_eligible";

        const result = await prisma.user.updateMany({
            where: { id: userId },
            data: {
                name: input.name,
                phoneNumber: input.phoneNumber,
                ageScreenedAt: new Date(),
            },
        });

        return result.count === 1 ? "saved" : "not_found";
}

/**
 * Deletes everything SafeWatch holds for an account that answered under 13
 * (docs/specs/auth/github-oauth.md). The database rows go in one transaction:
 * - the SOS alerts it sent, explicitly: by sender, and by its contacts'
 *   delivery logs for an SOS written before alerts recorded their sender;
 * - the community reports it filed, explicitly: the schema would keep them
 *   with the reporter cleared;
 * - the user row, whose cascade takes its GitHub link, every session, the
 *   profile, contacts, push subscriptions, alert-feed rows and marks;
 * - and, in the same transaction, a GeoCleanup row for every Redis entry that
 *   has to go: its live location and its reports' map entries.
 * Redis is cleared after the commit, and each entry Redis confirms loses its
 * row. A failure leaves the row for the worker to retry, and is logged, not
 * thrown: the account is already gone and the response must still say so.
 */
export async function deleteUnderageAccount(userId: string): Promise<void> {
        const entries = await prisma.$transaction(async (tx) => {
            const reports = await tx.incident.findMany({
                where: { reporterId: userId },
                select: { id: true },
            });
            await tx.alert.deleteMany({
                where: {
                    audience: TargetAudience.EMERGENCY_CONTACTS,
                    OR: [
                        { senderId: userId },
                        { logs: { some: { emergencyContact: { userId } } } },
                    ],
                },
            });
            await tx.incident.deleteMany({ where: { reporterId: userId } });
            await tx.user.deleteMany({ where: { id: userId } });

            const entries = [
                { kind: GeoCleanupKind.USER_LOCATION, member: userId },
                ...reports.map((report) => ({ kind: GeoCleanupKind.INCIDENT, member: report.id })),
            ];
            await tx.geoCleanup.createMany({ data: entries, skipDuplicates: true });
            return entries;
        });

        const results = await Promise.allSettled(
            entries.map(async ({ kind, member }) => {
                try {
                    await removeGeoEntry(kind, member);
                } catch (err) {
                    await prisma.geoCleanup.updateMany({
                        where: { kind, member },
                        data: { attempts: { increment: 1 } },
                    });
                    throw err;
                }
                await prisma.geoCleanup.deleteMany({ where: { kind, member } });
            }),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed > 0) {
            log.error(
                { userId, failed },
                "underage deletion: redis cleanup failed — account already deleted, the worker will retry",
            );
        }
}