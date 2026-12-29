export default async function handler(_req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, private, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Allow', 'POST');

  return res.status(410).json({
    ok: false,
    error: 'Endpoint legado desativado. Utilize /api/webhook.',
  });
}
