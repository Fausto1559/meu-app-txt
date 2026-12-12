import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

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

  it('separa cobranças recorrentes, independentes e candidatas por e-mail e sinaliza divergência de datas', async () => {
    const auditPayload = {
      ok: true,
      readOnly: true,
      conclusion: 'subscription_found',
      local: { account: { trialEndsAt: '2026-12-19T11:44:39.513566+00:00' } },
      remote: {
        counts: {
          customers: 2, subscriptions: 1, payments: 4,
          subscriptionPayments: 2, independentPayments: 1,
          emailCandidatePayments: 1, unmatchedPayments: 0,
        },
        searchComplete: true,
        incompleteSearches: [],
        customers: [
          { id: 'cus-local', localLinked: true, relationship: 'local_link_confirmed', subscriptionCount: 1, activeSubscriptionCount: 1, paymentCount: 3, receivedPaymentCount: 2, paymentStatuses: ['PENDING', 'RECEIVED'], searchComplete: true },
          { id: 'cus-email-only', localLinked: false, relationship: 'email_candidate_only', subscriptionCount: 0, activeSubscriptionCount: 0, paymentCount: 1, receivedPaymentCount: 1, paymentStatuses: ['RECEIVED'], searchComplete: true },
        ],
        subscriptions: [{
          id: 'sub-local', customerId: 'cus-local', status: 'ACTIVE', value: 19.9,
          billingType: 'PIX', cycle: 'MONTHLY', nextDueDate: '2027-02-19',
          localNextDueDate: '2027-01-19', scheduleMismatch: true,
          relationship: 'exact_reference_and_local_customer', exactExternalReferenceMatch: true,
        }],
        payments: [
          { id: 'pay-paid', status: 'RECEIVED', value: 19.9, billingType: 'PIX', dueDate: '2026-12-19', paymentDate: '2026-12-04', subscriptionId: 'sub-local', classification: 'subscription' },
          { id: 'pay-pending', status: 'PENDING', value: 19.9, billingType: 'PIX', dueDate: '2027-01-19', subscriptionId: 'sub-local', classification: 'subscription' },
          { id: 'pay-independent', status: 'RECEIVED', value: 5, billingType: 'PIX', dueDate: '2026-12-01', subscriptionId: null, classification: 'independent' },
          { id: 'pay-email', status: 'RECEIVED', value: 5, billingType: 'PIX', dueDate: '2026-12-01', subscriptionId: null, classification: 'email_candidate' },
        ],
      },
    };
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (url: string | URL | Request) => ({
      ok: true,
      json: async () => String(url).includes('/api/admin/asaas-readonly-audit')
        ? auditPayload
        : String(url).includes('/api/admin/webhook-events')
          ? { ok: true, events: [] }
          : { ok: true, reservations: [] },
    }) as Response);

    render(
      <WebhookSaasPanel adminRole="owner" todayISO="2026-12-12"
        onAddRecord={vi.fn()} onNotify={vi.fn()} />
    );

    fireEvent.click(await screen.findByRole('button', { name: /Auditar cliente, assinatura e cobranças/ }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/admin/asaas-readonly-audit',
        expect.objectContaining({
          method: 'GET',
          headers: { Authorization: 'Bearer admin-token' },
          cache: 'no-store',
        }),
      );
    });

    const subscriptionPaymentsCard = await screen.findByText('Cobranças de assinatura');
    expect(subscriptionPaymentsCard.parentElement).toHaveTextContent('2');
    expect(screen.getByText('Cobranças independentes')).toBeInTheDocument();
    expect(screen.getByText('Candidatas por e-mail')).toBeInTheDocument();
    const subscriptionClassificationLabels = screen.getAllByText(/Classificação: cobrança de assinatura/);
    expect(subscriptionClassificationLabels).toHaveLength(2);
    subscriptionClassificationLabels.forEach((label) => expect(label).toBeInTheDocument());
    expect(screen.getByText(/Classificação: cobrança independente/)).toBeInTheDocument();
    expect(screen.getByText(/Classificação: candidata por e-mail — não associada/)).toBeInTheDocument();
    expect(screen.getByText(/Próxima cobrança a gerar: 2027-02-19/)).toBeInTheDocument();
    expect(screen.getByText(/Vencimento da cobrança já emitida \\(pendente\\): 2027-01-19 · confirmado no Asaas/)).toBeInTheDocument();
    expect(screen.queryByText(/divergência local\/remota — não atualizada automaticamente/)).not.toBeInTheDocument();
    expect(screen.getByText(/todas as consultas confirmaram resultado completo/)).toBeInTheDocument();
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
  });
});
