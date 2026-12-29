import { NextResponse } from 'next/server';
import {
  isAdminBearerToken,
  revokeAdminSessionByToken,
  verifyAdminSessionToken,
} from '../../../../../src/lib/admin-auth.ts';
import { recordAuditLog } from '../../../../../src/lib/security.ts';

export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (isAdminBearerToken(token)) {
        const sessionCtx = await verifyAdminSessionToken(token);
        await revokeAdminSessionByToken(token);
        if (sessionCtx) {
          await recordAuditLog({
            actorUserId: sessionCtx.user.id,
            action: 'admin.logout',
            targetType: 'admin',
            targetId: sessionCtx.email,
          });
        }
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Admin logout error:', error);
    return NextResponse.json({ ok: true });
  }
}
