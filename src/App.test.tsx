import React from 'react';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const {
  mockSupabaseAuth,
  mockInitialSession,
  mockSetAuthSession,
  mockCloudLoadError,
  mockCloudRecords,
  mockUpsertError,
  mockCloudMachines,
  mockMachineUpsertError,
  mockHoldCloudLoad,
  mockCloudLoadResolvers,
} = vi.hoisted(() => {
  const cloudLoadError = { current: false };
  const cloudRecords = { current: [] as any[] };
  const upsertError = { current: false };
  const cloudMachines = { current: [] as any[] };
  const machineUpsertError = { current: false };
  const holdCloudLoad = { current: false };
  const cloudLoadResolvers = { current: [] as Array<() => void> };
  const session = {
    access_token: 'test-access-token',
    user: { id: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', email: 'faustoefiscal@gmail.com' },
  };
  const initialSession = {
    current: session as { access_token: string; user: { id: string; email: string } } | null,
  };
  let authListener: ((event: string, session: { user: { id: string; email: string } } | null) => void) | null = null;
  const auth = {
    onAuthStateChange: vi.fn((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      authListener = callback;
      callback('INITIAL_SESSION', initialSession.current);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }),
    getSession: vi.fn(async () => ({ data: { session: initialSession.current }, error: null })),
    signInWithPassword: vi.fn(async () => {
      authListener?.('SIGNED_IN', session);
      return { data: { session }, error: null };
    }),
    signInWithOAuth: vi.fn(async () => ({ data: {}, error: null })),
    signInWithOtp: vi.fn(async () => ({ data: {}, error: null })),
    signUp: vi.fn(async () => ({ data: { user: { id: 'new-user', email: 'new-account@example.com' }, session: null }, error: null })),
    resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })),
    updateUser: vi.fn(async () => ({ data: { user: initialSession.current?.user ?? null }, error: null })),
    signOut: vi.fn(async () => {
      authListener?.('SIGNED_OUT', null);
      return { error: null };
    }),
  };
  return {
    mockSupabaseAuth: auth,
    mockInitialSession: initialSession,
    mockSetAuthSession: (event: string, nextSession: { user: { id: string; email: string } } | null) => {
      authListener?.(event, nextSession);
    },
    mockCloudLoadError: cloudLoadError,
    mockCloudRecords: cloudRecords,
    mockUpsertError: upsertError,
    mockCloudMachines: cloudMachines,
    mockMachineUpsertError: machineUpsertError,
    mockHoldCloudLoad: holdCloudLoad,
    mockCloudLoadResolvers: cloudLoadResolvers,
  };
});

vi.mock('./supabaseClient', () => {
  return {
    supabaseConfigurationReady: true,
    supabase: {
      auth: mockSupabaseAuth,
      rpc: vi.fn(async (name: string, args: any) => {
        if (name !== 'sync_financial_records_snapshot') {
          return { data: null, error: { message: 'unknown rpc' } };
        }
        if (mockUpsertError.current) {
          return { data: null, error: { message: 'database write unavailable' } };
        }
        mockCloudRecords.current = args.p_records;
        return { data: { ok: true, records: args.p_records.length }, error: null };
      }),
      from: vi.fn((table: string) => ({
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(async () => {
              if (mockHoldCloudLoad.current) {
                await new Promise<void>((resolve) => mockCloudLoadResolvers.current.push(resolve));
              }
              return {
                data: table === 'financial_records'
                  ? { records: mockCloudRecords.current }
                  : { machines: mockCloudMachines.current },
                error: mockCloudLoadError.current ? { message: 'database unavailable' } : null,
              };
            }),
          })),
        })),
        upsert: vi.fn(async (payload: any) => {
          if (table === 'financial_records') {
            if (mockUpsertError.current) {
              return { error: { message: 'database write unavailable' } };
            }
            mockCloudRecords.current = payload.records;
          }
          if (table === 'card_machines') {
            if (mockMachineUpsertError.current) {
              return { error: { message: 'machine database write unavailable' } };
            }
            mockCloudMachines.current = payload.machines;
          }
          return { error: null };
        }),
      })),
    },
  };
});

import App, { STORAGE_KEY_RECORDS, STORAGE_KEY_MACHINES } from './App';

