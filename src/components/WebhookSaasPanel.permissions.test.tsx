import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(async () => ({
    data: { session: { access_token: 'permission-test-token' } },
    error: null,
  })),
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: mockGetSession,
    },
  },
}));

import { WebhookSaasPanel } from './WebhookSaasPanel';

const eventRecord = {
  id: 'event-permission-test',
  event_type: 'PAYMENT_CONFIRMED',
  provider_payment_id: 'payment-test',
  provider_subscription_id: null,
  processing_status: 'failed',
  attempts: 1,
  received_at: '2026-12-03T10:00:00.000Z',
  processed_at: null,
  last_error: 'Falha simulada para teste',
};

const jsonResponse = (payload: unknown) =>
  ({
    ok: true,
    json: async () => payload,
  }) as Response;

const createFetchMock = () =>
  vi.fn(async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);

    if (url === '/api/admin/webhook-events') {
      return jsonResponse({ ok: true, events: [eventRecord] });
    }

    if (url === '/api/admin/billing-reconciliation') {
      return jsonResponse({ ok: true, reservations: [] });
    }

    return jsonResponse({ ok: false, error: 'Rota nao esperada no teste.' });
  });

describe('WebhookSaasPanel — matriz de permissões P1.28.5', () => {
  let fetchMock: ReturnType<typeof createFetchMock>;

  const renderPanel = (
    adminRole: 'owner' | 'admin' | 'support' | 'analyst',
    showBillingControls = false,
  ) =>
    render(
      <WebhookSaasPanel
        adminRole={adminRole}
        showBillingControls={showBillingControls}
        todayISO="2026-12-03"
        onAddRecord={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

  beforeEach(() => {
    mockGetSession.mockClear();
    fetchMock = createFetchMock();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('owner consulta eventos, reservas e recebe todos os controles', async () => {
    renderPanel('owner');

    await screen.findByText('PAYMENT_CONFIRMED');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/webhook-events',
      expect.any(Object),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/billing-reconciliation',
      expect.any(Object),
    );

    expect(screen.getByRole('button', { name: /TESTAR CONEXÃO/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reprocessar falhas/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Auditar cliente/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reprocessar.*200 OK/i })).toBeInTheDocument();
    expect(await screen.findByText(/Nenhuma reserva pendente para conciliar/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /CONCILIAR COM ASAAS/i })).toBeEnabled();
  });

  it('exibe os controles de cobrança na rota diagnóstica mesmo enquanto a validação de papel está pendente; o backend continua responsável pela autorização', async () => {
    render(
      <WebhookSaasPanel
        adminRole={null}
        showBillingControls
        todayISO="2026-12-03"
        onAddRecord={vi.fn()}
        onNotify={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /TESTAR CONEXÃO/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /CONCILIAR COM ASAAS/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('admin consulta eventos; os comandos de cobrança aparecem, mas permanecem bloqueados', async () => {
    renderPanel('admin', true);

    await screen.findByText('PAYMENT_CONFIRMED');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/admin/webhook-events',
      expect.any(Object),
    );

    expect(screen.getByRole('button', { name: /Reprocessar falhas/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reprocessar.*200 OK/i })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: /TESTAR CONEXÃO/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /CONCILIAR COM ASAAS/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Auditar cliente/i })).not.toBeInTheDocument();

    expect(fetchMock.mock.calls.some(([url]) =>
      String(url) === '/api/admin/billing-reconciliation',
    )).toBe(false);
  });

  it.each(['support', 'analyst'] as const)(
    '%s vê os comandos no Perfil, mas não consulta dados nem pode executar operações',
    async (role) => {
      renderPanel(role, true);

      expect(
        screen.getByRole('heading', { name: /Recebimento e processamento de eventos Asaas/i }),
      ).toBeInTheDocument();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(mockGetSession).not.toHaveBeenCalled();

      expect(screen.queryByText('PAYMENT_CONFIRMED')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /TESTAR CONEXÃO/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /CONCILIAR COM ASAAS/i })).toBeDisabled();
      expect(screen.queryByRole('button', { name: /Auditar cliente/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Reprocessar/i })).not.toBeInTheDocument();

      expect(screen.getByRole('status')).toHaveTextContent(/restrito aos perfis owner e admin/i);
    },
  );
});