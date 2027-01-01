import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({
      ok: false,
      error: 'Method Not Allowed',
    });
  }

  const authorization = await requireAdmin(req);

  if ('status' in authorization) {
    // This endpoint is an authenticated capability check used by every signed-in
    // user. A normal customer is not an exceptional HTTP failure: report an
    // explicit negative capability so the browser does not emit a console 403.
    // Administrative operations remain protected by requireAdmin on each route.
    if (authorization.status === 403) {
      return res.status(200).json({
        ok: true,
        isAdmin: false,
        admin: null,
      });
    }

    return res.status(authorization.status).json({
      ok: false,
      error: authorization.error,
    });
  }

  return res.status(200).json({
    ok: true,
    isAdmin: true,
    admin: {
      userId: authorization.userId,
      role: authorization.role,
    },
  });
}
