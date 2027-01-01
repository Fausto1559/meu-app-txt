import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FiadoRecoveryPanel } from './FiadoRecoveryPanel';

const { mockGetSession, mockApiFetch } = vi.hoisted(() => ({
  mockGetSession: vi.fn(),
  mockApiFetch: vi.fn(),
}));

vi.mock('../supabaseClient', () => ({
  supabase: { auth: { getSession: mockGetSession } },
}));
vi.mock('../utils/apiTransport', () => ({
  apiFetch: mockApiFetch,
}));

const USER_ID = '0d995f92-6d8f-4111-b8a6-a0c92e1eb596';
const ACCESS_TOKEN = 'fiado-test-access-token';
const CUSTOMER = {
  id: 'customer-1',
  name: 'Cliente Teste',
  phone: '11999990000',
  individual_credit_limit: 500,
  alert_threshold_percent: 80,
};
const RECEIVABLE = {
  id: 'receivable-1',
  customer_id: CUSTOMER.id,
  amount_due: 100,
  due_date: '2027-01-05',
  payment_method: 'pix',
  origin_description: 'Compra de teste',
  balance: {
    open_balance: 100,
    confirmed_gross_received: 0,
    balance_status: 'open',
  },
  customer: CUSTOMER,
};

function snapshot(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    settings: {
      fiado_global_limit: 1000,
      fiado_alert_threshold_percent: 80,
      fiado_limit_policy: 'alert_only',
    },
    globalExposure: 100,
    customers: [CUSTOMER],
    receivables: [RECEIVABLE],
    paymentHistory: [],
    ...overrides,
  };
}

function response(payload: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as Response;
}

function renderPanel(userId = USER_ID) {
  return render(<FiadoRecoveryPanel userId={userId} />);
}

