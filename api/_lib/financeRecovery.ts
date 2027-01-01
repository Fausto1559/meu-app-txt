import type { VercelRequest, VercelResponse } from '@vercel/node';

type FinanceContext = { supabase: any; user: { id: string } };

function fail(res: VercelResponse, status: number, error: string) {
  return res.status(status).json({ ok: false, error });
}
function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const result = value.trim();
  return result.length > 0 && result.length <= max ? result : null;
}
function amount(value: unknown, allowZero = false): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n) || n > 999999999999.99 || (allowZero ? n < 0 : n <= 0)) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function dateOnly(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(value + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value ? value : null;
}
const methods = new Set(['pix','credito_vista','credito_parcelado','debito','dinheiro','boleto','transferencia']);

export async function hasCurrentFinancialEntitlement(supabase: any, userId: string): Promise<boolean> {
  const accountResult = await supabase.from('billing_accounts')
    .select('access_status,trial_ends_at,current_subscription_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (accountResult.error) throw accountResult.error;
  const account = accountResult.data;
  if (!account) return false;

  const now = Date.now();
  if (account.access_status === 'trial') {
    const trialEnd = typeof account.trial_ends_at === 'string' ? Date.parse(account.trial_ends_at) : Number.NaN;
    return Number.isFinite(trialEnd) && trialEnd > now;
  }
  if (account.access_status !== 'active' || typeof account.current_subscription_id !== 'string') return false;

  const subscriptionResult = await supabase.from('subscriptions')
    .select('status,current_period_end,metadata')
    .eq('id', account.current_subscription_id)
    .eq('user_id', userId)
    .maybeSingle();
  if (subscriptionResult.error) throw subscriptionResult.error;
  const subscription = subscriptionResult.data;
  if (!subscription) return false;

  if (subscription.status === 'active') {
    const periodEnd = typeof subscription.current_period_end === 'string'
      ? Date.parse(subscription.current_period_end)
      : Number.NaN;
    return Number.isFinite(periodEnd) && periodEnd > now;
  }
  if (subscription.status === 'canceled') {
    const metadataEnd = typeof subscription.metadata?.accessEndsAt === 'string'
      ? Date.parse(subscription.metadata.accessEndsAt)
      : Number.NaN;
    const periodEnd = typeof subscription.current_period_end === 'string'
      ? Date.parse(subscription.current_period_end)
      : Number.NaN;
    const accessEnd = Number.isFinite(metadataEnd) ? metadataEnd : periodEnd;
    return Number.isFinite(accessEnd) && accessEnd > now;
  }
  return false;
}

export async function handleFinanceRecoveryRead(req: VercelRequest, res: VercelResponse, context: FinanceContext) {
  const { supabase, user } = context;
  let hasAccess = false;
  try {
    hasAccess = await hasCurrentFinancialEntitlement(supabase, user.id);
  } catch (error) {
    console.error('Falha ao validar acesso financeiro para leitura:', error instanceof Error ? error.message : 'erro desconhecido');
    return fail(res, 503, 'Não foi possível validar o acesso financeiro. Nenhum dado operacional foi consultado.');
  }
  if (!hasAccess) return fail(res, 403, 'Seu período de acesso financeiro terminou. Consulte Planos e contratação para continuar.');
  const [settingsResult, customersResult, receivablesResult] = await Promise.all([
    supabase.from('per_user_settings').select('fixed_monthly_costs,contribution_per_sale,fiado_global_limit,fiado_alert_threshold_percent,fiado_limit_policy').eq('user_id', user.id).maybeSingle(),
    supabase.from('customers').select('id,name,phone,email,individual_credit_limit,alert_threshold_percent,created_at').eq('user_id', user.id).is('archived_at', null).order('name'),
    supabase.from('receivables').select('id,customer_id,amount_due,due_date,payment_method,status,origin_description,created_at').eq('user_id', user.id).eq('receivable_type','customer_credit').neq('status','canceled').order('due_date'),
  ]);
  if (settingsResult.error || customersResult.error || receivablesResult.error) {
    console.error('Falha ao consultar Radar Fiado:', settingsResult.error?.message, customersResult.error?.message, receivablesResult.error?.message);
    return fail(res, 503, 'Não foi possível consultar os dados de fiado.');
  }
  const receivables = receivablesResult.data || [];
  const ids = receivables.map((r: any) => r.id);
  const balancesResult = ids.length
    ? await supabase.from('receivable_balances').select('receivable_id,open_balance,confirmed_gross_received,confirmed_net_received,balance_status').eq('user_id', user.id).in('receivable_id', ids)
    : { data: [], error: null };
  if (balancesResult.error) return fail(res, 503, 'Não foi possível consultar os saldos dos recebimentos.');
  const balances = new Map((balancesResult.data || []).map((b: any) => [b.receivable_id, b]));
  const paymentRowsResult = ids.length
    ? await supabase.from('receivable_payments')
      .select('id,receivable_id,gross_amount_received,fee_withheld,net_amount_received,received_at,payment_method,status,notes,created_at')
      .eq('user_id', user.id)
      .in('receivable_id', ids)
      .order('received_at', { ascending: false })
    : { data: [], error: null };
  if (paymentRowsResult.error) return fail(res, 503, 'Não foi possível consultar o histórico de pagamentos.');

  const paymentRows = paymentRowsResult.data || [];
  const paymentIds = paymentRows.map((payment: any) => payment.id);
  const reversalsResult = paymentIds.length
    ? await supabase.from('receivable_payment_reversals')
      .select('id,payment_id,gross_amount_reversed,fee_reversed,net_amount_reversed,reversed_at,reason,created_at')
      .eq('user_id', user.id)
      .in('payment_id', paymentIds)
      .order('reversed_at', { ascending: false })
    : { data: [], error: null };
  if (reversalsResult.error) return fail(res, 503, 'Não foi possível consultar o histórico de estornos.');

  const reversalsByPayment = new Map<string, any[]>();
  for (const reversal of reversalsResult.data || []) {
    const rows = reversalsByPayment.get(reversal.payment_id) || [];
    rows.push(reversal);
    reversalsByPayment.set(reversal.payment_id, rows);
  }
  const roundCurrency = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const paymentHistory = paymentRows.map((payment: any) => {
    const reversals = reversalsByPayment.get(payment.id) || [];
    const reversedGross = roundCurrency(reversals.reduce((sum, row) => sum + Number(row.gross_amount_reversed || 0), 0));
    const reversedFee = roundCurrency(reversals.reduce((sum, row) => sum + Number(row.fee_reversed || 0), 0));
    return {
      ...payment,
      reversals,
      reversed_gross_amount: reversedGross,
      reversed_fee_amount: reversedFee,
      remaining_gross_amount: roundCurrency(Math.max(0, Number(payment.gross_amount_received || 0) - reversedGross)),
      remaining_fee_amount: roundCurrency(Math.max(0, Number(payment.fee_withheld || 0) - reversedFee)),
    };
  });

  const customers = customersResult.data || [];
  const customerMap = new Map(customers.map((c: any) => [c.id, c]));
  const enriched = receivables.map((r: any) => ({
    ...r,
    balance: balances.get(r.id) || { open_balance: r.amount_due, confirmed_gross_received: 0, confirmed_net_received: 0, balance_status: 'open' },
    customer: customerMap.get(r.customer_id) || null,
  }));
  const exposure = await supabase.from('fiado_global_exposure').select('exposure').eq('user_id', user.id).maybeSingle();
  if (exposure.error) return fail(res, 503, 'Não foi possível consultar o limite global.');
  return res.status(200).json({
    ok: true,
    settings: settingsResult.data || { fixed_monthly_costs: null, contribution_per_sale: null, fiado_global_limit: null, fiado_alert_threshold_percent: null, fiado_limit_policy: 'alert_only' },
    perSettings: {
      fixedMonthlyCosts: settingsResult.data?.fixed_monthly_costs == null ? null : Number(settingsResult.data.fixed_monthly_costs),
      contributionPerSale: settingsResult.data?.contribution_per_sale == null ? null : Number(settingsResult.data.contribution_per_sale),
    },
    globalExposure: Number(exposure.data?.exposure || 0),
    customers,
    receivables: enriched,
    paymentHistory,
  });
}

export async function handleFinanceRecoveryAction(req: VercelRequest, res: VercelResponse, context: FinanceContext, body: Record<string, any>) {
  const { supabase, user } = context;
  const action = text(body.action, 64);
  if (!action || !action.startsWith('finance_')) return fail(res, 400, 'Operação financeira não reconhecida.');
  let hasAccess = false;
  try {
    hasAccess = await hasCurrentFinancialEntitlement(supabase, user.id);
  } catch (error) {
    console.error('Falha ao validar acesso financeiro:', error instanceof Error ? error.message : 'erro desconhecido');
    return fail(res, 503, 'Não foi possível validar o acesso financeiro. Nenhuma alteração foi realizada.');
  }
  if (!hasAccess) return fail(res, 403, 'Seu período de acesso financeiro terminou. Consulte Planos e contratação para continuar.');
  if (action === 'finance_save_per_settings') {
    const fixedCosts = body.fixedMonthlyCosts === '' || body.fixedMonthlyCosts == null
      ? null : amount(body.fixedMonthlyCosts, true);
    const contribution = body.contributionPerSale === '' || body.contributionPerSale == null
      ? null : amount(body.contributionPerSale, true);
    if (fixedCosts === null && body.fixedMonthlyCosts !== '' && body.fixedMonthlyCosts != null) {
      return fail(res, 400, 'Custos fixos mensais inválidos.');
    }
    if (contribution === null && body.contributionPerSale !== '' && body.contributionPerSale != null) {
      return fail(res, 400, 'Contribuição por venda inválida.');
    }
    const { error } = await supabase.from('per_user_settings').upsert({
      user_id: user.id,
      fixed_monthly_costs: fixedCosts,
      contribution_per_sale: contribution,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    if (error) {
      console.error('Falha ao salvar parâmetros do P.E.R.:', error.message);
      return fail(res, 503, 'Não foi possível salvar os parâmetros do P.E.R.');
    }
    return res.status(200).json({ ok: true });
  }
  if (action === 'finance_save_limits') {
    const globalLimit = body.globalLimit === '' || body.globalLimit == null ? null : amount(body.globalLimit, true);
    const threshold = body.alertThreshold === '' || body.alertThreshold == null ? null : amount(body.alertThreshold, true);
    const policy = body.limitPolicy === 'require_confirmation' ? 'require_confirmation' : 'alert_only';
    if (globalLimit === null && body.globalLimit !== '' && body.globalLimit != null) return fail(res, 400, 'Limite global inválido.');
    if (threshold === null && body.alertThreshold !== '' && body.alertThreshold != null) return fail(res, 400, 'Percentual de alerta inválido.');
    if (threshold !== null && threshold > 100) return fail(res, 400, 'O alerta deve ficar entre 0 e 100%.');
    const settingsPatch = {
      fiado_global_limit: globalLimit,
      fiado_alert_threshold_percent: threshold,
      fiado_limit_policy: policy,
      updated_at: new Date().toISOString(),
    };
    const updateResult = await supabase.from('per_user_settings')
      .update(settingsPatch)
      .eq('user_id', user.id)
      .select('user_id')
      .maybeSingle();
    if (updateResult.error) {
      console.error('Falha ao atualizar limites de fiado:', updateResult.error.message);
      return fail(res, 503, 'Não foi possível salvar os limites de fiado.');
    }
    if (!updateResult.data) {
      const insertResult = await supabase.from('per_user_settings')
        .insert({ user_id: user.id, ...settingsPatch });
      if (insertResult.error) {
        console.error('Falha ao criar configurações de fiado:', insertResult.error.message);
        return fail(res, 503, 'Não foi possível salvar os limites de fiado.');
      }
    }
    return res.status(200).json({ ok: true });
  }
  if (action === 'finance_create_customer') {
    const name = text(body.name, 120);
    const phone = body.phone === '' || body.phone == null ? null : text(body.phone, 30);
    const email = body.email === '' || body.email == null ? null : text(body.email, 254);
    const individualLimit = body.individualLimit === '' || body.individualLimit == null ? null : amount(body.individualLimit, true);
    const threshold = body.alertThreshold === '' || body.alertThreshold == null ? null : amount(body.alertThreshold, true);
    if (!name || name.length < 2) return fail(res, 400, 'Informe o nome do cliente.');
    if (body.phone && !phone) return fail(res, 400, 'Telefone inválido.');
    if (body.email && !email) return fail(res, 400, 'E-mail inválido.');
    if (body.individualLimit !== '' && body.individualLimit != null && individualLimit === null) return fail(res, 400, 'Limite individual inválido.');
    if (body.alertThreshold !== '' && body.alertThreshold != null && (threshold === null || threshold > 100)) return fail(res, 400, 'Alerta individual deve ficar entre 0 e 100%.');
    const { data, error } = await supabase.rpc('finance_create_customer', { p_user_id: user.id, p_name: name, p_phone: phone, p_email: email, p_individual_credit_limit: individualLimit, p_alert_threshold_percent: threshold });
    if (error) {
      if (error.code === '23505') return fail(res, 409, 'Já existe um cliente ativo com esse telefone.');
      console.error('Falha ao cadastrar cliente:', error.message);
      return fail(res, 400, 'Não foi possível cadastrar o cliente. Confira os dados.');
    }
    return res.status(201).json({ ok: true, customer: data });
  }
  if (action === 'finance_update_customer') {
    const customerId = text(body.customerId, 36);
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const name = text(body.name, 120);
    const phone = body.phone === '' || body.phone == null ? null : text(body.phone, 30);
    const individualLimit = body.individualLimit === '' || body.individualLimit == null
      ? null : amount(body.individualLimit, true);
    const threshold = body.alertThreshold === '' || body.alertThreshold == null
      ? null : amount(body.alertThreshold, true);

    if (!customerId || !uuidPattern.test(customerId)) return fail(res, 400, 'Cliente inválido.');
    if (!name || name.length < 2) return fail(res, 400, 'Informe o nome do cliente.');
    if (body.phone && !phone) return fail(res, 400, 'Telefone inválido.');
    if (body.individualLimit !== '' && body.individualLimit != null && individualLimit === null) {
      return fail(res, 400, 'Limite individual inválido.');
    }
    if (body.alertThreshold !== '' && body.alertThreshold != null &&
        (threshold === null || threshold > 100)) {
      return fail(res, 400, 'Alerta individual deve ficar entre 0 e 100%.');
    }

    const { data, error } = await supabase.rpc('finance_update_customer', {
      p_user_id: user.id,
      p_customer_id: customerId,
      p_name: name,
      p_phone: phone,
      p_individual_credit_limit: individualLimit,
      p_alert_threshold_percent: threshold,
    });
    if (error) {
      if (error.code === '23505') return fail(res, 409, 'Já existe um cliente ativo com esse telefone.');
      if (error.code === 'P0002') return fail(res, 404, 'Cliente não encontrado nesta conta.');
      if (error.code === '22023' || error.code === '22P02') return fail(res, 400, 'Dados do cliente inválidos.');
      console.error('Falha ao atualizar cliente:', error.message);
      return fail(res, 503, 'Não foi possível atualizar o cliente.');
    }
    return res.status(200).json({ ok: true, customer: data });
  }
  if (action === 'finance_create_fiado') {
    const customerId = text(body.customerId, 64);
    const description = text(body.description, 200);
    const value = amount(body.amount);
    const dueDate = dateOnly(body.dueDate);
    const method = text(body.paymentMethod, 32);
    const overrideReason = body.overrideReason == null || body.overrideReason === '' ? null : text(body.overrideReason, 500);
    if (!customerId || !description || description.length < 2 || value === null || !dueDate || !method || !methods.has(method)) return fail(res, 400, 'Cliente, descrição, valor, vencimento e forma de recebimento são obrigatórios.');
    if (body.overrideReason && !overrideReason) return fail(res, 400, 'Justificativa da exceção é inválida.');
    const key = text(body.idempotencyKey, 128) || globalThis.crypto.randomUUID();
    const { data, error } = await supabase.rpc('finance_create_fiado_sale', { p_user_id: user.id, p_customer_id: customerId, p_description: description, p_amount: value, p_due_date: dueDate, p_payment_method: method, p_idempotency_key: key, p_limit_override_reason: overrideReason });
    if (error) {
      if (error.message?.includes('FIADO_LIMIT_CONFIRMATION_REQUIRED')) return fail(res, 409, 'Limite de fiado atingido. Confirme conscientemente a exceção e informe o motivo.');
      if (error.code === '23503') return fail(res, 404, 'Cliente não encontrado nesta conta.');
      console.error('Falha ao registrar venda fiado:', error.message);
      return fail(res, 400, 'Não foi possível registrar o fiado.');
    }
    return res.status(201).json({ ok: true, sale: data, idempotencyKey: key });
  }
  if (action === 'finance_confirm_payment') {
    const receivableId = text(body.receivableId, 64);
    const value = amount(body.amount);
    const fee = amount(body.feeWithheld ?? 0, true);
    const receivedAt = typeof body.receivedAt === 'string' && Number.isFinite(Date.parse(body.receivedAt)) ? new Date(body.receivedAt).toISOString() : new Date().toISOString();
    const method = text(body.paymentMethod, 32);
    if (!receivableId || value === null || fee === null || fee > value || !method || !methods.has(method)) return fail(res, 400, 'Recebimento, valor, taxa e forma de pagamento são inválidos.');
    const key = text(body.idempotencyKey, 128) || globalThis.crypto.randomUUID();
    const { data, error } = await supabase.rpc('finance_confirm_receivable_payment', { p_user_id: user.id, p_receivable_id: receivableId, p_gross_amount_received: value, p_fee_withheld: fee, p_received_at: receivedAt, p_payment_method: method, p_idempotency_key: key, p_notes: text(body.notes, 500) });
    if (error) {
      if (error.message?.includes('PAYMENT_EXCEEDS_OPEN_BALANCE')) return fail(res, 409, 'O recebimento supera o saldo em aberto.');
      if (error.message?.includes('RECEIVABLE_ALREADY_SETTLED') || error.message?.includes('RECEIVABLE_NOT_OPEN')) return fail(res, 409, 'Este recebimento já foi quitado ou não está aberto.');
      if (error.code === 'P0002') return fail(res, 404, 'Recebimento não encontrado nesta conta.');
      console.error('Falha ao confirmar recebimento:', error.message);
      return fail(res, 400, 'Não foi possível confirmar o recebimento.');
    }
    return res.status(200).json({ ok: true, payment: data, idempotencyKey: key });
  }
  if (action === 'finance_reverse_payment') {
    const paymentId = text(body.paymentId, 36);
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const grossAmount = amount(body.grossAmount);
    const feeReversed = amount(body.feeReversed ?? 0, true);
    const reason = text(body.reason, 500);
    if (!paymentId || !uuidPattern.test(paymentId)) return fail(res, 400, 'Pagamento inválido.');
    if (grossAmount === null || feeReversed === null || feeReversed > grossAmount) {
      return fail(res, 400, 'Valor bruto e taxa do estorno são inválidos.');
    }
    if (!reason || reason.length < 3) return fail(res, 400, 'Informe o motivo do estorno (mínimo de 3 caracteres).');
    const key = text(body.idempotencyKey, 128) || globalThis.crypto.randomUUID();
    const { data, error } = await supabase.rpc('finance_reverse_receivable_payment', {
      p_user_id: user.id,
      p_payment_id: paymentId,
      p_gross_amount_reversed: grossAmount,
      p_fee_reversed: feeReversed,
      p_reason: reason,
      p_idempotency_key: key,
    });
    if (error) {
      if (error.message?.includes('REVERSAL_EXCEEDS_REMAINING_PAYMENT')) {
        return fail(res, 409, 'O estorno supera o valor bruto ou a taxa ainda reversível deste pagamento.');
      }
      if (error.message?.includes('CONFIRMED_PAYMENT_NOT_FOUND') || error.code === 'P0002') {
        return fail(res, 404, 'Pagamento confirmado não encontrado nesta conta.');
      }
      if (error.message?.includes('IDEMPOTENCY_KEY_REUSED') || error.code === '23505') {
        return fail(res, 409, 'Esta chave de operação já foi utilizada com outros dados. Atualize a tela e tente novamente.');
      }
      if (/REVERSAL_AMOUNT_INVALID|REVERSAL_FEE_INVALID|REVERSAL_REASON_REQUIRED|IDEMPOTENCY_KEY_INVALID/.test(error.message || '') ||
          error.code === '22023' || error.code === '22P02') {
        return fail(res, 400, 'Dados do estorno inválidos.');
      }
      console.error('Falha ao registrar estorno compensatório:', error.message);
      return fail(res, 503, 'Não foi possível registrar o estorno. O pagamento original foi preservado.');
    }
    return res.status(200).json({ ok: true, reversal: data, idempotencyKey: key });
  }
  return fail(res, 400, 'Operação financeira não reconhecida.');
}
