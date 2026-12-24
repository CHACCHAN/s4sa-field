import type { SessionPermissions, SessionUser } from "@s4sa-field/shared";
import type { StoredSession } from "./types";

export function getGuestPermissions(): SessionPermissions {
  return {
    canPlayPractice: true,
    canPlayOnline: true,
    canViewTournaments: true,
    canParticipateTournaments: false,
    canUseEditor: false,
    canUploadAssets: false,
  };
}

export function getRegisteredPermissions(): SessionPermissions {
  return {
    canPlayPractice: true,
    canPlayOnline: true,
    canViewTournaments: true,
    canParticipateTournaments: true,
    canUseEditor: true,
    canUploadAssets: true,
  };
}

export function toSessionUser(stored: StoredSession): SessionUser {
  if (stored.kind === "guest") {
    return {
      kind: "guest",
      id: stored.id,
      displayName: stored.displayName,
      role: "guest",
      permissions: getGuestPermissions(),
      expiresAt: stored.expiresAt,
    };
  }
  return {
    kind: "registered",
    id: stored.userId,
    authentikSub: stored.authentikSub,
    displayName: stored.displayName,
    avatarAssetId: stored.avatarAssetId,
    role: stored.role,
    permissions: getRegisteredPermissions(),
  };
}