describe('FiadoRecoveryPanel — CRUD financeiro e sincronização da conta', () => {
  beforeEach(() => {
    mockGetSession.mockReset().mockResolvedValue({
      data: { session: { access_token: ACCESS_TOKEN, user: { id: USER_ID } } },
      error: null,
    });
    mockApiFetch.mockReset().mockResolvedValue(response(snapshot()));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('carrega limites, clientes, saldo aberto e prepara lembrete manual sem enviar cobrança', async () => {
    renderPanel();

    expect(await screen.findByTestId('fiado-recovery-panel')).toBeInTheDocument();
    expect(screen.getByText('Fiado em aberto')).toBeInTheDocument();
    expect(screen.getAllByText(/R\$\s*100,00/).length).toBeGreaterThan(0);
    expect(screen.getByText('Cliente Teste · Compra de teste')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Preparar mensagem no WhatsApp' })).toHaveAttribute(
      'href',
      expect.stringContaining('wa.me/'),
    );
    expect(screen.getByText(/Abrir WhatsApp não significa cobrança enviada/)).toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenCalledWith(
      '/api/billing/status?resource=finance-recovery',
      expect.objectContaining({
        method: 'GET',
        headers: { Authorization: 'Bearer ' + ACCESS_TOKEN },
      }),
    );
  });

  it('salva limites globais e política de exceção e atualiza o snapshot', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: true });
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    fireEvent.change(screen.getByLabelText('Limite global (R$)'), { target: { value: '1500' } });
    fireEvent.change(screen.getByLabelText('Alerta a partir de (%)'), { target: { value: '85' } });
    fireEvent.change(screen.getByLabelText('Ao ultrapassar limite'), { target: { value: 'require_confirmation' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar limites' }));

    await waitFor(() => {
      const call = mockApiFetch.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(call).toBeTruthy();
      expect(JSON.parse(call[1].body as string)).toMatchObject({
        action: 'finance_save_limits',
        globalLimit: '1500',
        alertThreshold: '85',
        limitPolicy: 'require_confirmation',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Limites de fiado salvos.');
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
  });

  it('cadastra cliente com limite individual e só limpa o formulário após sucesso', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: true, customer: { id: 'customer-2' } }, 201);
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    const form = screen.getByRole('heading', { name: 'Cadastrar cliente' }).closest('form');
    expect(form).toBeTruthy();
    fireEvent.change(within(form!).getByLabelText('Nome'), { target: { value: 'Mercado do Bairro' } });
    fireEvent.change(within(form!).getByLabelText('Telefone (opcional)'), { target: { value: '11988887777' } });
    fireEvent.change(within(form!).getByLabelText('Limite individual (R$)'), { target: { value: '750' } });
    fireEvent.change(within(form!).getByLabelText('Alerta individual (%)'), { target: { value: '80' } });
    fireEvent.submit(form!);

    await waitFor(() => {
      const call = mockApiFetch.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(JSON.parse(call![1].body as string)).toMatchObject({
        action: 'finance_create_customer',
        name: 'Mercado do Bairro',
        phone: '11988887777',
        individualLimit: '750',
        alertThreshold: '80',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Cliente cadastrado.');
    expect(within(form!).getByLabelText('Nome')).toHaveValue('');
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
  });

  it('registra venda fiado com chave de idempotência e recarrega recebíveis', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: true, sale: { id: 'sale-2' } }, 201);
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    const form = screen.getByRole('heading', { name: 'Registrar venda fiado' }).closest('form');
    expect(form).toBeTruthy();
    fireEvent.change(within(form!).getByLabelText('Cliente'), { target: { value: CUSTOMER.id } });
    fireEvent.change(within(form!).getByLabelText('Descrição'), { target: { value: 'Compra adicional' } });
    fireEvent.change(within(form!).getByLabelText('Valor (R$)'), { target: { value: '75.50' } });
    fireEvent.change(within(form!).getByLabelText('Vencimento'), { target: { value: '2027-01-10' } });
    fireEvent.submit(form!);

    await waitFor(() => {
      const call = mockApiFetch.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(JSON.parse(call![1].body as string)).toMatchObject({
        action: 'finance_create_fiado',
        customerId: CUSTOMER.id,
        description: 'Compra adicional',
        amount: '75.50',
        dueDate: '2027-01-10',
        paymentMethod: 'pix',
      });
      expect(JSON.parse(call![1].body as string).idempotencyKey).toEqual(expect.any(String));
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Venda fiado registrada e incluída no Radar.');
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
  });

  it('confirma recebimento parcial, preserva saldo restante e recarrega os dados', async () => {
    const afterPayment = snapshot({
      receivables: [{
        ...RECEIVABLE,
        balance: { open_balance: 60, confirmed_gross_received: 40, balance_status: 'open' },
      }],
    });
    let getCount = 0;
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: true, payment: { id: 'payment-1' } });
      getCount += 1;
      return response(getCount > 1 ? afterPayment : snapshot());
    });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Registrar pagamento' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirmar recebimento' });
    fireEvent.change(within(dialog).getByLabelText('Valor recebido (R$)'), { target: { value: '40' } });
    fireEvent.change(within(dialog).getByLabelText('Taxa descontada (R$)'), { target: { value: '1.20' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Confirmar pagamento' }));

    await waitFor(() => {
      const call = mockApiFetch.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(JSON.parse(call![1].body as string)).toMatchObject({
        action: 'finance_confirm_payment',
        receivableId: 'receivable-1',
        amount: '40',
        feeWithheld: '1.20',
        paymentMethod: 'pix',
      });
    });
    expect(await screen.findByText(/Saldo aberto: R\$\s*60,00/)).toBeInTheDocument();
    expect(screen.getByText(/Recebido R\$\s*40,00/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
  });


  it('shows the original confirmed payment and its compensating reversal history', async () => {
    mockApiFetch.mockResolvedValue(response(snapshot({paymentHistory:[{
      id:'payment-1',receivable_id:RECEIVABLE.id,gross_amount_received:60,fee_withheld:1.8,net_amount_received:58.2,
      received_at:'2027-01-01T10:00:00.000Z',created_at:'2027-01-01T10:00:00.000Z',payment_method:'pix',status:'confirmed',notes:null,
      reversals:[{id:'reversal-1',gross_amount_reversed:10,fee_reversed:0.3,net_amount_reversed:9.7,reversed_at:'2027-01-01T11:00:00.000Z',reason:'Lançamento duplicado'}],
      reversed_gross_amount:10,reversed_fee_amount:0.3,remaining_gross_amount:50,remaining_fee_amount:1.5,
    }]})));
    renderPanel();
    expect(await screen.findByText('Histórico de pagamentos')).toBeInTheDocument();
    expect(screen.getByText(/Bruto R\$\s*60,00/)).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Lançamento duplicado/)).toBeInTheDocument();
    expect(screen.getByRole('button',{name:'Registrar estorno'})).toBeInTheDocument();
  });

  it('submits a partial compensatory reversal with reason and idempotency, then refreshes the remaining balance', async () => {
    const before=snapshot({paymentHistory:[{
      id:'payment-1',receivable_id:RECEIVABLE.id,gross_amount_received:60,fee_withheld:1.8,net_amount_received:58.2,
      received_at:'2027-01-01T10:00:00.000Z',created_at:'2027-01-01T10:00:00.000Z',payment_method:'pix',status:'confirmed',notes:null,
      reversals:[],reversed_gross_amount:0,reversed_fee_amount:0,remaining_gross_amount:60,remaining_fee_amount:1.8,
    }]});
    const after=snapshot({
      receivables:[{...RECEIVABLE,balance:{open_balance:70,confirmed_gross_received:30,balance_status:'partially_paid'}}],
      paymentHistory:[{
        id:'payment-1',receivable_id:RECEIVABLE.id,gross_amount_received:60,fee_withheld:1.8,net_amount_received:58.2,
        received_at:'2027-01-01T10:00:00.000Z',created_at:'2027-01-01T10:00:00.000Z',payment_method:'pix',status:'confirmed',notes:null,
        reversals:[{id:'reversal-2',gross_amount_reversed:20,fee_reversed:0.6,net_amount_reversed:19.4,reversed_at:'2027-01-01T12:00:00.000Z',reason:'Pagamento duplicado'}],
        reversed_gross_amount:20,reversed_fee_amount:0.6,remaining_gross_amount:40,remaining_fee_amount:1.2,
      }],
    });
    let gets=0;
    mockApiFetch.mockImplementation(async (_url:string,init?:RequestInit)=>{
      if(init?.method==='POST') return response({ok:true,reversal:{reversal_id:'reversal-2',idempotent:false}});
      gets++; return response(gets>1?after:before);
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button',{name:'Registrar estorno'}));
    const dialog=await screen.findByRole('dialog',{name:'Registrar estorno compensatório'});
    fireEvent.change(within(dialog).getByLabelText('Valor bruto estornado (R$)'),{target:{value:'20'}});
    fireEvent.change(within(dialog).getByLabelText('Taxa revertida (R$)'),{target:{value:'0.60'}});
    fireEvent.change(within(dialog).getByLabelText('Motivo do estorno'),{target:{value:'Pagamento duplicado'}});
    fireEvent.click(within(dialog).getByRole('button',{name:'Confirmar estorno'}));
    await waitFor(()=>{
      const call=mockApiFetch.mock.calls.find(([,init])=>init?.method==='POST');
      expect(JSON.parse(call![1].body as string)).toMatchObject({action:'finance_reverse_payment',paymentId:'payment-1',grossAmount:'20',feeReversed:'0.60',reason:'Pagamento duplicado'});
      expect(JSON.parse(call![1].body as string).idempotencyKey).toEqual(expect.any(String));
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Estorno compensatório registrado.');
    expect(screen.getByText(/Saldo aberto: R\$\s*70,00/)).toBeInTheDocument();
    expect(screen.getByText(/Motivo: Pagamento duplicado/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the reversal dialog open when the server detects that the payment remainder changed concurrently', async () => {
    mockApiFetch.mockImplementation(async (_url:string,init?:RequestInit)=>{
      if(init?.method==='POST') return response({ok:false,error:'O estorno supera o valor bruto ou a taxa ainda reversível deste pagamento.'},409);
      return response(snapshot({paymentHistory:[{
        id:'payment-1',receivable_id:RECEIVABLE.id,gross_amount_received:60,fee_withheld:1.8,net_amount_received:58.2,
        received_at:'2027-01-01T10:00:00.000Z',created_at:'2027-01-01T10:00:00.000Z',payment_method:'pix',status:'confirmed',notes:null,
        reversals:[],reversed_gross_amount:0,reversed_fee_amount:0,remaining_gross_amount:60,remaining_fee_amount:1.8,
      }]}));
    });
    renderPanel();
    fireEvent.click(await screen.findByRole('button',{name:'Registrar estorno'}));
    const dialog=await screen.findByRole('dialog',{name:'Registrar estorno compensatório'});
    fireEvent.change(within(dialog).getByLabelText('Valor bruto estornado (R$)'),{target:{value:'50'}});
    fireEvent.change(within(dialog).getByLabelText('Motivo do estorno'),{target:{value:'Saldo alterado por outra operação'}});
    fireEvent.click(within(dialog).getByRole('button',{name:'Confirmar estorno'}));
    expect(await screen.findByRole('alert')).toHaveTextContent('estorno supera');
    expect(screen.getByRole('dialog',{name:'Registrar estorno compensatório'})).toBeInTheDocument();
  });

  it('edits a customer profile and refreshes the snapshot without changing receivables', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: true, customer: { id: CUSTOMER.id } });
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    fireEvent.click(await screen.findByRole('button', { name: 'Editar cliente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar cliente' });
    fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Cliente Renomeado' } });
    fireEvent.change(within(dialog).getByLabelText('Telefone (opcional)'), { target: { value: '11988887777' } });
    fireEvent.change(within(dialog).getByLabelText('Limite individual (R$)'), { target: { value: '900' } });
    fireEvent.change(within(dialog).getByLabelText('Alerta individual (%)'), { target: { value: '90' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      const call = mockApiFetch.mock.calls.find(([, init]) => init?.method === 'POST');
      expect(JSON.parse(call![1].body as string)).toMatchObject({
        action: 'finance_update_customer',
        customerId: CUSTOMER.id,
        name: 'Cliente Renomeado',
        phone: '11988887777',
        individualLimit: '900',
        alertThreshold: '90',
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Cadastro do cliente atualizado.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Cliente Teste · Compra de teste')).toBeInTheDocument();
    expect(mockApiFetch).toHaveBeenCalledTimes(3);
  });

  it('keeps the customer edit dialog open when the server rejects a duplicate phone', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: false, error: 'Já existe um cliente ativo com esse telefone.' }, 409);
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    fireEvent.click(await screen.findByRole('button', { name: 'Editar cliente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar cliente' });
    fireEvent.change(within(dialog).getByLabelText('Nome'), { target: { value: 'Cliente Renomeado' } });
    fireEvent.change(within(dialog).getByLabelText('Telefone (opcional)'), { target: { value: '11999990001' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar alterações' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe um cliente ativo');
    expect(screen.getByRole('dialog', { name: 'Editar cliente' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nome')).toHaveValue('Cliente Renomeado');
  });

  it('não envia operação financeira quando a sessão Supabase pertence a outra conta', async () => {
    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'other-token', user: { id: 'another-user' } } },
      error: null,
    });
    renderPanel();

    expect(await screen.findByRole('alert')).toHaveTextContent('Sessão inválida.');
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('mantém o formulário e mostra o erro quando o servidor rejeita a venda por limite excedido', async () => {
    mockApiFetch.mockImplementation(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') return response({ ok: false, error: 'Limite de fiado atingido.' }, 409);
      return response(snapshot());
    });
    renderPanel();

    await screen.findByTestId('fiado-recovery-panel');
    const form = screen.getByRole('heading', { name: 'Registrar venda fiado' }).closest('form');
    expect(form).toBeTruthy();
    fireEvent.change(within(form!).getByLabelText('Cliente'), { target: { value: CUSTOMER.id } });
    fireEvent.change(within(form!).getByLabelText('Descrição'), { target: { value: 'Compra além do limite' } });
    fireEvent.change(within(form!).getByLabelText('Valor (R$)'), { target: { value: '600' } });
    fireEvent.change(within(form!).getByLabelText('Vencimento'), { target: { value: '2027-01-10' } });
    fireEvent.submit(form!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Limite de fiado atingido.');
    expect(within(form!).getByLabelText('Descrição')).toHaveValue('Compra além do limite');
    expect(mockApiFetch).toHaveBeenCalledTimes(2);
  });
});
