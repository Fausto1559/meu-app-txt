import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

const { mockGetSession } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: { auth: { getSession: mockGetSession } },
}));

import { WebhookSaasPanel } from './WebhookSaasPanel';

describe('WebhookSaasPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'admin-token' } },
      error: null,
    });
    vi.stubGlobal('fetch', vi.fn(async (url: string | URL | Request) => ({
      ok: true,
      json: async () => String(url).includes('/api/admin/webhook-events')
        ? {
            ok: true,
            events: [
              {
                id: 'evt-processed',
                event_type: 'SUBSCRIPTION_CREATED',
                provider_subscription_id: 'asaas-sub-processed',
                provider_payment_id: null,
                processing_status: 'processed',
                attempts: 1,
                received_at: '2026-12-02T12:00:00.000Z',
                processed_at: '2026-12-02T12:00:01.000Z',
                last_error: null,
              },
              {
                id: 'evt-failed',
                event_type: 'PAYMENT_CREATED',
                provider_subscription_id: 'asaas-sub-failed',
                provider_payment_id: 'asaas-pay-failed',
                processing_status: 'failed',
                attempts: 3,
                received_at: '2026-12-02T12:01:00.000Z',
                processed_at: null,
                last_error: 'Falha de teste',
              },
              {
                id: 'evt-processing',
                event_type: 'PAYMENT_RECEIVED',
                provider_subscription_id: 'asaas-sub-processing',
                provider_payment_id: 'asaas-pay-processing',
                processing_status: 'processing',
                attempts: 1,
                received_at: '2026-12-02T12:02:00.000Z',
                processed_at: null,
                last_error: null,
              },
              {
                id: 'evt-received',
                event_type: 'PAYMENT_CREATED',
                provider_subscription_id: null,
                provider_payment_id: 'asaas-pay-received',
                processing_status: 'received',
                attempts: 1,
                received_at: '2026-12-02T12:03:00.000Z',
                processed_at: null,
                last_error: null,
              },
            ],
          }
        : { ok: true, reservations: [] },
    })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows only Asaas as integrated and distinguishes webhook processing states accurately', async () => {
    render(
      <WebhookSaasPanel adminRole="owner"
        todayISO="2026-12-02"
        onAddRecord={vi.fn()}
        onNotify={vi.fn()}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('EVENTOS RECEBIDOS NO SANDBOX')).toBeInTheDocument();
      expect(screen.getByText('Processado · HTTP 200 OK')).toBeInTheDocument();
      expect(screen.getByText('Falha de processamento · HTTP 500')).toBeInTheDocument();
      expect(screen.getByText('Em processamento')).toBeInTheDocument();
      expect(screen.getByText('Recebido · aguardando processamento')).toBeInTheDocument();
    });

    expect(screen.getByText('Asaas Sandbox · Homologação')).toBeInTheDocument();
    expect(screen.getByText(/PAYMENT_\* e SUBSCRIPTION_\*/)).toBeInTheDocument();
    expect(screen.getByText('asaas-pay-failed')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pagamento Aprovado|Pagamento Recusado|Pagamento Estornado/ })).not.toBeInTheDocument();

    expect(screen.getByText('5 controles ativos · 1 pendência')).toBeInTheDocument();
    expect(screen.getByText(/EM VALIDAÇÃO: CSP em modo Report-Only/i)).toBeInTheDocument();
    expect(screen.getByRole('button', {
      name: /Auditar cliente, assinatura e cobranças \(somente leitura\)/,
    })).toBeInTheDocument();
    const leftActions = screen.getByRole('complementary', {
      name: 'Ações administrativas Asaas',
    });
    expect(within(leftActions).getByRole('button', { name: 'TESTAR CONEXÃO' })).toBeInTheDocument();
    expect(within(leftActions).getByRole('button', { name: /CONCILIAR/ })).toBeInTheDocument();

    const leftActions = screen.getByRole('complementary', {
      name: 'Ações administrativas Asaas',
    });
    expect(within(leftActions).getByRole('button', { name: 'TESTAR CONEXÃO' })).toBeInTheDocument();
    expect(within(leftActions).getByRole('button', { name: /CONCILIAR/ })).toBeInTheDocument();
  });
});
