import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { documentPermissions, documents, sharedLinks } from '../db/schema.ts';
import type { AuthenticatedContext } from './auth-server.ts';

export interface AccessEvaluation {
  canView: boolean;
  canDownload: boolean;
  canEdit: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  viaShareLinkId: number | null;
  reason: string;
}

export async function evaluateDocumentAccess(
  doc: typeof documents.$inferSelect,
  authCtx: AuthenticatedContext | null,
  shareToken?: string | null
): Promise<AccessEvaluation> {
  const userId = authCtx?.user.id ?? null;
  const userEmail = authCtx?.user.email.toLowerCase() ?? null;
  const isAdmin = authCtx?.user.role === 'admin' && !authCtx?.user.isSuspended;
  const isOwner = userId !== null && doc.ownerId === userId;

  if (doc.moderationStatus === 'removed') {
    if (isAdmin) {
      return {
        canView: true,
        canDownload: true,
        canEdit: true,
        isOwner,
        isAdmin,
        viaShareLinkId: null,
        reason: 'admin_moderation',
      };
    }
    return {
      canView: false,
      canDownload: false,
      canEdit: false,
      isOwner,
      isAdmin: false,
      viaShareLinkId: null,
      reason: 'removed',
    };
  }

  if (isOwner) {
    return {
      canView: true,
      canDownload: true,
      canEdit: true,
      isOwner: true,
      isAdmin,
      viaShareLinkId: null,
      reason: 'owner',
    };
  }

  if (isAdmin) {
    return {
      canView: true,
      canDownload: true,
      canEdit: true,
      isOwner: false,
      isAdmin: true,
      viaShareLinkId: null,
      reason: 'admin',
    };
  }

  // Check explicit user permission grants
  if (userId !== null && userEmail) {
    const perms = await db
      .select()
      .from(documentPermissions)
      .where(
        and(
          eq(documentPermissions.documentId, doc.id),
          or(
            eq(documentPermissions.granteeUserId, userId),
            eq(documentPermissions.granteeEmail, userEmail)
          )
        )
      )
      .limit(1);

    if (perms[0]) {
      const p = perms[0].permission;
      return {
        canView: true,
        canDownload: p === 'download' || p === 'edit',
        canEdit: p === 'edit',
        isOwner: false,
        isAdmin: false,
        viaShareLinkId: null,
        reason: 'shared_permission',
      };
    }
  }

  // Check valid revocable share link token
  if (shareToken && shareToken.trim().length > 0) {
    const links = await db
      .select()
      .from(sharedLinks)
      .where(
        and(
          eq(sharedLinks.documentId, doc.id),
          eq(sharedLinks.token, shareToken.trim()),
          eq(sharedLinks.isRevoked, false)
        )
      )
      .limit(1);

    const link = links[0];
    if (link) {
      const expired =
        link.expiresAt !== null && new Date(link.expiresAt).getTime() < Date.now();
      if (!expired) {
        return {
          canView: true,
          canDownload: link.allowDownload,
          canEdit: false,
          isOwner: false,
          isAdmin: false,
          viaShareLinkId: link.id,
          reason: 'share_link',
        };
      }
      return {
        canView: false,
        canDownload: false,
        canEdit: false,
        isOwner: false,
        isAdmin: false,
        viaShareLinkId: null,
        reason: 'link_expired',
      };
    }
  }

  // Public documents are accessible to guests and all users
  if (doc.visibility === 'public' && doc.moderationStatus === 'approved') {
    return {
      canView: true,
      canDownload: true,
      canEdit: false,
      isOwner: false,
      isAdmin: false,
      viaShareLinkId: null,
      reason: 'public',
    };
  }

  return {
    canView: false,
    canDownload: false,
    canEdit: false,
    isOwner: false,
    isAdmin: false,
    viaShareLinkId: null,
    reason: 'forbidden',
  };
}
