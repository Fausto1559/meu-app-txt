import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getLegalSupplierProfile } from '../_lib/legalProfile.js';

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const supplier = getLegalSupplierProfile();
  if (!supplier.ready || !supplier.profile) {
    return res.status(503).json({
      ok: false,
      error: 'Identificação pública do fornecedor ainda não está configurada.',
    });
  }

  // These are the supplier identity and contact fields intentionally configured
  // for public disclosure in the legal documents; never return unrelated env vars.
  return res.status(200).json({ ok: true, supplier: supplier.profile });
}
