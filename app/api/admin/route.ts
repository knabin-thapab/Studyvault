import { NextResponse } from 'next/server';
import { desc, eq, sql } from 'drizzle-orm';
import { db } from '../../../src/db/index.ts';
import {
  auditLogs,
  documentCategories,
  documents,
  downloads,
  profiles,
  reports,
  uploadLogs,
  users,
} from '../../../src/db/schema.ts';
import { requireAdminContext } from '../../../src/lib/auth-server.ts';
import { getAdminConfigStatus, listActiveAdminSessions } from '../../../src/lib/admin-auth.ts';
import { recordAuditLog } from '../../../src/lib/security.ts';

export async function GET(req: Request) {
  const admin = await requireAdminContext(req);
  if (!admin.ok) {
    return NextResponse.json({ error: admin.error }, { status: admin.status });
  }

  try {
    const [
      userCountRows,
      docStatsRows,
      downloadCountRows,
      openReportRows,
      allUsers,
      allDocs,
      allReports,
      recentAudit,
      recentUploads,
      activeSessions,
      configStatus,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(users),
      db
        .select({
          total: sql<number>`count(*)::int`,
          publicCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'public' THEN 1 END)::int`,
          privateCount: sql<number>`count(CASE WHEN ${documents.visibility} = 'private' THEN 1 END)::int`,
          removedCount: sql<number>`count(CASE WHEN ${documents.moderationStatus} = 'removed' THEN 1 END)::int`,
          storageBytes: sql<number>`coalesce(sum(${documents.fileSizeBytes}), 0)::bigint`,
        })
        .from(documents),
      db.select({ count: sql<number>`count(*)::int` }).from(downloads),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(reports)
        .where(eq(reports.status, 'open')),
      db
        .select({
          id: users.id,
          email: users.email,
          role: users.role,
          isSuspended: users.isSuspended,
          storageUsedBytes: users.storageUsedBytes,
          storageQuotaBytes: users.storageQuotaBytes,
          createdAt: users.createdAt,
          displayName: profiles.displayName,
          university: profiles.university,
        })
        .from(users)
        .leftJoin(profiles, eq(profiles.userId, users.id))
        .orderBy(desc(users.createdAt))
        .limit(100),
      db
        .select({
          id: documents.id,
          title: documents.title,
          subject: documents.subject,
          visibility: documents.visibility,
          moderationStatus: documents.moderationStatus,
          fileSizeBytes: documents.fileSizeBytes,
          downloadCount: documents.downloadCount,
          viewCount: documents.viewCount,
          createdAt: documents.createdAt,
          categoryName: documentCategories.name,
          ownerEmail: users.email,
        })
        .from(documents)
        .leftJoin(documentCategories, eq(documents.categoryId, documentCategories.id))
        .leftJoin(users, eq(documents.ownerId, users.id))
        .orderBy(desc(documents.createdAt))
        .limit(100),
      db
        .select({
          id: reports.id,
          documentId: reports.documentId,
          reason: reports.reason,
          details: reports.details,
          status: reports.status,
          resolutionNotes: reports.resolutionNotes,
          createdAt: reports.createdAt,
          documentTitle: documents.title,
          reporterEmail: users.email,
        })
        .from(reports)
        .leftJoin(documents, eq(reports.documentId, documents.id))
        .leftJoin(users, eq(reports.reporterUserId, users.id))
        .orderBy(desc(reports.createdAt))
        .limit(100),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          metadataJson: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
          actorEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorUserId, users.id))
        .orderBy(desc(auditLogs.createdAt))
        .limit(50),
      db
        .select({
          id: uploadLogs.id,
          fileName: uploadLogs.fileName,
          fileSizeBytes: uploadLogs.fileSizeBytes,
          status: uploadLogs.status,
          reason: uploadLogs.reason,
          createdAt: uploadLogs.createdAt,
          userEmail: users.email,
        })
        .from(uploadLogs)
        .leftJoin(users, eq(uploadLogs.userId, users.id))
        .orderBy(desc(uploadLogs.createdAt))
        .limit(40),
      listActiveAdminSessions(admin.ctx.adminSessionId ?? null),
      getAdminConfigStatus(),
    ]);

    return NextResponse.json({
      currentAdmin: {
        id: admin.ctx.user.id,
        email: admin.ctx.user.email,
        displayName: admin.ctx.profile?.displayName || 'Platform Administrator',
        source: admin.ctx.adminSource ?? configStatus.source,
      },
      credentialSource: configStatus.source,
      stats: {
        totalUsers: userCountRows[0]?.count ?? 0,
        totalDocuments: docStatsRows[0]?.total ?? 0,
        publicDocuments: docStatsRows[0]?.publicCount ?? 0,
        privateDocuments: docStatsRows[0]?.privateCount ?? 0,
        removedDocuments: docStatsRows[0]?.removedCount ?? 0,
        totalStorageBytes: Number(docStatsRows[0]?.storageBytes ?? 0),
        totalDownloads: downloadCountRows[0]?.count ?? 0,
        openReports: openReportRows[0]?.count ?? 0,
      },
      users: allUsers,
      documents: allDocs,
      reports: allReports,
      auditLogs: recentAudit,
      uploadLogs: recentUploads,
      activeSessions,
    });
  } catch (error) {
    console.error('Failed to load admin overview:', error);
    return NextResponse.json({ error: 'Unable to load admin console.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const admin = await requireAdminContext(req);
  if (!admin.ok) {
    return NextResponse.json({ error: admin.error }, { status: admin.status });
  }

  try {
    const body = await req.json();
    const action = String(body?.action ?? '');

    if (action === 'toggle_suspend') {
      const userId = Number(body.userId);
      const isSuspended = Boolean(body.isSuspended);
      if (userId === admin.ctx.user.id) {
        return NextResponse.json({ error: 'You cannot suspend your own account.' }, { status: 400 });
      }
      await db
        .update(users)
        .set({ isSuspended, updatedAt: new Date() })
        .where(eq(users.id, userId));
      await recordAuditLog({
        actorUserId: admin.ctx.user.id,
        action: isSuspended ? 'user.suspend' : 'user.unsuspend',
        targetType: 'user',
        targetId: userId,
      });
      return NextResponse.json({ updated: true });
    }

    if (action === 'set_role') {
      const userId = Number(body.userId);
      const role = body.role === 'admin' ? 'admin' : 'student';
      if (userId === admin.ctx.user.id && role !== 'admin') {
        return NextResponse.json({ error: 'You cannot remove your own admin role.' }, { status: 400 });
      }
      await db.update(users).set({ role, updatedAt: new Date() }).where(eq(users.id, userId));
      await recordAuditLog({
        actorUserId: admin.ctx.user.id,
        action: 'user.role_change',
        targetType: 'user',
        targetId: userId,
        metadata: { role },
      });
      return NextResponse.json({ updated: true });
    }

    if (action === 'moderate_document') {
      const documentId = Number(body.documentId);
      const status = ['approved', 'pending', 'removed'].includes(body.moderationStatus)
        ? body.moderationStatus
        : 'approved';
      await db
        .update(documents)
        .set({ moderationStatus: status, updatedAt: new Date() })
        .where(eq(documents.id, documentId));
      await recordAuditLog({
        actorUserId: admin.ctx.user.id,
        action: 'document.moderate',
        targetType: 'document',
        targetId: documentId,
        metadata: { moderationStatus: status },
      });
      return NextResponse.json({ updated: true });
    }

    if (action === 'resolve_report') {
      const reportId = Number(body.reportId);
      const status = ['reviewed', 'dismissed', 'action_taken', 'open'].includes(body.status)
        ? body.status
        : 'reviewed';
      const notes = String(body.resolutionNotes ?? '').slice(0, 500);
      await db
        .update(reports)
        .set({
          status,
          resolutionNotes: notes,
          resolvedByUserId: admin.ctx.user.id,
          resolvedAt: new Date(),
        })
        .where(eq(reports.id, reportId));
      await recordAuditLog({
        actorUserId: admin.ctx.user.id,
        action: 'report.resolve',
        targetType: 'report',
        targetId: reportId,
        metadata: { status },
      });
      return NextResponse.json({ updated: true });
    }

    if (action === 'delete_category') {
      const categoryId = Number(body.categoryId);
      await db.delete(documentCategories).where(eq(documentCategories.id, categoryId));
      await recordAuditLog({
        actorUserId: admin.ctx.user.id,
        action: 'category.delete',
        targetType: 'category',
        targetId: categoryId,
      });
      return NextResponse.json({ updated: true });
    }

    return NextResponse.json({ error: 'Unknown admin action.' }, { status: 400 });
  } catch (error) {
    console.error('Admin action failed:', error);
    return NextResponse.json({ error: 'Unable to complete action.' }, { status: 500 });
  }
}