describe('App.tsx - 100% Cobertura Total', () => {
  it('mostra a Landing Page na raiz mesmo quando existe sessão salva', async () => {
    window.history.replaceState({}, '', '/');
    window.localStorage.setItem('copiloto_lgpd_consent_v1:0d995f92-6d8f-4111-b8a6-a0c92e1eb596', new Date().toISOString());
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Mais clareza para o caixa\./i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entrar com o Google/i })).toBeInTheDocument();
    expect(screen.queryByText('Vendas Hoje')).not.toBeInTheDocument();
    expect(screen.queryByText('Acessar meu aplicativo')).not.toBeInTheDocument();
  });

  it('recupera a sessão persistida mesmo quando INITIAL_SESSION atrasa e ignora callback inicial obsoleto', async () => {
    window.history.replaceState({}, '', '/?app=1');
    window.localStorage.setItem('copiloto_lgpd_consent_v1:0d995f92-6d8f-4111-b8a6-a0c92e1eb596', new Date().toISOString());

    let delayedAuthCallback: ((event: string, session: any) => void) | null = null;
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: any) => void) => {
      delayedAuthCallback = callback;
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });

    const persistedSession = {
      access_token: 'test-access-token',
      user: { id: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', email: 'faustoefiscal@gmail.com' },
    };
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: persistedSession }, error: null });

    render(<App />);
    await waitForAppReady();
    expect(screen.queryByRole('heading', { name: /Mais clareza para o caixa\./i })).not.toBeInTheDocument();

    act(() => delayedAuthCallback?.('INITIAL_SESSION', null));
    expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
  });

  it('mantém a intenção ?app=1 e mostra login dedicado quando não existe sessão', async () => {
    window.history.replaceState({}, '', '/?app=1');
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    render(<App />);
    expect(await screen.findByTestId('dedicated-login-screen')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Mais clareza para o caixa\./i })).not.toBeInTheDocument();
    expect(window.location.search).toContain('app=1');
  });

  it('mantém o usuário autenticado no aplicativo ao carregar diretamente ?app=1', async () => {
    window.history.replaceState({}, '', '/?app=1');
    render(<App />);
    await waitForAppReady();
    expect(screen.queryByTestId('dedicated-login-screen')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Mais clareza para o caixa\./i })).not.toBeInTheDocument();
  });

  it('abre a experiência dedicada P.E.R. com atalhos reais para monitorar, recuperar e agir', async () => {
    render(<App />);
    await waitForAppReady();
    fireEvent.click(screen.getByRole('button', { name: /P\.E\.R\. Agora/i }));
    expect(screen.getByTestId('per-workspace')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Monitorar → Recuperar → Agir Agora/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /01 · Monitorar/i })).toHaveAttribute('href', '#per-monitorar');
    expect(screen.getByRole('link', { name: /02 · Recuperar/i })).toHaveAttribute('href', '#per-recuperar');
    expect(screen.getByRole('link', { name: /03 · Agir Agora/i })).toHaveAttribute('href', '#per-agir');
    expect(await screen.findByTestId('financial-radar-panel')).toBeInTheDocument();
    expect(await screen.findByTestId('fiado-recovery-panel')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Abrir Central de Ações P\.E\.R\./i })).toHaveAttribute('href', '#per-central-acoes');
    const recoveryNavigation = screen.getByRole('navigation', { name: /Ferramentas de recuperação/i });
    expect(within(recoveryNavigation).getByRole('link', { name: /Taxas da maquininha/i })).toHaveAttribute('href', '#per-card-fee-audit');
    expect(within(recoveryNavigation).getByRole('link', { name: /Recebíveis/i })).toHaveAttribute('href', '#per-receivables');
  });

  it('abre Fiado como módulo próprio sem retirar o controle integrado ao P.E.R.', async () => {
    render(<App />);
    await waitForAppReady();
    fireEvent.click(screen.getByTestId('nav-fiado'));
    expect(screen.getByTestId('fiado-workspace')).toBeInTheDocument();
    expect(await screen.findByTestId('fiado-recovery-panel')).toBeInTheDocument();
  });

  it('abre a Central SaaS pelo botão localizado dentro do Painel autenticado', async () => {
    render(<App />);

    await waitForAppReady();
    fireEvent.click(screen.getByTestId('open-admin-saas-reports'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Central Administrativa de Relatórios SaaS' })).toBeInTheDocument();
    });
  });

  it('mostra plano pago ativo e mantém visível a contagem do período gratuito original em Planos e contratação', async () => {
    const trialStartedAt = new Date(Date.now() - 20 * 86400000).toISOString();
    const trialEndsAt = new Date(Date.now() + 10 * 86400000).toISOString();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: true, json: async () => ({ ok: true, admin: { userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', role: 'owner' } }) };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return { ok: true, json: async () => ({
          ok: true,
          account: {
            accessStatus: 'active',
            trialStartedAt,
            trialEndsAt,
            remainingTrialDays: 10,
            planName: 'Essencial Básico',
            subscription: {
              id: 'subscription-1',
              planKey: 'essencial',
              planName: 'Essencial Básico',
              status: 'active',
              value: 19.9,
              billingType: 'PIX',
              nextDueDate: '2026-12-19',
              currentPeriodEnd: '2027-01-19T00:00:00.000Z',
              gatewayStatus: 'ACTIVE',
              providerSubscriptionId: 'sub-test-1',
              payment: { status: 'received', gatewayStatus: 'RECEIVED', value: 19.9, billingType: 'PIX', dueDate: '2026-12-19', paymentDate: '2026-12-04', invoiceUrl: null, providerPaymentId: 'pay-test-1' },
            },
          },
        }) };
      }
      if (url === '/api/webhooks') return { ok: true, json: async () => ({ ok: true, compromised: false }) };
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);
    await waitForAppReady();

    await waitFor(() => expect(screen.getByTestId('billing-active-plan')).toHaveTextContent('Plano Ativo: Essencial Básico'));
    expect(screen.getByTestId('billing-summary')).toBeVisible();
    expect(screen.getByTestId('billing-subscription-status')).toHaveTextContent('Assinatura: Ativa');
    expect(screen.getByTestId('billing-payment-status')).toHaveTextContent('Cobrança: Recebida');
    expect(screen.getByTestId('billing-original-trial')).toHaveTextContent('Período gratuito original: restam 10 dias');

    fireEvent.click(screen.getByRole('button', { name: /Planos e contratação/i }));

    expect(await screen.findByText('Assinatura ativa nesta conta')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fechar planos' })).toBeVisible();
    expect(within(screen.getByRole('main', { name: 'Escolha seu plano' })).getByText('Essencial Básico')).toBeInTheDocument();
    expect(screen.getByText('Dia 21/30 · Restam 10 dias')).toBeInTheDocument();
    expect(screen.getByText('De ' + new Date(trialStartedAt).toLocaleDateString('pt-BR') + ' até ' + new Date(trialEndsAt).toLocaleDateString('pt-BR'))).toBeInTheDocument();
    expect(screen.getByText(/O pagamento consta como confirmado/)).toBeInTheDocument();
    expect(screen.getByText(/19\/01\/2027/)).toBeInTheDocument();
    const activePlanButtons = within(screen.getByRole('main', { name: 'Escolha seu plano' })).getAllByRole('button', { name: 'Assinatura já ativa' });
    expect(activePlanButtons).toHaveLength(3);
    activePlanButtons.forEach((button) => expect(button).toBeDisabled());
  });

  it('remove ADM WEBHOOK de Perfil e mantém Conexões e Conciliação na navegação administrativa do owner', async () => {
    render(<App />);
    await waitForAppReady();

    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.queryByRole('button', { name: /Acessar Versão Administrador \(Webhooks SaaS\)/i })).not.toBeInTheDocument();
    expect(screen.queryByText('ADM WEBHOOK')).not.toBeInTheDocument();

    const adminNavigation = screen.getByRole('navigation', { name: 'Controles administrativos' });
    expect(within(adminNavigation).getByTestId('admin-nav-webhooks')).toBeInTheDocument();
    expect(within(adminNavigation).getByTestId('admin-nav-escala')).toBeInTheDocument();
    expect(within(adminNavigation).getByTestId('admin-nav-relatorios-saas')).toBeInTheDocument();
    fireEvent.click(within(adminNavigation).getByTestId('admin-nav-webhooks'));
    await screen.findByRole('heading', { name: /Conexões e Conciliação Asaas · Homologação/i });

    const leftActions = await screen.findByRole('complementary', { name: 'Ações administrativas Asaas' });
    expect(within(leftActions).getByRole('button', { name: 'TESTAR CONEXÃO' })).toBeInTheDocument();
    expect(within(leftActions).getByRole('button', { name: 'CONCILIAR COM ASAAS' })).toBeInTheDocument();
  });

  it('bloqueia a Central do Contador com dados da conta anterior durante troca de identidade', async () => {
    render(<App />);
    await waitForAppReady();
    fireEvent.click(screen.getByRole('button', { name: /Fechamento Diário/i }));
    await waitFor(() => expect(screen.getAllByText('R$ 100,00').length).toBeGreaterThan(0));

    mockHoldCloudLoad.current = true;
    mockCloudRecords.current = [];
    mockCloudMachines.current = [];
    localStorage.setItem(
      'copiloto_lgpd_consent_v1:6f29f4b8-be6a-4740-b749-28febe528f31',
      'TEST_ENV_AUTO_CONSENT',
    );
    const previousFetch = globalThis.fetch;
    let serverAcceptanceRecorded = false;
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('initial-legal-acceptance')) {
        if (init?.method === 'POST') serverAcceptanceRecorded = true;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            accepted: serverAcceptanceRecorded,
            acceptance: serverAcceptanceRecorded
              ? { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' }
              : null,
          }),
        };
      }
      return previousFetch(url, init);
    }));
    act(() => {
      mockSetAuthSession('SIGNED_IN', {
        user: {
          id: '6f29f4b8-be6a-4740-b749-28febe528f31',
          email: 'second-account@example.com',
        },
      });
    });
    expect(await screen.findByRole('heading', {
      name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
    })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmação obrigatória dos documentos/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar documentos e continuar/i }));
    await waitFor(() => expect(mockCloudLoadResolvers.current.length).toBe(2));
    fireEvent.click(await screen.findByRole('button', { name: /Central do Contador/i }));
    expect(screen.getByText(/aguarda a sincronização dos lançamentos desta conta/i)).toBeInTheDocument();
    expect(screen.queryAllByText('R$ 100,00')).toHaveLength(0);

    act(() => {
      mockCloudLoadResolvers.current.forEach((resolve) => resolve());
      mockCloudLoadResolvers.current = [];
    });
    await waitFor(() => {
      expect(screen.queryByText(/aguarda a sincronização dos lançamentos desta conta/i)).not.toBeInTheDocument();
    });
  });

  const waitForAppReady = async () => {
    await waitFor(() => {
      expect(screen.getByTestId('open-admin-saas-reports')).toBeInTheDocument();
      expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
    });
  };

  it('abre Conexões e Conciliação diretamente pela navegação principal do owner', async () => {
    render(<App />);
    await waitForAppReady();

    fireEvent.click(await screen.findByRole('button', {
      name: /Conexões e Conciliação Asaas/i,
    }));

    await screen.findByRole('heading', {
      name: /Conexões e Conciliação Asaas · Homologação/i,
    });
    expect(await screen.findByRole('button', { name: /TESTAR CONEXÃO/i })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /Auditar cliente, assinatura e cobranças \(somente leitura\)/i })).toBeInTheDocument();
  });

  it('não exibe nem libera Conexões e Conciliação para usuário comum durante o teste grátis de 30 dias', async () => {
    const customerId = '4b2a7c10-9d35-4f61-ae27-2e80a15c0001';
    window.history.replaceState({}, '', '/?app=1');
    localStorage.setItem(
      `copiloto_lgpd_consent_v1:${customerId}`,
      'TEST_ENV_AUTO_CONSENT',
    );
    mockInitialSession.current = {
      access_token: 'customer-access-token',
      user: { id: customerId, email: 'cliente@example.com' },
    };

    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: false, json: async () => ({ ok: false, error: 'perfil sem privilégio administrativo' }) };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: {
              accessStatus: 'trial',
              trialStartedAt: new Date().toISOString(),
              planName: null,
            },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);
    expect(await screen.findByText('Vendas Hoje')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /Conexões e Conciliação Asaas/i })).not.toBeInTheDocument();
      expect(screen.queryByTestId('open-webhooks-reconciliation')).not.toBeInTheDocument();
      expect(screen.queryByRole('region', {
        name: /Acesso rápido às conexões e conciliação Asaas/i,
      })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', {
        name: /Conexões e Conciliação Asaas · Homologação/i,
      })).not.toBeInTheDocument();
    });
  });

  it('preserva o link direto para Conexões e Conciliação durante a validação do owner', async () => {
    window.history.replaceState({}, '', '/?tab=webhooks');
    render(<App />);

    await screen.findByRole('heading', {
      name: /Conexões e Conciliação Asaas · Homologação/i,
    });
    expect(await screen.findByRole('button', { name: /TESTAR CONEXÃO/i })).toBeInTheDocument();
  });

  it('bloqueia a rota direta de Conexões e Conciliação quando a validação administrativa falha', async () => {
    window.history.replaceState({}, '', '/?tab=webhooks');
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: false, json: async () => ({ ok: false, error: 'validação temporariamente indisponível' }) };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: {
              accessStatus: 'trial',
              trialStartedAt: new Date().toISOString(),
              planName: null,
            },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    expect(await screen.findByText('Vendas Hoje')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('heading', {
        name: /Conexões e Conciliação Asaas · Homologação/i,
      })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Conexões e Conciliação Asaas/i })).not.toBeInTheDocument();
      expect(screen.queryByTestId('open-webhooks-reconciliation')).not.toBeInTheDocument();
      expect(screen.queryByRole('region', {
        name: /Acesso rápido às conexões e conciliação Asaas/i,
      })).not.toBeInTheDocument();
    });
  });

  beforeEach(() => {
    window.history.replaceState({}, '', '/?app=1');
    mockInitialSession.current = {
      access_token: 'test-access-token',
      user: { id: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', email: 'faustoefiscal@gmail.com' },
    };
    mockCloudLoadError.current = false;
    mockUpsertError.current = false;
    mockCloudMachines.current = [];
    mockMachineUpsertError.current = false;
    mockHoldCloudLoad.current = false;
    mockCloudLoadResolvers.current = [];
    mockSupabaseAuth.getSession.mockReset().mockResolvedValue({
      data: {
        session: {
          access_token: 'test-access-token',
          user: { id: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', email: 'faustoefiscal@gmail.com' },
        },
      },
      error: null,
    });
    const today = new Date().toISOString().slice(0, 10);
    mockCloudRecords.current = [
      { id: 'test-sale', type: 'vendas', title: 'Venda de teste', entityName: 'Cliente teste', grossAmount: 100, feeAmount: 0, netAmount: 100, date: today, time: '09:00', paymentMethod: 'pix', status: 'confirmado', subcategory: 'Pix' },
      { id: 'test-receivable', type: 'receber', title: 'Recebimento de teste', entityName: 'Cliente teste', grossAmount: 200, feeAmount: 0, netAmount: 200, date: today, time: '10:00', paymentMethod: 'boleto', status: 'pendente', subcategory: 'Clientes' },
      { id: 'test-payable', type: 'pagar', title: 'Pagamento de teste', entityName: 'Fornecedor teste', grossAmount: 50, feeAmount: 0, netAmount: 50, date: today, time: '11:00', paymentMethod: 'pix', status: 'confirmado', subcategory: 'Fornecedores' },
    ];
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(
      'copiloto_lgpd_consent_v1:0d995f92-6d8f-4111-b8a6-a0c92e1eb596',
      'TEST_ENV_AUTO_CONSENT',
    );
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/webhooks') {
        return { ok: true, json: async () => ({ ok: true, compromised: false }) };
      }
      if (url === '/api/admin/me') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            admin: { userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', role: 'owner' },
          }),
        };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: { accessStatus: 'trial', trialStartedAt: new Date().toISOString(), planName: null },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));
    vi.spyOn(window, 'open').mockImplementation(() => null);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: vi.fn(() => 'blob:mock'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: vi.fn(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  it('mostra o Painel administrativo mesmo quando a validação de cobrança está indisponível para o owner confirmado', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return {
          ok: true,
          json: async () => ({ ok: true, admin: { userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', role: 'owner' } }),
        };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: false,
          json: async () => ({ ok: false, error: 'Serviço de cobrança temporariamente indisponível.' }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('admin-nav-escala')).toBeInTheDocument();
      expect(screen.getByTestId('admin-nav-relatorios-saas')).toBeInTheDocument();
    });
    expect(screen.getByText(/Validação temporariamente indisponível/i)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('admin-nav-relatorios-saas'));
    expect(await screen.findByRole('heading', { name: /Central Administrativa de Relatórios SaaS/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Relatórios financeiros/i }));
    expect(await screen.findByTestId('admin-finance-reports-locked')).toHaveTextContent(/assinatura ativa confirmada pelo servidor/i);
    expect(screen.queryByText('Vendas Hoje')).not.toBeInTheDocument();
  });

  it('mantém o acesso administrativo do owner quando a assinatura está expirada, sem liberar o estado pago', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return {
          ok: true,
          json: async () => ({ ok: true, admin: { userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', role: 'owner' } }),
        };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: { accessStatus: 'expired', trialStartedAt: new Date().toISOString(), planName: null },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    expect(await screen.findByTestId('trial-expired-paywall')).toBeInTheDocument();
    expect(screen.getByTestId('admin-nav-escala')).toBeInTheDocument();
    expect(screen.getByTestId('admin-nav-relatorios-saas')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('admin-nav-relatorios-saas'));
    expect(await screen.findByRole('heading', { name: /Central Administrativa de Relatórios SaaS/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Relatórios financeiros/i }));
    expect(await screen.findByTestId('admin-finance-reports-locked')).toHaveTextContent(/papel administrativo não substitui/i);
    expect(screen.queryByText('Vendas Hoje')).not.toBeInTheDocument();
    expect(screen.queryByText(/Período Gratuito de 30 Dias Encerrado/i)).not.toBeInTheDocument();
  });

  it('bloqueia todas as áreas operacionais, inclusive Central do Contador, no 31º dia para usuário comum', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: false, json: async () => ({ ok: false, error: 'Não autorizado.' }) };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: {
              accessStatus: 'expired',
              trialStartedAt: '2026-11-01T00:00:00.000Z',
              trialEndsAt: '2026-12-01T00:00:00.000Z',
              planName: null,
            },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    expect(await screen.findByTestId('trial-expired-paywall')).toBeInTheDocument();
    expect(screen.getByTestId('expired-features-notice')).toHaveTextContent(/Central do Contador/);
    expect(screen.getByTestId('expired-features-notice')).toHaveTextContent(/P\.E\.R\./);
    expect(screen.queryByText('Vendas Hoje')).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-contador')).toBeInTheDocument();
    expect(screen.getByTestId('nav-painel')).toHaveTextContent('🔒');
    expect(screen.getByRole('button', { name: /Escolher Essencial/i })).toBeInTheDocument();
    expect(screen.queryByTestId('open-admin-saas-reports')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Acessar cobrança, regularização e exportar meus dados/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Acessar cobrança, regularização e exportar meus dados/i }));
    expect(screen.queryByTestId('trial-expired-paywall')).not.toBeInTheDocument();
    expect(screen.getByTestId('nav-perfil')).toBeInTheDocument();
    expect(screen.getByTestId('nav-per')).toBeInTheDocument();
    expect(screen.getByTestId('nav-contador')).toHaveAttribute('title', expect.stringMatching(/assinatura expirada/i));
    expect(screen.getByRole('heading', { name: /Perfil da Empresa & Preferências de Relatório/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar lançamentos e simulações/i })).toBeInTheDocument();
    expect(screen.queryByText(/Restaurar \/ Sincronizar Backup/i)).not.toBeInTheDocument();
  });

  it('não exibe a Central administrativa quando /api/admin/me falha, mesmo para o e-mail conhecido', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: false, json: async () => ({ ok: false, error: 'temporariamente indisponível' }) };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return { ok: true, json: async () => ({
          ok: true,
          account: { accessStatus: 'trial', trialStartedAt: new Date().toISOString(), planName: null },
        }) };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('open-admin-saas-reports')).not.toBeInTheDocument();
  });

  it('não exibe a Central para papel admin sem papel owner', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            admin: { userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596', role: 'admin' },
          }),
        };
      }
      if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return { ok: true, json: async () => ({
          ok: true,
          account: { accessStatus: 'trial', trialStartedAt: new Date().toISOString(), planName: null },
        }) };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('open-admin-saas-reports')).not.toBeInTheDocument();
    expect(screen.queryByTestId('admin-nav-escala')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.queryByRole('button', {
      name: /Relatórios SaaS/i,
    })).not.toBeInTheDocument();
  });

  it.each(['support', 'analyst'] as const)(
    'integra o papel %s ao App sem liberar operacoes privilegiadas',
    async (role) => {
      const fetchMock = vi.fn(async (url: string) => {
        if (url === '/api/admin/me') {
          return {
            ok: true,
            json: async () => ({
              ok: true,
              admin: {
                userId: '0d995f92-6d8f-4111-b8a6-a0c92e1eb596',
                role,
              },
            }),
          };
        }

        if (url === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
          return {
            ok: true,
            json: async () => ({
              ok: true,
              account: {
                accessStatus: 'trial',
                trialStartedAt: new Date().toISOString(),
                planName: null,
              },
            }),
          };
        }

        return {
          ok: false,
          json: async () => ({ ok: false }),
        };
      });

      vi.stubGlobal('fetch', fetchMock);

      render(<App />);

      await waitFor(() => {
        expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));

      expect(screen.queryByRole('button', {
        name: /Acessar Versão Administrador \(Webhooks SaaS\)/i,
      })).not.toBeInTheDocument();
      expect(screen.queryByText('ADM WEBHOOK')).not.toBeInTheDocument();

      expect(
        screen.queryByRole('button', { name: /Escala & Uso/i }),
      ).not.toBeInTheDocument();

      fireEvent.click(await screen.findByRole('button', {
        name: /Conexões e Conciliação Asaas/i,
      }));

      await screen.findByRole('heading', {
        name: /Recebimento e processamento de eventos Asaas/i,
      });

      expect(screen.getByText(/restrito aos perfis owner e admin/i)).toBeInTheDocument();

      expect(screen.queryByText('PAYMENT_CONFIRMED')).not.toBeInTheDocument();

      const privilegedRoutes = [
        '/api/admin/webhook-events',
        '/api/admin/billing-reconciliation',
        '/api/admin/billing-health?diagnostic=3',
        '/api/admin/asaas-readonly-audit',
      ];

      for (const route of privilegedRoutes) {
        expect(
          fetchMock.mock.calls.some(([url]) => url === route),
        ).toBe(false);
      }
    },
  );

  it('limpa imediatamente o painel e as permissoes no evento SIGNED_OUT', async () => {
    render(<App />);

    await waitForAppReady();

    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }));
    expect(screen.queryByRole('button', {
      name: /Acessar Versão Administrador \(Webhooks SaaS\)/i,
    })).not.toBeInTheDocument();
    expect(screen.queryByText('ADM WEBHOOK')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', {
      name: /Conexões e Conciliação Asaas/i,
    }));

    await screen.findByRole('heading', {
      name: /Recebimento e processamento de eventos Asaas/i,
    });

    await act(async () => {
      await mockSupabaseAuth.signOut();
    });

    await waitFor(() => {
      expect(
        screen.queryByRole('button', {
          name: /Acessar Versão Administrador \(Webhooks SaaS\)/i,
        }),
      ).not.toBeInTheDocument();

      expect(
        screen.queryByRole('heading', {
          name: /Recebimento e processamento de eventos Asaas/i,
        }),
      ).not.toBeInTheDocument();

      expect(
        screen.queryByRole('button', {
          name: /Escala & Uso/i,
        }),
      ).not.toBeInTheDocument();
    });
  });
  it('mantém a Landing Page pública sem o botão redundante e com login direto por Google/e-mail', async () => {
    window.history.replaceState({}, '', '/');
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Mais clareza para o caixa\./i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entrar com o Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enviar link seguro por e-mail/i })).toBeInTheDocument();
    expect(screen.queryByText('Acessar meu aplicativo')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Acesso administrativo|Central Administrativa de Relatórios SaaS/i })).not.toBeInTheDocument();
  });

  it('abre diretamente o painel em ?app=1 para sessão autenticada', async () => {
    window.history.replaceState({}, '', '/?app=1');
    render(<App />);
    await waitForAppReady();
    expect(screen.queryByRole('heading', { name: /Mais clareza para o caixa\./i })).not.toBeInTheDocument();
    expect(screen.queryByText('Vendas Hoje')).toBeInTheDocument();
    expect(screen.queryByText('Acessar meu aplicativo')).not.toBeInTheDocument();
  });

  it('oferece nova tentativa quando a nuvem falha ao carregar os dados financeiros', async () => {
    mockCloudLoadError.current = true;
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Não foi possível carregar os dados financeiros desta conta.',
      );
      expect(screen.queryByText('Vendas Hoje')).not.toBeInTheDocument();
    });

    mockCloudLoadError.current = false;
    fireEvent.click(screen.getByRole('button', { name: /Tentar sincronizar novamente/i }));

    await waitFor(() => {
      expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();
    });
  });

  it('1 - inicializa sem e com localStorage, alterna períodos, cards KPI, exportação CSV e fechamento do toast', async () => {
    
    const { unmount } = render(<App />);
    await waitForAppReady();
    await waitFor(() => {
      expect(localStorage.getItem(STORAGE_KEY_RECORDS)).toBeTruthy();
      expect(localStorage.getItem(STORAGE_KEY_MACHINES)).toBeTruthy();
    });
    unmount();

    render(<App />);
    await waitForAppReady();

    if (screen.queryByPlaceholderText(/Digite sua senha/i)) { fireEvent.submit(screen.getByPlaceholderText(/Digite sua senha/i).closest('form')!); }
    fireEvent.click(
      screen.getAllByRole('button', { name: /Relatório Semanal/i })[0]
    );
    expect(screen.getByText('Vendas Semana')).toBeInTheDocument();

    fireEvent.click(
      screen.getAllByRole('button', { name: /Relatório Mensal/i })[0]
    );
    expect(screen.getByText('Vendas Mês')).toBeInTheDocument();

    fireEvent.click(
      screen.getAllByRole('button', { name: /Relatório Diário/i })[0]
    );
    expect(screen.getByText('Vendas Hoje')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('kpi-card-vendas'));
    fireEvent.click(screen.getByTestId('kpi-card-receber'));
    fireEvent.click(screen.getByTestId('kpi-card-pagar'));
    fireEvent.click(screen.getByTestId('kpi-card-saldo'));
    fireEvent.click(
      screen.getByRole('button', { name: /Ver Relatórios Completos/i })
    );

    fireEvent.click(screen.getByRole('button', { name: /Exportar Diário/i }));

    fireEvent.click(screen.getByTitle('Apagar Vendas (Diário)'));
    await waitFor(() => {
      expect(screen.getByText(/apagado e confirmado na nuvem/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTitle('Fechar aviso'));

    fireEvent.click(screen.getByTitle('Apagar A Receber (Diário)'));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(1);
    });

    fireEvent.click(screen.getByTitle('Apagar A Pagar (Diário)'));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(0);
    });
    await waitFor(() => {
      expect(screen.getByText(/apagado e confirmado na nuvem/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Desfazer Exclusão/i }));
    await waitFor(() => {
      expect(screen.getByText(/lançamentos anteriores foram restaurados/i)).toBeInTheDocument();
    });

    const saldoCard = screen.getByTestId('kpi-card-saldo');
    const clearSaldoBtn = within(saldoCard).getByTitle(
      /Apagar \/ Excluir valor de Vendas/i
    );
    fireEvent.click(clearSaldoBtn);
    await waitFor(() => {
      expect(screen.getByText(/apagado e confirmado na nuvem/i)).toBeInTheDocument();
    });
  }, 90000);

  it('2 - zera, confirma no Supabase, desfaz, carrega 27 exemplos identificados e recupera após remontar', async () => {
    const { unmount } = render(<App />);
    await waitForAppReady();

    fireEvent.click(screen.getByRole('button', { name: /Zerar Todos os Campos/i }));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(0);
      expect(screen.getByRole('button', { name: /Carregar Dados de Exemplo/i })).toBeEnabled();
    });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY_RECORDS) || 'null')).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: /Desfazer Exclusão/i }));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(3);
      expect(screen.getByRole('button', { name: /Zerar Todos os Campos/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Zerar Todos os Campos/i }));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(0);
      expect(screen.getByRole('button', { name: /Carregar Dados de Exemplo/i })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: /Carregar Dados de Exemplo/i }));
    await waitFor(() => {
      expect(mockCloudRecords.current).toHaveLength(27);
      expect(screen.getByText(/DADOS DE DEMONSTRAÇÃO/i)).toBeInTheDocument();
    });

    const counts = mockCloudRecords.current.reduce((acc: Record<string, number>, record: any) => {
      acc[record.type] = (acc[record.type] || 0) + 1;
      return acc;
    }, {});
    expect(counts).toEqual({ vendas: 12, receber: 7, pagar: 8 });
    expect(mockCloudRecords.current.every((record: any) => record.isDemo === true)).toBe(true);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY_RECORDS) || '[]')).toHaveLength(27);

    unmount();
    render(<App />);
    await waitForAppReady();
    await waitFor(() => {
      expect(screen.getByText(/DADOS DE DEMONSTRAÇÃO/i)).toBeInTheDocument();
      expect(mockCloudRecords.current).toHaveLength(27);
    });
  }, 90000);

  it('3 - não altera a interface nem o cache quando o Supabase rejeita o zeramento', async () => {
    render(<App />);
    await waitForAppReady();
    await waitFor(() => {
      expect(JSON.parse(localStorage.getItem(STORAGE_KEY_RECORDS) || '[]')).toHaveLength(3);
    });
    const previousRecords = JSON.parse(localStorage.getItem(STORAGE_KEY_RECORDS) || '[]');
    mockUpsertError.current = true;

    fireEvent.click(screen.getByRole('button', { name: /Zerar Todos os Campos/i }));
    await waitFor(() => {
      expect(screen.getByText(/Não foi possível confirmar a gravação no servidor/i)).toBeInTheDocument();
    });

    expect(mockCloudRecords.current).toHaveLength(3);
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY_RECORDS) || '[]')).toEqual(previousRecords);
    expect(screen.getByRole('button', { name: /Zerar Todos os Campos/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Carregar Dados de Exemplo/i })).not.toBeInTheDocument();
  }, 90000);

  it('4 - mantém ações críticas desabilitadas enquanto a nuvem não terminou de carregar', async () => {
    mockHoldCloudLoad.current = true;
    render(<App />);

    await waitFor(() => {
      expect(screen.getByTestId('open-admin-saas-reports')).toBeInTheDocument();
      expect(screen.getByText(/Sincronizando os dados financeiros desta conta/i)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Zerar Todos os Campos/i })).not.toBeInTheDocument();
      expect(mockCloudLoadResolvers.current.length).toBeGreaterThanOrEqual(2);
    });

    mockHoldCloudLoad.current = false;
    mockCloudLoadResolvers.current.splice(0).forEach((resolve) => resolve());
    await waitForAppReady();
    expect(screen.getByRole('button', { name: /Zerar Todos os Campos/i })).toBeEnabled();
  }, 90000);

  // The machine controls are simulations only; they do not connect to external acquirers.
  it('5 - abre e fecha modais de Novo Lançamento e Maquininhas, desconecta maquininhas e simula lote', async () => {
    render(<App />);
    await waitForAppReady();

    fireEvent.click(
      screen.getAllByRole('button', { name: /Novo Lançamento/i })[0]
    );
    fireEvent.click(await screen.findByRole('button', { name: /Cancelar/i }));

    fireEvent.click(
      screen.getAllByRole('button', { name: /Novo Lançamento/i })[0]
    );
    const descInput = await screen.findByPlaceholderText(/Ex: Venda Kit Produtos/i);
    fireEvent.change(descInput, { target: { value: 'Venda Teste App' } });
    const valInput = screen.getByPlaceholderText('0,00');
    fireEvent.change(valInput, { target: { value: '150' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Salvar Lançamento/i })
    );
    await waitFor(() => {
      expect(mockCloudRecords.current.some((record: any) => record.title === 'Venda Teste App')).toBe(true);
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Configurar Taxas da Maquininha/i })
    );

    const disconnectBtns = await screen.findAllByRole('button', {
      name: 'Pausar simulação',
    });
    fireEvent.click(disconnectBtns[0]);
    await waitFor(() => {
      expect(mockCloudMachines.current.filter((machine: any) => machine.connected)).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: 'Pausar simulação' })).toHaveLength(1);
    });

    fireEvent.click(screen.getAllByRole('button', { name: 'Pausar simulação' })[0]);
    await waitFor(() => {
      expect(mockCloudMachines.current.every((machine: any) => !machine.connected)).toBe(true);
      expect(screen.getByText('Nenhuma maquininha conectada')).toBeInTheDocument();
    });

    const connectBtns = screen.getAllByRole('button', {
      name: 'Ativar simulação',
    });
    fireEvent.click(connectBtns[0]);
    await waitFor(() => {
      expect(mockCloudMachines.current.some((machine: any) => machine.connected)).toBe(true);
      expect(screen.getAllByRole('button', { name: 'Pausar simulação' })).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Concluído' }));

    fireEvent.click(
      screen.getByRole('button', { name: /Configurar Taxas da Maquininha/i })
    );
    expect(screen.getAllByRole('button', { name: /Gerar lote fictício \(R\$ 540\)/i })).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: /Gerar lote fictício \(R\$ 540\)/i })[0]);
    await waitFor(() => {
      const generatedSimulationRecords = mockCloudRecords.current.filter((record: any) =>
        record.title.includes('SIMULAÇÃO —')
      );
      expect(generatedSimulationRecords).toHaveLength(2);
      expect(generatedSimulationRecords.every((record: any) => record.isDemo === true)).toBe(true);
      expect(generatedSimulationRecords.map((record: any) => record.type).sort()).toEqual(['receber', 'vendas']);
    });
    expect(screen.getByText(/DADOS DE DEMONSTRAÇÃO:/)).toBeInTheDocument();
    expect(screen.getByText(/Não veio da operadora/)).toBeInTheDocument();
  }, 90000);

  it('mantém a configuração anterior quando o Supabase rejeita a gravação de uma simulação', async () => {
    render(<App />);
    await waitForAppReady();

    expect(mockCloudMachines.current).toHaveLength(6);
    const persistedMachinesBefore = JSON.stringify(mockCloudMachines.current);
    const localMachinesBefore = localStorage.getItem(STORAGE_KEY_MACHINES);
    expect(localMachinesBefore).toBe(persistedMachinesBefore);

    // A falha é ativada depois da inicialização padrão confirmada no Supabase.
    mockMachineUpsertError.current = true;
    fireEvent.click(screen.getByRole('button', { name: /Configurar Taxas da Maquininha/i }));
    expect(await screen.findAllByRole('button', { name: 'Pausar simulação' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Pausar simulação' })[0]);

    await waitFor(() => {
      expect(screen.getByText(/Não foi possível confirmar a gravação das simulações no Supabase/i)).toBeInTheDocument();
    });
    expect(JSON.stringify(mockCloudMachines.current)).toBe(persistedMachinesBefore);
    expect(localStorage.getItem(STORAGE_KEY_MACHINES)).toBe(localMachinesBefore);
    expect(screen.getAllByRole('button', { name: 'Pausar simulação' })).toHaveLength(2);
  }, 90000);

  it('6 - navega pelas abas, executa Logout e retorna à Landing Page pública', async () => {
    render(<App />);
    await waitForAppReady();

    expect(screen.getByTestId('open-admin-saas-reports')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('open-admin-saas-reports'));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Central Administrativa de Relatórios SaaS' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Calculadora/i }));
    fireEvent.click(screen.getByRole('button', { name: /Fechamento Diário/i }));
    fireEvent.click(screen.getByRole('button', { name: /Central do Contador/i }));

    fireEvent.click(screen.getByRole('button', { name: /Taxas e extratos/i }));
    expect(screen.getByRole('heading', { name: /Auditoria por extratos — sem Open Finance/i })).toBeInTheDocument();
    expect(screen.getByText(/contrato da maquininha e o extrato operacional exportado/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Indisponível' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Abrir Radar Financeiro/i }));
    await waitFor(() => {
      expect(screen.getByTestId('financial-radar-panel')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ver Relatórios Completos/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Central de Relatórios: Diário, Semanal e Mensal/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    expect(screen.queryByRole('button', { name: /Restaurar Dados de Demonstração/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Limpar Todos os Dados/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: /Copiloto Financeiro/i }));
    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    fireEvent.click(screen.getByRole('button', { name: /Sair da Conta/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Mais clareza para o caixa\./i })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Entrar com o Google/i })).toBeInTheDocument();
    expect(screen.queryByTestId('dedicated-login-screen')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('');
    expect(mockSupabaseAuth.signOut).toHaveBeenCalled();
  }, 90000);

  it('mantém login por Google e link mágico; oculta senha, cadastro e recuperação na tela pública', async () => {
    window.history.replaceState({}, '', '/?login=1');
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });

    render(<App />);
    await screen.findByRole('heading', { name: /Entrar no Copiloto Financeiro/i });

    expect(screen.getByTestId('dedicated-login-screen')).toBeInTheDocument();
    expect(screen.queryByText('Acessar meu aplicativo')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Copiloto Financeiro:.*Prático e Rápido/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Vídeo \(15s\)/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entrar com o Google/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Ex: voce@empresa.com.br')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Digite sua senha')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ENTRAR' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Enviar link seguro por e-mail/i })).toBeInTheDocument();
    expect(screen.getByText('Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Criar conta' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Esqueci minha senha' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Senhas verificadas contra vazamentos conhecidos/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Definir nova senha/i)).not.toBeInTheDocument();
    expect(mockSupabaseAuth.signUp).not.toHaveBeenCalled();
    expect(mockSupabaseAuth.resetPasswordForEmail).not.toHaveBeenCalled();
  });

;

  it('restaura automaticamente o painel quando a sessão existe e a URL ainda tem ?login=1', async () => {
    window.history.replaceState({}, '', '/?login=1');
    render(<App />);

    await waitForAppReady();
    expect(screen.queryByTestId('dedicated-login-screen')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Entrar no Copiloto Financeiro/i })).not.toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).has('login')).toBe(false);
  });

  it('abre o termo LGPD por ?lgpd=1 mesmo quando existe consentimento salvo', async () => {
    localStorage.setItem('copiloto_lgpd_consent_v1', 'CONSENTIMENTO_ANTERIOR');
    window.history.replaceState({}, '', '/?lgpd=1');

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
      }),
    ).toBeInTheDocument();

    // Apenas revisar o termo não revoga nem substitui o registro anterior.
    expect(localStorage.getItem('copiloto_lgpd_consent_v1')).toBe('CONSENTIMENTO_ANTERIOR');
    expect(new URLSearchParams(window.location.search).get('lgpd')).toBe('1');

    window.history.replaceState({}, '', '/');
  });


  it('preserva ?lgpd=1 no redirect OAuth do Google', async () => {
    window.history.replaceState({}, '', '/?lgpd=1&login=1');
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });

    render(<App />);
    await screen.findByRole('button', { name: /Entrar com o Google/i });
    fireEvent.click(screen.getByRole('button', { name: /Entrar com o Google/i }));

    await waitFor(() => {
      expect(mockSupabaseAuth.signInWithOAuth).toHaveBeenCalled();
    });
    const oauthOptions = mockSupabaseAuth.signInWithOAuth.mock.calls.at(-1)?.[0];
    const oauthRedirect = new URL(oauthOptions.options.redirectTo);
    expect(oauthRedirect.pathname).toBe('/');
    expect(oauthRedirect.searchParams.get('app')).toBeNull();
    expect(oauthRedirect.searchParams.get('lgpd')).toBe('1');
  });

  it('mostra LGPD após OAuth mesmo com consentimento salvo e validação de cobrança pendente', async () => {
    localStorage.setItem('copiloto_lgpd_consent_v1', 'CONSENTIMENTO_ANTERIOR');
    sessionStorage.setItem('copiloto_force_lgpd_review_v1', '1');
    // Simula o retorno do Google em uma URL sem query string.
    window.history.replaceState({}, '', '/');

    const originalFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url) === '/api/billing/status' || String(url).startsWith('/api/billing/status?resource=initial-legal-acceptance')) {
        if (String(url).includes('initial-legal-acceptance')) {
          return { ok: true, json: async () => ({
            ok: true, accepted: true,
            acceptance: { acceptedAt: '2026-12-20T00:00:00.000Z', termsVersion: '2026-12-13', privacyVersion: '2026-12-13' },
          }) };
        }
        return await new Promise<Response>(() => {});
      }
      return originalFetch(url, init);
    }));

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
      }),
    ).toBeInTheDocument();

    expect(localStorage.getItem('copiloto_lgpd_consent_v1')).toBe('CONSENTIMENTO_ANTERIOR');
    expect(sessionStorage.getItem('copiloto_force_lgpd_review_v1')).toBe('1');
  });


  it('não reutiliza o aceite de uma conta para outra conta no mesmo navegador', async () => {
    localStorage.setItem('copiloto_lgpd_consent_v1', 'ACEITE_GLOBAL_ANTIGO');

    render(<App />);
    await waitForAppReady();

    const previousFetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (String(url).includes('initial-legal-acceptance')) {
        return { ok: true, json: async () => ({ ok: true, accepted: false, acceptance: null }) };
      }
      return previousFetch(url, init);
    }));
    act(() => {
      mockSetAuthSession('SIGNED_IN', {
        user: { id: 'new-google-account-0002', email: 'nova-conta@example.com' },
      });
    });

    expect(
      await screen.findByRole('heading', {
        name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
      }),
    ).toBeInTheDocument();

    expect(
      localStorage.getItem('copiloto_lgpd_consent_v1:0d995f92-6d8f-4111-b8a6-a0c92e1eb596'),
    ).toBe('TEST_ENV_AUTO_CONSENT');
    expect(localStorage.getItem('copiloto_lgpd_consent_v1:new-google-account-0002')).toBeNull();
  });

  it('grava o aceite somente para a conta autenticada e remove a chave global antiga', async () => {
    localStorage.setItem('copiloto_lgpd_consent_v1', 'ACEITE_GLOBAL_ANTIGO');
    window.history.replaceState({}, '', '/?lgpd=1');

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: /Confirmação obrigatória dos documentos/i }));
    fireEvent.click(screen.getByRole('button', {
      name: /Confirmar documentos e continuar/i,
    }));

    await waitFor(() => {
      expect(
        localStorage.getItem('copiloto_lgpd_consent_v1:0d995f92-6d8f-4111-b8a6-a0c92e1eb596'),
      ).not.toBeNull();
    });
    expect(localStorage.getItem('copiloto_lgpd_consent_v1')).toBeNull();
    expect(localStorage.getItem('copiloto_force_lgpd_review_v1')).toBeNull();
    expect(sessionStorage.getItem('copiloto_force_lgpd_review_v1')).toBeNull();

    window.history.replaceState({}, '', '/');
  });


  it('não bloqueia o login Google quando sessionStorage está indisponível', async () => {
    window.history.replaceState({}, '', '/?lgpd=1&login=1');
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });
    vi.spyOn(window.sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('session storage denied');
    });

    render(<App />);
    await screen.findByRole('button', { name: /Entrar com o Google/i });
    fireEvent.click(screen.getByRole('button', { name: /Entrar com o Google/i }));

    await waitFor(() => {
      expect(mockSupabaseAuth.signInWithOAuth).toHaveBeenCalled();
    });
    const options = mockSupabaseAuth.signInWithOAuth.mock.calls.at(-1)?.[0];
    expect(new URL(options.options.redirectTo).searchParams.get('lgpd')).toBe('1');
  });


  it('envia link mágico com criação automática de conta e mantém o texto aprovado', async () => {
    window.history.replaceState({}, '', '/?login=1');
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Entrar no Copiloto Financeiro/i })).toBeInTheDocument();
    });

    fireEvent.change(screen.getByPlaceholderText(/Ex: voce@empresa\.com\.br/i), {
      target: { value: 'faustoefiscal@gmail.com' },
    });
    expect(screen.getByText('Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Enviar link seguro por e-mail/i }));

    await waitFor(() => {
      expect(mockSupabaseAuth.signInWithOtp).toHaveBeenCalledWith({
        email: 'faustoefiscal@gmail.com',
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${window.location.origin}/`,
        },
      });
    });

    expect(screen.getByRole('status')).toHaveTextContent('Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.');
    const sentMagicLinkOptions = mockSupabaseAuth.signInWithOtp.mock.calls.at(-1)?.[0];
    const magicLinkRedirect = new URL(sentMagicLinkOptions.options.emailRedirectTo);
    expect(magicLinkRedirect.pathname).toBe('/');
    expect(magicLinkRedirect.searchParams.get('app')).toBeNull();
    expect(mockSupabaseAuth.signUp).not.toHaveBeenCalled();
    expect(mockSupabaseAuth.signInWithPassword).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'ENTRAR' })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Digite sua senha')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /AGUARDE [0-9]+s/i })).toBeDisabled();
    expect(screen.getByText(/Por segurança, aguarde [0-9]+ segundos antes de solicitar outro link/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Criar uma conta/i })).not.toBeInTheDocument();

    window.history.replaceState({}, '', '/');
  });

  it('respeita o intervalo retornado pelo Supabase e impede reenvio repetido', async () => {
    window.history.replaceState({}, '', '/?login=1');
    mockSupabaseAuth.signInWithOtp.mockResolvedValueOnce({
      data: {},
      error: { message: 'For security purposes, you can only request this after 49 seconds.' },
    } as any);
    mockSupabaseAuth.onAuthStateChange.mockImplementationOnce((callback: (event: string, session: { user: { id: string; email: string } } | null) => void) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    });
    mockSupabaseAuth.getSession.mockResolvedValueOnce({ data: { session: null }, error: null });

    render(<App />);

    await screen.findByRole('heading', { name: /Entrar no Copiloto Financeiro/i });
    fireEvent.change(screen.getByPlaceholderText('Ex: voce@empresa.com.br'), {
      target: { value: 'faustoefiscal@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Enviar link seguro por e-mail/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Por segurança, aguarde 49 segundos antes de solicitar outro link.',
    );
    const cooldownButton = await screen.findByRole('button', { name: /AGUARDE [0-9]+s/i });
    expect(cooldownButton).toBeDisabled();

    fireEvent.click(cooldownButton);
    expect(mockSupabaseAuth.signInWithOtp).toHaveBeenCalledTimes(1);

    window.history.replaceState({}, '', '/');
  });

  it('homologa os oito módulos do cliente ativo e mantém os controles administrativos em navegação separada', async () => {
    render(<App />);
    await waitForAppReady();

    const mainNavigation = screen.getByRole('navigation', { name: 'Navegação principal do aplicativo' });
    const expectedModules = [
      ['nav-painel', 'Painel'],
      ['nav-per', 'P.E.R. Agora'],
      ['nav-fiado', 'Fiado'],
      ['nav-calculadora', 'Calculadora'],
      ['nav-fechamento', 'Fechamento Diário'],
      ['nav-contador', 'Central do Contador'],
      ['nav-openfinance', 'Taxas e Extratos'],
      ['nav-perfil', 'Perfil'],
    ] as const;

    expect(within(mainNavigation).getAllByRole('button')).toHaveLength(8);
    for (const [testId, label] of expectedModules) {
      const button = within(mainNavigation).getByTestId(testId);
      expect(button).toBeVisible();
      expect(button).toHaveTextContent(label);
      expect(button).not.toHaveTextContent('🔒');
    }
    await waitFor(() => {
      expect(screen.getByTestId('nav-painel')).toHaveAttribute('title', 'Painel');
    });

    const adminNavigation = screen.getByRole('navigation', { name: 'Controles administrativos' });
    expect(within(adminNavigation).getAllByRole('button')).toHaveLength(3);
    expect(within(adminNavigation).getByTestId('admin-nav-webhooks')).toBeVisible();
    expect(within(adminNavigation).getByTestId('admin-nav-escala')).toBeVisible();
    expect(within(adminNavigation).getByTestId('admin-nav-relatorios-saas')).toBeVisible();
    expect(within(mainNavigation).queryByTestId('admin-nav-webhooks')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-painel'));
    expect(await screen.findByRole('heading', { name: /Relatórios Diários, Semanais e Mensais/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-per'));
    expect(await screen.findByTestId('per-workspace')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-fiado'));
    expect(await screen.findByTestId('fiado-workspace')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fiado' })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-calculadora'));
    expect(await screen.findByRole('heading', { name: /Calculadora de Taxas de Maquininha e Margem Líquida/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-fechamento'));
    expect(await screen.findByRole('heading', { name: /Fechamento Diário de Caixa/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-contador'));
    expect(await screen.findByRole('heading', { name: /Central do Contador — Resumo Gerencial e CSV/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-openfinance'));
    expect(await screen.findByRole('heading', { name: /Auditoria por extratos — sem Open Finance/i })).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('nav-perfil'));
    expect(await screen.findByRole('heading', { name: /Perfil da Empresa & Preferências de Relatório/i })).toBeInTheDocument();
  });

  it('mantém os oito módulos visíveis e bloqueados para usuário comum expirado, liberando somente Perfil', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url === '/api/admin/me') {
        return { ok: false, json: async () => ({ ok: false, error: 'Não autorizado.' }) };
      }
      if (String(url).includes('initial-legal-acceptance')) {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            accepted: true,
            acceptance: {
              acceptedAt: '2026-12-01T00:00:00.000Z',
              termsVersion: '2026-12-13',
              privacyVersion: '2026-12-13',
            },
          }),
        };
      }
      if (url === '/api/billing/status') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            account: {
              accessStatus: 'expired',
              trialStartedAt: new Date(Date.now() - 61 * 86400000).toISOString(),
              trialEndsAt: new Date(Date.now() - 31 * 86400000).toISOString(),
              planName: null,
            },
          }),
        };
      }
      return { ok: false, json: async () => ({ ok: false }) };
    }));

    render(<App />);

    expect(await screen.findByTestId('trial-expired-paywall')).toBeInTheDocument();
    const mainNavigation = screen.getByRole('navigation', { name: 'Navegação principal do aplicativo' });
    const financialModules = [
      'nav-painel',
      'nav-per',
      'nav-fiado',
      'nav-calculadora',
      'nav-fechamento',
      'nav-contador',
      'nav-openfinance',
    ];
    expect(within(mainNavigation).getAllByRole('button')).toHaveLength(8);
    for (const testId of [...financialModules, 'nav-perfil']) {
      expect(within(mainNavigation).getByTestId(testId)).toBeVisible();
    }
    for (const testId of financialModules) {
      const button = within(mainNavigation).getByTestId(testId);
      expect(button).toHaveTextContent('🔒');
      expect(button).toHaveAttribute('aria-label', expect.stringMatching(/bloqueado por assinatura expirada/i));
    }
    expect(within(mainNavigation).getByTestId('nav-perfil')).not.toHaveTextContent('🔒');
    expect(screen.queryByRole('navigation', { name: 'Controles administrativos' })).not.toBeInTheDocument();

    for (const testId of financialModules) {
      fireEvent.click(within(mainNavigation).getByTestId(testId));
      expect(screen.getByTestId('trial-expired-paywall')).toBeInTheDocument();
      expect(screen.getByTestId('expired-features-notice')).toBeInTheDocument();
      expect(screen.queryByTestId('per-workspace')).not.toBeInTheDocument();
      expect(screen.queryByTestId('fiado-workspace')).not.toBeInTheDocument();
    }

    fireEvent.click(within(mainNavigation).getByTestId('nav-perfil'));
    await waitFor(() => {
      expect(screen.queryByTestId('trial-expired-paywall')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: /Perfil da Empresa & Preferências de Relatório/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exportar lançamentos e simulações/i })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Controles administrativos' })).not.toBeInTheDocument();
  });

});
