import { chromium } from 'playwright';

const baseUrl = (process.env.HOMOLOGATION_BASE_URL || 'https://sandbox-hook.copilotofinanc.app.br').replace(/\/$/, '');
const checks = [];
const failures = [];
const record = (condition, name, details = undefined) => {
  checks.push({ name, passed: Boolean(condition), ...(details === undefined ? {} : { details }) });
  if (!condition) failures.push(name);
};

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const browserErrors = [];
  page.on('pageerror', (error) => browserErrors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });

  // Public landing page: render, controls, official media and desktop layout.
  const landingResponse = await page.goto(baseUrl + '/', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(400);
  const landing = await page.evaluate(() => {
    const video = document.querySelector('video');
    return {
      title: document.title,
      rootMounted: Boolean(document.querySelector('#root')?.children.length),
      heading: document.body.innerText.includes('Mais clareza para o caixa.'),
      googleButton: [...document.querySelectorAll('button')].some((button) => button.innerText.includes('Entrar com o Google')),
      emailInput: Boolean(document.querySelector('input[type="email"]')),
      videoUrl: video?.currentSrc || video?.src || null,
      featureNavigation: [...document.querySelectorAll('a,button')].some((element) => element.innerText.includes('Botões & Funções')),
      plansVisible: document.body.innerText.includes('Planos'),
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

  record(landingResponse?.status() === 200, 'Landing page returns HTTP 200');
  record(landing.rootMounted && landing.heading, 'Landing page mounts React and displays the main heading');
  record(landing.googleButton && landing.emailInput, 'Landing page presents Google and email login controls');
  record(Boolean(landing.videoUrl), 'Landing page references the official presentation video');
  record(landing.featureNavigation && landing.plansVisible, 'Landing page exposes feature navigation and plans');
  record(landing.horizontalOverflow <= 4, 'Landing page has no horizontal overflow on desktop');

  if (landing.videoUrl) {
    // HEAD validates the public media asset without downloading its full 17 MB body
    // during every audit. Browser rendering and the real asset URL are still checked.
    const mediaResponse = await page.request.head(landing.videoUrl, { timeout: 30000 });
    const contentType = mediaResponse.headers()['content-type'] || '';
    const contentLength = Number(mediaResponse.headers()['content-length'] || 0);
    record(
      mediaResponse.status() === 200 && contentType.includes('video/') && contentLength > 0,
      'Official presentation video is served successfully',
      { method: 'HEAD', status: mediaResponse.status(), contentType, contentLength }
    );
  } else {
    record(false, 'Official presentation video is served successfully');
  }
  record(browserErrors.length === 0, 'Landing page has no JavaScript console or page errors');

  // Dedicated login: route intent, copy, form validity, and safe OTP flow.
  const loginResponse = await page.goto(baseUrl + '/?login=1', { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(300);
  const login = await page.evaluate(() => {
    const input = document.querySelector('input[type="email"]');
    return {
      url: location.href,
      heading: document.body.innerText.includes('Entrar no Copiloto Financeiro'),
      googleButton: [...document.querySelectorAll('button')].some((button) => button.innerText.includes('Entrar com o Google')),
      emailInput: Boolean(input),
      emailRequired: Boolean(input?.required),
      emailTypeIsEmail: input?.type === 'email',
      approvedInstructions: document.body.innerText.includes('Enviaremos um link seguro para seu e-mail.'),
      forbiddenSignUpText: /Criar conta|Primeiro acesso|Esqueci minha senha/i.test(document.body.innerText),
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });

  record(loginResponse?.status() === 200, 'Dedicated login returns HTTP 200');
  record(login.heading && login.googleButton && login.emailInput, 'Dedicated login renders its heading and access controls');
  record(login.approvedInstructions, 'Dedicated login displays the approved magic-link instructions');
  record(login.emailRequired && login.emailTypeIsEmail, 'Email field uses required HTML email validation');
  record(!login.forbiddenSignUpText, 'Dedicated login hides unwanted sign-up and password-recovery options');
  record(login.horizontalOverflow <= 4, 'Dedicated login has no horizontal overflow on desktop');

  const email = page.locator('input[type="email"]');
  await email.fill('invalid-address');
  record(!(await email.evaluate((input) => input.checkValidity())), 'Invalid email is rejected by native browser validation');

  // Intercept Supabase Auth to avoid sending a real email during CI.
  const otpRequests = [];
  await page.route('**/auth/v1/otp*', async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-allow-headers': 'apikey, authorization, content-type, x-client-info',
        },
        body: '',
      });
      return;
    }
    otpRequests.push({
      method: request.method(),
      url: request.url(),
      body: request.postDataJSON(),
    });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });

  await email.fill('e2e-homologacao@example.invalid');
  await page.getByRole('button', { name: 'Enviar link seguro por e-mail' }).click();
  await page.getByText('Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.').waitFor({ timeout: 10000 });

  record(otpRequests.length === 1 && otpRequests[0].method === 'POST', 'Valid email submits exactly one OTP request to the mocked Auth endpoint');
  const p129PublicLandingRedirect = process.env.HOMOLOGATION_EXPECT_PUBLIC_LANDING_REDIRECT === 'true';
  const otpRedirectTo = otpRequests.length === 1
    ? new URL(otpRequests[0].url).searchParams.get('redirect_to')
    : null;
  let otpRedirectMatchesPublicRoot = false;
  if (otpRedirectTo) {
    try {
      const actualRedirect = new URL(otpRedirectTo);
      const expectedLanding = new URL(baseUrl);
      otpRedirectMatchesPublicRoot =
        actualRedirect.origin === expectedLanding.origin &&
        actualRedirect.pathname === '/' &&
        actualRedirect.search === '' &&
        actualRedirect.hash === '' &&
        !actualRedirect.searchParams.has('app');
    } catch {
      otpRedirectMatchesPublicRoot = false;
    }
  }
  record(
    otpRequests.length === 1 &&
      String(otpRequests[0].url).includes('redirect_to=') &&
      (p129PublicLandingRedirect
        ? otpRedirectMatchesPublicRoot
        : decodeURIComponent(otpRequests[0].url).includes('app=1')),
    p129PublicLandingRedirect
      ? 'P129 magic-link request returns to the same public landing root without app=1'
      : 'Magic-link request keeps the explicit app entry intent',
  );
  record(
    otpRequests.length === 1 && String(otpRequests[0].body?.email || '').toLowerCase() === 'e2e-homologacao@example.invalid',
    'Magic-link request carries the entered address',
  );
  record(
    await page.getByText('Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.').isVisible(),
    'Successful mocked OTP displays the approved confirmation notice',
  );
  record(
    await page.getByRole('button', { name: /AGUARDE 60s/i }).isDisabled(),
    'Magic-link request activates the anti-spam cooldown',
  );

  await page.getByRole('button', { name: 'Voltar para a apresentação' }).click();
  await page.waitForURL((url) => url.pathname === '/' && !url.search.includes('login=1'));
  record(new URL(page.url()).pathname === '/', 'Return-to-presentation control navigates back to the landing page');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(baseUrl + '/?login=1', { waitUntil: 'networkidle', timeout: 60000 });
  const mobile = await page.evaluate(() => ({
    horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
    headingVisible: document.body.innerText.includes('Entrar no Copiloto Financeiro'),
    emailVisible: Boolean(document.querySelector('input[type="email"]')?.getBoundingClientRect().width),
  }));
  record(mobile.horizontalOverflow <= 4, 'Dedicated login has no horizontal overflow on mobile');
  record(mobile.headingVisible && mobile.emailVisible, 'Mobile login keeps the heading and email field visible');
  record(browserErrors.length === 0, 'Login and OTP UI have no JavaScript console or page errors');

  // P129 serves billing/webhook APIs through the Supabase Edge gateway.
  // Older homologation branches continue to use the legacy Vercel route.
  const supabaseUrl = (process.env.HOMOLOGATION_SUPABASE_URL || '').replace(/\/$/, '');
  const webhookUrl = supabaseUrl
    ? `${supabaseUrl}/functions/v1/copiloto-api/api/webhook`
    : `${baseUrl}/api/webhook`;
  const webhookHeaders = supabaseUrl ? { 'x-region': 'sa-east-1' } : {};

  const getWebhook = await page.request.get(webhookUrl, { headers: webhookHeaders });
  record(
    getWebhook.status() === 405 && getWebhook.headers()['allow'] === 'POST',
    supabaseUrl
      ? 'P129 Supabase Edge webhook accepts POST only'
      : 'Published webhook accepts POST only',
    { status: getWebhook.status(), allow: getWebhook.headers()['allow'] || null, endpoint: webhookUrl },
  );

  const invalidTokenPost = await page.request.post(webhookUrl, {
    headers: {
      ...webhookHeaders,
      'asaas-access-token': 'invalid-e2e-token',
      'content-type': 'application/json',
    },
    data: {
      id: 'evt-invalid-e2e-auth',
      event: 'PAYMENT_CREATED',
      dateCreated: new Date().toISOString(),
      payment: { id: 'pay-invalid-e2e-auth' },
    },
  });
  const invalidTokenText = await invalidTokenPost.text();
  let invalidTokenBody;
  try { invalidTokenBody = JSON.parse(invalidTokenText); }
  catch { invalidTokenBody = { raw: invalidTokenText.slice(0, 1000) }; }
  record(
    invalidTokenPost.status() === 401 && invalidTokenBody?.error === 'Unauthorized',
    supabaseUrl
      ? 'P129 Supabase Edge webhook rejects invalid tokens before processing'
      : 'Published webhook rejects invalid tokens before processing',
    { status: invalidTokenPost.status(), body: invalidTokenBody, endpoint: webhookUrl },
  );

  record(failures.length === 0, 'Every homologation browser assertion passes');

  console.log(JSON.stringify({
    baseUrl,
    passed: checks.filter((check) => check.passed).length,
    total: checks.length,
    checks,
    failures,
    landing,
    login,
    mobile,
    browserErrors,
  }, null, 2));
} finally {
  await browser.close();
}

if (failures.length > 0) process.exit(1);
