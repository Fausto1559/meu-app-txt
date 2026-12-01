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
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      json: async () => ({
        ok: true,
        period: { type: 'mensal', referenceDate: '2026-12-01', start: '2026-12-01', end: '2026-12-31' },
        summary: {
          registeredClients: 3,
          newAccounts: 1,
          newSubscriptions: 2,
          newSubscriptionValue: 49.8,
          plans: { essencial: 1, profissional: 1, pro: 0 },
          reservations: 1,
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
      expect(screen.getByText('R$ 49,80')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Relatórios financeiros' }));
    expect(screen.getByText('Relatórios financeiros já existentes')).toBeInTheDocument();
    expect(screen.getByText(/conta administrativa conectada/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Comercial · planos contratados' }));
    await waitFor(() => {
      expect(screen.getByText('Contratações por plano no período')).toBeInTheDocument();
    });
  });
});
