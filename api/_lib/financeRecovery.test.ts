import { describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { handleFinanceRecoveryAction } from './financeRecovery';

function responseMock() {
  const response: any = {
    statusCode: 200,
    payload: undefined,
    status: vi.fn(function (this: any, code: number) { this.statusCode = code; return this; }),
    json: vi.fn(function (this: any, value: unknown) { this.payload = value; return this; }),
  };
  return response as VercelResponse & { statusCode: number; payload: any };
}

function contextMock(
  rpcResult: { data?: unknown; error?: unknown } = { data: { id: 'customer-1' } },
  access: 'trial' | 'expired' | 'owner' | 'owner_expired' | 'paid' | 'owner_paid' = 'trial',
) {
  const rpc = vi.fn(async () => rpcResult);
  const from = vi.fn((table: string) => {
    const builder: any = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle: vi.fn(async () => {
        if (table === 'admin_memberships') {
          return { data: access === 'owner' || access === 'owner_expired' || access === 'owner_paid' ? { user_id: 'authenticated-user-1' } : null, error: null };
        }
        if (table === 'subscriptions') {
          return { data: access === 'paid' || access === 'owner_paid'
            ? { status: 'active', current_period_end: '2099-01-01T00:00:00.000Z', metadata: {} }
            : null, error: null };
        }
        if (table === 'billing_accounts') {
          return {
            data: access === 'expired' || access === 'owner_expired'
              ? { access_status: 'trial', trial_ends_at: '2020-01-01T00:00:00.000Z', current_subscription_id: null }
              : { access_status: access === 'paid' || access === 'owner_paid' ? 'active' : 'trial', trial_ends_at: '2099-01-01T00:00:00.000Z', current_subscription_id: access === 'paid' || access === 'owner_paid' ? 'paid-subscription-1' : null },
            error: null,
          };
        }
        return { data: null, error: null };
      }),
      upsert: vi.fn(async () => ({ error: null })),
    };
    return builder;
  });
  const supabase = { rpc, from };
  return { context: { supabase, user: { id: 'authenticated-user-1' } }, rpc, from };
}

