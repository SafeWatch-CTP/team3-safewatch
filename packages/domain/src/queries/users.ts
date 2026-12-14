import { prisma } from "@project/db";
import type { CompleteUserProfileInput } from "../zod_schemas/users";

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

export async function completeUserProfile(
        userId: string,
        input: CompleteUserProfileInput,
) {
        const result = await prisma.user.updateMany({
            where: { id: userId },
            data: {
                name: input.name,
                phoneNumber: input.phoneNumber,
            },
        });

        return result.count === 1;
}