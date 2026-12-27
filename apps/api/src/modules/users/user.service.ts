import type { UserResponse } from "@haccp/shared";
import { API_ERROR_CODE, normalizeEmail, normalizeName } from "@haccp/shared";
import type { Db, DbClient } from "../../core/db/client.js";
import type { User } from "../../core/db/schema/users.js";
import {
  ConflictError,
  InternalError,
  NotFoundError,
} from "../../core/errors/app-errors.js";
import { mapDbMutationError } from "../../lib/db-errors.js";
import { buildUserCacheBlob, userCache } from "./user-cache.js";
import {
  buildClerkProfileData,
  toUserResponse,
  type ClerkProfileData,
  type ClerkUserProfile,
} from "./user.mapper.js";
import { userRepository } from "./user.repository.js";

// deletedAt rides along so provisioning can restore a tombstoned row in the same write.
export type ClerkProfileUpsert = ClerkProfileData & {
  deletedAt?: Temporal.Instant | null;
};

async function persistUser(
  db: DbClient,
  profileData: ClerkProfileUpsert,
  existingUserId?: string,
): Promise<User> {
  const user = existingUserId
    ? await userRepository.updateById(db, existingUserId, profileData)
    : await userRepository.insert(db, profileData);

  if (!user) {
    throw existingUserId
      ? new NotFoundError("User not found")
      : new InternalError("Failed to create user");
  }

  return user;
}

export const userService = {
  // Transaction-only. The caller translates 23505 with its own message.
  async ensureDraftUser(
    db: DbClient,
    input: { email?: string | null; firstName?: string; lastName?: string },
  ) {
    // Without an email there is nothing to match on, so each person is their own row.
    const email = input.email ? normalizeEmail(input.email) : null;
    const existing = email ? await userRepository.findByEmail(db, email) : null;
    if (existing) {
      return existing;
    }

    return userRepository.insert(db, {
      email,
      firstName: normalizeName(input.firstName),
      lastName: normalizeName(input.lastName),
      clerkUserId: null,
      imageUrl: "",
      hasImage: false,
    });
  },

  async resolveUser(db: Db, clerkUserId: string): Promise<UserResponse | null> {
    const cached = await userCache.get(clerkUserId);
    if (cached) {
      return cached;
    }

    return userService.resolveUserFromDb(db, clerkUserId);
  },

  async resolveUserFromDb(
    db: Db,
    clerkUserId: string,
  ): Promise<UserResponse | null> {
    const user = await userRepository.findByClerkUserId(db, clerkUserId);
    if (!user) {
      return null;
    }

    const response = toUserResponse(user);
    await userCache.set(clerkUserId, buildUserCacheBlob(response));
    return response;
  },

  async syncUserFromClerk(
    db: Db,
    clerkUserId: string,
    profile: ClerkUserProfile,
  ): Promise<User | null> {
    try {
      const existing = await userRepository.findAnyByClerkUserId(
        db,
        clerkUserId,
      );
      if (!existing) {
        return null;
      }

      const profileData = buildClerkProfileData(clerkUserId, profile);
      const user = await userRepository.updateById(
        db,
        existing.id,
        profileData,
      );

      if (user) {
        await userCache.set(
          clerkUserId,
          buildUserCacheBlob(toUserResponse(user)),
        );
      }

      return user;
    } catch (error) {
      mapDbMutationError(error, {
        unique: () =>
          new ConflictError("A user with this email already exists", {
            code: API_ERROR_CODE.EMPLOYEE_EMAIL_EXISTS,
          }),
      });
    }
  },

  // Transaction-only: caller translates 23505 and writes the cache after commit.
  async linkClerkProfileToDraftUser(
    db: DbClient,
    userId: string,
    profileData: ClerkProfileUpsert,
  ): Promise<User> {
    return persistUser(db, profileData, userId);
  },

  async upsertUserFromClerk(
    db: DbClient,
    profileData: ClerkProfileUpsert,
  ): Promise<User> {
    const existing = await userRepository.findByClerkUserIdOrEmail(
      db,
      profileData.clerkUserId,
      profileData.email,
    );

    return persistUser(db, profileData, existing?.id);
  },

  // Transaction-only: caller invalidates cache after commit.
  async updateProfile(
    db: DbClient,
    userId: string,
    updates: {
      email?: string;
      firstName?: string | null;
      lastName?: string | null;
    },
  ): Promise<User | null> {
    return userRepository.updateById(db, userId, {
      email: updates.email ? normalizeEmail(updates.email) : undefined,
      firstName:
        updates.firstName !== undefined
          ? normalizeName(updates.firstName)
          : undefined,
      lastName:
        updates.lastName !== undefined
          ? normalizeName(updates.lastName)
          : undefined,
    });
  },

  async cacheUser(user: User): Promise<void> {
    if (!user.clerkUserId) {
      return;
    }

    await userCache.set(
      user.clerkUserId,
      buildUserCacheBlob(toUserResponse(user)),
    );
  },

  async invalidateCache(clerkUserId: string): Promise<void> {
    await userCache.invalidate(clerkUserId);
  },
};
