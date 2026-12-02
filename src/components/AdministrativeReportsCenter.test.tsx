import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: { auth: { getSession: mockGetSession } },
}));

import AdministrativeReportsCenter from './AdministrativeReportsCenter';

describe('AdministrativeReportsCenter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'admin-token' } },
      error: null,
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => ({
      ok: true,
      json: async () => String(url).includes('/api/admin/audit-logs')
        ? {
            ok: true,
            logs: [{
              id: 'audit-1',
              admin_user_id: 'owner-uuid-12345678',
              action: 'admin_access_granted',
              resource: 'admin_memberships',
              resource_id: 'owner-uuid-12345678',
              result: 'success',
              request_id: 'req-test-123',
              created_at: '2026-12-02T14:54:42.833Z',
            }],
            page: { limit: 50, offset: 0, total: 187, hasMore: true },
          }
        : ({
        ok: true,
        period: { type: 'mensal', referenceDate: '2026-12-01', start: '2026-12-01', end: '2026-12-31' },
        summary: {
          registeredClients: 1,
          newAccounts: 1,
          newSubscriptions: 2,
          newSubscriptionValue: 49.8,
          plans: { essencial: 1, profissional: 1, pro: 0 },
          reservations: 1,
          canceledCheckoutAttempts: 2,
          activeSubscriptions: 2,
          pendingSubscriptions: 1,
          overdueSubscriptions: 0,
          canceledSubscriptions: 0,
          mrr: 49.8,
          paymentsReceivedCount: 2,
          paymentsReceivedGross: 49.8,
          paymentsReceivedNet: 48.4,
          accountStatusCounts: { trial: 1, active: 2, expired: 0, past_due: 0, suspended: 0 },
        },
        subscriptions: [],
        completeness: { complete: true, truncatedSources: [], counts: {} },
      }),
    })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads commercial report, switches to financial reports and back', async () => {
    render(
      <AdministrativeReportsCenter
        todayISO="2026-12-01"
        financeReports={<div>Relatórios financeiros já existentes</div>}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('Novas contratações')).toBeInTheDocument();
      expect(screen.getAllByText('R$ 49,80')).toHaveLength(2);
      expect(screen.getByText('01/12/2026 a 31/12/2026')).toBeInTheDocument();
      expect(screen.getByText('Tentativas de checkout canceladas')).toBeInTheDocument();
      expect(screen.getByText('Contas vinculadas a usuários com acesso administrativo ativo não entram nas métricas de clientes.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Relatórios financeiros' }));
    expect(screen.getByText('Relatórios financeiros já existentes')).toBeInTheDocument();
    expect(screen.getByText(/conta administrativa conectada/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Comercial · planos contratados' }));
    await waitFor(() => {
      expect(screen.getByText('Contratações por plano no período')).toBeInTheDocument();
    });
  });

  it('loads the owner-only audit trail and renders the latest events', async () => {
    render(
      <AdministrativeReportsCenter
        todayISO="2026-12-01"
        financeReports={<div>Relatórios financeiros já existentes</div>}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Auditoria administrativa' }));

    await waitFor(() => {
      expect(screen.getByText('Trilha de auditoria administrativa')).toBeInTheDocument();
      expect(screen.getByText('admin_access_granted')).toBeInTheDocument();
      expect(screen.getByText('187 eventos registrados')).toBeInTheDocument();
      expect(screen.getByText('Sucesso')).toBeInTheDocument();
    });

    expect(fetch).toHaveBeenCalledWith(
      '/api/admin/audit-logs?limit=50&offset=0',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: 'Bearer admin-token' },
      }),
    );
  });
});
