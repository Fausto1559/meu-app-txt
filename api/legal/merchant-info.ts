import { CURRENT_CONTRACT_VERSION, getMerchantDisclosure } from '../_lib/merchantDisclosure.js';

export default function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Method Not Allowed' });
  }

  const disclosure = getMerchantDisclosure();
  return res.status(200).json({
    ok: true,
    ...disclosure,
    contractVersion: CURRENT_CONTRACT_VERSION,
  });
}
