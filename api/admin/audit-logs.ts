import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../_lib/adminAuth.js';
import { getAdminSupabase } from '../_lib/adminSupabase.js';

type QueryValue = string | string[] | undefined;
type VercelRequestWithQuery = VercelRequest & { query?: Record<string, QueryValue> };

function queryValue(value: QueryValue): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return null;
}

function parseInteger(value: string | null, fallback: number): number | null {
  if (value === null) return fallback;
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function jsonError(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return jsonError(res, 405, 'Method Not Allowed');
  }

  const authorization = await requireAdmin(req, ['owner']);
  if ('status' in authorization) {
    return jsonError(res, authorization.status, authorization.error);
  }

  const query = (req as VercelRequestWithQuery).query ?? {};
  const limit = parseInteger(queryValue(query.limit), 50);
  const offset = parseInteger(queryValue(query.offset), 0);

  if (limit === null || limit < 1 || limit > 100) {
    return jsonError(res, 400, 'Limite inválido. Informe um valor entre 1 e 100.');
  }
  if (offset === null || offset < 0 || offset > 100000) {
    return jsonError(res, 400, 'Deslocamento inválido.');
  }

  try {
    const { data, error, count } = await getAdminSupabase()
      .from('admin_audit_logs')
      .select('id,admin_user_id,action,resource,resource_id,result,request_id,created_at', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (error) {
      console.error('Falha ao consultar auditoria administrativa:', error.message);
      return jsonError(res, 503, 'Não foi possível consultar a auditoria administrativa.');
    }

    const logs = Array.isArray(data) ? data : [];
    const total = Number.isFinite(count) ? Number(count) : 0;

    return res.status(200).json({
      ok: true,
      logs,
      page: {
        limit,
        offset,
        total,
        hasMore: offset + logs.length < total,
      },
    });
  } catch (error) {
    console.error(
      'Serviço de auditoria administrativa indisponível:',
      error instanceof Error ? error.message : 'erro desconhecido',
    );
    return jsonError(res, 503, 'Serviço de auditoria administrativa temporariamente indisponível.');
  }
}
