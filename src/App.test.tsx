import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import App, { STORAGE_KEY_RECORDS, STORAGE_KEY_MACHINES, STORAGE_KEY_AUTH } from './App';
import { supabase } from './supabaseClient';

vi.mock('./supabaseClient', () => ({
  supabase: {
    auth: {
      onAuthStateChange: vi.fn((callback: (event: string, session: any) => void) => {
        callback('INITIAL_SESSION', { user: { email: 'faustoefiscal@gmail.com', email_confirmed_at: '2026-01-01T00:00:00.000Z' } });
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signInWithOAuth: vi.fn().mockResolvedValue({ error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
      signInWithOtp: vi.fn().mockResolvedValue({ error: null }),
      verifyOtp: vi.fn().mockResolvedValue({ error: null }),
      signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      updateUser: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
  },
}));
vi.mock('./utils/passwordSecurity', () => ({
  enforcePasswordPolicy: vi.fn().mockResolvedValue(undefined),
}));


describe('App.tsx - 100% Cobertura Total', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('copiloto_financeiro_auth_v1', 'faustoefiscal@gmail.com');
    localStorage.setItem('copiloto_financeiro_auth_v2', 'faustoefiscal@gmail.com');
    localStorage.setItem('copiloto_financeiro_auth_v3', 'faustoefiscal@gmail.com');
    localStorage.setItem(STORAGE_KEY_AUTH, 'faustoefiscal@gmail.com');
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
    vi.useRealTimers();
  });

  it('1 - inicializa sem e com localStorage, alterna períodos, cards KPI, exportação CSV e fechamento do toast', () => {
    
    const { unmount } = render(<App />);
    expect(localStorage.getItem(STORAGE_KEY_RECORDS)).toBeTruthy();
    expect(localStorage.getItem(STORAGE_KEY_MACHINES)).toBeTruthy();
    unmount();

    render(<App />);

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
    fireEvent.click(screen.getByTitle('Fechar aviso'));

    vi.useFakeTimers();
    fireEvent.click(screen.getByTitle('Apagar A Receber (Diário)'));
    expect(screen.getByText('Atenção')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    vi.useRealTimers();

    fireEvent.click(screen.getByTitle('Apagar A Pagar (Diário)'));
    fireEvent.click(screen.getByRole('button', { name: /Desfazer Exclusão/i }));

    const saldoCard = screen.getByTestId('kpi-card-saldo');
    const clearSaldoBtn = within(saldoCard).getByTitle(
      /Apagar \/ Excluir valor de Vendas/i
    );
    fireEvent.click(clearSaldoBtn);
  }, 90000);

  it('2 - zera todos os campos, carrega dados de exemplo, alterna status, exclui item e foca relatório', () => {
    render(<App />);

    const statusButtons = screen.getAllByRole('button', {
      name: /^Confirmado$/i,
    });
    fireEvent.click(statusButtons[0]);
    const pendenteButtons = screen.getAllByRole('button', {
      name: /^Pendente$/i,
    });
    fireEvent.click(pendenteButtons[0]);

    const deleteButtons = screen.getAllByTitle(/Excluir este valor/i);
    fireEvent.click(deleteButtons[0]);

    const focusBtns = screen.getAllByRole('button', {
      name: /Ver Relatório Diário Completo/i,
    });
    fireEvent.click(focusBtns[0]);

    fireEvent.click(
      screen.getByRole('button', { name: /Zerar Todos os Campos/i })
    );

    const loadExampleBtn = screen.getByRole('button', {
      name: /Carregar Dados de Exemplo/i,
    });
    fireEvent.click(loadExampleBtn);
  }, 90000);

  it('3 - abre e fecha modais de Novo Lançamento e Maquininhas, desconecta maquininhas e simula lote', () => {
    render(<App />);

    fireEvent.click(
      screen.getAllByRole('button', { name: /Novo Lançamento/i })[0]
    );
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));

    fireEvent.click(
      screen.getAllByRole('button', { name: /Novo Lançamento/i })[0]
    );
    const descInput = screen.getByPlaceholderText(/Ex: Venda Kit Produtos/i);
    fireEvent.change(descInput, { target: { value: 'Venda Teste App' } });
    const valInput = screen.getByPlaceholderText('0,00');
    fireEvent.change(valInput, { target: { value: '150' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Salvar Lançamento/i })
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Conectar Maquininhas/i })
    );

    const disconnectBtns = screen.getAllByRole('button', {
      name: 'Desconectar',
    });
    fireEvent.click(disconnectBtns[0]);
    fireEvent.click(disconnectBtns[1]);
    expect(
      screen.getByText('Nenhuma maquininha conectada')
    ).toBeInTheDocument();

    const connectBtns = screen.getAllByRole('button', {
      name: 'Conectar Maquininha',
    });
    fireEvent.click(connectBtns[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Concluído' }));

    fireEvent.click(
      screen.getByRole('button', { name: /Conectar Maquininhas/i })
    );
    const simulateBtns = screen.getAllByRole('button', {
      name: /Importar Lote Hoje/i,
    });
    fireEvent.click(screen.getByRole('button', { name: /Conclu/i }));
    fireEvent.click(screen.getByRole('button', { name: /Conectar Maquininhas/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /Importar Lote Hoje/i })[0]);
  }, 90000);

  it('4 - navega por todas as abas secundárias, sincroniza Open Finance, restaura/limpa no Perfil e faz Logout', async () => {
    render(<App />);

    fireEvent.click(screen.getByRole('button', { name: /Calculadora/i }));
    fireEvent.click(screen.getByRole('button', { name: /Fechamento Diário/i }));
    fireEvent.click(screen.getByRole('button', { name: /Central Contador/i }));

    fireEvent.click(screen.getByRole('button', { name: /Open Finance/i }));
    const syncBtns = screen.getAllByRole('button', { name: 'Sincronizar' });
    fireEvent.click(syncBtns[0]);

    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    fireEvent.click(
      screen.getByRole('button', { name: /Limpar Todos os Dados/i })
    );
    fireEvent.click(screen.getByRole('link', { name: /Copiloto Financeiro/i }));
    fireEvent.click(screen.getByRole('button', { name: /Perfil/i }));
    fireEvent.click(screen.getByRole('button', { name: /Sair da Conta/i }));
    expect(await screen.findByPlaceholderText(/Ex: voce@exemplo\.com/i)).toBeInTheDocument();
  }, 90000);

  it('5 - mostra somente login existente, sem cadastro ou recuperação de senha', async () => {
    vi.mocked(supabase.auth.onAuthStateChange).mockImplementation(((callback: any) => {
      callback('INITIAL_SESSION', null);
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }) as any);
    window.history.replaceState({}, '', '/?login=1');

    render(<App />);

    expect(await screen.findByRole('heading', { name: /Entrar no Copiloto Financeiro/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Copiloto Financeiro:/i })).toBeInTheDocument();
    expect(document.getElementById('video-apresentacao')).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Digite sua senha/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Entrar com o Google/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^ENTRAR$/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Seu E-mail de Acesso/i), { target: { value: 'faustoefiscal@gmail.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Entrar sem senha: receber link por e-mail/i }));
    expect(screen.getByRole('button', { name: /ENVIAR LINK DE ACESSO/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /ENVIAR LINK DE ACESSO/i }));
    await screen.findByRole('status');
    expect(supabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: 'faustoefiscal@gmail.com',
      options: {
        shouldCreateUser: false,
        emailRedirectTo: 'https://meu-app-txt-git-integracao-hibri-e2df7b-app-copiloto-financeiro.vercel.app/',
      },
    });
    expect(await screen.findByText(/Enviamos um link de uso único/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Código de acesso/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /CONFIRMAR CÓDIGO/i })).not.toBeInTheDocument();
    expect(supabase.auth.verifyOtp).not.toHaveBeenCalled();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(screen.queryByText(/Criar uma conta|Criar acesso ao Copiloto|Criar acesso por e-mail/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /CRIAR CONTA/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Esqueci minha senha/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Criar nova senha/i })).not.toBeInTheDocument();
    expect(supabase.auth.signUp).not.toHaveBeenCalled();
    expect(supabase.auth.resetPasswordForEmail).not.toHaveBeenCalled();

    window.history.replaceState({}, '', '/');
  }, 30000);


  it('6 - bloqueia sessão do Supabase quando o e-mail ainda não foi confirmado', async () => {
    vi.mocked(supabase.auth.onAuthStateChange).mockImplementation(((callback: any) => {
      callback('INITIAL_SESSION', {
        user: { id: 'pending-user', email: 'pendente@example.com' },
      });
      return { data: { subscription: { unsubscribe: vi.fn() } } };
    }) as any);
    window.history.replaceState({}, '', '/?login=1');

    render(<App />);

    expect(await screen.findByRole('heading', { name: /Entrar no Copiloto Financeiro/i })).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent(/Seu e-mail ainda não foi confirmado/i);
    await vi.waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalled());

    window.history.replaceState({}, '', '/');
  }, 30000);

});
