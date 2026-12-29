import { NextResponse } from 'next/server';
import { loginAdmin } from '../../../../../src/lib/admin-auth.ts';
import { checkRateLimit, hashClientIp } from '../../../../../src/lib/security.ts';

export async function POST(req: Request) {
  const ipHash = hashClientIp(req);
  const limit = checkRateLimit(`admin-login:${ipHash}`, 15, 10 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many login attempts. Please wait ${limit.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const email = typeof body?.email === 'string' ? body.email : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const userAgent = req.headers.get('user-agent') ?? '';

    const result = await loginAdmin({
      email,
      password,
      ipHash,
      userAgent,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      token: result.token,
      expiresAt: result.expiresAt.toISOString(),
      admin: {
        email: result.admin.email,
        displayName: result.admin.displayName,
        source: result.admin.source,
        lastLoginAt: result.admin.lastLoginAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Admin login route error:', error);
    return NextResponse.json({ error: 'Invalid login request.' }, { status: 400 });
  }
}
