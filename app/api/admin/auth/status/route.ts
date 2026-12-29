import { NextResponse } from 'next/server';
import {
  getAdminConfigStatus,
  isAdminBearerToken,
  verifyAdminSessionToken,
} from '../../../../../src/lib/admin-auth.ts';

export async function GET(req: Request) {
  try {
    const config = await getAdminConfigStatus();
    const authHeader = req.headers.get('authorization');
    let authenticated = false;
    let admin: {
      email: string;
      displayName: string;
      source: string;
      expiresAt: string;
      lastLoginAt: string | null;
    } | null = null;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (isAdminBearerToken(token)) {
        const sessionCtx = await verifyAdminSessionToken(token);
        if (sessionCtx) {
          authenticated = true;
          admin = {
            email: sessionCtx.email,
            displayName: sessionCtx.displayName,
            source: sessionCtx.source,
            expiresAt: sessionCtx.expiresAt.toISOString(),
            lastLoginAt: sessionCtx.lastLoginAt?.toISOString() ?? null,
          };
        }
      }
    }

    return NextResponse.json({
      configured: config.configured,
      source: config.source,
      authenticated,
      admin,
    });
  } catch (error) {
    console.error('Admin auth status failed:', error);
    return NextResponse.json({ error: 'Unable to check admin status.' }, { status: 500 });
  }
}