describe('finance recovery API actions', () => {

  it('updates only the customer profile using the authenticated user id', async () => {
    const { context, rpc } = contextMock({ data: { id: 'customer-1', name: 'Cliente Atualizado' } });
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_update_customer',
      customerId: '11111111-1111-4111-8111-111111111111',
      name: 'Cliente Atualizado',
      phone: '11999990000',
      individualLimit: '750',
      alertThreshold: '85',
    });
    expect(res.statusCode).toBe(200);
    expect(rpc).toHaveBeenCalledWith('finance_update_customer', {
      p_user_id: 'authenticated-user-1',
      p_customer_id: '11111111-1111-4111-8111-111111111111',
      p_name: 'Cliente Atualizado',
      p_phone: '11999990000',
      p_individual_credit_limit: 750,
      p_alert_threshold_percent: 85,
    });
  });

  it('rejects malformed customer ids and invalid alert thresholds before database access', async () => {
    const { context, rpc } = contextMock();
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_update_customer', customerId: 'not-a-uuid', name: 'Cliente válido',
    });
    expect(res.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();

    const second = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, second, context as any, {
      action: 'finance_update_customer',
      customerId: '11111111-1111-4111-8111-111111111111',
      name: 'Cliente válido',
      alertThreshold: 100.01,
    });
    expect(second.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns conflict when an active customer already uses the normalized phone', async () => {
    const { context, rpc } = contextMock({ data: null, error: { code: '23505', message: 'CUSTOMER_PHONE_ALREADY_EXISTS' } });
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_update_customer',
      customerId: '11111111-1111-4111-8111-111111111111',
      name: 'Cliente válido',
      phone: '11999990000',
    });
    expect(res.statusCode).toBe(409);
    expect(res.payload.error).toContain('telefone');
    expect(rpc).toHaveBeenCalledOnce();
  });

  it('blocks customer updates when the financial entitlement has expired', async () => {
    const { context, rpc } = contextMock({ data: { id: 'customer-1' } }, 'expired');
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_update_customer',
      customerId: '11111111-1111-4111-8111-111111111111',
      name: 'Cliente válido',
    });
    expect(res.statusCode).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('injects the authenticated user id when creating a customer credit sale', async () => {
    const { context, rpc } = contextMock({ data: { sale_id: 'sale-1', receivable_id: 'rec-1' } });
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado',
      customerId: 'customer-1',
      description: 'Venda de mercadoria',
      amount: '120.55',
      dueDate: '2026-12-20',
      paymentMethod: 'pix',
      idempotencyKey: 'fiado-test-key-0001',
    });
    expect(res.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledWith('finance_create_fiado_sale', expect.objectContaining({
      p_user_id: 'authenticated-user-1',
      p_customer_id: 'customer-1',
      p_amount: 120.55,
      p_due_date: '2026-12-20',
      p_payment_method: 'pix',
      p_idempotency_key: 'fiado-test-key-0001',
    }));
  });

  it('rejects an invalid sale amount before calling the database', async () => {
    const { context, rpc } = contextMock();
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado',
      customerId: 'customer-1',
      description: 'Venda de mercadoria',
      amount: '0',
      dueDate: '2026-12-20',
      paymentMethod: 'pix',
    });
    expect(res.statusCode).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns a conflict when the database requires an explicit credit-limit exception', async () => {
    const { context } = contextMock({ data: null, error: { message: 'FIADO_LIMIT_CONFIRMATION_REQUIRED', code: 'P0001' } });
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado',
      customerId: 'customer-1',
      description: 'Venda de mercadoria',
      amount: 250,
      dueDate: '2026-12-20',
      paymentMethod: 'pix',
      idempotencyKey: 'fiado-limit-test-01',
    });
    expect(res.statusCode).toBe(409);
    expect(res.payload.error).toContain('Limite de fiado');
  });

  it('does not allow a confirmed payment to exceed the open balance', async () => {
    const { context } = contextMock({ data: null, error: { message: 'PAYMENT_EXCEEDS_OPEN_BALANCE', code: 'P0001' } });
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_confirm_payment',
      receivableId: 'receivable-1',
      amount: 101,
      feeWithheld: 0,
      paymentMethod: 'pix',
      idempotencyKey: 'payment-over-test-01',
    });
    expect(res.statusCode).toBe(409);
    expect(res.payload.error).toContain('supera o saldo');
  });

  it('rejects alert thresholds above one hundred percent', async () => {
    const { context } = contextMock();
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_save_limits',
      globalLimit: 1000,
      alertThreshold: 100.01,
      limitPolicy: 'require_confirmation',
    });
    expect(res.statusCode).toBe(400);
  });
  it('blocks all writes when the server confirms the trial expired', async () => {
    const { context, rpc } = contextMock({ data: { id: 'customer-1' } }, 'expired');
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado',
      customerId: 'customer-1',
      description: 'Venda após expiração',
      amount: 100,
      dueDate: '2026-12-20',
      paymentMethod: 'pix',
      idempotencyKey: 'expired-trial-key-01',
    });
    expect(res.statusCode).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('blocks an administrative owner when the billing trial is expired', async () => {
    const { context, rpc } = contextMock({ data: { sale_id: 'sale-owner', receivable_id: 'rec-owner' } }, 'owner_expired');
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado',
      customerId: 'customer-1',
      description: 'Venda do owner sem assinatura',
      amount: 100,
      dueDate: '2026-12-20',
      paymentMethod: 'pix',
      idempotencyKey: 'owner-sale-key-01',
    });
    expect(res.statusCode).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('allows a regular user with a current paid subscription to write financial data', async () => {
    const { context, rpc } = contextMock({ data: { sale_id: 'sale-paid', receivable_id: 'rec-paid' } }, 'paid');
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado', customerId: 'customer-1', description: 'Venda com assinatura paga',
      amount: 100, dueDate: '2026-12-20', paymentMethod: 'pix', idempotencyKey: 'paid-user-key-01',
    });
    expect(res.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('finance_create_fiado_sale', expect.objectContaining({ p_user_id: 'authenticated-user-1' }));
  });

  it('allows an administrative owner with a current paid subscription to write financial data', async () => {
    const { context, rpc } = contextMock({ data: { sale_id: 'sale-owner-paid', receivable_id: 'rec-owner-paid' } }, 'owner_paid');
    const res = responseMock();
    await handleFinanceRecoveryAction({ method: 'POST' } as VercelRequest, res, context as any, {
      action: 'finance_create_fiado', customerId: 'customer-1', description: 'Venda owner com assinatura paga',
      amount: 100, dueDate: '2026-12-20', paymentMethod: 'pix', idempotencyKey: 'paid-owner-key-01',
    });
    expect(res.statusCode).toBe(201);
    expect(rpc).toHaveBeenCalledOnce();
    expect(rpc).toHaveBeenCalledWith('finance_create_fiado_sale', expect.objectContaining({ p_user_id: 'authenticated-user-1' }));
  });

});
