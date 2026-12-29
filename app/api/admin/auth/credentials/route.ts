import { NextResponse } from 'next/server';
import {
  revokeAdminSessionById,
  rotateAdminCredentials,
} from '../../../../../src/lib/admin-auth.ts';
import { requireAdminContext } from '../../../../../src/lib/auth-server.ts';

export async function PATCH(req: Request) {
  const admin = await requireAdminContext(req);
  if (!admin.ok) {
    return NextResponse.json({ error: admin.error }, { status: admin.status });
  }

  try {
    const body = await req.json();
    const action = typeof body?.action === 'string' ? body.action : 'update_credentials';

    if (action === 'revoke_session') {
      const sessionId = Number(body?.sessionId);
      if (!Number.isInteger(sessionId) || sessionId <= 0) {
        return NextResponse.json({ error: 'Invalid session ID.' }, { status: 400 });
      }
      const revoked = await revokeAdminSessionById(sessionId, admin.ctx.user.id);
      if (!revoked) {
        return NextResponse.json({ error: 'Session not found or already revoked.' }, { status: 404 });
      }
      return NextResponse.json({ ok: true, revoked: true });
    }

    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newEmail = typeof body?.newEmail === 'string' && body.newEmail.trim()
      ? body.newEmail.trim()
      : undefined;
    const newPassword = typeof body?.newPassword === 'string' && body.newPassword.length > 0
      ? body.newPassword
      : undefined;
    const newDisplayName = typeof body?.newDisplayName === 'string'
      ? body.newDisplayName
      : undefined;

    if (!currentPassword) {
      return NextResponse.json(
        { error: 'Enter your current admin password to confirm changes.' },
        { status: 400 }
      );
    }

    const result = await rotateAdminCredentials({
      currentSessionId: admin.ctx.adminSessionId ?? null,
      currentPassword,
      newEmail,
      newPassword,
      newDisplayName,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      ok: true,
      admin: {
        email: result.email,
        displayName: result.displayName,
      },
      revokedOtherSessions: result.revokedOtherSessions,
    });
  } catch (error) {
    console.error('Admin credentials update error:', error);
    return NextResponse.json({ error: 'Unable to update admin credentials.' }, { status: 500 });
  }
}
