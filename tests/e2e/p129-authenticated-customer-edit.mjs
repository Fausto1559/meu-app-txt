import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const BASE_URL = (process.env.P129_E2E_BASE_URL || '').replace(/\\/$/, '');
const SUPABASE_URL = (process.env.P129_E2E_SUPABASE_URL || '').replace(/\\/$/, '');
const SUPABASE_ANON_KEY = process.env.P129_E2E_SUPABASE_ANON_KEY || '';
const SUPABASE_SECRET_KEY = process.env.P129_E2E_SUPABASE_SECRET_KEY || '';

const required = [
  ['P129_E2E_BASE_URL', BASE_URL],
  ['P129_E2E_SUPABASE_URL', SUPABASE_URL],
  ['P129_E2E_SUPABASE_ANON_KEY', SUPABASE_ANON_KEY],
  ['P129_E2E_SUPABASE_SECRET_KEY', SUPABASE_SECRET_KEY],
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
  baseHost.includes('homologacao-p129') || baseHost.includes('git-homologacao-p129'),
  'E2E must run against the P129 Vercel Preview branch alias.'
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
let cleanupError = null;

try {
  // Provision one fresh, non-admin identity using the official Supabase Auth Admin API.
  // Its random password is held only in memory and is never written to logs or artifacts.
  const runId = randomUUID();
  const email = `p129-e2e+${runId}@example.com`;
  const password = randomBytes(32).toString('base64url') + 'Aa1!';
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { name: 'P129 E2E Temporary User', purpose: 'homologation-only-e2e' },
  });
  if (createError || !created?.user?.id) {
    throw new Error('Could not provision temporary P129 user through Supabase Auth Admin API: ' + (createError?.message || 'missing user id'));
  }
  userId = created.user.id;
  record(Boolean(userId), 'Temporary user created through Supabase Auth Admin API');

  // Obtain a real Supabase Auth session through the public password-grant endpoint.
  const { data: signedIn, error: signInError } = await anon.auth.signInWithPassword({ email, password });
  if (signInError || !signedIn.session?.access_token || signedIn.user?.id !== userId) {
    throw new Error('Real Supabase Auth sign-in failed: ' + (signInError?.message || 'session/user mismatch'));
  }
  record(true, 'Real Supabase Auth session obtained for the temporary user');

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
    if (message.type() === 'error') browserErrors.push(message.text());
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
        hasBearer: /^Bearer\\s+\\S+/i.test(request.headers()['authorization'] || ''),
      });
    }
  });

  const landing = await page.goto(BASE_URL + '/?app=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  record(landing?.status() === 200, 'P129 Vercel Preview responds HTTP 200');
  record(!BASE_URL.includes('genbxhvhmrgyflptnrpi'), 'Preview URL is isolated from Production');

  // If this is a new identity, record the mandatory legal acknowledgement through the real UI/API.
  const legalCheckbox = page.getByRole('checkbox');
  await legalCheckbox.waitFor({ timeout: 60000 });
  record(await legalCheckbox.isVisible(), 'New Auth identity is required to review current legal documents');
  await legalCheckbox.check();
  await page.getByRole('button', { name: /Confirmar documentos e continuar/i }).click();
  await page.getByTestId('main-app-navigation').waitFor({ timeout: 60000 });
  record(true, 'Authenticated user reaches the application navigation after real legal acceptance');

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

  const originalName = 'P129 E2E Cliente';
  const updatedName = 'P129 E2E Cliente Atualizado';
  const createForm = page.locator('#per-fiado-panel form').filter({
    has: page.getByRole('heading', { name: 'Cadastrar cliente', exact: true }),
  });

  const initialRowName = panel.getByText(originalName, { exact: true });
  const updatedRowName = panel.getByText(updatedName, { exact: true });
  if (!(await initialRowName.count()) && !(await updatedRowName.count())) {
    await createForm.getByLabel('Nome').fill(originalName);
    await createForm.getByLabel('Telefone (opcional)').fill('11999990000');
    await createForm.getByLabel('Limite individual (R$)').fill('500');
    await createForm.getByLabel('Alerta individual (%)').fill('80');
    await createForm.getByRole('button', { name: 'Cadastrar cliente', exact: true }).click();
    await page.getByRole('status').filter({ hasText: 'Cliente cadastrado.' }).waitFor({ timeout: 30000 });
  }
  record(
    (await panel.getByText(originalName, { exact: true }).count()) + (await panel.getByText(updatedName, { exact: true }).count()) === 1,
    'Exactly one reusable P129 customer fixture exists for the temporary user'
  );

  const rowName = (await panel.getByText(updatedName, { exact: true }).count()) ? updatedName : originalName;
  const row = panel.getByText(rowName, { exact: true }).locator('xpath=../..');
  await row.getByRole('button', { name: 'Editar cliente' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar cliente' });
  await dialog.waitFor({ timeout: 10000 });

  await dialog.getByLabel('Nome').fill(updatedName);
  await dialog.getByLabel('Telefone (opcional)').fill('11999990001');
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
  await page.getByText(updatedName, { exact: true }).waitFor({ timeout: 30000 });
  record(!(await dialog.isVisible()), 'Edit dialog closes only after the server confirms success');

  // Prove persistence by reloading the Preview and fetching the customer again from Supabase.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByTestId('main-app-navigation').waitFor({ timeout: 60000 });
  await page.getByTestId('nav-fiado').click();
  await page.getByTestId('fiado-workspace').waitFor({ timeout: 30000 });
  await page.getByTestId('fiado-recovery-panel').waitFor({ timeout: 60000 });
  const persistedName = page.getByTestId('fiado-recovery-panel').getByText(updatedName, { exact: true });
  await persistedName.waitFor({ timeout: 30000 });
  record(await persistedName.isVisible(), 'Updated customer remains visible after a full browser reload');

  const persistedRow = persistedName.locator('xpath=../..');
  await persistedRow.getByRole('button', { name: 'Editar cliente' }).click();
  const persistedDialog = page.getByRole('dialog', { name: 'Editar cliente' });
  await persistedDialog.waitFor();
  record(await persistedDialog.getByLabel('Nome').inputValue() === updatedName, 'Persisted name is reloaded from the database');
  record(await persistedDialog.getByLabel('Telefone (opcional)').inputValue() === '11999990001', 'Persisted phone is reloaded from the database');
  record(await persistedDialog.getByLabel('Limite individual (R$)').inputValue() === '900', 'Persisted individual limit is reloaded from the database');
  record(await persistedDialog.getByLabel('Alerta individual (%)').inputValue() === '90', 'Persisted alert threshold is reloaded from the database');

  await persistedDialog.getByRole('button', { name: 'Cancelar' }).click();
  record(browserErrors.length === 0, 'Authenticated P129 flow has no browser JavaScript errors');

  console.log(JSON.stringify({
    baseUrl: BASE_URL,
    supabaseProject: projectRef,
    testIdentityProvisionedViaAdminApi: true,
    testIdentityWillBeDeleted: true,
    passed: checks.length,
    checks,
    browserErrors,
  }, null, 2));
} catch (error) {
  primaryError = error;
} finally {
  if (context) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  if (userId) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) cleanupError = error;
  }
}

if (primaryError) throw primaryError;
if (cleanupError) {
  throw new Error('P129 E2E passed or failed, but temporary Auth user cleanup failed: ' + cleanupError.message);
}
console.log('P129 E2E cleanup: temporary Auth identity deleted through Supabase Auth Admin API.');
