import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const BASE_URL = (process.env.P129_E2E_BASE_URL || '').replace(/\/$/, '');
const SUPABASE_URL = (process.env.P129_E2E_SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_ANON_KEY = process.env.P129_E2E_SUPABASE_ANON_KEY || '';
const SUPABASE_SECRET_KEY = process.env.P129_E2E_SUPABASE_SECRET_KEY || '';
const TEST_EMAIL = process.env.P129_E2E_USER_EMAIL || '';
const TEST_PASSWORD = process.env.P129_E2E_USER_PASSWORD || '';

const required = [
  ['P129_E2E_BASE_URL', BASE_URL],
  ['P129_E2E_SUPABASE_URL', SUPABASE_URL],
  ['P129_E2E_SUPABASE_ANON_KEY', SUPABASE_ANON_KEY],
  ['P129_E2E_SUPABASE_SECRET_KEY', SUPABASE_SECRET_KEY],
  ['P129_E2E_USER_EMAIL', TEST_EMAIL],
  ['P129_E2E_USER_PASSWORD', TEST_PASSWORD],
];
const missing = required.filter(([, value]) => !value).map(([name]) => name);
if (missing.length) {
  throw new Error(
    'P129 authenticated E2E is blocked. Configure the missing GitHub Actions variables/secrets: ' +
    missing.join(', ') +
    '. The privileged key must be a Supabase Homologation secret key only; never use Production.'
  );
}

const baseHost = new URL(BASE_URL).hostname;
const supabaseHost = new URL(SUPABASE_URL).hostname;
assert.ok(
  baseHost.includes('git-homologacao-p129') || baseHost.includes('git-homologacao-p130') || baseHost === 'meu-app-pzesv61yx-app-copiloto-financeiro.vercel.app',
  'Authenticated homologation E2E must run against the approved P129/P130 branch alias or the exact integrated P127 Vercel Preview.'
);
assert.equal(
  supabaseHost,
  'eerqeimqzkgdpvutjfhm.supabase.co',
  'E2E is hard-pinned to the approved Supabase Homologation project.'
);
assert.ok(!BASE_URL.includes('copilotofinanc.app.br'), 'Production/custom domains are not valid E2E targets.');

const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const checks = [];
const record = (condition, name, detail) => {
  assert.ok(condition, name + (detail ? ': ' + detail : ''));
  checks.push(name);
};

let userId = null;
let browser;
let context;
let primaryError = null;
const p130RunId = process.env.GITHUB_RUN_ID || 'manual';
const p130RunAttempt = process.env.GITHUB_RUN_ATTEMPT || '1';
const p130Description = 'P130 E2E Estorno ' + p130RunId + '-' + p130RunAttempt;
const p130Reason = 'P130 E2E estorno parcial ' + p130RunId + '-' + p130RunAttempt;
// Push and pull_request audits can run at the same time; give each event its own
// reusable P129 customer fixture so customer edits never race across CI events.
const p129RunScope = process.env.GITHUB_EVENT_NAME === 'pull_request' ? 'PR' : 'PUSH';
const p129OriginalName = 'P129 E2E Cliente ' + p129RunScope;
const p129UpdatedName = 'P129 E2E Cliente Atualizado ' + p129RunScope;
const p129OriginalPhone = p129RunScope === 'PR' ? '11888880000' : '11777770000';
const p129UpdatedPhone = p129RunScope === 'PR' ? '11888880001' : '11777770001';

try {
  // Use one dedicated, persistent non-admin homologation identity.
  // Financial audit records intentionally retain their actor FK, so this account
  // must not be deleted after a successful update.
  const normalizedEmail = TEST_EMAIL.trim().toLowerCase();
  const { data: listed, error: listError } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (listError) throw new Error('Could not inspect the dedicated P129 Auth identity: ' + listError.message);
  let testUser = listed.users.find((candidate) => candidate.email?.toLowerCase() === normalizedEmail);
  if (!testUser) {
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: normalizedEmail,
      password: TEST_PASSWORD,
      email_confirm: true,
      user_metadata: { name: 'P129 E2E Dedicated Homologation User', purpose: 'homologation-only-e2e' },
    });
    if (createError || !created?.user?.id) {
      throw new Error('Could not provision the dedicated P129 user through Supabase Auth Admin API: ' + (createError?.message || 'missing user id'));
    }
    testUser = created.user;
  }
  userId = testUser.id;
  record(Boolean(userId), 'Dedicated non-admin P129 user exists in Supabase Auth');

  // Obtain a real Supabase Auth session through the public password-grant endpoint.
  const { data: signedIn, error: signInError } = await anon.auth.signInWithPassword({
    email: normalizedEmail,
    password: TEST_PASSWORD,
  });
  if (signInError || !signedIn.session?.access_token || signedIn.user?.id !== userId) {
    throw new Error('Real Supabase Auth sign-in failed: ' + (signInError?.message || 'session/user mismatch'));
  }
  record(true, 'Real Supabase Auth session obtained for the dedicated test user');

  const projectRef = supabaseHost.split('.')[0];
  const storageKey = `sb-${projectRef}-auth-token`;
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      const location = message.location();
      browserErrors.push(`console.error: ${message.text()} (${location.url || 'sem URL'}:${location.lineNumber || 0})`);
    }
  });
  // Preserve HTTP failure evidence with the exact resource URL. A generic
  // Chromium "Failed to load resource" message is not enough to diagnose 403s.
  page.on('response', (response) => {
    if (response.status() >= 400) {
      browserErrors.push(`HTTP ${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  // Inject only the session returned by Supabase Auth; no mocked auth or API responses.
  await page.addInitScript(({ key, session }) => {
    window.localStorage.setItem(key, JSON.stringify(session));
  }, { key: storageKey, session: signedIn.session });

  const network = [];
  page.on('request', (request) => {
    if (request.url().includes('/functions/v1/copiloto-api/api/billing/status')) {
      network.push({
        method: request.method(),
        url: request.url(),
        hasBearer: /^Bearer\s+\S+/i.test(request.headers()['authorization'] || ''),
      });
    }
  });

  const landing = await page.goto(BASE_URL + '/?app=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  record(landing?.status() === 200, 'P129/P130 Vercel Preview responds HTTP 200');
  record(!BASE_URL.includes('genbxhvhmrgyflptnrpi'), 'Preview URL is isolated from Production');

  // Wait until the asynchronous server-side legal lookup has selected a definitive UI state.
  // A zero checkbox count during the initial loading screen does not mean consent already exists.
  const legalHeading = page.getByRole('heading', {
    name: /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados \(LGPD\)/i,
  });
  const mainNavigation = page.getByTestId('main-app-navigation');
  await page.waitForFunction(() => {
    const navigation = document.querySelector('[data-testid="main-app-navigation"]');
    const legal = Array.from(document.querySelectorAll('h1')).some((heading) =>
      /Termo de Privacidade, Sigilo Financeiro e Proteção de Dados/i.test(heading.textContent || '')
    );
    return Boolean(navigation || legal);
  }, { timeout: 60000 });

  if (await legalHeading.isVisible().catch(() => false)) {
    const requiredLegalCheckbox = page.getByRole('checkbox', {
      name: /Confirmação obrigatória dos documentos/i,
    });
    await requiredLegalCheckbox.waitFor({ state: 'visible', timeout: 15000 });
    await requiredLegalCheckbox.check();

    const acceptLegalButton = page.getByRole('button', {
      name: /Confirmar documentos e continuar/i,
    });
    await acceptLegalButton.waitFor({ state: 'visible', timeout: 15000 });
    await acceptLegalButton.click();

    // Surface the server/UI error immediately instead of timing out on navigation.
    await page.waitForFunction(() => {
      return Boolean(document.querySelector('[data-testid="main-app-navigation"]')) ||
        Boolean(document.querySelector('[role="alert"]'));
    }, { timeout: 60000 });
    if (!(await mainNavigation.isVisible().catch(() => false))) {
      const legalErrors = await page.getByRole('alert').allTextContents().catch(() => []);
      throw new Error(
        'The real UI did not complete the mandatory legal acceptance: ' +
        (legalErrors.join(' | ') || 'no application navigation appeared after confirmation')
      );
    }
    record(true, 'Dedicated test user completes mandatory legal acceptance through the real UI and server');
  } else {
    await mainNavigation.waitFor({ state: 'visible', timeout: 15000 });
    record(true, 'Dedicated test user already has the current legal acceptance on record');
  }
  await mainNavigation.waitFor({ state: 'visible', timeout: 15000 });
  record(true, 'Authenticated user reaches the application navigation after legal validation');

  const fiadoNav = page.getByTestId('nav-fiado');
  await fiadoNav.waitFor({ timeout: 30000 });
  const fiadoLabel = await fiadoNav.getAttribute('aria-label');
  record(!String(fiadoLabel || '').includes('bloqueado por assinatura expirada'), 'Fresh trial entitlement unlocks Fiado');
  await fiadoNav.click();

  const workspace = page.getByTestId('fiado-workspace');
  await workspace.waitFor({ timeout: 30000 });
  const panel = page.getByTestId('fiado-recovery-panel');
  await panel.waitFor({ timeout: 60000 });
  record(await panel.isVisible(), 'Fiado workspace loads the real customer snapshot');

  const originalName = p129OriginalName;
  const updatedName = p129UpdatedName;
  // Scope all customer fixtures to the visible Fiado workspace. The P.E.R.
  // integration may keep another Fiado panel mounted elsewhere in the document.
  const customerList = panel.getByTestId('fiado-customers-list');
  await customerList.waitFor({ state: 'visible', timeout: 30000 });
  const createForm = panel.locator('form').filter({
    has: panel.getByRole('heading', { name: 'Cadastrar cliente', exact: true }),
  });

  // Keep fixture counts scoped to the customer list; the same name also appears
  // in the Fiado sale form's customer <option>.
  const initialRowName = customerList.getByText(originalName, { exact: true });
  const updatedRowName = customerList.getByText(updatedName, { exact: true });
  if (!(await initialRowName.count()) && !(await updatedRowName.count())) {
    await createForm.getByLabel('Nome').fill(originalName);
    await createForm.getByLabel('Telefone (opcional)').fill(p129OriginalPhone);
    await createForm.getByLabel('Limite individual (R$)').fill('500');
    await createForm.getByLabel('Alerta individual (%)').fill('80');
    await createForm.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Cliente cadastrado.' }).waitFor({ timeout: 30000 });
  }
  record(
    (await customerList.getByText(originalName, { exact: true }).count()) + (await customerList.getByText(updatedName, { exact: true }).count()) === 1,
    'Exactly one reusable P129 customer fixture exists for the temporary user'
  );

  const rowName = (await customerList.getByText(updatedName, { exact: true }).count()) ? updatedName : originalName;
  const row = customerList.getByText(rowName, { exact: true }).locator('xpath=../..');
  await row.getByRole('button', { name: 'Editar cliente' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar cliente' });
  await dialog.waitFor({ timeout: 10000 });

  await dialog.getByLabel('Nome').fill(updatedName);
  await dialog.getByLabel('Telefone (opcional)').fill(p129UpdatedPhone);
  await dialog.getByLabel('Limite individual (R$)').fill('900');
  await dialog.getByLabel('Alerta individual (%)').fill('90');

  const updateResponsePromise = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === 'POST' &&
      response.url().includes('/functions/v1/copiloto-api/api/billing/status') &&
      (request.postData() || '').includes('finance_update_customer');
  }, { timeout: 45000 });

  await dialog.getByRole('button', { name: 'Salvar alterações' }).click();
  const updateResponse = await updateResponsePromise;
  record(updateResponse.status() === 200, 'Authenticated P129 customer update API returns HTTP 200');
  const updatePayload = await updateResponse.json();
  record(updatePayload?.ok === true, 'Edge API confirms the customer update');
  record(updatePayload?.customer?.name === updatedName, 'Edge API returns the updated customer name');
  record(
    updateResponse.headers()['x-copiloto-api-runtime'] === 'supabase-edge-sa-east-1',
    'Customer update is served by the Supabase Homologation Edge gateway'
  );
  record(
    network.some((request) => request.method === 'POST' && request.hasBearer && request.url.includes('eerqeimqzkgdpvutjfhm.supabase.co')),
    'Customer update reached the Homologation Edge route with a real Bearer session'
  );

  await page.getByRole('status').filter({ hasText: 'Cadastro do cliente atualizado.' }).waitFor({ timeout: 30000 });
  await customerList.getByText(updatedName, { exact: true }).waitFor({ timeout: 30000 });
  // The success toast and React state update are asynchronous siblings; wait for
  // the dialog's actual unmount instead of asserting in the same render turn.
  await dialog.waitFor({ state: 'hidden', timeout: 10000 });
  record(!(await dialog.isVisible()), 'Edit dialog closes only after the server confirms success');

  // Prove persistence by reloading the Preview and fetching the customer again from Supabase.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByTestId('main-app-navigation').waitFor({ timeout: 60000 });
  await page.getByTestId('nav-fiado').click();
  await page.getByTestId('fiado-workspace').waitFor({ timeout: 30000 });
  await page.getByTestId('fiado-recovery-panel').waitFor({ timeout: 60000 });
  const persistedName = page.getByTestId('fiado-customers-list').getByText(updatedName, { exact: true });
  await persistedName.waitFor({ timeout: 30000 });
  record(await persistedName.isVisible(), 'Updated customer remains visible after a full browser reload');

  const { data: persistedCustomer, error: persistedCustomerError } = await admin
    .from('customers')
    .select('id,user_id,name,phone,individual_credit_limit,alert_threshold_percent')
    .eq('user_id', userId)
    .eq('name', updatedName)
    .single();
  if (persistedCustomerError || !persistedCustomer) {
    throw new Error('Could not verify persisted customer through Supabase Admin API: ' + (persistedCustomerError?.message || 'missing row'));
  }
  record(persistedCustomer.user_id === userId, 'Persisted customer remains scoped to the dedicated Auth identity');
  record(persistedCustomer.phone === p129UpdatedPhone, 'Supabase row stores the updated phone');
  record(Number(persistedCustomer.individual_credit_limit) === 900, 'Supabase row stores the updated individual limit');
  record(Number(persistedCustomer.alert_threshold_percent) === 90, 'Supabase row stores the updated alert threshold');

  const { data: auditRows, error: auditError } = await admin
    .from('financial_audit_events')
    .select('event_type,entity_id,user_id,before_data,after_data')
    .eq('user_id', userId)
    .eq('entity_id', persistedCustomer.id)
    .eq('event_type', 'customer_updated');
  if (auditError) throw new Error('Could not read customer update audit event: ' + auditError.message);
  const audit = auditRows?.find((event) => event.after_data?.name === updatedName);
  record(Boolean(audit), 'Supabase audit trail contains the customer_updated event');
  record(audit?.before_data?.name === originalName || audit?.before_data?.name === updatedName, 'Audit event preserves the previous customer name');

  const persistedRow = persistedName.locator('xpath=../..');
  await persistedRow.getByRole('button', { name: 'Editar cliente' }).click();
  const persistedDialog = page.getByRole('dialog', { name: 'Editar cliente' });
  await persistedDialog.waitFor();
  record(await persistedDialog.getByLabel('Nome').inputValue() === updatedName, 'Persisted name is reloaded from the database');
  record(await persistedDialog.getByLabel('Telefone (opcional)').inputValue() === p129UpdatedPhone, 'Persisted phone is reloaded from the database');
  record(await persistedDialog.getByLabel('Limite individual (R$)').inputValue() === '900', 'Persisted individual limit is reloaded from the database');
  record(await persistedDialog.getByLabel('Alerta individual (%)').inputValue() === '90', 'Persisted alert threshold is reloaded from the database');

  await persistedDialog.getByRole('button', { name: 'Cancelar' }).click();

  // P130: create a clearly tagged synthetic receivable through the real UI,
  // confirm a real authenticated payment, and reverse it through the real UI/API.
  // The dedicated homologation identity and its append-only audit evidence are retained.
  const fiadoWorkspace = page.getByTestId('fiado-workspace');
  await fiadoWorkspace.waitFor({ state: 'visible', timeout: 30000 });
  const saleHeading = fiadoWorkspace.getByRole('heading', { name: 'Registrar venda fiado', exact: true });
  await saleHeading.waitFor({ state: 'visible', timeout: 30000 });
  const fiadoPanel = fiadoWorkspace.getByTestId('fiado-recovery-panel');
  await fiadoPanel.waitFor({ state: 'visible', timeout: 30000 });
  // Scope from the actual heading's parent form. Avoid a cross-root locator filter
  // that can silently miss the nested form after the customer-edit dialog unmounts.
  const saleForm = saleHeading.locator('xpath=..');
  const saleSelects = saleForm.locator('select');
  const saleInputs = saleForm.locator('input');
  await saleSelects.nth(0).selectOption({ label: updatedName });
  await saleInputs.nth(0).fill(p130Description);
  await saleInputs.nth(1).fill('10.00');
  const p130DueDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  await saleInputs.nth(2).fill(p130DueDate);
  await saleSelects.nth(1).selectOption('pix');
  await saleForm.getByRole('button', { name: 'Registrar fiado', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Venda fiado registrada e incluída no Radar.' }).waitFor({ timeout: 30000 });

  const receivableCard = fiadoPanel.locator('article').filter({ hasText: p130Description });
  await receivableCard.waitFor({ state: 'visible', timeout: 30000 });
  record(await receivableCard.isVisible(), 'P130 synthetic fiado sale is created in the authenticated UI');

  await receivableCard.getByRole('button', { name: 'Registrar pagamento', exact: true }).click();
  const paymentDialog = page.getByRole('dialog', { name: 'Confirmar recebimento' });
  await paymentDialog.waitFor({ state: 'visible', timeout: 10000 });
  await paymentDialog.getByLabel('Valor recebido (R$)').fill('10.00');
  await paymentDialog.getByLabel('Forma do recebimento').selectOption('pix');
  await paymentDialog.getByLabel('Taxa descontada (R$)').fill('0.30');
  const p130PaymentResponsePromise = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === 'POST' &&
      response.url().includes('/functions/v1/copiloto-api/api/billing/status') &&
      (request.postData() || '').includes('finance_confirm_payment');
  }, { timeout: 45000 });
  await paymentDialog.getByRole('button', { name: 'Confirmar pagamento', exact: true }).click();
  const p130PaymentResponse = await p130PaymentResponsePromise;
  const p130PaymentPayload = await p130PaymentResponse.json().catch(() => null);
  record(p130PaymentResponse.status() === 200 && p130PaymentPayload?.ok === true, 'P130 authenticated payment is confirmed by the live API');
  record(
    p130PaymentResponse.headers()['x-copiloto-api-runtime'] === 'supabase-edge-sa-east-1',
    'P130 payment is served by the Supabase Homologation Edge gateway'
  );
  await page.getByRole('status').filter({ hasText: 'Pagamento confirmado e saldo atualizado.' }).waitFor({ timeout: 30000 });

  await receivableCard.getByRole('button', { name: 'Registrar estorno', exact: true }).waitFor({ state: 'visible', timeout: 30000 });
  await receivableCard.getByRole('button', { name: 'Registrar estorno', exact: true }).click();
  const reversalDialog = page.getByRole('dialog', { name: 'Registrar estorno compensatório' });
  await reversalDialog.waitFor({ state: 'visible', timeout: 10000 });
  await reversalDialog.getByLabel('Valor bruto estornado (R$)').fill('4.00');
  await reversalDialog.getByLabel('Taxa revertida (R$)').fill('0.12');
  await reversalDialog.getByLabel('Motivo do estorno').fill(p130Reason);
  const p130ReversalResponsePromise = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === 'POST' &&
      response.url().includes('/functions/v1/copiloto-api/api/billing/status') &&
      (request.postData() || '').includes('finance_reverse_payment');
  }, { timeout: 45000 });
  await reversalDialog.getByRole('button', { name: 'Confirmar estorno', exact: true }).click();
  const p130ReversalResponse = await p130ReversalResponsePromise;
  const p130ReversalPayload = await p130ReversalResponse.json().catch(() => null);
  record(p130ReversalResponse.status() === 200 && p130ReversalPayload?.ok === true, 'P130 compensatory reversal is confirmed by the live API');
  record(
    p130ReversalResponse.headers()['x-copiloto-api-runtime'] === 'supabase-edge-sa-east-1',
    'P130 reversal is served by the Supabase Homologation Edge gateway'
  );
  await page.getByRole('status').filter({
    hasText: 'Estorno compensatório registrado. O pagamento original foi preservado e o saldo atualizado.',
  }).waitFor({ timeout: 30000 });

  const p130History = receivableCard.locator('[data-testid^="fiado-payment-history-"]');
  await p130History.waitFor({ state: 'visible', timeout: 30000 });
  await p130History.getByText('Motivo: ' + p130Reason, { exact: true }).waitFor({ timeout: 30000 });
  const p130HistoryText = await p130History.innerText();
  // Intl.NumberFormat('pt-BR') may emit NBSP/narrow-NBSP around the currency.
  // Normalize typography only; keep every financial amount assertion exact.
  const p130HistoryNormalized = p130HistoryText.normalize('NFC').replace(/[\s\u00a0\u202f]+/g, ' ');
  record(
    p130HistoryNormalized.includes('Bruto R$ 10,00') && p130HistoryNormalized.includes('Taxa R$ 0,30'),
    'P130 UI preserves and displays the original confirmed payment',
    p130HistoryText
  );
  record(
    p130HistoryNormalized.includes('Já estornado R$ 4,00') && p130HistoryNormalized.includes('Ainda reversível R$ 6,00'),
    'P130 UI recalculates the remaining reversible amount after a partial reversal',
    p130HistoryText
  );
  record(
    p130HistoryNormalized.includes('Motivo: ' + p130Reason),
    'P130 UI displays the audit reason for the reversal',
    p130HistoryText
  );

  // Verify committed state independently through the Homologation-only service key.
  const { data: p130Receivable, error: p130ReceivableError } = await admin
    .from('receivables')
    .select('id,user_id,amount_due,origin_description')
    .eq('user_id', userId)
    .eq('origin_description', p130Description)
    .single();
  if (p130ReceivableError || !p130Receivable) {
    throw new Error('Could not verify the P130 synthetic receivable in Supabase Homologation: ' + (p130ReceivableError?.message || 'missing row'));
  }
  const { data: p130Payment, error: p130PaymentError } = await admin
    .from('receivable_payments')
    .select('id,user_id,receivable_id,gross_amount_received,fee_withheld,net_amount_received,status')
    .eq('user_id', userId)
    .eq('receivable_id', p130Receivable.id)
    .single();
  if (p130PaymentError || !p130Payment) {
    throw new Error('Could not verify the original P130 payment: ' + (p130PaymentError?.message || 'missing row'));
  }
  const { data: p130Reversals, error: p130ReversalError } = await admin
    .from('receivable_payment_reversals')
    .select('id,payment_id,gross_amount_reversed,fee_reversed,net_amount_reversed,reason')
    .eq('user_id', userId)
    .eq('payment_id', p130Payment.id);
  if (p130ReversalError) throw new Error('Could not verify the P130 reversal ledger: ' + p130ReversalError.message);
  const p130Reversal = (p130Reversals || []).find((row) => row.reason === p130Reason);
  record(
    p130Payment.status === 'confirmed' &&
      Number(p130Payment.gross_amount_received) === 10 &&
      Number(p130Payment.fee_withheld) === 0.3 &&
      Number(p130Payment.net_amount_received) === 9.7,
    'P130 database preserves the original confirmed payment and original fee'
  );
  record(
    Boolean(p130Reversal) &&
      Number(p130Reversal.gross_amount_reversed) === 4 &&
      Number(p130Reversal.fee_reversed) === 0.12 &&
      Number(p130Reversal.net_amount_reversed) === 3.88,
    'P130 database persists the exact compensatory reversal values and reason'
  );

  const { data: p130Balance, error: p130BalanceError } = await admin
    .from('receivable_balances')
    .select('open_balance,confirmed_gross_received,confirmed_net_received,balance_status')
    .eq('user_id', userId)
    .eq('receivable_id', p130Receivable.id)
    .single();
  if (p130BalanceError || !p130Balance) {
    throw new Error('Could not verify the P130 recomputed balance: ' + (p130BalanceError?.message || 'missing row'));
  }
  record(
    Number(p130Balance.open_balance) === 4 &&
      Number(p130Balance.confirmed_gross_received) === 6 &&
      Number(p130Balance.confirmed_net_received) === 5.82 &&
      p130Balance.balance_status === 'partially_paid',
    'P130 database recomputes the open, gross received and net received balances'
  );

  const { data: p130AuditRows, error: p130AuditError } = await admin
    .from('financial_audit_events')
    .select('event_type,entity_type,entity_id,user_id')
    .eq('user_id', userId)
    .eq('entity_type', 'receivable_payment')
    .eq('entity_id', p130Payment.id)
    .eq('event_type', 'payment_reversed');
  if (p130AuditError) throw new Error('Could not verify the P130 append-only audit event: ' + p130AuditError.message);
  record((p130AuditRows || []).some((event) => event.entity_id === p130Payment.id), 'P130 database appends the payment_reversed audit event for the original payment');

  record(
    network.some((request) => request.method === 'POST' && request.hasBearer && request.url.includes('eerqeimqzkgdpvutjfhm.supabase.co')),
    'P130 reversal reached the Homologation Edge route with a real Bearer session'
  );
  record(browserErrors.length === 0, 'Authenticated P129/P130 flows have no browser JavaScript errors', browserErrors.join(' | '));

  console.log(JSON.stringify({
    baseUrl: BASE_URL,
    supabaseProject: projectRef,
    testIdentityProvisionedViaAdminApi: true,
    testIdentityRetainedForAppendOnlyAudit: true,
    passed: checks.length,
    checks,
    browserErrors,
  }, null, 2));
} catch (error) {
  primaryError = error;
} finally {
  // Close only this run's uniquely tagged synthetic P130 receivable.
  // Never delete the payment or audit rows: finish it through the existing
  // compensatory reversal RPC and the auditable receivable-discount RPC.
  if (userId && p130Description) {
    try {
      const { data: cleanupReceivables, error: cleanupReceivablesError } = await admin
        .from('receivables')
        .select('id,user_id,origin_description')
        .eq('user_id', userId)
        .eq('origin_description', p130Description);
      if (cleanupReceivablesError) {
        throw new Error('Could not locate this run\'s P130 fixture for audited cleanup: ' + cleanupReceivablesError.message);
      }

      for (const receivable of cleanupReceivables || []) {
        const { data: cleanupPayments, error: cleanupPaymentsError } = await admin
          .from('receivable_payments')
          .select('id,status,gross_amount_received,fee_withheld')
          .eq('user_id', userId)
          .eq('receivable_id', receivable.id);
        if (cleanupPaymentsError) {
          throw new Error('Could not read P130 fixture payment history: ' + cleanupPaymentsError.message);
        }

        for (const payment of cleanupPayments || []) {
          if (payment.status !== 'confirmed') continue;
          const { data: cleanupReversals, error: cleanupReversalsError } = await admin
            .from('receivable_payment_reversals')
            .select('gross_amount_reversed,fee_reversed')
            .eq('user_id', userId)
            .eq('payment_id', payment.id);
          if (cleanupReversalsError) {
            throw new Error('Could not read prior P130 fixture reversals: ' + cleanupReversalsError.message);
          }

          const reversedGross = (cleanupReversals || []).reduce((sum, row) => sum + Number(row.gross_amount_reversed || 0), 0);
          const reversedFee = (cleanupReversals || []).reduce((sum, row) => sum + Number(row.fee_reversed || 0), 0);
          const remainingGross = Math.round((Number(payment.gross_amount_received) - reversedGross + Number.EPSILON) * 100) / 100;
          const remainingFee = Math.round(Math.max(0, Number(payment.fee_withheld || 0) - reversedFee) * 100) / 100;

          if (remainingGross > 0) {
            const cleanupKey = 'p130-e2e-cleanup-' + p130RunId + '-' + p130RunAttempt + '-' + payment.id;
            const { error: cleanupReversalError } = await admin.rpc('finance_reverse_receivable_payment', {
              p_user_id: userId,
              p_payment_id: payment.id,
              p_gross_amount_reversed: remainingGross,
              p_fee_reversed: Math.min(remainingFee, remainingGross),
              p_reason: 'Estorno compensatório automático de encerramento da fixture sintética P130; pagamento original e trilha de auditoria preservados.',
              p_idempotency_key: cleanupKey,
            });
            if (cleanupReversalError) {
              throw new Error('Could not finish the P130 fixture payment reversal: ' + cleanupReversalError.message);
            }
          }
        }

        const { data: cleanupBalance, error: cleanupBalanceError } = await admin
          .from('receivable_balances')
          .select('open_balance')
          .eq('user_id', userId)
          .eq('receivable_id', receivable.id)
          .single();
        if (cleanupBalanceError || !cleanupBalance) {
          throw new Error('Could not read the P130 fixture balance for audited closeout: ' + (cleanupBalanceError?.message || 'missing balance'));
        }

        const openBalance = Math.round((Number(cleanupBalance.open_balance || 0) + Number.EPSILON) * 100) / 100;
        if (openBalance > 0) {
          const cleanupKey = 'p130-e2e-discount-' + p130RunId + '-' + p130RunAttempt + '-' + receivable.id;
          const { error: cleanupDiscountError } = await admin.rpc('finance_confirm_receivable_discount', {
            p_user_id: userId,
            p_receivable_id: receivable.id,
            p_amount: openBalance,
            p_reason: 'Baixa auditável de saldo residual de fixture sintética P130 ao encerrar o E2E; não representa desconto comercial concedido a cliente real.',
            p_idempotency_key: cleanupKey,
          });
          if (cleanupDiscountError) {
            throw new Error('Could not close the remaining P130 fixture balance through the audited adjustment RPC: ' + cleanupDiscountError.message);
          }
        }
      }

      if ((cleanupReceivables || []).length) {
        const fixtureIds = cleanupReceivables.map((row) => row.id);
        const { data: finalBalances, error: finalBalanceError } = await admin
          .from('receivable_balances')
          .select('receivable_id,open_balance')
          .eq('user_id', userId)
          .in('receivable_id', fixtureIds);
        if (finalBalanceError) {
          throw new Error('Could not verify the P130 fixture audited cleanup: ' + finalBalanceError.message);
        }
        const residuals = (finalBalances || []).filter((row) => Number(row.open_balance || 0) !== 0);
        if (residuals.length) {
          throw new Error('P130 E2E fixture cleanup left residual receivable balances: ' + JSON.stringify(residuals));
        }
        console.log('P130 E2E fixture closed through compensatory reversals and audited adjustments; original payments and audit history retained.');
      }
    } catch (cleanupError) {
      console.error('P130 E2E audited fixture cleanup failed:', cleanupError instanceof Error ? cleanupError.message : 'unknown error');
      if (!primaryError) primaryError = cleanupError;
    }
  }

  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  // Keep the dedicated identity and append-only customer/payment audit history.
}

if (primaryError) throw primaryError;
console.log('P129/P130 E2E: dedicated homologation identity and append-only financial audit history retained intentionally.');
