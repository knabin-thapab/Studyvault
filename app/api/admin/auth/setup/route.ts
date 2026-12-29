import { NextResponse } from 'next/server';
import { setupFirstAdmin } from '../../../../../src/lib/admin-auth.ts';
import { checkRateLimit, hashClientIp } from '../../../../../src/lib/security.ts';

export async function POST(req: Request) {
  const ipHash = hashClientIp(req);
  const limit = checkRateLimit(`admin-setup:${ipHash}`, 10, 15 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many requests. Please wait ${limit.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  try {
    const body = await req.json();
    const email = typeof body?.email === 'string' ? body.email : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const displayName = typeof body?.displayName === 'string' ? body.displayName : '';
    const userAgent = req.headers.get('user-agent') ?? '';

    const result = await setupFirstAdmin({
      email,
      password,
      displayName,
      ipHash,
      userAgent,
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json(
      {
        token: result.token,
        expiresAt: result.expiresAt.toISOString(),
        admin: {
          email: result.admin.email,
          displayName: result.admin.displayName,
          source: result.admin.source,
          lastLoginAt: result.admin.lastLoginAt.toISOString(),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Admin setup route error:', error);
    return NextResponse.json({ error: 'Invalid setup request.' }, { status: 400 });
  }
}
