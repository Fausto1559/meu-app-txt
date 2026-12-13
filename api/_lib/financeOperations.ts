import type { SupabaseClient } from '@supabase/supabase-js';

type FinanceOperation = 'create_customer' | 'create_fiado_sale' | 'confirm_receivable_payment';

function positiveAmount(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n > 0 && n <= 999999999999.99 ? Math.round(n * 100) / 100 : null;
}
function optionalAmount(value: unknown): number | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(',', '.')) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 999999999999.99 ? Math.round(n * 100) / 100 : undefined;
}
function textValue(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return s.length > 0 && s.length <= max ? s : null;
}

const RPC_ERRORS: Record<string, { status: number; message: string }> = {
  CUSTOMER_PHONE_ALREADY_EXISTS: { status: 409, message: 'Já existe um cliente ativo com esse telefone.' },
  CUSTOMER_NOT_FOUND: { status: 404, message: 'Cliente não encontrado nesta conta.' },
  FIADO_LIMIT_CONFIRMATION_REQUIRED: { status: 409, message: 'O limite de fiado será ultrapassado. Revise e autorize conscientemente a exceção.' },
  PAYMENT_EXCEEDS_OPEN_BALANCE: { status: 409, message: 'O recebimento informado ultrapassa o saldo em aberto.' },
  RECEIVABLE_NOT_OPEN: { status: 409, message: 'Este recebível não está aberto para novos pagamentos.' },
  RECEIVABLE_ALREADY_SETTLED: { status: 409, message: 'Este recebível já está quitado.' },
  IDEMPOTENCY_KEY_REUSED: { status: 409, message: 'Esta solicitação já foi utilizada com dados diferentes.' },
  RECEIVABLE_NOT_FOUND: { status: 404, message: 'Recebível não encontrado nesta conta.' },
};

export async function executeFinanceOperation(
  supabase: SupabaseClient,
  userId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; payload: Record<string, unknown> }> {
  const operation = body.financeOperation as FinanceOperation;
  let rpc: string;
  let args: Record<string, unknown>;

  if (operation === 'create_customer') {
    const name = textValue(body.name, 120);
    const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
    const email = typeof body.email === 'string' && body.email.trim() ? body.email.trim() : null;
    const limit = optionalAmount(body.individualCreditLimit);
    const threshold = body.alertThresholdPercent === '' || body.alertThresholdPercent == null
      ? null
      : Number(body.alertThresholdPercent);
    if (!name || name.length < 2 || (body.phone != null && typeof body.phone !== 'string') ||
      (email && (email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email))) ||
      limit === undefined || (threshold !== null && (!Number.isFinite(threshold) || threshold < 0 || threshold > 100))) {
      return { status: 400, payload: { ok: false, error: 'Confira nome, telefone, e-mail e limites informados.' } };
    }
    rpc = 'finance_create_customer';
    args = {
      p_user_id: userId, p_name: name, p_phone: phone || null, p_email: email,
      p_individual_credit_limit: limit ?? null, p_alert_threshold_percent: threshold,
    };
  } else if (operation === 'create_fiado_sale') {
    const customerId = textValue(body.customerId, 64);
    const description = textValue(body.description, 200);
    const amount = positiveAmount(body.amount);
    const dueDate = textValue(body.dueDate, 10);
    const method = textValue(body.paymentMethod, 32);
    const key = textValue(body.idempotencyKey, 128);
    const overrideReason = typeof body.limitOverrideReason === 'string' ? body.limitOverrideReason.trim() : null;
    if (!customerId || !description || !amount || !dueDate || !/^\\d{4}-\\d{2}-\\d{2}$/.test(dueDate) ||
      !['pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia'].includes(method || '') ||
      !key || key.length < 8 || (overrideReason && overrideReason.length > 300)) {
      return { status: 400, payload: { ok: false, error: 'Confira cliente, descrição, valor, vencimento e forma de pagamento.' } };
    }
    rpc = 'finance_create_fiado_sale';
    args = {
      p_user_id: userId, p_customer_id: customerId, p_description: description, p_amount: amount,
      p_due_date: dueDate, p_payment_method: method, p_idempotency_key: key,
      p_limit_override_reason: overrideReason || null,
    };
  } else if (operation === 'confirm_receivable_payment') {
    const receivableId = textValue(body.receivableId, 64);
    const amount = positiveAmount(body.amountReceived);
    const fee = optionalAmount(body.feeWithheld);
    const method = textValue(body.paymentMethod, 32);
    const key = textValue(body.idempotencyKey, 128);
    const receivedAt = textValue(body.receivedAt, 40);
    if (!receivableId || !amount || fee === undefined || fee === null || fee > amount || !method ||
      !['pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia'].includes(method) ||
      !key || key.length < 8 || !receivedAt || !Number.isFinite(Date.parse(receivedAt))) {
      return { status: 400, payload: { ok: false, error: 'Confira valor recebido, taxa, data e forma de pagamento.' } };
    }
    rpc = 'finance_confirm_receivable_payment';
    args = {
      p_user_id: userId, p_receivable_id: receivableId, p_gross_amount_received: amount,
      p_fee_withheld: fee, p_received_at: receivedAt, p_payment_method: method,
      p_idempotency_key: key, p_notes: typeof body.notes === 'string' ? body.notes.slice(0, 500) : null,
    };
  } else {
    return { status: 400, payload: { ok: false, error: 'Operação financeira desconhecida.' } };
  }

  const { data, error } = await supabase.rpc(rpc, args);
  if (error) {
    const code = (error.message || '').match(/(?:CUSTOMER_[A-Z_]+|FIADO_[A-Z_]+|PAYMENT_[A-Z_]+|RECEIVABLE_[A-Z_]+|IDEMPOTENCY_KEY_REUSED)/)?.[0];
    const known = code ? RPC_ERRORS[code] : undefined;
    if (known) return { status: known.status, payload: { ok: false, error: known.message, code } };
    console.error('Falha em operação financeira transacional:', { rpc, code: error.code, message: error.message });
    return { status: 503, payload: { ok: false, error: 'Não foi possível concluir a operação financeira. Nenhuma confirmação foi presumida.' } };
  }
  return { status: 200, payload: { ok: true, data } };
}
