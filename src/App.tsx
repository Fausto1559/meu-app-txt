/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Calendar,
  CheckCircle2,
  Cpu,
  Crown,
  DollarSign,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Target,
  User,
  Webhook,
  X,
} from 'lucide-react';
import type { SubscriptionReportDetails } from './components/ReportsSection';
import { PRIVACY_VERSION, TERMS_VERSION, type LegalSupplierProfile } from './legal/contract';
import { apiFetch } from './utils/apiTransport';

const LazyFieldCardsGrid = React.lazy(() =>
  import('./components/FieldCardsGrid').then((module) => ({ default: module.FieldCardsGrid }))
);
const LazyReportsSection = React.lazy(() =>
  import('./components/ReportsSection').then((module) => ({ default: module.ReportsSection }))
);
const LazyPerFinanceRecovery = React.lazy(() =>
  import('./components/PerFinanceRecovery').then((module) => ({ default: module.PerFinanceRecovery }))
);
const LazyPerExperienceDemo = React.lazy(() =>
  import('./components/PerExperienceDemo').then((module) => ({ default: module.PerExperienceDemo }))
);
const LazyFiadoRecoveryPanel = React.lazy(() =>
  import('./components/FiadoRecoveryPanel').then((module) => ({ default: module.FiadoRecoveryPanel }))
);
const LazyFinancialRadarPanel = React.lazy(() =>
  import('./components/FinancialRadarPanel').then((module) => ({ default: module.FinancialRadarPanel }))
);
const LazyFieldVoiceAndClearBar = React.lazy(() =>
  import('./components/VoiceFieldControls').then((module) => ({ default: module.FieldVoiceAndClearBar }))
);
const LazyLiveVoiceCopilotWidget = React.lazy(() =>
  import('./components/VoiceFieldControls').then((module) => ({ default: module.LiveVoiceCopilotWidget }))
);
const LazyAccountantHubView = React.lazy(() =>
  import('./components/ModalsAndTools').then((module) => ({ default: module.AccountantHubView }))
);
const LazyCardMachinesModal = React.lazy(() =>
  import('./components/ModalsAndTools').then((module) => ({ default: module.CardMachinesModal }))
);
const LazyDailyClosingView = React.lazy(() =>
  import('./components/ModalsAndTools').then((module) => ({ default: module.DailyClosingView }))
);
const LazyFeeCalculatorView = React.lazy(() =>
  import('./components/ModalsAndTools').then((module) => ({ default: module.FeeCalculatorView }))
);
const LazyNewTransactionModal = React.lazy(() =>
  import('./components/ModalsAndTools').then((module) => ({ default: module.NewTransactionModal }))
);
const OrganicGrowthHubModal = React.lazy(() =>
  import('./components/OrganicGrowthHubModal').then((module) => ({ default: module.OrganicGrowthHubModal }))
);
const ScaleAnalyticsCommandCenter = React.lazy(() =>
  import('./components/ScaleAnalyticsCommandCenter').then((module) => ({ default: module.ScaleAnalyticsCommandCenter }))
);
const WebhookSaasPanel = React.lazy(() =>
  import('./components/WebhookSaasPanel').then((module) => ({ default: module.WebhookSaasPanel }))
);
const AdministrativeReportsCenter = React.lazy(() =>
  import('./components/AdministrativeReportsCenter').then((module) => ({ default: module.default }))
);
const BillingCheckoutModal = React.lazy(() =>
  import('./components/BillingCheckoutModal').then((module) => ({ default: module.BillingCheckoutModal }))
);
import { shouldForcePublicEntry, isAuthCallbackUrl, resolveAuthRedirectUrl } from './utils/authEntry';
import { supabase, supabaseConfigurationReady } from './supabaseClient';
import { getSaasTelemetryConsent, setSaasTelemetryConsent, trackSaasEvent, trackSaasSessionStart } from './utils/saasTelemetry';
import {
  CardMachine,
  FinancialRecord,
  ReportField,
  ReportPeriod,
  TransactionType,
} from './types/finance';
import {
  computeFieldSummary,
  exportReportToCSV,
  FIELD_LABELS,
  filterRecordsByPeriod,
  formatBRL,
  generateInitialSeedRecords,
  getPeriodRange,
  INITIAL_CARD_MACHINES,
  PERIOD_LABELS,
  toISODate,
} from './utils/financeUtils';

type NavTab =
  | 'per'
  | 'painel'
  | 'fiado'
  | 'calculadora'
  | 'fechamento'
  | 'contador'
  | 'openfinance'
  | 'escala'
  | 'relatorios-saas'
  | 'webhooks'
  | 'perfil';

type AppNavigationItem = {
  id: NavTab;
  label: string;
  icon: typeof LayoutGrid;
};

export const STORAGE_KEY_RECORDS = 'copiloto_financeiro_records_v1';
export const STORAGE_KEY_MACHINES = 'copiloto_financeiro_machines_v1';
export const STORAGE_KEY_TRIAL_START = 'copiloto_financeiro_trial_start_v1';
export const STORAGE_KEY_ACTIVE_PLAN = 'copiloto_financeiro_active_plan_v1';
export const TRIAL_LIMIT_DAYS = 30;
const AUTH_LINK_NOTICE = 'Enviaremos um link seguro para seu e-mail. Abra a mensagem e clique no link para entrar. Confira também o spam.';
const AUTH_OTP_COOLDOWN_SECONDS = 60;

const LGPD_CONSENT_STORAGE_KEY_PREFIX = 'copiloto_lgpd_consent_v1:';
const LEGACY_LGPD_CONSENT_STORAGE_KEY = 'copiloto_lgpd_consent_v1';
const LGPD_FORCE_REVIEW_STORAGE_KEY = 'copiloto_force_lgpd_review_v1';

function getUserLgpdConsentStorageKey(userId: string): string {
  return LGPD_CONSENT_STORAGE_KEY_PREFIX + userId;
}

/** Preserve the explicit LGPD review request across Google's full-page OAuth redirect. */
function hasPendingLgpdReviewRequest(): boolean {
  if (typeof window === 'undefined') return false;
  const requestedByUrl = new URLSearchParams(window.location.search).get('lgpd') === '1';
  let requestedByLocalStorage = false;
  let requestedBySessionStorage = false;

  try {
    if (requestedByUrl) window.localStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
    requestedByLocalStorage = window.localStorage.getItem(LGPD_FORCE_REVIEW_STORAGE_KEY) === '1';
  } catch {
    // Fall back to sessionStorage and the URL.
  }

  try {
    if (requestedByUrl) window.sessionStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
    requestedBySessionStorage = window.sessionStorage.getItem(LGPD_FORCE_REVIEW_STORAGE_KEY) === '1';
  } catch {
    // Storage may be disabled by the browser.
  }

  return requestedByUrl || requestedByLocalStorage || requestedBySessionStorage;
}

export default function App() {
  const todayISO = useMemo(() => toISODate(new Date()), []);
  const [referenceDate, setReferenceDate] = useState<string>(todayISO);
  const [activeNav, setActiveNav] = useState<NavTab>(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'webhooks'
      ? 'webhooks'
      : 'painel'
  );
  const [pendingReportsScroll, setPendingReportsScroll] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [isAdminAuthorized, setIsAdminAuthorized] = useState<boolean>(false);
  const [isAdminOwner, setIsAdminOwner] = useState<boolean>(false);
  const [adminRole, setAdminRole] = useState<'owner' | 'admin' | 'support' | 'analyst' | null>(null);
  const [adminValidationVersion, setAdminValidationVersion] = useState(0);
  // Only server-validated administrative roles may access admin routes independently of customer subscription status.
  const isAuthorizedAdministrativeNav =
    (activeNav === 'webhooks' && isAdminAuthorized) ||
    ((activeNav === 'escala' || activeNav === 'relatorios-saas') && isAdminOwner);
  const canShowAdministrativeReportsEntry = isAdminOwner;
  const [cloudReadyUserId, setCloudReadyUserId] = useState<string | null>(null);
  const [cloudLoadError, setCloudLoadError] = useState<string | null>(null);
  const [cloudRefreshCounter, setCloudRefreshCounter] = useState(0);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [isAuthBusy, setIsAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authCooldownEmail, setAuthCooldownEmail] = useState<string | null>(null);
  const [authCooldownUntil, setAuthCooldownUntil] = useState<number | null>(null);
  const [authCooldownSeconds, setAuthCooldownSeconds] = useState(0);
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState<boolean>(false);
  const [isCancelingSubscription, setIsCancelingSubscription] = useState<boolean>(false);
  const [subscriptionCancellationError, setSubscriptionCancellationError] = useState<string | null>(null);
  const [isDeletionConfirmOpen, setIsDeletionConfirmOpen] = useState(false);
  const [deletionConfirmationText, setDeletionConfirmationText] = useState('');
  const [isSubmittingDeletionRequest, setIsSubmittingDeletionRequest] = useState(false);
  const [deletionRequestMessage, setDeletionRequestMessage] = useState<string | null>(null);
  const [deletionRequestError, setDeletionRequestError] = useState<string | null>(null);
  const activeAuthUserIdRef = useRef<string | null>(null);
  const authCooldownActive =
    authCooldownEmail === loginEmail.trim().toLowerCase() && authCooldownSeconds > 0;

  useEffect(() => {
    if (!authCooldownEmail || !authCooldownUntil) {
      setAuthCooldownSeconds(0);
      return;
    }

    const refreshCooldown = () => {
      const remaining = Math.max(0, Math.ceil((authCooldownUntil - Date.now()) / 1000));
      setAuthCooldownSeconds(remaining);
      if (remaining === 0) {
        setAuthCooldownEmail(null);
        setAuthCooldownUntil(null);
      }
    };

    refreshCooldown();
    const timer = window.setInterval(refreshCooldown, 1000);
    return () => window.clearInterval(timer);
  }, [authCooldownEmail, authCooldownUntil]);
  // A raiz pública permanece na Landing Page mesmo com sessão ativa.
  const [forceLoginScreen, setForceLoginScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    shouldForcePublicEntry(window.location.search, window.location.hash) &&
    !hasPendingLgpdReviewRequest()
  );
  // A raiz é sempre pública; somente uma intenção explícita ?app=1 abre o painel.
  const [showPublicLandingPage, setShowPublicLandingPage] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return (
      !isAuthCallbackUrl(window.location.search, window.location.hash) &&
      params.get('app') !== '1' &&
      !params.has('tab') &&
      params.get('lgpd') !== '1' &&
      params.get('login') !== '1' &&
      !hasPendingLgpdReviewRequest()
    );
  });
  // A URL jamais abre ou concede acesso a ferramentas administrativas.

  useEffect(() => {
    let mounted = true;
    let authChangeSeen = false;

    // Centraliza a aplicação de qualquer sessão para que o callback e a
    // recuperação inicial produzam exatamente o mesmo estado da interface.
    const applyAuthSession = (
      event: string,
      session: { user: { id: string; email?: string | null } } | null
    ) => {
      if (!mounted) return;

      // Toda mudança de sessão invalida o grant visual anterior.
      // TOKEN_REFRESHED e USER_UPDATED também forçam nova validação no backend.
      setUserEmail(session?.user?.email ?? null);
      const sessionUserId = session?.user?.id ?? null;
      const previousUserId = activeAuthUserIdRef.current;
      if (previousUserId !== sessionUserId) {
        activeAuthUserIdRef.current = sessionUserId;
        // Clear data and account-scoped UI before rendering any surface for the new identity.
        setRecords([]);
        setMachines(INITIAL_CARD_MACHINES);
        setUndoBackup(null);
        setSubscriptionDetails(null);
        setActivePlan(null);
        setBillingAccessStatus('loading');
        setBillingValidationError(null);
        setIsCancelConfirmOpen(false);
        setIsCancelingSubscription(false);
        setSubscriptionCancellationError(null);
        setCloudReadyUserId(null);
        setCloudLoadError(null);
        if (previousUserId !== null) setActiveNav('painel');
      }
      setAuthUserId(sessionUserId);
      setAnalyticsConsent(getSaasTelemetryConsent(sessionUserId));

      if (previousUserId !== sessionUserId) {
        setLgpdAcceptedAt(null);
        setLegalAcceptanceChecked(!sessionUserId);
        setLegalDocsAcknowledged(false);
      }

      setIsAdminAuthorized(false);
      setIsAdminOwner(false);
      setAdminRole(null);
      setAdminValidationVersion((version) => version + 1);

      if (!session) {
        setCloudReadyUserId(null);
        setCloudLoadError(null);
        const requestedWebhookView = new URLSearchParams(window.location.search).get('tab') === 'webhooks';
        setActiveNav((current) =>
          requestedWebhookView
            ? 'webhooks'
            : ['escala', 'relatorios-saas', 'webhooks'].includes(current) ? 'painel' : current
        );
      }

      setIsAuthLoading(false);
      // Preserve the PKCE verifier's origin until Supabase has established the session.
      if (session && isAuthCallbackUrl(window.location.search, window.location.hash)) {
        const callbackUrl = new URL(window.location.href);
        ['code', 'token_hash', 'type', 'error', 'error_code', 'error_description'].forEach((key) => callbackUrl.searchParams.delete(key));
        callbackUrl.hash = '';
        window.history.replaceState(window.history.state, '', `${callbackUrl.pathname}${callbackUrl.search}`);
        setForceLoginScreen(false);
      }
      if (session) {
        const authenticatedUrl = new URL(window.location.href);
        const requestedAppEntry = authenticatedUrl.searchParams.get('app') === '1';
        if (requestedAppEntry) setShowPublicLandingPage(false);
        const hadEntryIntent = authenticatedUrl.searchParams.has('login');
        authenticatedUrl.searchParams.delete('login');
        // Keep ?app=1 after authentication so a reload/remount remains in the app.
        if (hadEntryIntent) {
          window.history.replaceState(
            window.history.state,
            '',
            `${authenticatedUrl.pathname}${authenticatedUrl.search}${authenticatedUrl.hash}`
          );
        }
        setForceLoginScreen(false);
      }
    };

    // Assina eventos reais de autenticação, mas não usa INITIAL_SESSION como
    // fonte concorrente: a leitura explícita de getSession() é a autoridade
    // para a sessão persistida desta carga. Isso impede um snapshot inicial
    // nulo e atrasado de apagar uma sessão válida já recuperada.
    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted || event === 'INITIAL_SESSION') return;

      authChangeSeen = true;
      const eventUserId = session?.user?.id ?? null;
      // Metadata edits and routine token refreshes do not change the account identity.
      // Preserve the already validated ADM grant and cloud loading state for that same user.
      if (
        eventUserId &&
        eventUserId === activeAuthUserIdRef.current &&
        (event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED')
      ) {
        setUserEmail(session?.user?.email ?? null);
        return;
      }
      applyAuthSession(event, session);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted || authChangeSeen) return;
      applyAuthSession('INITIAL_SESSION', error ? null : data.session);
    }).catch(() => {
      if (!mounted || authChangeSeen) return;
      applyAuthSession('INITIAL_SESSION', null);
    });

    return () => {
      mounted = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    const resetAdminNavigation = (includeWebhookTab = true) => {
      setActiveNav((current) => {
        const protectedTabs = includeWebhookTab
          ? ['escala', 'relatorios-saas', 'webhooks']
          : ['escala', 'relatorios-saas'];
        return protectedTabs.includes(current) ? 'painel' : current;
      });
    };

    const validateAdminAccess = async () => {
      setIsAdminAuthorized(false);
      setIsAdminOwner(false);
      setAdminRole(null);

      if (!authUserId) {
        const requestedWebhookView = new URLSearchParams(window.location.search).get('tab') === 'webhooks';
        if (!requestedWebhookView) {
          resetAdminNavigation();
        }
        return;
      }

      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        const session = data.session;
        if (
          sessionError ||
          !session ||
          session.user.id !== authUserId ||
          !session.access_token
        ) {
          throw new Error('Sessão ausente, alterada ou expirada.');
        }

        const response = await apiFetch('/api/admin/me', {
          method: 'GET',
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);
        const validAdmin =
          response.ok &&
          payload?.ok === true &&
          payload?.admin?.userId === authUserId &&
          ['owner', 'admin', 'support', 'analyst'].includes(payload?.admin?.role);
        const validOwner = validAdmin && payload?.admin?.role === 'owner';

        if (!cancelled) {
          setIsAdminAuthorized(validAdmin);
          setIsAdminOwner(validOwner);
          setAdminRole(validAdmin ? payload.admin.role : null);

          if (!validAdmin) {
            // Fail closed: a regular account cannot retain a direct ?tab=webhooks route.
            resetAdminNavigation();
          } else if (!validOwner) {
            // Preserve the requested diagnostic screen; every action is still authorized server-side.
            resetAdminNavigation(false);
          }
        }
      } catch {
        if (!cancelled) {
          setIsAdminAuthorized(false);
          setIsAdminOwner(false);
          setAdminRole(null);
          resetAdminNavigation();
        }
      }
    };

    void validateAdminAccess();
    return () => { cancelled = true; };
  }, [authUserId, adminValidationVersion]);

  // Controle de 30 Dias Grátis + Trava Automática ao iniciar o 31º Dia
  const [trialStartMs, setTrialStartMs] = useState<number>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_TRIAL_START);
    if (saved && !Number.isNaN(Number(saved))) {
      return Number(saved);
    }
    const now = Date.now();
    localStorage.setItem(STORAGE_KEY_TRIAL_START, String(now));
    return now;
  });

  // O plano ativo sempre é confirmado pelo servidor; localStorage não concede acesso.
  const [activePlan, setActivePlan] = useState<string | null>(null);
  const [billingAccessStatus, setBillingAccessStatus] = useState<'loading' | 'trial' | 'active' | 'expired' | 'past_due' | 'suspended' | 'unavailable'>('loading');
  const hasCustomerFinancialEntitlement = ['trial', 'active'].includes(billingAccessStatus);
  const [billingValidationError, setBillingValidationError] = useState<string | null>(null);
  const [billingRefreshCounter, setBillingRefreshCounter] = useState(0);
  const [subscriptionDetails, setSubscriptionDetails] = useState<SubscriptionReportDetails | null>(null);
  const [legalSupplierProfile, setLegalSupplierProfile] = useState<LegalSupplierProfile | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<'essencial' | 'profissional' | 'pro' | null>(null);
  // Consentimento é verificado no servidor e nunca é autorizado apenas pelo cache do navegador.
  const [lgpdAcceptedAt, setLgpdAcceptedAt] = useState<string | null>(null);
  const [legalAcceptanceChecked, setLegalAcceptanceChecked] = useState<boolean>(false);
  const [legalDocsAcknowledged, setLegalDocsAcknowledged] = useState<boolean>(false);
  useEffect(() => {
    let cancelled = false;

    const loadBillingStatus = async () => {
      setBillingAccessStatus('loading');
      setBillingValidationError(null);
      setActivePlan(null);

      if (!authUserId || !legalAcceptanceChecked || !lgpdAcceptedAt) {
        return;
      }

      try {
        const { data } = await supabase.auth.getSession();
        const accessToken = data.session?.access_token;
        if (!accessToken) throw new Error('Sessão ausente');

        const response = await apiFetch('/api/billing/status', {
          method: 'GET',
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true || !payload?.account) {
          throw new Error(payload?.error || 'Não foi possível validar o acesso.');
        }

        if (cancelled) return;
        const account = payload.account;
        setSubscriptionDetails(account.subscription || null);
        setLegalSupplierProfile(payload.legalSupplierProfile || null);
        const startedAt = new Date(account.trialStartedAt).getTime();
        if (Number.isFinite(startedAt)) {
          setTrialStartMs(startedAt);
          localStorage.setItem(STORAGE_KEY_TRIAL_START, String(startedAt));
        }

        const nextPlan = account.accessStatus === 'active' ? account.planName : null;
        setActivePlan(nextPlan);
        if (nextPlan) localStorage.setItem(STORAGE_KEY_ACTIVE_PLAN, nextPlan);
        else localStorage.removeItem(STORAGE_KEY_ACTIVE_PLAN);

        setBillingAccessStatus(account.accessStatus);
        setBillingValidationError(null);
      } catch (error) {
        if (!cancelled) {
          setBillingAccessStatus('unavailable');
          setBillingValidationError(error instanceof Error ? error.message : 'Não foi possível validar a assinatura.');
          setActivePlan(null);
          setLegalSupplierProfile(null);
        }
      }
    };

    void loadBillingStatus();
    return () => { cancelled = true; };
  }, [authUserId, billingRefreshCounter, legalAcceptanceChecked, lgpdAcceptedAt]);

  const [isSupportModalOpen, setIsSupportModalOpen] = useState<boolean>(false);
  const [isDemoVideoModalOpen, setIsDemoVideoModalOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' &&
    window.location.search.includes('video=15s')
  );
  const [isGrowthHubOpen, setIsGrowthHubOpen] = useState<boolean>(false);
  const [supportTopic, setSupportTopic] = useState<string>('Dúvida sobre Comando de Voz');
  const [supportUserMessage, setSupportUserMessage] = useState<string>('');
  const [supportVirtualNumber, setSupportVirtualNumber] = useState<string>(() =>
    localStorage.getItem('copiloto_support_virtual_whatsapp_v1') || ''
  );

  /* v8 ignore start */
  const isAutomatedTestEnv =
    typeof navigator !== 'undefined' &&
    /jsdom|node/i.test(navigator.userAgent || '');
  const [analyticsConsent, setAnalyticsConsent] = useState<boolean>(false);

  useEffect(() => {
    if (!authUserId) {
      setLegalAcceptanceChecked(true);
      setLgpdAcceptedAt(null);
      return;
    }
    let cancelled = false;
    setLegalAcceptanceChecked(false);
    const verifyAcceptance = async () => {
      try {
        if (hasPendingLgpdReviewRequest()) {
          if (!cancelled) {
            setLgpdAcceptedAt(null);
            setLegalAcceptanceChecked(true);
          }
          return;
        }
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token) throw new Error('Sessão ausente');
        const response = await apiFetch('/api/billing/status?resource=initial-legal-acceptance', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          cache: 'no-store',
        });
        const payload = await response.json().catch(() => null);
        if (!response.ok || payload?.ok !== true) throw new Error(payload?.error || 'Não foi possível validar o aceite.');
        if (cancelled) return;
        if (payload.accepted && payload.acceptance?.acceptedAt) {
          setLgpdAcceptedAt(String(payload.acceptance.acceptedAt));
        } else {
          setLgpdAcceptedAt(null);
        }
      } catch (error) {
        if (!cancelled) {
          setLgpdAcceptedAt(null);
          setAuthError(error instanceof Error ? error.message : 'Não foi possível validar o aceite legal.');
        }
      } finally {
        if (!cancelled) setLegalAcceptanceChecked(true);
      }
    };
    void verifyAcceptance();
    return () => { cancelled = true; };
  }, [authUserId, billingRefreshCounter]);

  useEffect(() => {
    if (!authUserId || !lgpdAcceptedAt || isAutomatedTestEnv) return;
    void trackSaasSessionStart(authUserId);
  }, [authUserId, lgpdAcceptedAt]);

  useEffect(() => {
    if (activeNav !== 'calculadora' || !authUserId || !lgpdAcceptedAt || isAutomatedTestEnv) return;
    void trackSaasEvent('calculator_used', authUserId);
  }, [activeNav, authUserId, lgpdAcceptedAt]);

  // Somente estados financeiros confirmados pelo backend podem encerrar o teste gratuito.
  // Falha de rede/autenticação nunca deve ser apresentada como 31º dia.
  const isTrialExpiredDay31 =
    billingAccessStatus === 'expired' ||
    billingAccessStatus === 'past_due' ||
    billingAccessStatus === 'suspended';
  useEffect(() => {
    if (!isTrialExpiredDay31 || !authUserId || !lgpdAcceptedAt || isAutomatedTestEnv) return;
    void trackSaasEvent('trial_paywall_viewed', authUserId);
  }, [isTrialExpiredDay31, authUserId, lgpdAcceptedAt]);

  const handleAcceptLgpd = async () => {
    if (!legalDocsAcknowledged) {
      setAuthError('Leia os Termos de Uso e a Política de Privacidade e confirme a ciência antes de continuar.');
      return;
    }
    if (!authUserId) {
      setAuthError('Entre na sua conta antes de registrar o aceite do termo LGPD.');
      return;
    }
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error('Sua sessão expirou. Entre novamente.');
      const response = await apiFetch('/api/billing/status?resource=initial-legal-acceptance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: 'register_initial_legal_acceptance', acknowledged: true, termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true || !payload?.acceptance?.acceptedAt) {
        throw new Error(payload?.error || 'O servidor não confirmou o registro do aceite.');
      }
      const stamp = String(payload.acceptance.acceptedAt);
      try { localStorage.setItem(getUserLgpdConsentStorageKey(authUserId), stamp); } catch { /* cache only */ }
      try { localStorage.removeItem(LEGACY_LGPD_CONSENT_STORAGE_KEY); } catch { /* cache only */ }
      try { localStorage.removeItem(LGPD_FORCE_REVIEW_STORAGE_KEY); } catch { /* cache only */ }
      try { sessionStorage.removeItem(LGPD_FORCE_REVIEW_STORAGE_KEY); } catch { /* optional */ }
      if (!isAutomatedTestEnv) {
        try {
          await setSaasTelemetryConsent(analyticsConsent, authUserId);
        } catch (telemetryError) {
          // Optional analytics failure must never undo or block the mandatory legal acknowledgement.
          console.warn('Aceite legal registrado; consentimento opcional de métricas não foi atualizado.',
            telemetryError instanceof Error ? telemetryError.message : 'erro desconhecido');
        }
      }
      setLgpdAcceptedAt(stamp);
      setLegalAcceptanceChecked(true);
      setBillingRefreshCounter((value) => value + 1);
      setAuthError(null);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível registrar seu aceite. O período gratuito não foi iniciado.');
      return;
    }
    try {
      sessionStorage.removeItem(LGPD_FORCE_REVIEW_STORAGE_KEY);
    } catch {
      // Session storage is optional; the account-specific acceptance is already saved.
    }
    // A intenção de revisão vale para esta abertura; após a decisão,
    // removemos o parâmetro para que o termo não reapareça em cada recarga.
    const currentUrl = new URL(window.location.href);
    currentUrl.searchParams.delete('lgpd');
    window.history.replaceState(
      window.history.state,
      '',
      `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`
    );
  };

  const handleReviewLgpdModal = () => {
    try {
      localStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
      sessionStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
    } catch {
      // O gate em memória continua abrindo nesta visita.
    }
    setLgpdAcceptedAt(null);
    setLegalDocsAcknowledged(false);
  };

  const handleToggleAnalyticsConsent = async () => {
    const nextValue = !analyticsConsent;
    let saved = true;
    if (!isAutomatedTestEnv) saved = await setSaasTelemetryConsent(nextValue, authUserId);
    setAnalyticsConsent(nextValue);
    setAuthNotice(saved
      ? (nextValue
        ? 'Métricas opcionais ativadas. Você pode desativá-las a qualquer momento no Perfil.'
        : 'Métricas opcionais desativadas. Novos eventos não serão registrados.')
      : (nextValue
        ? 'A preferência não foi confirmada no servidor. Nenhuma métrica será coletada até o registro do consentimento.'
        : 'Métricas desativadas neste dispositivo. A revogação será sincronizada quando o servidor estiver disponível.'));
  };
  const supportProtocol = `CF-${todayISO.replace(/-/g, '')}-${(userEmail || 'CLI').slice(0, 3).toUpperCase()}`;
  const toggleSupportModal = () => setIsSupportModalOpen((prev) => !prev);
  const handleSaveVirtualWhatsapp = (val: string) => {
    const clean = val.replace(/\D/g, '');
    localStorage.setItem('copiloto_support_virtual_whatsapp_v1', clean);
    setSupportVirtualNumber(clean);
  };
  const elapsedDays = Math.floor(
    (Date.now() - trialStartMs) / (1000 * 60 * 60 * 24)
  );
  const currentDayOfUsage = Math.max(1, elapsedDays + 1);
  const remainingTrialDays = Math.max(0, TRIAL_LIMIT_DAYS - elapsedDays);

  const subscriptionStatusKey = (subscriptionDetails?.status || billingAccessStatus).toLowerCase();
  const subscriptionStatusLabel = ({
    active: 'Ativa',
    trial: 'Em período gratuito',
    pending: 'Aguardando pagamento',
    past_due: 'Pagamento em atraso',
    canceled: 'Cancelada',
    expired: 'Encerrada',
    suspended: 'Suspensa',
    unavailable: 'Validação indisponível',
    loading: 'Consultando',
  } as Record<string, string>)[subscriptionStatusKey] || 'Não identificada';
  const paymentStatusKey = (
    subscriptionDetails?.payment?.gatewayStatus ||
    subscriptionDetails?.payment?.status ||
    ''
  ).toLowerCase();
  const paymentStatusLabel = ({
    received: 'Recebida',
    confirmed: 'Confirmada',
    paid: 'Paga',
    pending: 'Pendente',
    overdue: 'Vencida',
    canceled: 'Cancelada',
    refunded: 'Estornada',
  } as Record<string, string>)[paymentStatusKey] || (
    paymentStatusKey ? paymentStatusKey.replace(/_/g, ' ') : 'Sem status'
  );
  const originalTrialEndDate = new Date(
    trialStartMs + TRIAL_LIMIT_DAYS * 24 * 60 * 60 * 1000
  ).toLocaleDateString('pt-BR');
  const paymentDueDate = subscriptionDetails?.payment?.dueDate
    ? new Date(`${subscriptionDetails.payment.dueDate.slice(0, 10)}T00:00:00`).toLocaleDateString('pt-BR')
    : null;
  const originalTrialSummary = billingAccessStatus === 'loading'
    ? 'Período gratuito original: consultando'
    : billingAccessStatus === 'unavailable'
      ? 'Período gratuito original: validação indisponível'
      : remainingTrialDays > 0
        ? `Período gratuito original: restam ${remainingTrialDays} dias · até ${originalTrialEndDate}`
        : `Período gratuito original: encerrado em ${originalTrialEndDate}`;

  const handleSelectPaidPlan = (planName: string) => {
    const normalized = planName.toLowerCase();
    if (normalized.includes('essencial')) setCheckoutPlan('essencial');
    else if (normalized.includes('intermediário') || normalized.includes('profissional')) setCheckoutPlan('profissional');
    else if (normalized.includes('pro')) setCheckoutPlan('pro');
    else setAuthNotice('Plano não reconhecido. Atualize a página e tente novamente.');
  };

  const handleExportMultiDeviceBackup = () => {
    if (!isFinancialCloudReady) {
      showNotification('Sincronize os dados desta conta antes de exportar o backup.');
      return;
    }
    const payload = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      userEmail,
      activePlan,
      records,
      machines,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `copiloto-backup-${todayISO}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification('Backup de lançamentos e simulações (.JSON) exportado com sucesso!');
  };

  const handleImportMultiDeviceBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isFinancialCloudReady) {
      showNotification('Sincronize os dados desta conta antes de restaurar o backup.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        if (Array.isArray(parsed.records)) {
          void persistFinancialRecordsSnapshot(
            parsed.records as FinancialRecord[],
            'Lançamentos do backup gravados e confirmados na nuvem.'
          );
        }
        if (Array.isArray(parsed.machines)) {
          void persistCardMachinesSnapshot(
            parsed.machines as CardMachine[],
            'Configuração das simulações do backup gravada e confirmada na nuvem.'
          );
        }
        if (!Array.isArray(parsed.records) && !Array.isArray(parsed.machines)) {
          throw new Error('O backup não contém lançamentos nem maquininhas.');
        }
      } catch {
        showNotification('Arquivo de backup inválido.');
      }
    };
    reader.readAsText(file);
  };
  /* v8 ignore stop */

  const handleCancelSubscription = async () => {
    setSubscriptionCancellationError(null);
    setIsCancelingSubscription(true);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (sessionError || !accessToken || data.session?.user?.id !== authUserId) {
        throw new Error('Sessão ausente ou alterada. Entre novamente e tente de novo.');
      }
      const response = await apiFetch('/api/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ action: 'cancel_subscription' }),
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) {
        throw new Error(payload?.error || 'Não foi possível confirmar o cancelamento no Asaas.');
      }
      setIsCancelConfirmOpen(false);
      setSubscriptionCancellationError(null);
      setAuthNotice('Cancelamento confirmado pelo Asaas. As cobranças recorrentes futuras foram interrompidas; os registros financeiros foram preservados.');
      setBillingRefreshCounter((value) => value + 1);
    } catch (error) {
      setSubscriptionCancellationError(error instanceof Error ? error.message : 'Falha inesperada ao cancelar a assinatura.');
    } finally {
      setIsCancelingSubscription(false);
    }
  };

  const handleOpenAdministrativeReports = () => {
    setActiveNav('relatorios-saas');
  };

  const clearLoginEntryIntent = () => {
    const loginUrl = new URL(window.location.href);
    loginUrl.searchParams.delete('login');
    loginUrl.searchParams.delete('app');
    window.history.replaceState(
      window.history.state,
      '',
      `${loginUrl.pathname}${loginUrl.search}${loginUrl.hash}`
    );
    setForceLoginScreen(false);
  };

  const handleGoogleLogin = async () => {
    setAuthError(null);
    if (supabaseConfigurationReady === false) {
      setAuthError('A conexão do Supabase não está configurada neste Preview. O login foi bloqueado.');
      return;
    }
    setAuthNotice(null);
    setIsAuthBusy(true);
    try {
      const currentQuery = new URLSearchParams(window.location.search);
      const oauthRedirect = new URL(resolveAuthRedirectUrl(
        (import.meta as any).env?.VITE_AUTH_REDIRECT_URL,
        window.location.origin,
      ));
      if (currentQuery.get('tab') === 'webhooks') {
        oauthRedirect.searchParams.set('tab', 'webhooks');
      }
      // Do not force ?app=1: after an unsuccessful callback the public landing
      // (with the approved 15-second video) must remain the fallback entry.
      if (currentQuery.get('lgpd') === '1') {
        oauthRedirect.searchParams.set('lgpd', '1');
        try {
          window.localStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
        } catch {
          // The OAuth callback URL itself also carries ?lgpd=1.
        }
        try {
          window.sessionStorage.setItem(LGPD_FORCE_REVIEW_STORAGE_KEY, '1');
        } catch {
          // Session storage is optional and must never block Google sign-in.
        }
      }
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          // Sempre retornar ao preview atual e preservar uma revisão LGPD solicitada.
          redirectTo: oauthRedirect.toString(),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) throw error;
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível iniciar o acesso com Google.');
      setIsAuthBusy(false);
    }
  };

  const handleSendEmailLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (supabaseConfigurationReady === false) {
      setAuthError('A conexão do Supabase não está configurada neste Preview. O envio do link foi bloqueado.');
      return;
    }
    setAuthNotice(null);
    const email = loginEmail.trim().toLowerCase();
    if (!email) {
      setAuthError('Informe seu e-mail para receber o link de acesso.');
      return;
    }
    if (authCooldownEmail === email && authCooldownSeconds > 0) {
      setAuthError(`Por segurança, aguarde ${authCooldownSeconds} segundos antes de solicitar outro link.`);
      return;
    }

    setIsAuthBusy(true);
    try {
      const currentQuery = new URLSearchParams(window.location.search);
      const requestedWebhookView = currentQuery.get('tab') === 'webhooks';
      const emailRedirect = new URL(resolveAuthRedirectUrl(
        (import.meta as any).env?.VITE_AUTH_REDIRECT_URL,
        window.location.origin,
      ));
      if (requestedWebhookView) emailRedirect.searchParams.set('tab', 'webhooks');
      // The magic link returns to the stable public Preview origin. Do not force
      // ?app=1, which would show the dedicated no-video login screen on failure.
      if (currentQuery.get('lgpd') === '1') emailRedirect.searchParams.set('lgpd', '1');
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: emailRedirect.toString(),
        },
      });
      if (error) {
        const providerMessage = error.message || '';
        if (/rate.?limit|too many emails|over_email_send_rate_limit|security purposes/i.test(providerMessage)) {
          const secondsMatch = providerMessage.match(/(?:after|in)\s+(\d+)\s+seconds?/i);
          const waitSeconds = Math.max(1, Math.min(300, Number(secondsMatch?.[1]) || AUTH_OTP_COOLDOWN_SECONDS));
          setAuthCooldownEmail(email);
          setAuthCooldownUntil(Date.now() + waitSeconds * 1000);
          setAuthCooldownSeconds(waitSeconds);
          throw new Error(`Por segurança, aguarde ${waitSeconds} segundos antes de solicitar outro link.`);
        }
        throw error;
      }
      setAuthCooldownEmail(email);
      setAuthCooldownUntil(Date.now() + AUTH_OTP_COOLDOWN_SECONDS * 1000);
      setAuthCooldownSeconds(AUTH_OTP_COOLDOWN_SECONDS);
      setAuthNotice(AUTH_LINK_NOTICE);
    } catch (error) {
      setAuthError(error instanceof Error ? error.message : 'Não foi possível enviar o link de acesso.');
    } finally {
      setIsAuthBusy(false);
    }
  };

  const handleRequestAccountDeletion = async () => {
    setIsSubmittingDeletionRequest(true);
    setDeletionRequestError(null);
    setDeletionRequestMessage(null);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (sessionError || !token) throw new Error('Sua sessão expirou. Entre novamente.');
      const response = await apiFetch('/api/billing/status', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ action: 'privacy_request_deletion', confirmation: 'EXCLUIR MINHA CONTA' }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || payload?.ok !== true) throw new Error(payload?.error || 'Não foi possível registrar a solicitação.');
      setIsDeletionConfirmOpen(false);
      setDeletionConfirmationText('');
      if (payload.accountDeleted === true || payload.completed === true) {
        const localKeys = [STORAGE_KEY_RECORDS, STORAGE_KEY_MACHINES, STORAGE_KEY_TRIAL_START, STORAGE_KEY_ACTIVE_PLAN, LEGACY_LGPD_CONSENT_STORAGE_KEY, LGPD_FORCE_REVIEW_STORAGE_KEY];
        for (const key of localKeys) { try { window.localStorage.removeItem(key); } catch { /* storage may be disabled */ } }
        if (authUserId) { try { window.localStorage.removeItem(getUserLgpdConsentStorageKey(authUserId)); } catch { /* storage may be disabled */ } }
        try { window.sessionStorage.clear(); } catch { /* storage may be disabled */ }
        // The server has already deleted the Auth user and attempted global refresh-session revocation.
        // Always clear this browser locally even when financial retention or Storage cleanup needs review.
        try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* server-side deletion already completed */ }
        setUserEmail(null);
        setAuthUserId(null);
        setCloudReadyUserId(null);
        setRecords([]);
        setMachines([]);
        setShowPublicLandingPage(true);
        setForceLoginScreen(false);
        window.history.replaceState(window.history.state, '', '/');

        if (payload.cleanupPending === true) {
          setDeletionRequestMessage('Conta excluída. A remoção dos arquivos privados ou o registro da solicitação ainda exige revisão operacional.');
        } else if (payload.reviewRequired === true) {
          setDeletionRequestMessage('Conta excluída e arquivos privados removidos. Registros mínimos de cobrança, contrato ou auditoria permanecem em revisão de base legal e prazo de retenção.');
        } else {
          setDeletionRequestMessage('Conta excluída e arquivos privados removidos. Eventuais evidências financeiras preservadas permanecem sem vínculo direto e sujeitas às regras de retenção aplicáveis.');
        }
      } else {
        setDeletionRequestMessage('Solicitação registrada, mas a conta ainda não foi excluída. Nenhum dado foi apagado.');
      }
    } catch (error) {
      setDeletionRequestError(error instanceof Error ? error.message : 'Falha ao concluir a exclusão da conta.');
    } finally {
      setIsSubmittingDeletionRequest(false);
    }
  };

  const handleLogout = async () => {
    setAuthError(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError('Não foi possível encerrar a sessão. Tente novamente.');
        return;
      }
      setUserEmail(null);
      setAuthUserId(null);
      setIsAdminAuthorized(false);
      setIsAdminOwner(false);
      setAdminRole(null);
      setCloudReadyUserId(null);

      // Logout sempre retorna à entrada pública, removendo a intenção ?app=1
      // que foi mantida durante o login para permitir recargas autenticadas.
      const publicUrl = new URL('/', window.location.origin);
      window.history.replaceState(window.history.state, '', publicUrl.pathname);
      setForceLoginScreen(false);
      setShowPublicLandingPage(true);
      setActiveNav('painel');
    } catch {
      setAuthError('Não foi possível conectar para encerrar a sessão. Tente novamente.');
    }
  };

  // Master Report State for the 3 requested fields (Vendas, A Receber, A Pagar) and 3 periods (Diário, Semanal, Mensal)
  const [activePeriod, setActivePeriod] = useState<ReportPeriod>('diario');
  const [activeField, setActiveField] = useState<ReportField>('todos');

  // Records State with localStorage persistence (Blindado contra JSON corrompido/tampering)
  const [records, setRecords] = useState<FinancialRecord[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_RECORDS);
    /* v8 ignore start */
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Fallback seguro contra injeção/corrupção de localStorage
      }
    }
    /* v8 ignore stop */
    return generateInitialSeedRecords(toISODate(new Date()));
  });

  // Undo Backup State when the user clicks "X" to clear a field
  const [undoBackup, setUndoBackup] = useState<FinancialRecord[] | null>(null);
  const [isFinancialRecordsSaving, setIsFinancialRecordsSaving] = useState(false);
  const isFinancialRecordsSavingRef = useRef(false);

  // Card Machines State (Blindado contra JSON corrompido/tampering + Auto-merge de novas maquininhas Getnet/SumUp)
  const [machines, setMachines] = useState<CardMachine[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_MACHINES);
    /* v8 ignore start */
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const existingIds = new Set(parsed.map((m: CardMachine) => m.id));
          const missing = INITIAL_CARD_MACHINES.filter((m) => !existingIds.has(m.id));
          return [...parsed, ...missing];
        }
      } catch {
        // Fallback seguro
      }
    }
    /* v8 ignore stop */
    return INITIAL_CARD_MACHINES;
  });

  // Modals State
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [isPlansModalOpen, setIsPlansModalOpen] = useState(false);
  useEffect(() => {
    if (!isPlansModalOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isPlansModalOpen]);
  const [newModalDefaultType, setNewModalDefaultType] =
    useState<TransactionType>('vendas');
  const [isMachinesModalOpen, setIsMachinesModalOpen] = useState(false);
  const [isMachinesSaving, setIsMachinesSaving] = useState(false);
  const isMachinesSavingRef = useRef(false);
  const [toastBanner, setToastBanner] = useState<string | null>(null);

  useEffect(() => {
    if (cloudReadyUserId !== authUserId || !authUserId) return;
    try {
      localStorage.setItem(STORAGE_KEY_RECORDS, JSON.stringify(records));
    } catch (error) {
      console.error('Não foi possível atualizar o cache local dos lançamentos:', error);
    }
  }, [records, authUserId, cloudReadyUserId]);

  useEffect(() => {
    // RLS blocks private financial snapshots until the server confirms the initial legal acceptance.
    // Do not query or initialize these records before that server-side consent exists.
    if (!authUserId || !lgpdAcceptedAt) {
      setCloudReadyUserId(null);
      setCloudLoadError(null);
      return;
    }

    let cancelled = false;
    setCloudReadyUserId(null);
    setCloudLoadError(null);

    const loadUserData = async () => {
      const [recordsResult, machinesResult] = await Promise.all([
        supabase.from('financial_records').select('records').eq('user_id', authUserId).maybeSingle(),
        supabase.from('card_machines').select('machines').eq('user_id', authUserId).maybeSingle(),
      ]);

      if (cancelled) return;
      if (recordsResult.error || machinesResult.error) {
        console.error('Falha ao carregar dados financeiros da conta:', recordsResult.error || machinesResult.error);
        setCloudLoadError('Não foi possível carregar seus dados financeiros na nuvem. Verifique sua conexão e tente novamente.');
        return;
      }

      const storedMachines = Array.isArray(machinesResult.data?.machines)
        ? machinesResult.data.machines as CardMachine[]
        : [];
      const resolvedMachines = storedMachines.length > 0 ? storedMachines : INITIAL_CARD_MACHINES;

      // Cria a configuração padrão apenas quando ainda não há configuração salva.
      // A tela/cache só recebem os padrões após o Supabase confirmar o upsert.
      if (storedMachines.length === 0) {
        const { error: initializeMachinesError } = await supabase
          .from('card_machines')
          .upsert(
            {
              user_id: authUserId,
              machines: resolvedMachines,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id' }
          );
        if (initializeMachinesError) throw initializeMachinesError;
      }

      try {
        localStorage.setItem(STORAGE_KEY_MACHINES, JSON.stringify(resolvedMachines));
      } catch (storageError) {
        console.error('A configuração das simulações foi confirmada na nuvem, mas o cache local não pôde ser atualizado:', storageError);
      }

      setRecords(Array.isArray(recordsResult.data?.records) ? recordsResult.data.records as FinancialRecord[] : []);
      setMachines(resolvedMachines);
      setCloudReadyUserId(authUserId);
    };

    loadUserData().catch((error) => {
      if (!cancelled) {
        console.error('Erro inesperado ao carregar dados financeiros:', error);
        setCloudLoadError('Não foi possível carregar seus dados financeiros na nuvem. Verifique sua conexão e tente novamente.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [authUserId, cloudRefreshCounter, lgpdAcceptedAt]);

  const isFinancialCloudReady = Boolean(
    authUserId && cloudReadyUserId === authUserId && !cloudLoadError
  );

  const showNotification = (msg: string) => {
    setToastBanner(msg);
    setTimeout(() => {
      setToastBanner(null);
    }, 5000);
  };

  // Confirma a configuração das maquininhas antes de alterar a tela ou o cache local.
  const persistCardMachinesSnapshot = async (
    nextMachines: CardMachine[],
    successMessage: string
  ): Promise<boolean> => {
    if (!authUserId || cloudReadyUserId !== authUserId || cloudLoadError) {
      showNotification('A nuvem ainda não terminou de carregar. A configuração das simulações não foi alterada.');
      return false;
    }
    if (isMachinesSavingRef.current) {
      showNotification('Já existe uma gravação das simulações em andamento. Aguarde a conclusão.');
      return false;
    }

    const targetUserId = authUserId;
    isMachinesSavingRef.current = true;
    setIsMachinesSaving(true);
    try {
      const { error } = await supabase
        .from('card_machines')
        .upsert({
          user_id: targetUserId,
          machines: nextMachines,
          updated_at: new Date().toISOString(),
        }, { onConflict: 'user_id' });
      if (error) throw error;

      if (authUserId !== targetUserId || cloudReadyUserId !== targetUserId) {
        showNotification('A sessão mudou durante a gravação. Entre novamente para conferir as simulações salvas.');
        return false;
      }

      try {
        localStorage.setItem(STORAGE_KEY_MACHINES, JSON.stringify(nextMachines));
      } catch (storageError) {
        console.error('A gravação na nuvem foi confirmada, mas o cache local das simulações não pôde ser atualizado:', storageError);
      }
      setMachines(nextMachines);
      showNotification(successMessage);
      return true;
    } catch (error) {
      console.error('Falha ao salvar a configuração de maquininhas:', error);
      showNotification('Não foi possível confirmar a gravação das simulações no Supabase. A configuração anterior foi mantida.');
      return false;
    } finally {
      isMachinesSavingRef.current = false;
      setIsMachinesSaving(false);
    }
  };

  // Grava snapshots críticos antes de alterar a interface ou anunciar sucesso.
  // Usado especialmente por Zerar Todos, Carregar Exemplos e Desfazer.
  const persistFinancialRecordsSnapshot = async (
    nextRecords: FinancialRecord[],
    successMessage: string,
    afterPersist?: () => void
  ): Promise<boolean> => {
    if (!authUserId || cloudReadyUserId !== authUserId || cloudLoadError) {
      showNotification('Os dados financeiros ainda não terminaram de sincronizar. Nenhuma alteração foi executada.');
      return false;
    }

    if (isFinancialRecordsSavingRef.current) {
      showNotification('Já existe uma gravação financeira em andamento. Aguarde a conclusão.');
      return false;
    }

    const targetUserId = authUserId;
    isFinancialRecordsSavingRef.current = true;
    setIsFinancialRecordsSaving(true);

    try {
      // The authenticated RPC atomically updates the legacy snapshot, the
      // normalized per-record projection and its audit history.
      const { error } = await supabase.rpc('sync_financial_records_snapshot', {
        p_records: nextRecords,
      });

      if (error) throw error;

      // Nunca aplicar na tela de uma sessão diferente da que iniciou a gravação.
      if (authUserId !== targetUserId || cloudReadyUserId !== targetUserId) {
        showNotification('A sessão mudou durante a gravação. Entre novamente para conferir os dados salvos.');
        return false;
      }

      const snapshot = JSON.stringify(nextRecords);
      try {
        localStorage.setItem(STORAGE_KEY_RECORDS, snapshot);
      } catch (storageError) {
        // O Supabase é a fonte de verdade; o cache local pode ser reconstruído após o login.
        console.error('A gravação na nuvem foi confirmada, mas o cache local não pôde ser atualizado:', storageError);
      }

      afterPersist?.();
      setRecords(nextRecords);
      showNotification(successMessage);
      return true;
    } catch (error) {
      console.error('Falha ao salvar os lançamentos financeiros:', error);
      showNotification('Não foi possível confirmar a gravação no servidor. Os dados anteriores foram mantidos; tente novamente.');
      return false;
    } finally {
      isFinancialRecordsSavingRef.current = false;
      setIsFinancialRecordsSaving(false);
    }
  };

  // KPI Summaries for the currently selected period (Diário, Semanal, or Mensal)
  const vendasSummary = useMemo(
    () => computeFieldSummary(records, referenceDate, activePeriod, 'vendas'),
    [records, referenceDate, activePeriod]
  );
  const receberSummary = useMemo(
    () => computeFieldSummary(records, referenceDate, activePeriod, 'receber'),
    [records, referenceDate, activePeriod]
  );
  const pagarSummary = useMemo(
    () => computeFieldSummary(records, referenceDate, activePeriod, 'pagar'),
    [records, referenceDate, activePeriod]
  );

  // Also compute Diário, Semanal, Mensal quick values for each of the 3 KPI cards
  const quickAllPeriods = useMemo(() => {
    return {
      vendas: {
        diario: computeFieldSummary(records, referenceDate, 'diario', 'vendas')
          .totalGross,
        semanal: computeFieldSummary(records, referenceDate, 'semanal', 'vendas')
          .totalGross,
        mensal: computeFieldSummary(records, referenceDate, 'mensal', 'vendas')
          .totalGross,
      },
      receber: {
        diario: computeFieldSummary(records, referenceDate, 'diario', 'receber')
          .totalGross,
        semanal: computeFieldSummary(
          records,
          referenceDate,
          'semanal',
          'receber'
        ).totalGross,
        mensal: computeFieldSummary(records, referenceDate, 'mensal', 'receber')
          .totalGross,
      },
      pagar: {
        diario: computeFieldSummary(records, referenceDate, 'diario', 'pagar')
          .totalGross,
        semanal: computeFieldSummary(records, referenceDate, 'semanal', 'pagar')
          .totalGross,
        mensal: computeFieldSummary(records, referenceDate, 'mensal', 'pagar')
          .totalGross,
      },
    };
  }, [records, referenceDate]);

  const saldoPrevisto =
    vendasSummary.totalNet +
    receberSummary.totalGross -
    pagarSummary.totalGross;

  /* v8 ignore start */
  const isOwnerWithdrawal = (r: FinancialRecord) =>
    r.type === 'pagar' &&
    /pr[oó]-?labore|retirada|s[oó]cio|dono|pessoal|particular|bolso/i.test(
      `${r.title} ${r.subcategory} ${r.entityName}`
    );

  const periodRecordsAll = filterRecordsByPeriod(
    records,
    referenceDate,
    activePeriod,
    'todos'
  ).filter((record) => record.isDemo !== true);
  const retiradoPeloDono = periodRecordsAll
    .filter(isOwnerWithdrawal)
    .reduce((acc, r) => acc + r.grossAmount, 0);
  const despesasSomenteFirma = Math.max(
    0,
    pagarSummary.totalGross - retiradoPeloDono
  );
  const geracaoCaixaFirma = Math.max(
    0,
    vendasSummary.totalNet + receberSummary.totalGross - despesasSomenteFirma
  );
  const proLaboreSeguroPainel = geracaoCaixaFirma * 0.7;
  const saldoProLaboreRestante = proLaboreSeguroPainel - retiradoPeloDono;

  const handleQuickOwnerWithdrawal = () => {
    handleAddRecord({
      type: 'pagar',
      title: 'Retirada Pró-Labore do Dono (Caixa -> Bolso)',
      subcategory: 'Pró-Labore / Retirada Sócio',
      entityName: userEmail || 'Sócio / Proprietário',
      grossAmount: 200,
      feeAmount: 0,
      netAmount: 200,
      date: referenceDate,
      time: '12:00',
      paymentMethod: 'pix',
      status: 'confirmado',
    });
  };

  const metaSobrevivenciaDia = Math.max(150, quickAllPeriods.pagar.mensal / 26);
  const vendasHojeBruto = quickAllPeriods.vendas.diario;
  const pctMetaDia = Math.min(100, (vendasHojeBruto / metaSobrevivenciaDia) * 100);

  const currentYearPrefix = referenceDate.slice(0, 4);
  const faturamentoAnualPainel = records
    .filter(
      (r) =>
        r.isDemo !== true &&
        (r.type === 'vendas' || r.type === 'receber') &&
        r.date.startsWith(currentYearPrefix)
    )
    .reduce((acc, r) => acc + r.grossAmount, 0);
  const faltaParaEstourarMei = Math.max(0, 81000 - faturamentoAnualPainel);
  const faltaParaEstourarPme = Math.max(0, 360000 - faturamentoAnualPainel);
  const faltaParaEstourarEpp = Math.max(0, 4800000 - faturamentoAnualPainel);
  const pctMeiAnualPainel = Math.min(100, (faturamentoAnualPainel / 81000) * 100);
  const pctPmeAnualPainel = Math.min(100, (faturamentoAnualPainel / 360000) * 100);
  /* v8 ignore stop */

  const connectedMachinesCount = machines.filter((m) => m.connected).length;
  const periodRange = getPeriodRange(referenceDate, activePeriod);

  // Handlers
  const handleAddRecord = (newRec: Omit<FinancialRecord, 'id'>) => {
    if (isFinancialRecordsSavingRef.current) {
      showNotification('Aguarde a gravação financeira atual terminar.');
      return;
    }
    const created: FinancialRecord = {
      ...newRec,
      id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    void persistFinancialRecordsSnapshot(
      [created, ...records],
      `Valor adicionado em ${FIELD_LABELS[created.type]}: ${formatBRL(created.grossAmount)} — gravação confirmada na nuvem.`,
      () => {
        if (!isAutomatedTestEnv && authUserId && lgpdAcceptedAt) {
          void trackSaasEvent('financial_record_created', authUserId, { field: created.type });
        }
      }
    );
  };

  const handleToggleStatus = (id: string) => {
    if (isFinancialRecordsSavingRef.current) {
      showNotification('Aguarde a gravação financeira atual terminar.');
      return;
    }
    const nextRecords = records.map((record) => {
      if (record.id !== id) return record;
      const nextStatus: FinancialRecord['status'] =
        record.status === 'confirmado' ? 'pendente' : 'confirmado';
      return { ...record, status: nextStatus };
    });
    if (nextRecords.every((record, index) => record === records[index])) return;
    void persistFinancialRecordsSnapshot(
      nextRecords,
      'Status do lançamento atualizado e confirmado na nuvem.'
    );
  };

  const handleDeleteRecord = (id: string) => {
    if (isFinancialRecordsSavingRef.current) {
      showNotification('Aguarde a gravação financeira atual terminar.');
      return;
    }
    const nextRecords = records.filter((record) => record.id !== id);
    if (nextRecords.length === records.length) return;
    void persistFinancialRecordsSnapshot(
      nextRecords,
      'Valor excluído e confirmado na nuvem. Use Desfazer se quiser restaurar.',
      () => setUndoBackup(records)
    );
  };

  /**
   * Clears/deletes the value of a specific field (vendas, receber, pagar, or todos)
   * for the specified period (diario, semanal, mensal, or todos) when the user clicks "X".
   */
  const handleClearFieldValue = (
    field: TransactionType | 'todos',
    period: ReportPeriod | 'todos'
  ) => {
    if (isFinancialRecordsSavingRef.current) {
      showNotification('Aguarde a gravação financeira atual terminar.');
      return;
    }
    const nextRecords = period === 'todos'
      ? []
      : (() => {
          const { start, end } = getPeriodRange(referenceDate, period);
          return records.filter((record) => {
            const inDate = record.date >= start && record.date <= end;
            const inField = field === 'todos' ? true : record.type === field;
            return !(inDate && inField);
          });
        })();

    if (nextRecords.length === records.length) return;
    const fieldLabel = field === 'todos'
      ? 'Saldo Previsto / Todos os Campos'
      : FIELD_LABELS[field];
    void persistFinancialRecordsSnapshot(
      nextRecords,
      `Valor ${PERIOD_LABELS[period]} do campo "${fieldLabel}" apagado e confirmado na nuvem (R$ 0,00).`,
      () => setUndoBackup(records)
    );
  };

  const handleUndoClear = () => {
    if (!undoBackup) return;
    const backup = undoBackup;
    void persistFinancialRecordsSnapshot(
      backup,
      'Os lançamentos anteriores foram restaurados e confirmados na nuvem.',
      () => setUndoBackup(null)
    );
  };

  const handleResetAllFinancialRecords = () => {
    if (records.length === 0) return;
    const backup = records;
    void persistFinancialRecordsSnapshot(
      [],
      'Todos os lançamentos foram zerados e a gravação foi confirmada na nuvem.',
      () => setUndoBackup(backup)
    );
  };

  const handleLoadFinancialExamples = () => {
    if (records.length > 0) return;
    const examples = generateInitialSeedRecords(todayISO);
    void persistFinancialRecordsSnapshot(
      examples,
      `${examples.length} lançamentos de demonstração foram carregados e confirmados na nuvem.`,
      () => setUndoBackup(null)
    );
  };

  const handleToggleMachine = (id: string) => {
    if (isMachinesSavingRef.current) {
      showNotification('Aguarde a gravação da simulação atual terminar.');
      return;
    }
    const nextMachines = machines.map((machine) =>
      machine.id === id
        ? {
            ...machine,
            connected: !machine.connected,
            lastSync: !machine.connected ? 'Simulação ativada' : 'Simulação pausada',
          }
        : machine
    );
    if (nextMachines.every((machine, index) => machine === machines[index])) return;
    const targetMachine = nextMachines.find((machine) => machine.id === id);
    void persistCardMachinesSnapshot(
      nextMachines,
      targetMachine?.connected
        ? 'Simulação ativada e configuração confirmada no Supabase.'
        : 'Simulação pausada e configuração confirmada no Supabase.'
    );
  };

  const handleSimulateMachineSync = (machine: CardMachine) => {
    if (isFinancialRecordsSavingRef.current) {
      showNotification('Aguarde a gravação financeira atual terminar.');
      return;
    }
    const gross = 540.0;
    const fee = Number(((gross * machine.creditSightRate) / 100).toFixed(2));
    const net = Number((gross - fee).toFixed(2));
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, '0')}:${String(
      now.getMinutes()
    ).padStart(2, '0')}`;

    const saleRecord: FinancialRecord = {
      id: `rec-sync-sale-${Date.now()}`,
      type: 'vendas',
      title: `SIMULAÇÃO — Venda de cartão R$ 540 — ${machine.name}`,
      entityName: `Simulação da operadora ${machine.brand}`,
      grossAmount: gross,
      feeAmount: fee,
      netAmount: net,
      date: referenceDate,
      time,
      paymentMethod: 'credito_vista',
      status: 'confirmado',
      machineId: machine.id,
      subcategory: `Maquininha ${machine.brand}`,
      isDemo: true,
    };

    const receivableRecord: FinancialRecord = {
      id: `rec-sync-rec-${Date.now() + 1}`,
      type: 'receber',
      title: `SIMULAÇÃO — Recebível estimado D+${machine.settlementDays} — ${machine.name}`,
      entityName: `Simulação de repasse ${machine.brand}`,
      grossAmount: net,
      feeAmount: 0,
      netAmount: net,
      date: referenceDate,
      time,
      paymentMethod: 'transferencia',
      status: 'pendente',
      machineId: machine.id,
      subcategory: 'Repasse de Maquininha',
      isDemo: true,
    };

    void persistFinancialRecordsSnapshot(
      [saleRecord, receivableRecord, ...records],
      `Lote fictício de ${formatBRL(gross)} da ${machine.name} gravado na nuvem como demonstração. Não veio da operadora.`,
      () => setIsMachinesModalOpen(false)
    );
  };

  const handleOpenNewModal = (defaultType: TransactionType) => {
    setNewModalDefaultType(defaultType);
    setIsNewModalOpen(true);
  };

  const handleFocusReport = (field: ReportField, period: ReportPeriod) => {
    setActiveField(field);
    setActivePeriod(period);
    setActiveNav('painel');
  };

  const scrollToReportsSection = () => {
    const el = document.getElementById('relatorios-detalhados');
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  const scrollToReports = () => {
    // The report section is mounted only in the Painel view. Navigate first
    // when the action is triggered from another tab, then scroll after render.
    if (activeNav !== 'painel') {
      setPendingReportsScroll(true);
      setActiveNav('painel');
      return;
    }
    scrollToReportsSection();
  };

  useEffect(() => {
    if (!pendingReportsScroll || activeNav !== 'painel') return;
    scrollToReportsSection();
    setPendingReportsScroll(false);
  }, [activeNav, pendingReportsScroll]);

  const renderAppNavigation = () => {
    const mainNavItems: AppNavigationItem[] = [
      { id: 'painel', label: 'Painel', icon: LayoutGrid },
      { id: 'per', label: 'P.E.R. Agora', icon: Target },
      { id: 'fiado', label: 'Fiado', icon: DollarSign },
      { id: 'calculadora', label: 'Calculadora', icon: Calculator },
      { id: 'fechamento', label: 'Fechamento Diário', icon: FileText },
      { id: 'contador', label: 'Central do Contador', icon: ShieldCheck },
      { id: 'openfinance', label: 'Taxas e Extratos', icon: Cpu },
      { id: 'perfil', label: 'Perfil', icon: User },
    ];
    const adminNavItems: AppNavigationItem[] = [];
    if (isAdminAuthorized) {
      adminNavItems.push({
        id: 'webhooks',
        label: 'Conexões e Conciliação Asaas',
        icon: Webhook,
      });
    }
    if (isAdminOwner) {
      adminNavItems.push(
        { id: 'escala', label: 'Escala & Uso', icon: Crown },
        { id: 'relatorios-saas', label: 'Relatórios SaaS', icon: FileSpreadsheet },
      );
    }
    const lockCustomerModules = !hasCustomerFinancialEntitlement;

    return (
      <div data-testid="app-navigation-groups" className="flex flex-col gap-2">
        <nav
          aria-label="Navegação principal do aplicativo"
          data-testid="main-app-navigation"
          className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs font-medium text-slate-300"
        >
          {mainNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            const isLocked = lockCustomerModules && item.id !== 'perfil';
            return (
              <button
                key={item.id}
                type="button"
                data-testid={`nav-${item.id}`}
                aria-label={isLocked ? `${item.label} — bloqueado por assinatura expirada` : item.label}
                aria-current={isActive ? 'page' : undefined}
                title={isLocked
                  ? billingAccessStatus === 'unavailable'
                    ? 'Não foi possível validar sua assinatura. O acesso a este módulo permanece bloqueado até a confirmação do servidor.'
                    : billingAccessStatus === 'loading'
                      ? 'Validando assinatura. Este módulo ficará bloqueado até a confirmação do servidor.'
                      : 'Assinatura expirada ou sem direito de acesso. Acesse Perfil para regularizar. O servidor continua bloqueando este módulo.'
                  : item.label}
                onClick={() => setActiveNav(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#17233d]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-slate-950' : 'text-slate-400'}`} />
                <span>{item.label}</span>
                {isLocked && <span aria-hidden="true" className="text-amber-300">🔒</span>}
              </button>
            );
          })}
        </nav>

        {adminNavItems.length > 0 && (
          <nav
            aria-label="Controles administrativos"
            data-testid="admin-app-navigation"
            className="flex flex-wrap items-center gap-1.5 sm:gap-2 border-t border-amber-500/20 pt-2 text-xs font-medium text-amber-100"
          >
            {adminNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`admin-nav-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => setActiveNav(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-amber-400 text-slate-950 font-bold shadow-sm'
                      : 'border border-amber-500/25 text-amber-100 hover:bg-amber-500/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    );
  };

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center" role="status" aria-live="polite">
        <div className="text-center space-y-3">
          <div className="w-9 h-9 mx-auto rounded-full border-2 border-amber-400 border-t-transparent animate-spin" />
          <p className="text-sm text-slate-300">Validando sua sessão com segurança...</p>
        </div>
      </div>
    );
  }

  const entryQuery = new URLSearchParams(window.location.search);
  const isAppEntryRequested = entryQuery.get('app') === '1';
  const isLoginEntryRequested = !authUserId && (entryQuery.get('login') === '1' || isAppEntryRequested);

  if (isLoginEntryRequested) {
    return (
      <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center px-4 py-10">
        <main data-testid="dedicated-login-screen" className="w-full max-w-md">
          <section className="rounded-2xl border-2 border-amber-500/40 bg-[#111a2e] p-6 sm:p-8 shadow-2xl space-y-6">
            <header className="text-center space-y-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/40 bg-amber-500/15 text-amber-400">
                <Crown className="h-6 w-6" />
              </div>
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                Acesso seguro · Teste grátis por 30 dias
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight text-white">
                Entrar no Copiloto Financeiro
              </h1>
              <p className="text-sm leading-relaxed text-slate-300">
                Informe seu e-mail para receber o link seguro de acesso.
              </p>
            </header>

            <div className="space-y-4">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={isAuthBusy}
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-white px-4 py-3 text-sm font-bold text-slate-900 shadow-md transition-colors hover:bg-slate-100 disabled:opacity-50"
              >
                <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v2.98h3.86c2.26-2.09 3.56-5.17 3.56-8.8z"/>
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-2.98c-1.08.72-2.45 1.16-4.07 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
                  <path fill="#FBBC05" d="M5.28 14.31c-.24-.72-.38-1.49-.38-2.31s.14-1.59.38-2.31V6.6H1.29C.47 8.23 0 10.06 0 12s.47 3.77 1.29 5.4l3.99-3.09z"/>
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.6l3.99 3.09c.95-2.85 3.6-4.94 6.72-4.94z"/>
                </svg>
                <span>{isAuthBusy ? 'CONECTANDO...' : 'Entrar com o Google'}</span>
              </button>

              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[#1e2d4a]" />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">ou acesse com e-mail</span>
                <div className="h-px flex-1 bg-[#1e2d4a]" />
              </div>

              <form onSubmit={handleSendEmailLink} className="space-y-4">
                <div>
                  <label htmlFor="auth-email" className="mb-1.5 block text-xs font-semibold text-slate-300">
                    Seu E-mail de Acesso
                  </label>
                  <input
                    id="auth-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    autoFocus
                    value={loginEmail}
                    onChange={(event) => setLoginEmail(event.target.value)}
                    placeholder="Ex: voce@empresa.com.br"
                    className="w-full rounded-xl border border-[#1e2d4a] bg-[#0b1120] px-3.5 py-3 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <p
                  role="status"
                  aria-live="polite"
                  className={authNotice ? "text-xs leading-relaxed text-emerald-300" : "text-xs leading-relaxed text-slate-300"}
                >
                  {AUTH_LINK_NOTICE}
                </p>

                {authCooldownActive && (
                  <p className="text-xs leading-relaxed text-amber-200">
                    Por segurança, aguarde {authCooldownSeconds} segundos antes de solicitar outro link.
                  </p>
                )}
                {supabaseConfigurationReady === false && (
                  <p role="alert" className="text-xs text-rose-300">
                    Configuração do Supabase ausente ou inválida neste Preview. O login está bloqueado até corrigir VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.
                  </p>
                )}
                {authError && <p role="alert" className="text-xs text-red-300">{authError}</p>}

                <button
                  type="submit"
                  disabled={isAuthBusy || supabaseConfigurationReady === false || authCooldownActive}
                  className="w-full rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-slate-950 shadow-lg transition-colors hover:bg-amber-400 disabled:opacity-50"
                >
                  {isAuthBusy ? 'ENVIANDO LINK...' : authCooldownActive ? `AGUARDE ${authCooldownSeconds}s` : 'Enviar link seguro por e-mail'}
                </button>
              </form>
            </div>

            <button
              type="button"
              onClick={clearLoginEntryIntent}
              className="w-full rounded-xl border border-[#263752] px-4 py-2.5 text-xs font-semibold text-slate-300 transition-colors hover:bg-[#18243a]"
            >
              Voltar para a apresentação
            </button>
          </section>
        </main>
      </div>
    );
  }

  if (!authUserId || forceLoginScreen || showPublicLandingPage) {
    return (
      <div className="premium-landing min-h-screen bg-[#0a0f1d] text-slate-100">
        {/* Top Bar da Landing Page copilotofinanc.app.br */}
        <header className="premium-landing-header sticky top-0 z-30 bg-[#0a0f1d]/90 backdrop-blur-md border-b border-[#1e2d4a]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Crown className="w-5 h-5" />
              </div>
              <div>
                <div className="text-base sm:text-lg font-extrabold text-white tracking-tight">
                  Copiloto Financeiro
                </div>
                <div className="text-[11px] text-amber-400 font-semibold">
                  copilotofinanc.app.br · Organiza · Analisa · Orienta · Acontece
                </div>
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold text-slate-300">
              <a href="#video-apresentacao" className="hover:text-amber-400 transition-colors">
                Vídeo (15s)
              </a>
              <a href="#botoes-e-modulos" className="hover:text-amber-400 transition-colors">
                Botões &amp; Funções
              </a>
              <a href="#planos-copiloto" className="hover:text-amber-400 transition-colors">
                Planos (R$ 19,90 · R$ 29,90 · R$ 39,90)
              </a>
            </div>
          </div>
        </header>

        {/* Hero Section: Proposta de Valor + Vídeo de 15s + Card de Acesso / Login */}
        <main className="premium-landing-main max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Coluna Esquerda: Headline + Vídeo Oficial de 15s + Benefícios */}
            <div className="lg:col-span-7 space-y-6">
              <div className="space-y-3">
                <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
                  Organização e Recuperação Financeira · 30 Dias Grátis
                </div>
                <h1 className="premium-hero-title text-3xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-tight leading-tight">
                  Mais clareza para o caixa.{' '}
                  <span className="text-amber-400">Mais controle para o seu negócio.</span>
                </h1>
                <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
                  Registre <strong className="text-white">Vendas</strong>,{' '}
                  <strong className="text-white">Contas a Receber</strong> e{' '}
                  <strong className="text-white">Contas a Pagar</strong> por texto ou voz. Compare o previsto com o recebido, confira taxas da maquininha usando seu contrato e extrato, e acompanhe cada providência no <strong className="text-amber-400">P.E.R.</strong> — sem tratar suspeitas como dinheiro recuperado.
                </p>
              </div>

              {/* Vídeo de Apresentação / Demonstração de 15s em Destaque na Landing Page */}
              <div
                id="video-apresentacao"
                className="premium-video-card bg-[#111a2e] border-2 border-amber-500/40 rounded-2xl p-4 sm:p-5 space-y-3 shadow-2xl"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                    🎬 Apresentação &amp; Demonstração Oficial (15 Segundos)
                  </span>
                  <span className="text-xs font-semibold text-emerald-400">
                    🔊 Com Narração Executiva em Português
                  </span>
                </div>
                <div className="rounded-xl overflow-hidden border border-[#1e2d4a] bg-[#070b14]">
                  <video
                    src="/copiloto-financeiro-15s.mp4"
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full h-auto block"
                    onPlay={() => {
                      if (!isAutomatedTestEnv && authUserId && lgpdAcceptedAt) {
                        void trackSaasEvent('demo_video_played', authUserId);
                      }
                    }}
                  >
                    Seu navegador não suporta a reprodução de vídeo.
                  </video>
                </div>
              </div>

              {/* Destaques Rápidos */}
              <div
                id="recursos-copiloto"
                className="premium-feature-grid grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1"
              >
                <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-extrabold text-amber-400 uppercase">
                    🎙️ Comando de Voz
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Lance vendas, entradas e saídas falando naturalmente pelo celular ou computador em segundos.
                  </p>
                </div>
                <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-extrabold text-emerald-400 uppercase">
                    📊 Diário · Semanal · Mensal
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Relatórios instantâneos de Vendas, A Receber, A Pagar e Saldo Líquido com exportação em 1 clique.
                  </p>
                </div>
                <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-4 space-y-1">
                  <div className="text-xs font-extrabold text-sky-400 uppercase">
                    💳 Cartão de Crédito &amp; PIX
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Simulador de taxas de maquininhas, controle de fiado, cobrança cortês no WhatsApp e Central do Contador.
                  </p>
                </div>
              </div>
            </div>

            {/* Coluna Direita: Card de Acesso / Login Imediato (30 Dias Grátis) */}
            <div className="lg:col-span-5">
              <div className="premium-access-card bg-[#111a2e] border-2 border-amber-500/40 rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
                <div className="flex flex-col items-center text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                    <Crown className="w-6 h-6" />
                  </div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                    🎁 Teste Grátis por 30 Dias · Sem Fidelidade
                  </div>
                  <h2 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                    Entrar no Copiloto Financeiro
                  </h2>
                  <p className="text-xs text-slate-300">
                    Organiza · Analisa · Orienta · Acontece — Entre na sua conta para acessar seus relatórios Diário, Semanal e Mensal
                  </p>
                </div>

                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={handleGoogleLogin}
                    disabled={isAuthBusy}
                    className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-900 font-bold text-sm flex items-center justify-center gap-3 shadow-md transition-colors disabled:opacity-50"
                  >
                    <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v2.98h3.86c2.26-2.09 3.56-5.17 3.56-8.8z"/>
                      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-2.98c-1.08.72-2.45 1.16-4.07 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
                      <path fill="#FBBC05" d="M5.28 14.31c-.24-.72-.38-1.49-.38-2.31s.14-1.59.38-2.31V6.6H1.29C.47 8.23 0 10.06 0 12s.47 3.77 1.29 5.4l3.99-3.09z"/>
                      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.6l3.99 3.09c.95-2.85 3.6-4.94 6.72-4.94z"/>
                    </svg>
                    <span>{isAuthBusy ? 'CONECTANDO...' : 'Entrar com o Google'}</span>
                  </button>
                  <div className="flex items-center gap-3 py-1">
                    <div className="h-px flex-1 bg-[#1e2d4a]" />
                    <span className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">ou acesse com e-mail</span>
                    <div className="h-px flex-1 bg-[#1e2d4a]" />
                  </div>
                                    <form onSubmit={handleSendEmailLink} className="space-y-4">
                    <div>
                      <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300 mb-1.5">Seu E-mail de Acesso</label>
                      <input
                        id="auth-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(event) => setLoginEmail(event.target.value)}
                        placeholder="Ex: voce@empresa.com.br"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    {authNotice ? (
                      <p role="status" className="text-xs leading-relaxed text-emerald-300">{AUTH_LINK_NOTICE}</p>
                    ) : (
                      <p className="text-xs leading-relaxed text-slate-300">{AUTH_LINK_NOTICE}</p>
                    )}

                    {authCooldownActive && (
                      <p className="text-xs leading-relaxed text-amber-200">
                        Por segurança, aguarde {authCooldownSeconds} segundos antes de solicitar outro link.
                      </p>
                    )}

                    {supabaseConfigurationReady === false && (
                      <p role="alert" className="text-xs text-rose-300">
                        Configuração do Supabase ausente ou inválida neste Preview. O login por e-mail e a sincronização estão bloqueados até corrigir VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.
                      </p>
                    )}
                    {authError && <p role="alert" className="text-xs text-red-300">{authError}</p>}

                    <button
                      type="submit"
                      disabled={isAuthBusy || supabaseConfigurationReady === false || authCooldownActive}
                      className="w-full py-3 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-sm transition-colors shadow-lg disabled:opacity-50"
                    >
                      {isAuthBusy ? 'ENVIANDO LINK...' : authCooldownActive ? `AGUARDE ${authCooldownSeconds}s` : 'Enviar link seguro por e-mail'}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>

          {/* Seção Completa: Descrição de Cada Botão e Módulo do Copiloto Financeiro */}
          <section
            id="botoes-e-modulos"
            className="bg-[#111a2e] border border-[#1e2d4a] rounded-2xl p-6 sm:p-8 space-y-6"
          >
            <div className="text-center space-y-2 max-w-3xl mx-auto">
              <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
                Conheça Cada Botão por Dentro do App · Prático e Rápido
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                O Que Cada Botão do Copiloto Financeiro Faz pelo Seu Caixa
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                Ferramentas para organizar o caixa, revisar taxas e acompanhar pendências com dados registrados por você:
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* 1. Painel Principal + Termômetro de Caixa */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-amber-400 uppercase tracking-wider">
                  📊 Botão: Painel (Diário · Semanal · Mensal)
                </div>
                <div className="text-sm font-bold text-white">
                  Visão Gerencial de Vendas, Recebíveis e Despesas
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Organiza os lançamentos de <strong>Vendas</strong>, <strong>Contas a Receber</strong> e <strong>Contas a Pagar</strong> nos períodos Diário, Semanal e Mensal. Os indicadores refletem o que foi registrado no aplicativo, não o saldo bancário completo.
                </p>
              </div>

              {/* 2. Calculadora */}
              <div className="bg-[#0b1120] border border-amber-500/40 rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-amber-400 uppercase tracking-wider">
                  🧮 Botão: Calculadora
                </div>
                <div className="text-sm font-bold text-white">
                  Simulador de Taxas da Maquininha e Margem da Venda
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Simula o valor líquido após a taxa configurada para débito, crédito à vista ou parcelado, e subtrai o custo informado para estimar a margem da venda. O resultado depende das taxas e dos dados preenchidos; não calcula tributos nem garante lucro.
                </p>
              </div>

              {/* 3. Fechamento Diário */}
              <div className="bg-[#0b1120] border border-emerald-500/40 rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-emerald-400 uppercase tracking-wider">
                  🛡️ Botão: Fechamento Diário
                </div>
                <div className="text-sm font-bold text-white">
                  Fechamento Diário e Simulação de Retirada
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Consolida vendas líquidas, recebimentos confirmados e contas a pagar do dia. Apresenta uma simulação que separa 30% da sobra calculada como reserva ilustrativa; o valor restante não é garantia de caixa disponível nem recomendação universal de retirada.
                </p>
              </div>

              {/* 4. Central Contador */}
              <div className="bg-[#0b1120] border border-sky-500/40 rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-sky-400 uppercase tracking-wider">
                  📑 Botão: Central Contador
                </div>
                <div className="text-sm font-bold text-white">
                  Resumo Gerencial para Compartilhar com o Contador
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Organiza lançamentos de vendas, recebíveis e despesas em períodos diário, semanal ou mensal e permite exportar os registros em CSV. Não gera DRE, não classifica despesas para fins fiscais e não apura impostos; a análise contábil deve ser feita pelo profissional responsável.
                </p>
              </div>

              {/* 5. Open Finance */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-indigo-400 uppercase tracking-wider">
                  🏦 Extratos Bancários por Arquivo
                </div>
                <div className="text-sm font-bold text-white">
                  Importação de Extrato CSV/OFX e Conciliação Assistida
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Importe um extrato CSV ou OFX exportado pelo seu banco. O aplicativo identifica duplicidades e sugere conferências; você escolhe o lançamento correto e confirma manualmente. Não há conexão direta com bancos nem Open Finance ativo.
                </p>
              </div>

              {/* 6. Configurar Taxas da Maquininha */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-purple-400 uppercase tracking-wider">
                  💳 Auditoria de Taxas por Contrato e CSV
                </div>
                <div className="text-sm font-bold text-white">
                  Taxa Contratada versus Taxa Efetivamente Cobrada
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Cadastre manualmente a taxa do seu contrato e importe o CSV operacional real de cada adquirente. O aplicativo compara a taxa efetiva por operação e destaca diferenças para revisão. Não conecta diretamente às maquininhas, não estima recuperação e não altera recebimentos automaticamente.
                </p>
              </div>

              {/* 7. Novo Lançamento + Comando de Voz */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-amber-400 uppercase tracking-wider">
                  🎙️ Botão: Novo Lançamento &amp; Microfone de Voz
                </div>
                <div className="text-sm font-bold text-white">
                  Lançamento Instantâneo por Voz em Vendas, A Receber e A Pagar
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Toque no microfone e dite o lançamento. O Copiloto ajuda a preencher descrição, categoria e valor; revise os campos antes de salvar. Nenhum valor ausente deve ser presumido.
                </p>
              </div>

              {/* 8. Cobrança Elegante via WhatsApp + Controle de Fiado */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-emerald-400 uppercase tracking-wider">
                  💬 Fiado, Limites e Lembretes Manuais
                </div>
                <div className="text-sm font-bold text-white">
                  Controle de Fiado e Preparação de Mensagens para Envio Manual
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Controle limites gerais e por cliente, acompanhe valores em aberto e registre recebimentos parciais. O aplicativo pode preparar o texto e abrir o canal escolhido, mas o empreendedor revisa e envia a mensagem manualmente. Não há envio automático nem provedor externo de cobrança.
                </p>
              </div>

              {/* 9. Perfil + Backup & Segurança LGPD */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-5 space-y-2">
                <div className="text-xs font-extrabold text-slate-300 uppercase tracking-wider">
                  🔒 Perfil, Backup, Exportação e Privacidade
                </div>
                <div className="text-sm font-bold text-white">
                  Controle de Assinatura e Gestão dos Próprios Dados
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Exporte relatórios em CSV e utilize os controles de perfil, backup e consentimento disponíveis. A existência desses controles não equivale a certificação nem garante, por si só, conformidade integral com a LGPD.
                </p>
              </div>
            </div>
          </section>

          {/* Seção Oficial de Planos na Landing Page: R$ 19,90 · R$ 29,90 · R$ 39,90 */}
          <section
            id="planos-copiloto"
            className="bg-[#111a2e] border border-[#1e2d4a] rounded-2xl p-6 sm:p-8 space-y-6"
          >
            <div className="text-center space-y-2 max-w-2xl mx-auto">
              <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
                Planos Transparentes · 30 Dias Grátis para Testar Tudo
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                Escolha o Plano Ideal para o Seu Negócio
              </h2>
              <p className="text-xs sm:text-sm text-slate-300">
                Comece grátis hoje mesmo. Você só escolhe seu plano após experimentar o Copiloto Financeiro por 30 dias.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {/* Plano 1: R$ 19,90 */}
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-2xl p-6 flex flex-col justify-between space-y-5">
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    1. Plano Essencial / Básico
                  </div>
                  <div className="text-3xl font-extrabold text-white">
                    R$ 19,90<span className="text-xs font-normal text-slate-400">/mês</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Ideal para MEI, autônomos e controle rápido do caixa diário.
                  </p>
                  <ul className="text-xs text-slate-300 space-y-2 pt-2">
                    <li>✓ Lançamentos manuais ilimitados</li>
                    <li>✓ Relatório Diário, Semanal e Mensal</li>
                    <li>✓ Controle de Vendas, A Receber e A Pagar</li>
                    <li>✓ Exportação em CSV / Excel</li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  Começar 30 Dias Grátis (R$ 19,90/mês)
                </button>
              </div>

              {/* Plano 2: R$ 29,90 */}
              <div className="bg-[#0b1120] border-2 border-amber-500 rounded-2xl p-6 flex flex-col justify-between space-y-5 relative shadow-xl">
                <div className="space-y-2.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                    ★ Mais Escolhido · 2. Plano Profissional (Voz + Auditoria de Taxas)
                  </div>
                  <div className="text-3xl font-extrabold text-amber-400">
                    R$ 29,90<span className="text-xs font-normal text-slate-400">/mês</span>
                  </div>
                  <p className="text-xs text-slate-300">
                    Para negócios que desejam agilizar lançamentos por voz e revisar taxas de cartão com seus próprios arquivos.
                  </p>
                  <ul className="text-xs text-slate-200 space-y-2 pt-2">
                    <li>✓ <strong>Tudo do Essencial + Comando de Voz</strong></li>
                    <li>✓ Auditoria de taxas por contrato cadastrado e CSV</li>
                    <li>✓ Indicadores gerenciais baseados nos lançamentos</li>
                    <li>✓ Lembretes preparados para envio manual</li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-extrabold transition-colors cursor-pointer"
                >
                  Começar 30 Dias Grátis (R$ 29,90/mês)
                </button>
              </div>

              {/* Plano 3: R$ 39,90 */}
              <div className="bg-[#0b1120] border border-emerald-500/40 rounded-2xl p-6 flex flex-col justify-between space-y-5">
                <div className="space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    3. Plano Empresarial VIP
                  </div>
                  <div className="text-3xl font-extrabold text-white">
                    R$ 39,90<span className="text-xs font-normal text-slate-400">/mês</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Organização financeira com fechamento diário, acompanhamento P.E.R. e exportação CSV para o contador.
                  </p>
                  <ul className="text-xs text-slate-300 space-y-2 pt-2">
                    <li>✓ <strong>Tudo do Profissional + recursos avançados</strong></li>
                    <li>✓ Fechamento Diário e visão gerencial de vendas, recebimentos e despesas</li>
                    <li>✓ Central do Contador (exportação CSV para revisão contábil)</li>
                    <li>✓ Acompanhamento de resultados comprovados no P.E.R.</li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition-colors cursor-pointer"
                >
                  Começar 30 Dias Grátis (R$ 39,90/mês)
                </button>
              </div>
            </div>
          </section>
        </main>
      </div>
    );
  }

  /* v8 ignore start */
  if (authUserId && !legalAcceptanceChecked) {
    return <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center"><p className="text-sm text-slate-300">Validando seus documentos legais com segurança…</p></div>;
  }

  if (!lgpdAcceptedAt) {
    return (
      <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-2xl bg-[#111a2e] border border-[#1e2d4a] rounded-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex items-start gap-3.5 border-b border-[#1e2d4a] pb-4">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-400 shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                Conformidade Legal · Lei Federal nº 13.709/2018 (LGPD)
              </span>
              <h1 className="text-lg sm:text-xl font-extrabold text-white">
                Termo de Privacidade, Sigilo Financeiro e Proteção de Dados (LGPD)
              </h1>
              <p className="text-xs text-slate-300">
                Bem-vindo(a), <strong className="text-white">{userEmail}</strong>! Antes de iniciar o uso do{' '}
                <strong className="text-amber-300">Copiloto Financeiro (copilotofinanc.app.br)</strong>,
                leia os documentos legais vigentes e confirme sua ciência:
              </p>
              <div className="flex flex-wrap gap-3 text-xs">
                <a className="underline text-sky-300" href="/termos-de-uso.html" target="_blank" rel="noopener noreferrer">Termos de Uso ({TERMS_VERSION})</a>
                <a className="underline text-sky-300" href="/politica-de-privacidade.html" target="_blank" rel="noopener noreferrer">Política de Privacidade ({PRIVACY_VERSION})</a>
              </div>
            </div>
          </div>

          <div className="space-y-3 text-xs text-slate-300 leading-relaxed bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-4">
            <div>
              <strong className="text-emerald-400 block">
                1. Finalidade e Minimização de Dados (Art. 6º, I e III da LGPD)
              </strong>
              Os dados tratados incluem e-mail e identificador da conta, lançamentos financeiros, configurações de simulação, informações necessárias à cobrança e, somente quando você autorizar, eventos técnicos mínimos de uso. Não solicitamos senhas bancárias e não vendemos dados pessoais. Para operar o serviço, dados estritamente necessários podem ser tratados por fornecedores de infraestrutura, autenticação, envio de e-mails e cobrança, incluindo Supabase, Vercel, Brevo e Asaas.
            </div>
            <div>
              <strong className="text-amber-400 block">
                2. Armazenamento Soberano e Segurança Técnica (Art. 46 da LGPD)
              </strong>
              Os lançamentos são sincronizados com o Supabase e associados à conta autenticada; o navegador também mantém cache local em armazenamento do dispositivo. HTTPS/TLS protege a transmissão dos dados, mas o cache do navegador não é criptografado pela aplicação em repouso. Mantenha seu dispositivo protegido e encerre a sessão ao usar computadores compartilhados.
            </div>
            <div>
              <strong className="text-sky-400 block">
                3. Direitos do Titular a Qualquer Momento (Art. 18 da LGPD)
              </strong>
              Você pode exportar relatórios CSV e um arquivo JSON com lançamentos e configurações de simulação. Esse backup não inclui dados de autenticação, histórico de cobrança ou consentimentos. Para solicitar acesso, correção ou eliminação de dados mantidos nos sistemas do serviço e de seus fornecedores, escreva para o canal de privacidade abaixo; a solicitação será analisada considerando obrigações legais de retenção.
            </div>
            <div className="pt-2 border-t border-[#1e2d4a] text-[11px] text-slate-400">
              Canal de privacidade e solicitações LGPD: <strong className="text-slate-200">contato@copilotofinanc.app.br</strong>. O prazo de retenção varia conforme a finalidade e as obrigações legais aplicáveis.
            </div>
          </div>

          <label className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={legalDocsAcknowledged}
              onChange={(event) => setLegalDocsAcknowledged(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-emerald-500"
            />
            <span>
              <strong className="block text-emerald-300">Confirmação obrigatória dos documentos</strong>
              Li os <a className="underline text-sky-300" href="/termos-de-uso.html" target="_blank" rel="noopener noreferrer">Termos de Uso ({TERMS_VERSION})</a> e confirmo que estou ciente da <a className="underline text-sky-300" href="/politica-de-privacidade.html" target="_blank" rel="noopener noreferrer">Política de Privacidade ({PRIVACY_VERSION})</a>. O aceite fica registrado no servidor. Para contas sem histórico anterior de cobrança, o período de avaliação de 30 dias começa a partir do primeiro aceite. O registro não reinicia nem prorroga períodos já utilizados e não altera assinaturas existentes.
            </span>
          </label>

          <label className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/5 p-4 text-xs text-slate-200">
            <input
              type="checkbox"
              checked={analyticsConsent}
              onChange={(event) => setAnalyticsConsent(event.target.checked)}
              className="mt-0.5 h-4 w-4 accent-sky-500"
            />
            <span>
              <strong className="block text-sky-300">Compartilhamento opcional de métricas de uso</strong>
              Autorizo o registro de eventos mínimos de utilização (sessões, comandos de voz, lançamentos, calculadora e reprodução do vídeo) para melhorar o serviço e gerar indicadores agregados. É opcional, pode ser revogado e não inclui o conteúdo dos meus lançamentos nem o áudio/transcrição da minha voz.
            </span>
          </label>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => { void handleAcceptLgpd(); }}
              disabled={!legalDocsAcknowledged}
              className="w-full sm:flex-1 py-3 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-extrabold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              ✅ Confirmar documentos e continuar
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full sm:w-auto py-3 px-4 rounded-xl bg-[#162032] hover:bg-[#1f2c42] border border-[#24334a] text-slate-300 font-semibold text-xs cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>
      </div>
    );
  }
  /* v8 ignore stop */

  if (authUserId && billingAccessStatus === 'loading' && !isAuthorizedAdministrativeNav) {
    return (
      <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center px-4">
        <div className="rounded-2xl border border-[#1e2d4a] bg-[#111a2e] px-8 py-7 text-center space-y-3">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-slate-600 border-t-amber-400" />
          <p className="text-sm font-semibold">Validando seu acesso seguro…</p>
          <p className="text-xs text-slate-400">Aguarde a confirmação do período de avaliação ou da assinatura.</p>
        </div>
      </div>
    );
  }

  if (authUserId && billingAccessStatus === 'unavailable' && !isAuthorizedAdministrativeNav) {
    return (
      <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-5xl space-y-6">
          {renderAppNavigation()}
          <div className="w-full max-w-xl rounded-2xl border border-amber-500/30 bg-[#111a2e] p-6 sm:p-8 space-y-5 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-300">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <span className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-200">
            Validação temporariamente indisponível
          </span>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white">
            Não foi possível confirmar o status da sua conta
          </h1>
          <p className="text-sm leading-relaxed text-slate-300">
            Isso não significa que seus 30 dias gratuitos terminaram. O Copiloto não conseguiu consultar o serviço de cobrança, então não vai marcar sua conta como vencida nem solicitar uma contratação por engano.
          </p>
          {billingValidationError && (
            <p className="rounded-lg border border-[#2b3b59] bg-[#0b1120] p-3 text-xs text-slate-400" role="status">
              {billingValidationError}
            </p>
          )}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => setBillingRefreshCounter((value) => value + 1)}
              className="flex-1 rounded-xl bg-amber-500 px-4 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-400"
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={() => setIsPlansModalOpen((value) => !value)}
              aria-expanded={isPlansModalOpen}
              className="flex-1 rounded-xl border border-emerald-500/50 bg-emerald-500/15 px-4 py-3 text-sm font-extrabold text-emerald-200 hover:bg-emerald-500/25"
            >
              💳 {isPlansModalOpen ? 'Ocultar planos' : 'Ver planos'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 rounded-xl border border-[#2b3b59] bg-[#17233d] px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-[#1f2f50]"
            >
              Sair da conta
            </button>
          </div>
          {isPlansModalOpen && (
            <section aria-label="Planos disponíveis" className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              <article className="rounded-xl border border-[#2b3b59] bg-[#0b1120] p-4">
                <h2 className="text-sm font-bold text-white">Essencial</h2>
                <p className="mt-2 text-xl font-extrabold text-white">R$ 19,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
              </article>
              <article className="rounded-xl border border-sky-500/60 bg-[#0b1120] p-4">
                <h2 className="text-sm font-bold text-white">Intermediário</h2>
                <p className="mt-2 text-xl font-extrabold text-white">R$ 29,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
              </article>
              <article className="rounded-xl border border-amber-500/60 bg-[#0b1120] p-4">
                <h2 className="text-sm font-bold text-white">PRO</h2>
                <p className="mt-2 text-xl font-extrabold text-white">R$ 39,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
              </article>
            </section>
          )}
          <p className="text-[11px] text-slate-500">
            Seus lançamentos não foram apagados. A contratação continua bloqueada até a sessão e o status da conta serem validados pelo servidor.
          </p>
          </div>
        </div>
      </div>
    );
  }

  /* v8 ignore start */
  if (isTrialExpiredDay31 && activeNav !== 'perfil' && !isAuthorizedAdministrativeNav) {
    return (
      <div
        data-testid="trial-expired-paywall"
        className="min-h-screen bg-[#0a0f1d] text-slate-100"
      >
        <header className="border-b border-[#1e2d4a] bg-[#0b101b] px-4 py-4 no-print">
          <div className="mx-auto max-w-[1360px] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-sm font-extrabold text-white">Copiloto Financeiro</strong>
              <span className="text-[11px] text-rose-200">Módulos visíveis · acesso condicionado à assinatura</span>
            </div>
            {renderAppNavigation()}
            <div aria-label="Ações complementares" className="flex flex-wrap items-center gap-2 border-t border-[#1e2d4a] pt-3">
              <button type="button" disabled title="Assinatura expirada. Regularize para criar lançamentos." className="inline-flex items-center gap-1.5 rounded-lg bg-slate-700 px-3 py-2 text-xs font-bold text-slate-300 opacity-70">
                <Plus className="h-3.5 w-3.5" /> Novo Lançamento 🔒
              </button>
              <button type="button" onClick={() => setIsPlansModalOpen(true)} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
                Planos e Contratação
              </button>
              <button type="button" onClick={() => setIsGrowthHubOpen(true)} className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200">
                Demonstração
              </button>
              <a href="https://wa.me/?text=Ol%C3%A1!%20Conhe%C3%A7a%20o%20Copiloto%20Financeiro%3A%20https%3A%2F%2Fcopilotofinanc.app.br" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-200">
                WhatsApp
              </a>
              <button type="button" onClick={toggleSupportModal} className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-200">
                Suporte
              </button>
              <button type="button" onClick={handleLogout} className="ml-auto rounded-lg border border-[#2b3b59] px-3 py-2 text-xs font-semibold text-slate-300">
                Sair
              </button>
            </div>
          </div>
        </header>
        <main className="flex justify-center px-4 py-8 sm:py-10">
        <div className="w-full max-w-4xl bg-[#111a2e] border border-[#1e2d4a] rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="flex flex-col items-center text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
              <Crown className="w-7 h-7" />
            </div>
            <span className="px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-bold uppercase tracking-wider">
              31º Dia Iniciado · Período Gratuito de 30 Dias Encerrado
            </span>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              Escolha seu Plano para Continuar Usando o Copiloto Financeiro
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
              Seus 30 dias gratuitos terminaram. Todos os lançamentos da conta{' '}
              <strong className="text-white">{userEmail}</strong> estão salvos.
              Escolha um dos 3 planos abaixo para liberar seu acesso após a confirmação do pagamento:
            </p>
            <button
              type="button"
              onClick={() => setActiveNav('perfil')}
              className="rounded-xl border border-sky-500/50 bg-sky-500/10 px-4 py-3 text-sm font-bold text-sky-100 hover:bg-sky-500/20"
            >
              Acessar cobrança, regularização e exportar meus dados
            </button>
            <p
              role="status"
              data-testid="expired-features-notice"
              className="max-w-2xl rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs leading-relaxed text-rose-100"
            >
              Até a confirmação de um plano pago, ficam pausadas a Central do Contador, a P.E.R., o Painel,
              a Calculadora, o Fechamento Diário, as importações, conciliações e os relatórios.
              Seus dados permanecem salvos e vinculados à sua conta.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* PLANO 1: ESSENCIAL / BÁSICO - R$ 19,90 */}
            <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  1. Essencial / Básico
                </span>
                <div className="text-2xl font-extrabold text-white">
                  R$ 19,90<span className="text-xs font-normal text-slate-400">/mês</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Ideal para controle manual rápido do caixa diário.
                </p>
                <ul className="text-xs text-slate-300 space-y-1.5 pt-2">
                  <li>✓ Lançamentos Manuais (Digitados)</li>
                  <li>✓ Painel Vendas, A Receber e A Pagar</li>
                  <li>✓ Relatórios Diário e Semanal</li>
                  <li>✓ Fechamento Diário de Caixa</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPaidPlan('Essencial Básico (R$ 19,90/mês)')}
                className="w-full py-3 rounded-xl bg-[#1a2744] hover:bg-[#24355c] border border-[#2e4372] text-white font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Escolher Essencial (R$ 19,90)
              </button>
            </div>

            {/* PLANO 2: COPILOTO / INTERMEDIÁRIO - R$ 29,90 */}
            <div className="bg-[#0b1120] border-2 border-sky-500/60 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-400">
                    2. Copiloto / Intermediário
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-bold">
                    VOZ + CALCULADORA
                  </span>
                </div>
                <div className="text-2xl font-extrabold text-white">
                  R$ 29,90<span className="text-xs font-normal text-slate-400">/mês</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Para quem quer lançar falando e simular taxas de maquininha.
                </p>
                <ul className="text-xs text-slate-300 space-y-1.5 pt-2">
                  <li>✓ Tudo do Plano Essencial incluso</li>
                  <li>✓ 🎙️ Lançamento por Comando de Voz nos 3 campos</li>
                  <li>✓ 🧮 Calculadora de Taxas com Comando de Voz</li>
                  <li>✓ 📊 Relatório Mensal Completo (Bruto x Líquido)</li>
                  <li>✓ 🔊 Assistente Copiloto de Voz em Tempo Real</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPaidPlan('Copiloto Intermediário (R$ 29,90/mês)')}
                className="w-full py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Escolher Intermediário (R$ 29,90)
              </button>
            </div>

            {/* PLANO 3: COPILOTO PRO - R$ 39,90 */}
            <div className="bg-[#0b1120] border-2 border-amber-500/70 rounded-2xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-amber-400">
                    3. Copiloto PRO
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                    100% LIBERADO
                  </span>
                </div>
                <div className="text-2xl font-extrabold text-white">
                  R$ 39,90<span className="text-xs font-normal text-slate-400">/mês</span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Organização financeira, acompanhamento P.E.R. e exportação CSV.
                </p>
                <ul className="text-xs text-slate-300 space-y-1.5 pt-2">
                  <li>✓ Tudo do Plano Intermediário incluso</li>
                  <li>✓ 🛡️ Central do Contador (exportação CSV para revisão)</li>
                  <li>✓ Auditoria de taxa contratada versus efetiva por CSV</li>
                  <li>✓ Acompanhamento de resultados comprovados no P.E.R.</li>
                </ul>
              </div>
              <button
                type="button"
                onClick={() => handleSelectPaidPlan('Copiloto PRO (R$ 39,90/mês)')}
                className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm transition-colors cursor-pointer"
              >
                Escolher Copiloto PRO (R$ 39,90)
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-[#1e2d4a] text-xs text-slate-400">
            <span>Conta conectada: {userEmail}</span>
            <button
              type="button"
              onClick={handleLogout}
              className="text-rose-300 hover:text-rose-200 font-semibold cursor-pointer"
            >
              Sair da Conta
            </button>
          </div>
        </div>
        </main>
        {checkoutPlan && (
          <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 text-sm text-slate-300">Preparando checkout seguro…</div>}>
            <BillingCheckoutModal
              planKey={checkoutPlan}
              legalSupplierProfile={legalSupplierProfile}
              onClose={() => setCheckoutPlan(null)}
              onCompleted={() => setBillingRefreshCounter((value) => value + 1)}
            />
          </React.Suspense>
        )}
      </div>
    );
  }


  /* v8 ignore stop */

  // Render the plans as a separate page. The dashboard is not mounted underneath it.
  if (isPlansModalOpen) {
    return (
      <>
          <div className="flex h-[100dvh] min-h-[100dvh] w-full flex-col overflow-hidden bg-[#0a0f1d]">
            <section
              role="main"
              aria-labelledby="plans-selection-title"
              data-testid="plans-fullscreen-page"
              className="relative flex h-full w-full flex-col overflow-hidden bg-[#0a0f1d]"
            >
              <header className="relative z-20 w-full shrink-0 border-b border-[#263653] bg-[#111a2e] px-5 py-5 pr-16 sm:px-8 sm:py-6 sm:pr-20">
                <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">{billingAccessStatus === 'active' ? 'Assinatura ativa nesta conta' : billingAccessStatus === 'trial' ? 'Período gratuito de 30 dias' : 'Planos e contratação'}</p>
                <h2 id="plans-selection-title" className="mt-1 text-xl sm:text-2xl font-extrabold text-white">Escolha seu plano</h2>
                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  {billingAccessStatus === 'active'
                    ? 'Seu plano ' + (subscriptionDetails?.planName || activePlan || 'contratado') + ' está ativo.' + (['received', 'confirmed'].includes((subscriptionDetails?.payment?.gatewayStatus || subscriptionDetails?.payment?.status || '').toLowerCase()) ? ' O pagamento consta como confirmado.' : '') + (subscriptionDetails?.currentPeriodEnd ? ' A validade do período pago vai até ' + new Date(subscriptionDetails.currentPeriodEnd).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) + '.' : '')
                    : billingAccessStatus === 'trial'
                      ? 'Seu período gratuito está ativo. A primeira cobrança está prevista para depois desse prazo, se houver contratação.'
                      : 'Consulte os preços e recursos. A contratação permanece bloqueada enquanto o status da conta não puder ser validado.'}
                </p>
                <button
                  type="button"
                  onClick={() => setIsPlansModalOpen(false)}
                  aria-label="Fechar planos"
                  className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-lg border border-[#2b3b59] text-xl leading-none text-slate-300 hover:bg-[#1f2f50] focus:outline-none focus:ring-2 focus:ring-emerald-400 sm:right-5 sm:top-5"
                >
                  ×
                </button>
              </header>

              <div className="min-h-0 w-full flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-8 sm:py-6">
                <div className="mx-auto w-full max-w-5xl">
                <section aria-label="Situação atual da assinatura" className="mb-5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4">
                <h3 className="text-sm font-extrabold text-emerald-200">Sua conta agora</h3>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg border border-[#2b3b59] bg-[#0b1120] p-3">
                    <p className="text-[11px] text-slate-400">Status do acesso</p>
                    <p className="mt-1 text-sm font-bold text-white">{billingAccessStatus === 'trial' ? 'Período gratuito ativo' : billingAccessStatus === 'active' ? 'Plano ativo' : billingAccessStatus === 'expired' ? 'Período encerrado' : billingAccessStatus === 'past_due' ? 'Pagamento em atraso' : billingAccessStatus === 'suspended' ? 'Acesso suspenso' : billingAccessStatus === 'unavailable' ? 'Validação indisponível' : 'Consultando status'}</p>
                  </div>
                  <div className="rounded-lg border border-[#2b3b59] bg-[#0b1120] p-3">
                    <p className="text-[11px] text-slate-400">Plano vinculado</p>
                    <p className="mt-1 text-sm font-bold text-white">{subscriptionDetails?.planName || activePlan || 'Nenhum plano contratado'}</p>
                    {subscriptionDetails?.status === 'pending' && <p className="mt-1 text-[11px] text-amber-300">Contratação criada · aguardando pagamento</p>}
                  </div>
                  <div className="rounded-lg border border-[#2b3b59] bg-[#0b1120] p-3">
                    <p className="text-[11px] text-slate-400">Período gratuito original</p>
                    <p className="mt-1 text-sm font-bold text-white">{remainingTrialDays > 0 ? 'Dia ' + Math.min(TRIAL_LIMIT_DAYS, currentDayOfUsage) + '/' + TRIAL_LIMIT_DAYS + ' · Restam ' + remainingTrialDays + ' dias' : 'Encerrado'}</p>
                    <p className="mt-1 text-[11px] text-slate-400">De {new Date(trialStartMs).toLocaleDateString('pt-BR')} até {new Date(trialStartMs + TRIAL_LIMIT_DAYS * 86400000).toLocaleDateString('pt-BR')}</p>
                  </div>
                </div>
                <p className="mt-3 text-[11px] leading-relaxed text-slate-300">Estas informações vêm da validação da sua conta e permanecem visíveis nesta tela, sem iniciar contratação ou cobrança.</p>
              </section>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <article className="flex flex-col justify-between gap-4 rounded-xl border border-[#2b3b59] bg-[#0b1120] p-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-300">Essencial / Básico</p>
                    <p className="mt-2 text-2xl font-extrabold text-white">R$ 19,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
                    <p className="mt-2 text-xs text-slate-400">Controle manual rápido do caixa.</p>
                    <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                      <li>✓ Lançamentos manuais</li>
                      <li>✓ Vendas, A Receber e A Pagar</li>
                      <li>✓ Relatórios diário e semanal</li>
                      <li>✓ Fechamento diário</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={billingAccessStatus !== 'trial'}
                    onClick={() => {
                      setIsPlansModalOpen(false);
                      handleSelectPaidPlan('Essencial Básico (R$ 19,90/mês)');
                    }}
                    className="w-full rounded-lg bg-[#24355c] px-3 py-3 text-sm font-extrabold text-white hover:bg-[#304675] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {billingAccessStatus === 'trial' ? 'Contratar Essencial' : billingAccessStatus === 'active' ? 'Assinatura já ativa' : 'Contratação bloqueada'}
                  </button>
                </article>

                <article className="flex flex-col justify-between gap-4 rounded-xl border-2 border-sky-500/70 bg-[#0b1120] p-4">
                  <div>
                    <p className="text-xs font-extrabold uppercase tracking-wider text-sky-300">Copiloto Intermediário</p>
                    <p className="mt-2 text-2xl font-extrabold text-white">R$ 29,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
                    <p className="mt-2 text-xs text-slate-400">Para lançar por voz e calcular taxas.</p>
                    <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                      <li>✓ Tudo do Essencial</li>
                      <li>✓ Comandos de voz nos três campos</li>
                      <li>✓ Calculadora de taxas</li>
                      <li>✓ Relatório mensal completo</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={billingAccessStatus !== 'trial'}
                    onClick={() => {
                      setIsPlansModalOpen(false);
                      handleSelectPaidPlan('Copiloto Intermediário (R$ 29,90/mês)');
                    }}
                    className="w-full rounded-lg bg-sky-500 px-3 py-3 text-sm font-extrabold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {billingAccessStatus === 'trial' ? 'Contratar Intermediário' : billingAccessStatus === 'active' ? 'Assinatura já ativa' : 'Contratação bloqueada'}
                  </button>
                </article>

                <article className="flex flex-col justify-between gap-4 rounded-xl border border-amber-500/60 bg-[#0b1120] p-4">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-300">Copiloto PRO</p>
                    <p className="mt-2 text-2xl font-extrabold text-white">R$ 39,90<span className="text-xs font-normal text-slate-400">/mês</span></p>
                    <p className="mt-2 text-xs text-slate-400">Gestão completa para o negócio.</p>
                    <ul className="mt-3 space-y-1.5 text-xs text-slate-300">
                      <li>✓ Tudo do Intermediário</li>
                      <li>✓ Central do Contador</li>
                      <li>✓ Auditoria de taxa contratada versus efetiva por CSV</li>
                      <li>✓ Lembretes preparados para envio manual</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    disabled={billingAccessStatus !== 'trial'}
                    onClick={() => {
                      setIsPlansModalOpen(false);
                      handleSelectPaidPlan('Copiloto PRO (R$ 39,90/mês)');
                    }}
                    className="w-full rounded-lg bg-amber-500 px-3 py-3 text-sm font-extrabold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {billingAccessStatus === 'trial' ? 'Contratar PRO' : billingAccessStatus === 'active' ? 'Assinatura já ativa' : 'Contratação bloqueada'}
                  </button>
                </article>
                </div>
                </div>
              </div>
            </section>
          </div>
        {checkoutPlan && (
          <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 text-sm text-slate-300">Preparando checkout seguro…</div>}>
            <BillingCheckoutModal
              planKey={checkoutPlan}
              legalSupplierProfile={legalSupplierProfile}
              onClose={() => setCheckoutPlan(null)}
              onCompleted={() => setBillingRefreshCounter((value) => value + 1)}
            />
          </React.Suspense>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#0a0f1d] text-slate-100">
      {/* Sleek integrated executive top bar */}
      <div className="premium-utility-bar bg-[#0b101b] border-b border-[#162030] px-4 py-2.5 no-print">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-bold tracking-wide text-[#dfb776] uppercase shadow-sm">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span role="img" aria-label="Fogo">
                🔥
              </span>
              <span>VISÃO EXECUTIVA DO CAIXA</span>
            </div>
            <span className="text-[11px] text-slate-500 hidden md:inline">
              Organização · Recuperação · Decisão
            </span>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* v8 ignore start */}
            <div
              data-testid="billing-summary"
              aria-label="Resumo do plano, assinatura, cobrança e período gratuito original"
              className="flex max-w-full flex-wrap items-center gap-1.5"
            >
              <span
                data-testid="billing-active-plan"
                className="inline-flex items-center rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-amber-300 font-semibold"
              >
                {activePlan
                  ? `Plano Ativo: ${activePlan}`
                  : subscriptionDetails?.planName
                    ? `Plano em contratação: ${subscriptionDetails.planName}`
                    : billingAccessStatus === 'loading'
                      ? 'Consultando plano...'
                      : billingAccessStatus === 'trial'
                        ? 'Sem plano pago ativo'
                        : 'Plano não validado'}
              </span>
              <span
                data-testid="billing-subscription-status"
                className="inline-flex items-center rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-sky-200 font-semibold"
              >
                Assinatura: {subscriptionStatusLabel}
              </span>
              {subscriptionDetails && (
                <span
                  data-testid="billing-payment-status"
                  className="inline-flex items-center rounded-lg border border-slate-500/30 bg-slate-500/10 px-2.5 py-1 text-slate-200 font-semibold"
                >
                  Cobrança: {subscriptionDetails.payment ? paymentStatusLabel : 'sem cobrança vinculada'}
                  {paymentDueDate ? ` · vence ${paymentDueDate}` : ''}
                </span>
              )}
              <span
                data-testid="billing-original-trial"
                className="inline-flex items-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-200 font-semibold"
              >
                {originalTrialSummary}
              </span>
            </div>
            {/* v8 ignore stop */}
            <span className="text-slate-400 truncate hidden sm:inline">
              Logado como: <strong className="text-slate-200">{userEmail}</strong>
            </span>
            {/* v8 ignore start */}
            <button
              type="button"
              onClick={() => setIsPlansModalOpen(true)}
              aria-haspopup="dialog"
              className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              title="Consultar os três planos e seus preços"
            >
              <span aria-hidden="true">💳</span>
              <span>Planos e contratação</span>
            </button>
            <button
              type="button"
              onClick={() => setIsGrowthHubOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              title="Assistir ao Vídeo de Apresentação e Demonstração (15s)"
            >
              <span role="img" aria-label="Vídeo">🎬</span>
              <span>Apresentação / Demo (15s)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveNav('painel')}
              className="px-3 py-1.5 rounded-lg border border-[#24334a] text-slate-300 font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              title="Abrir o Painel do Copiloto Financeiro"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Painel</span>
            </button>
            {/* v8 ignore stop */}
            <a
              href="https://wa.me/?text=Ol%C3%A1!%20Conhe%C3%A7a%20o%20Copiloto%20Financeiro%20para%20controlar%20Vendas%2C%20Contas%20a%20Receber%2C%20Contas%20a%20Pagar%20e%20Taxas%20de%20Maquininha%20por%20voz%20(Relat%C3%B3rios%20Di%C3%A1rio%2C%20Semanal%20e%20Mensal).%20Acesse%20gr%C3%A1tis%3A%20https%3A%2F%2Fcopilotofinanc.app.br"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              title="Compartilhar o Copiloto Financeiro no WhatsApp"
            >
              <span role="img" aria-label="WhatsApp">📲</span>
              <span>Indicar no WhatsApp</span>
            </a>
            <button
              type="button"
              onClick={toggleSupportModal}
              className="px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
              title="Central de Ajuda Rápida e Suporte Oficial"
            >
              <span role="img" aria-label="Suporte">💬</span>
              <span>Suporte</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-1.5 rounded-lg bg-[#162032] hover:bg-[#1f2c42] border border-[#24334a] text-slate-300 font-semibold transition-colors cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>
      </div>

      <div className="premium-app-layout max-w-[1360px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        {/* TOP HEADER BAR (3-Zone Contract matching Copiloto Financeiro) */}
        <header className="premium-app-header bg-[#111a2e] border border-[#1e2d4a] rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 no-print">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
              <Crown className="w-5 h-5" />
            </div>
            <a
              href="#painel"
              onClick={(e) => {
                e.preventDefault();
                setActiveNav('painel');
              }}
              className="text-base sm:text-lg font-bold tracking-tight text-white whitespace-nowrap"
            >
              Copiloto Financeiro
            </a>
          </div>

          {renderAppNavigation()}

          {/* Zone 3: Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenNewModal('vendas')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Novo Lançamento
            </button>
          </div>
        </header>

        {isAdminAuthorized && activeNav !== 'webhooks' && (
          <section
            aria-label="Acesso rápido às conexões e conciliação Asaas"
            className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border-2 border-amber-400/70 bg-amber-500/10 px-5 py-4 shadow-lg shadow-amber-950/20"
          >
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-amber-200">Conexões e Conciliação Asaas · Homologação</h2>
              <p className="mt-1 text-xs text-slate-300">Acesso direto aos controles de conexão, conciliação de reservas existentes e auditoria somente de leitura.</p>
            </div>
            <button
              type="button"
              data-testid="open-webhooks-reconciliation"
              onClick={() => setActiveNav('webhooks')}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-400 px-5 py-3 text-sm font-extrabold text-slate-950 shadow-md hover:bg-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-200 focus:ring-offset-2 focus:ring-offset-[#111a2e]"
            >
              <Webhook className="h-4 w-4" />
              ABRIR CONEXÕES E CONCILIAÇÃO
            </button>
          </section>
        )}

        {/* Plan & Quick Reset Status Bar */}
        <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl px-5 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block shrink-0" />
            <span className="text-slate-300">
              Plano Atual:{' '}
              <strong className="text-emerald-400">
                Freemium / Essencial (Microfone de Voz e Exclusão "X" em Todos os Campos)
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {records.length > 0 ? (
              <button
                type="button"
                onClick={handleResetAllFinancialRecords}
                disabled={!authUserId || cloudReadyUserId !== authUserId || Boolean(cloudLoadError) || isFinancialRecordsSaving}
                aria-busy={isFinancialRecordsSaving}
                title={!authUserId || cloudReadyUserId !== authUserId ? 'Aguarde a sincronização dos dados antes de zerar.' : 'Zerar os lançamentos financeiros desta conta.'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 hover:text-white bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="w-3.5 h-3.5" />
                {isFinancialRecordsSaving ? 'Salvando...' : 'Zerar Todos os Campos (R$ 0,00)'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLoadFinancialExamples}
                disabled={!authUserId || cloudReadyUserId !== authUserId || Boolean(cloudLoadError) || isFinancialRecordsSaving}
                aria-busy={isFinancialRecordsSaving}
                title={!authUserId || cloudReadyUserId !== authUserId ? 'Aguarde a sincronização dos dados antes de carregar exemplos.' : 'Carregar registros fictícios identificados como demonstração.'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {isFinancialRecordsSaving ? 'Salvando...' : 'Carregar Dados de Exemplo'}
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsDemoVideoModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>🎬</span>
              <span>Assistir Demonstração (15s)</span>
            </button>

            <button
              type="button"
              onClick={scrollToReports}
              className="px-4 py-1.5 text-xs font-bold text-slate-950 bg-amber-500 hover:bg-amber-400 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              Ver Relatórios Completos
            </button>
          </div>
        </div>

        {/* REAL-TIME GEMINI 3.8 LIVE VOICE CONVERSATION BAR */}
        <React.Suspense fallback={<div role="status" className="sr-only">Carregando assistente de voz…</div>}>
<LazyLiveVoiceCopilotWidget
          todayISO={referenceDate}
          onAddRecord={handleAddRecord}
          onClearFieldValue={handleClearFieldValue}
        />
</React.Suspense>

        {/* Toast Notification with Undo ("Desfazer") when user deletes/clears a field */}
        {toastBanner && (
          <div className="bg-emerald-950/90 border border-emerald-500/50 text-emerald-200 px-4 py-3 rounded-xl text-xs flex items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{toastBanner}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {undoBackup && (
                <button
                  type="button"
                  onClick={handleUndoClear}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500 text-slate-950 font-bold rounded-md hover:bg-amber-400 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Desfazer Exclusão
                </button>
              )}
              <button
                type="button"
                title="Fechar aviso"
                onClick={() => setToastBanner(null)}
                className="text-emerald-400 hover:text-white text-xs font-semibold cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* MAIN VIEW: PAINEL */}
        {activeNav === 'painel' && (
          <main className="premium-dashboard space-y-6">
            {canShowAdministrativeReportsEntry && (
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-[#111a2e] px-4 py-3 no-print" aria-label="Acesso administrativo">
              <div>
                <h2 className="text-sm font-extrabold text-white">Administração do Copiloto</h2>
                <p className="mt-1 text-xs text-slate-400">Relatórios financeiros e comerciais da plataforma SaaS.</p>
              </div>
              <button
                type="button"
                data-testid="open-admin-saas-reports"
                onClick={handleOpenAdministrativeReports}
                className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-4 py-2.5 text-xs font-extrabold text-amber-200 hover:bg-amber-500/20"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Relatórios SaaS (Admin)
              </button>
            </section>

            )}
            {cloudReadyUserId === authUserId ? (
              <>
            {records.some((record) => record.isDemo) && (
              <div
                role="status"
                aria-label="Dados de demonstração carregados"
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200"
              >
                <strong>DADOS DE DEMONSTRAÇÃO:</strong> existem lançamentos fictícios neste painel. Eles servem apenas para testar relatórios e não representam vendas, recebimentos ou despesas reais.
              </div>
            )}
            {/* MASTER PERIOD BAR FOR TOP KPI CARDS (DIÁRIO | SEMANAL | MENSAL) */}
            <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4 no-print">
              <div className="flex items-center gap-3">
                <Calendar className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <h1 className="text-sm sm:text-base font-bold text-white">
                    Relatórios Diários, Semanais e Mensais: Vendas · A Receber · A Pagar
                  </h1>
                  <p className="text-xs text-slate-400">
                    Período selecionado:{' '}
                    <strong className="text-amber-400">
                      {PERIOD_LABELS[activePeriod]}
                    </strong>{' '}
                    ({periodRange.label})
                  </p>
                </div>
              </div>

              {/* Segmented Period Selector: Diário | Semanal | Mensal */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center p-1 bg-[#0b1120] border border-[#1e2d4a] rounded-xl">
                  {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map(
                    (period) => {
                      const active = activePeriod === period;
                      return (
                        <button
                          key={period}
                          type="button"
                          onClick={() => setActivePeriod(period)}
                          className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-amber-500 text-slate-950 shadow-sm'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          Relatório {PERIOD_LABELS[period]}
                        </button>
                      );
                    }
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    exportReportToCSV(
                      filterRecordsByPeriod(
                        records,
                        referenceDate,
                        activePeriod,
                        activeField
                      ),
                      activePeriod,
                      activeField,
                      periodRange.label
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-slate-200 bg-[#17233d] hover:bg-[#1f2f52] border border-[#263961] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  Exportar {PERIOD_LABELS[activePeriod]}
                </button>
              </div>
            </div>

            {authUserId && cloudReadyUserId === authUserId && (
              <React.Suspense fallback={<div role="status" className="sr-only">Carregando recuperação de fiado…</div>}>
                <LazyFiadoRecoveryPanel key={authUserId} userId={authUserId} />
              </React.Suspense>
            )}

            {authUserId && cloudReadyUserId === authUserId && (
              <React.Suspense fallback={<div role="status" className="sr-only">Carregando Radar de Recebimentos…</div>}>
                <LazyFinancialRadarPanel key={authUserId + ':radar'} userId={authUserId} />
              </React.Suspense>
            )}

            <React.Suspense fallback={<div role="status" className="sr-only">Carregando P.E.R.…</div>}>
              <LazyPerFinanceRecovery
                key={authUserId ?? 'local'}
                records={records}
                referenceDate={referenceDate}
                userId={authUserId}
                onNavigateToField={(field) => {
                  setActiveField(field);
                  scrollToReports();
                }}
              />
            </React.Suspense>

            {/* RADAR VANGUARDISTA MEI & PME (As Inovações Integradas) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#111a2e] border border-[#1e2d4a] rounded-2xl p-4">
              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-amber-400">🎯 Meta de Sobrevivência do Dia</span>
                  <span className="font-mono-num text-emerald-300 font-bold">{pctMetaDia.toFixed(0)}% atingido</span>
                </div>
                <div className="text-sm font-extrabold text-white font-mono-num">
                  Meta Hoje: {formatBRL(metaSobrevivenciaDia)} <span className="text-xs font-normal text-slate-400">(Vendido: {formatBRL(vendasHojeBruto)})</span>
                </div>
                <div className="w-full h-1.5 bg-[#162238] rounded-full overflow-hidden">
                  <div className="h-full bg-amber-400 rounded-full" style={{ width: `${pctMetaDia}%` }} />
                </div>
              </div>

              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-400">🛡️ Caixa Firma x Bolso do Dono</span>
                  <button
                    type="button"
                    onClick={handleQuickOwnerWithdrawal}
                    className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10px] font-bold cursor-pointer"
                    title="Registrar retirada pessoal de Pró-Labore do dono"
                  >
                    + Retirada Dono
                  </button>
                </div>
                <div className="text-sm font-extrabold text-emerald-300 font-mono-num">
                  Já Retirado: {formatBRL(retiradoPeloDono)} <span className="text-xs font-normal text-slate-400">/ Teto: {formatBRL(proLaboreSeguroPainel)}</span>
                </div>
                <p className="text-[11px] text-slate-300 font-mono-num">
                  {/* v8 ignore next */}
                  {saldoProLaboreRestante >= 0
                    ? `Disponível p/ Pró-Labore: ${formatBRL(saldoProLaboreRestante)}`
                    : `⚠️ Excedeu Teto em ${formatBRL(Math.abs(saldoProLaboreRestante))} (Invadindo Giro!)`}
                </p>
              </div>

              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-sky-400">🌡️ Termômetro Teto MEI (R$ 81 mil)</span>
                  <span className="font-mono-num text-sky-300 font-bold">{pctMeiAnualPainel.toFixed(1)}%</span>
                </div>
                <div className="text-sm font-extrabold text-white font-mono-num">
                  Falta p/ Desenquadrar: <span className="text-amber-300">{formatBRL(faltaParaEstourarMei)}</span>
                </div>
                <div className="w-full h-1.5 bg-[#162238] rounded-full overflow-hidden">
                  <div className="h-full bg-sky-400 rounded-full" style={{ width: `${pctMeiAnualPainel}%` }} />
                </div>
              </div>

              <div className="bg-[#0b1120] border border-[#1e2d4a] rounded-xl p-3.5 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-indigo-400">🌡️ Termômetro Peq. e Média Emp.</span>
                  <span className="font-mono-num text-indigo-300 font-bold">{pctPmeAnualPainel.toFixed(1)}% ME</span>
                </div>
                <div className="text-sm font-extrabold text-white font-mono-num">
                  Falta ME (360k): <span className="text-emerald-300">{formatBRL(faltaParaEstourarPme)}</span>
                </div>
                <div className="w-full h-1.5 bg-[#162238] rounded-full overflow-hidden">
                  <div className="h-full bg-indigo-400 rounded-full" style={{ width: `${pctPmeAnualPainel}%` }} />
                </div>
                <div className="text-[11px] text-slate-400 font-mono-num">
                  Falta Média/EPP (4,8M): {formatBRL(faltaParaEstourarEpp)}
                </div>
              </div>
            </div>

            {/* 4 MAIN KPI CARDS — Each with Microphone (Voz) AND "X" (Apagar/Excluir Valor) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* KPI 1: VENDAS */}
              <div
                data-testid="kpi-card-vendas"
                onClick={() => {
                  setActiveField('vendas');
                  scrollToReports();
                }}
                className={`bg-[#131d33] border rounded-2xl p-5 flex flex-col justify-between transition-colors cursor-pointer ${
                  activeField === 'vendas'
                    ? 'border-amber-500'
                    : 'border-[#1e2d4a] hover:border-amber-500/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-2">
                    <span className="font-medium flex items-center gap-1">
                      <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                      {activePeriod === 'diario'
                        ? 'Vendas Hoje'
                        : activePeriod === 'semanal'
                        ? 'Vendas Semana'
                        : 'Vendas Mês'}
                    </span>
                    <React.Suspense fallback={<div role="status" className="sr-only">Carregando controle de voz…</div>}>
<LazyFieldVoiceAndClearBar
                      userId={authUserId}
                      field="vendas"
                      period={activePeriod}
                      currentValue={vendasSummary.totalGross}
                      todayISO={referenceDate}
                      onAddRecord={handleAddRecord}
                      onClearFieldValue={handleClearFieldValue}
                    />
</React.Suspense>
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold text-white font-mono-num tracking-tight">
                    {formatBRL(vendasSummary.totalGross)}
                  </div>
                  <div className="text-xs text-slate-400 mt-1.5">
                    {connectedMachinesCount > 0
                      ? `${connectedMachinesCount} maquininhas ativas · ${vendasSummary.count} vendas`
                      : 'Nenhuma maquininha conectada'}
                  </div>
                </div>

                {/* Mini Daily / Weekly / Monthly Breakdown inside Vendas Card */}
                <div className="mt-4 pt-3 border-t border-[#1e2d4a] space-y-1.5 text-[11px] font-mono-num">
                  {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map(
                    (p) => (
                      <div
                        key={p}
                        className="flex items-center justify-between text-slate-400"
                      >
                        <span>{PERIOD_LABELS[p]}:</span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={
                              p === activePeriod
                                ? 'text-amber-400 font-bold'
                                : 'text-slate-200 font-semibold'
                            }
                          >
                            {formatBRL(quickAllPeriods.vendas[p])}
                          </span>
                          {quickAllPeriods.vendas[p] > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearFieldValue('vendas', p);
                              }}
                              title={`Apagar Vendas (${PERIOD_LABELS[p]})`}
                              className="text-rose-400 hover:text-white p-0.5 rounded hover:bg-rose-500/20 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* KPI 2: A RECEBER */}
              <div
                data-testid="kpi-card-receber"
                onClick={() => {
                  setActiveField('receber');
                  scrollToReports();
                }}
                className={`bg-[#131d33] border rounded-2xl p-5 flex flex-col justify-between transition-colors cursor-pointer ${
                  activeField === 'receber'
                    ? 'border-emerald-500'
                    : 'border-[#1e2d4a] hover:border-emerald-500/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-2">
                    <span className="font-medium flex items-center gap-1">
                      <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" />
                      A Receber ({PERIOD_LABELS[activePeriod]})
                    </span>
                    <React.Suspense fallback={<div role="status" className="sr-only">Carregando controle de voz…</div>}>
<LazyFieldVoiceAndClearBar
                      userId={authUserId}
                      field="receber"
                      period={activePeriod}
                      currentValue={receberSummary.totalGross}
                      todayISO={referenceDate}
                      onAddRecord={handleAddRecord}
                      onClearFieldValue={handleClearFieldValue}
                    />
</React.Suspense>
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold text-emerald-400 font-mono-num tracking-tight">
                    {formatBRL(receberSummary.totalGross)}
                  </div>
                  <div className="text-xs text-slate-400 mt-1.5">
                    Valores pendentes: {formatBRL(receberSummary.pendingAmount)}
                  </div>
                </div>

                {/* Mini Daily / Weekly / Monthly Breakdown inside A Receber Card */}
                <div className="mt-4 pt-3 border-t border-[#1e2d4a] space-y-1.5 text-[11px] font-mono-num">
                  {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map(
                    (p) => (
                      <div
                        key={p}
                        className="flex items-center justify-between text-slate-400"
                      >
                        <span>{PERIOD_LABELS[p]}:</span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={
                              p === activePeriod
                                ? 'text-emerald-400 font-bold'
                                : 'text-slate-200 font-semibold'
                            }
                          >
                            {formatBRL(quickAllPeriods.receber[p])}
                          </span>
                          {quickAllPeriods.receber[p] > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearFieldValue('receber', p);
                              }}
                              title={`Apagar A Receber (${PERIOD_LABELS[p]})`}
                              className="text-rose-400 hover:text-white p-0.5 rounded hover:bg-rose-500/20 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* KPI 3: A PAGAR */}
              <div
                data-testid="kpi-card-pagar"
                onClick={() => {
                  setActiveField('pagar');
                  scrollToReports();
                }}
                className={`bg-[#131d33] border rounded-2xl p-5 flex flex-col justify-between transition-colors cursor-pointer ${
                  activeField === 'pagar'
                    ? 'border-rose-500'
                    : 'border-[#1e2d4a] hover:border-rose-500/50'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-2">
                    <span className="font-medium flex items-center gap-1">
                      <ArrowDownRight className="w-3.5 h-3.5 text-rose-400" />
                      A Pagar ({PERIOD_LABELS[activePeriod]})
                    </span>
                    <React.Suspense fallback={<div role="status" className="sr-only">Carregando controle de voz…</div>}>
<LazyFieldVoiceAndClearBar
                      userId={authUserId}
                      field="pagar"
                      period={activePeriod}
                      currentValue={pagarSummary.totalGross}
                      todayISO={referenceDate}
                      onAddRecord={handleAddRecord}
                      onClearFieldValue={handleClearFieldValue}
                    />
</React.Suspense>
                  </div>
                  <div className="text-2xl sm:text-3xl font-bold text-rose-400 font-mono-num tracking-tight">
                    {formatBRL(pagarSummary.totalGross)}
                  </div>
                  <div className="text-xs text-slate-400 mt-1.5">
                    Contas em aberto: {formatBRL(pagarSummary.pendingAmount)}
                  </div>
                </div>

                {/* Mini Daily / Weekly / Monthly Breakdown inside A Pagar Card */}
                <div className="mt-4 pt-3 border-t border-[#1e2d4a] space-y-1.5 text-[11px] font-mono-num">
                  {(['diario', 'semanal', 'mensal'] as ReportPeriod[]).map(
                    (p) => (
                      <div
                        key={p}
                        className="flex items-center justify-between text-slate-400"
                      >
                        <span>{PERIOD_LABELS[p]}:</span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={
                              p === activePeriod
                                ? 'text-rose-400 font-bold'
                                : 'text-slate-200 font-semibold'
                            }
                          >
                            {formatBRL(quickAllPeriods.pagar[p])}
                          </span>
                          {quickAllPeriods.pagar[p] > 0 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleClearFieldValue('pagar', p);
                              }}
                              title={`Apagar A Pagar (${PERIOD_LABELS[p]})`}
                              className="text-rose-400 hover:text-white p-0.5 rounded hover:bg-rose-500/20 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  )}
                </div>
              </div>

              {/* KPI 4: SALDO PREVISTO */}
              <div
                data-testid="kpi-card-saldo"
                onClick={() => {
                  setActiveField('todos');
                  scrollToReports();
                }}
                className="bg-[#131d33] border border-[#1e2d4a] hover:border-sky-500/50 rounded-2xl p-5 flex flex-col justify-between transition-colors cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-2">
                    <span className="font-medium flex items-center gap-1">
                      <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                      Saldo Previsto
                    </span>
                      <React.Suspense fallback={<div role="status" className="sr-only">Carregando controle de voz…</div>}>
<LazyFieldVoiceAndClearBar
                      userId={authUserId}
                        field="vendas"
                        period={activePeriod}
                        currentValue={
                          vendasSummary.totalGross +
                          receberSummary.totalGross +
                          pagarSummary.totalGross
                        }
                        todayISO={referenceDate}
                        onAddRecord={handleAddRecord}
                        onClearFieldValue={(_, p) =>
                          handleClearFieldValue('todos', p)
                        }
                      />
</React.Suspense>
                  </div>
                  <div
                    className={`text-2xl sm:text-3xl font-bold font-mono-num tracking-tight ${
                      saldoPrevisto >= 0 ? 'text-sky-400' : 'text-rose-400'
                    }`}
                  >
                    {formatBRL(saldoPrevisto)}
                  </div>
                  <div className="text-xs text-slate-400 mt-1.5">
                    Balanço geral ({PERIOD_LABELS[activePeriod]})
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-[#1e2d4a] space-y-1.5 text-[11px] font-mono-num">
                  <div className="flex justify-between text-slate-400">
                    <span>Vendas Líquidas:</span>
                    <span className="text-slate-200 font-semibold">
                      {formatBRL(vendasSummary.totalNet)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Taxas Maquininha:</span>
                    <span className="text-rose-400 font-semibold">
                      - {formatBRL(vendasSummary.totalFees)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Status Caixa:</span>
                    <span className="text-sky-400 font-semibold">
                      {saldoPrevisto >= 0 ? 'Superávit' : 'Atenção'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* GREEN CARD MACHINES BANNER */}
            <div className="bg-[#092922] border border-emerald-500/30 rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  Configure as taxas cadastradas para simulações; a auditoria real usa o contrato e o CSV exportado pela adquirente.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMachinesModalOpen(true)}
                className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg transition-colors whitespace-nowrap cursor-pointer self-start sm:self-auto"
              >
                Configurar Taxas da Maquininha
              </button>
            </div>

            {/* DIRECT FIELD PANELS WITH MICROPHONE & "X" CLEAR BUTTONS */}
            <React.Suspense fallback={<div role="status" className="sr-only">Carregando painel financeiro…</div>}>
<LazyFieldCardsGrid
              records={records}
              referenceDate={referenceDate}
              todayISO={todayISO}
              onAddRecord={handleAddRecord}
              onToggleStatus={handleToggleStatus}
              onDeleteRecord={handleDeleteRecord}
              onClearFieldValue={handleClearFieldValue}
              onFocusReport={handleFocusReport}
              onOpenNewModal={handleOpenNewModal}
            />
</React.Suspense>

            {/* COMPLETE INTERACTIVE DAILY, WEEKLY, MONTHLY REPORTS SECTION */}
            <React.Suspense fallback={<div role="status" className="sr-only">Carregando relatórios financeiros…</div>}>
<LazyReportsSection
              userId={authUserId}
              records={records}
              referenceDate={referenceDate}
              onChangeReferenceDate={setReferenceDate}
              todayISO={todayISO}
              activePeriod={activePeriod}
              onChangePeriod={setActivePeriod}
              activeField={activeField}
              onChangeField={setActiveField}
              onAddRecord={handleAddRecord}
              onToggleStatus={handleToggleStatus}
              onDeleteRecord={handleDeleteRecord}
              onClearFieldValue={handleClearFieldValue}
              onOpenNewModal={handleOpenNewModal}
              subscription={subscriptionDetails}
              subscriptionStatus={billingAccessStatus}
              subscriptionError={billingValidationError}
              accountEmail={userEmail}
              onRefreshSubscription={() => setBillingRefreshCounter((value) => value + 1)}
            />
</React.Suspense>
              </>
            ) : (
              <section
                role={cloudLoadError ? "alert" : "status"}
                aria-live="polite"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100"
              >
                {cloudLoadError ? (
                  <>
                    <p className="font-semibold">Não foi possível carregar os dados financeiros desta conta.</p>
                    <p className="mt-1 text-xs text-amber-200/90">{cloudLoadError}</p>
                  </>
                ) : (
                  <p>Sincronizando os dados financeiros desta conta. A Central Administrativa permanece disponível neste Painel.</p>
                )}
                <button
                  type="button"
                  onClick={() => setCloudRefreshCounter((value) => value + 1)}
                  className="mt-3 rounded-lg border border-amber-500/40 px-3 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/10"
                >
                  Tentar sincronizar novamente
                </button>
              </section>
            )}
          </main>
        )}

        {activeNav === 'per' && (
          <main data-testid="per-workspace" className="premium-per-workspace space-y-5">
            <section className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-[#12243a] to-[#101a2d] p-5 sm:p-6 space-y-4">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-emerald-300">Central de execução · Copiloto Financeiro</p>
                <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight text-white">Monitorar → Recuperar → Agir Agora</h1>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">Comece pelo que afeta o caixa. Veja os valores e suas evidências, escolha a próxima providência e registre o resultado. Sinais não são tratados como perdas comprovadas; recuperação só é contabilizada quando confirmada.</p>
              </div>
              <nav aria-label="Etapas do P.E.R." className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <a href="#per-monitorar" className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-3 transition-colors hover:bg-sky-500/20"><span className="block text-[11px] font-extrabold uppercase tracking-wide text-sky-200">01 · Monitorar</span><span className="mt-1 block text-xs text-slate-300">Conferir caixa, recebíveis, despesas e os sete ralos.</span></a>
                <a href="#per-recuperar" className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 transition-colors hover:bg-amber-500/20"><span className="block text-[11px] font-extrabold uppercase tracking-wide text-amber-200">02 · Recuperar</span><span className="mt-1 block text-xs text-slate-300">Atacar pendências, fiado e diferenças contratuais.</span></a>
                <a href="#per-agir" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 transition-colors hover:bg-emerald-500/20"><span className="block text-[11px] font-extrabold uppercase tracking-wide text-emerald-200">03 · Agir Agora</span><span className="mt-1 block text-xs text-slate-300">Definir responsável, prazo, próximo passo e resultado.</span></a>
              </nav>
            </section>
            <React.Suspense fallback={<div role="status" className="rounded-xl border border-[#263653] p-4 text-xs text-slate-400">Carregando demonstração integrada…</div>}>
              <LazyPerExperienceDemo />
            </React.Suspense>
            {!isFinancialCloudReady ? (
              <section role={cloudLoadError ? 'alert' : 'status'} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                <p className="font-bold">Os dados desta conta ainda não estão prontos para o P.E.R.</p>
                <p className="mt-1 text-xs text-slate-300">{cloudLoadError || 'Aguarde a sincronização segura antes de consultar ou alterar informações financeiras.'}</p>
                <button type="button" onClick={() => setCloudRefreshCounter((value) => value + 1)} className="mt-3 rounded-lg border border-amber-300/40 px-3 py-2 text-xs font-bold hover:bg-amber-500/10">Tentar sincronizar novamente</button>
              </section>
            ) : (
              <>
                <section id="per-resumo" className="scroll-mt-4">
                  <React.Suspense fallback={<div role="status" className="rounded-xl border border-[#263653] p-4 text-xs text-slate-400">Carregando resumo P.E.R.…</div>}>
                    <LazyPerFinanceRecovery key={authUserId ?? 'local'} records={records} referenceDate={referenceDate} userId={authUserId} onNavigateToField={(field) => { setActiveNav('painel'); setActiveField(field); scrollToReports(); }} />
                  </React.Suspense>
                </section>
                <section id="per-monitorar" className="scroll-mt-4 space-y-3">
                  <header className="rounded-xl border border-sky-500/20 bg-[#111a2e] p-4"><h2 className="text-base font-extrabold text-sky-200">Monitorar · enxergar antes de perder</h2><p className="mt-1 text-xs text-slate-400">Previsto, recebido e pago; importações para revisão; taxas e sinais que merecem conferência.</p></header>
                  <React.Suspense fallback={<div role="status" className="rounded-xl border border-[#263653] p-4 text-xs text-slate-400">Carregando Radar Financeiro…</div>}><LazyFinancialRadarPanel key={authUserId + ':per-radar'} userId={authUserId} /></React.Suspense>
                </section>
                <section id="per-recuperar" className="scroll-mt-4 space-y-3">
                  <header className="rounded-xl border border-amber-500/20 bg-[#111a2e] p-4 space-y-3"><div><h2 className="text-base font-extrabold text-amber-200">Recuperar · transformar pendências em recebimento</h2><p className="mt-1 text-xs text-slate-400">Acompanhe o que está em aberto, cobre com clareza e compare cada desconto de cartão com a condição vigente no contrato.</p></div><nav aria-label="Ferramentas de recuperação" className="flex flex-wrap gap-2 text-xs"><a href="#per-receivables" className="rounded-lg border border-[#344663] px-3 py-2 font-bold text-slate-200 hover:bg-[#17233d]">Recebíveis</a><a href="#per-card-fee-audit" className="rounded-lg border border-[#344663] px-3 py-2 font-bold text-slate-200 hover:bg-[#17233d]">Taxas da maquininha</a><a href="#per-fiado" className="rounded-lg border border-[#344663] px-3 py-2 font-bold text-slate-200 hover:bg-[#17233d]">Fiado e limites</a></nav></header>
                  <div id="per-fiado" className="scroll-mt-4"><React.Suspense fallback={<div role="status" className="rounded-xl border border-[#263653] p-4 text-xs text-slate-400">Carregando controle de fiado…</div>}><LazyFiadoRecoveryPanel key={authUserId + ':per-fiado'} userId={authUserId} /></React.Suspense></div>
                </section>
                <section id="per-agir" className="scroll-mt-4 rounded-xl border border-emerald-500/25 bg-[#101a2d] p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-emerald-300">03 · Agir Agora</p><h2 className="mt-1 text-lg font-extrabold text-white">Toda pendência precisa de um próximo passo</h2><p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-400">Abra a Central de Ações para definir prazo, responsável indicado, acompanhamento e resultado com evidência. O sistema não inventa acesso para terceiros nem contabiliza recuperação sem comprovação.</p></div><a href="#per-central-acoes" className="inline-flex items-center justify-center rounded-xl bg-emerald-500 px-4 py-3 text-xs font-extrabold text-slate-950 transition-colors hover:bg-emerald-400">Abrir Central de Ações P.E.R.</a></div>
                </section>
              </>
            )}
          </main>
        )}

        {activeNav === 'fiado' && (
          <main data-testid="fiado-workspace" className="space-y-5">
            <section className="rounded-2xl border border-emerald-500/25 bg-[#111a2e] p-5 sm:p-6">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">Controle de recebíveis</p>
              <h1 className="mt-1 text-xl font-extrabold text-white">Fiado</h1>
              <p className="mt-1 text-sm text-slate-300">
                Clientes, limites, valores em aberto e recebimentos parciais. O controle também permanece integrado ao P.E.R.
              </p>
            </section>
            {isFinancialCloudReady ? (
              <React.Suspense fallback={<div role="status" className="rounded-xl border border-[#263653] p-4 text-xs text-slate-400">Carregando controle de fiado…</div>}>
                <LazyFiadoRecoveryPanel key={authUserId ?? 'fiado'} userId={authUserId} />
              </React.Suspense>
            ) : (
              <section role={cloudLoadError ? 'alert' : 'status'} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                <p>{cloudLoadError || 'O controle de fiado aguarda a sincronização segura dos dados desta conta.'}</p>
                <button type="button" onClick={() => setCloudRefreshCounter((value) => value + 1)} className="mt-3 rounded-lg border border-amber-300/40 px-3 py-2 text-xs font-bold hover:bg-amber-500/10">
                  Tentar sincronizar novamente
                </button>
              </section>
            )}
          </main>
        )}

        {/* SECONDARY NAV VIEWS */}
        {activeNav === 'calculadora' && (
          isFinancialCloudReady ? (
            <React.Suspense fallback={<div role="status" className="sr-only">Carregando calculadora de taxas…</div>}>
              <LazyFeeCalculatorView machines={machines} />
            </React.Suspense>
          ) : (
            <section role={cloudLoadError ? 'alert' : 'status'} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              As configurações desta conta ainda não foram sincronizadas. A calculadora permanece bloqueada para evitar exibir dados de outra sessão.
              <button type="button" onClick={() => setCloudRefreshCounter((value) => value + 1)} className="ml-2 underline font-bold">Tentar sincronizar</button>
            </section>
          )
        )}

        {activeNav === 'fechamento' && (
          isFinancialCloudReady ? (
            <React.Suspense fallback={<div role="status" className="sr-only">Carregando fechamento diário…</div>}>
              <LazyDailyClosingView records={records} referenceDate={referenceDate} />
            </React.Suspense>
          ) : (
            <section role={cloudLoadError ? 'alert' : 'status'} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              O fechamento diário aguarda a sincronização dos lançamentos desta conta.
              <button type="button" onClick={() => setCloudRefreshCounter((value) => value + 1)} className="ml-2 underline font-bold">Tentar sincronizar</button>
            </section>
          )
        )}

        {activeNav === 'contador' && (
          isFinancialCloudReady ? (
            <React.Suspense fallback={<div role="status" className="sr-only">Carregando central do contador…</div>}>
              <LazyAccountantHubView records={records} referenceDate={referenceDate} />
            </React.Suspense>
          ) : (
            <section role={cloudLoadError ? 'alert' : 'status'} className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
              A Central do Contador aguarda a sincronização dos lançamentos desta conta.
              <button type="button" onClick={() => setCloudRefreshCounter((value) => value + 1)} className="ml-2 underline font-bold">Tentar sincronizar</button>
            </section>
          )
        )}

        {activeNav === 'relatorios-saas' && isAdminOwner && (
          <React.Suspense fallback={<div role="status" className="p-4 text-xs text-slate-400">Carregando relatórios administrativos…</div>}>
          <AdministrativeReportsCenter
            todayISO={todayISO}
            financeReports={!hasCustomerFinancialEntitlement ? (
              <div
                role="status"
                data-testid="admin-finance-reports-locked"
                className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100"
              >
                <strong className="block">Relatórios financeiros bloqueados</strong>
                <span>
                  A administração SaaS continua disponível, mas os relatórios financeiros da conta exigem período gratuito válido ou assinatura ativa confirmada pelo servidor. O papel administrativo não substitui esse direito de acesso.
                </span>
              </div>
            ) : cloudReadyUserId === authUserId ? (
              <React.Suspense fallback={<div role="status" className="sr-only">Carregando relatórios financeiros…</div>}>
<LazyReportsSection
              userId={authUserId}
                records={records}
                referenceDate={referenceDate}
                onChangeReferenceDate={setReferenceDate}
                todayISO={todayISO}
                activePeriod={activePeriod}
                onChangePeriod={setActivePeriod}
                activeField={activeField}
                onChangeField={setActiveField}
                onAddRecord={handleAddRecord}
                onToggleStatus={handleToggleStatus}
                onDeleteRecord={handleDeleteRecord}
                onClearFieldValue={handleClearFieldValue}
                onOpenNewModal={handleOpenNewModal}
                subscription={subscriptionDetails}
                subscriptionStatus={billingAccessStatus}
                subscriptionError={billingValidationError}
                accountEmail={userEmail}
                onRefreshSubscription={() => setBillingRefreshCounter((value) => value + 1)}
              />
</React.Suspense>
            ) : (
              <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-100">
                Os relatórios financeiros aguardam a sincronização segura dos lançamentos desta conta. A área comercial SaaS continua disponível.
                <button
                  type="button"
                  onClick={() => setCloudRefreshCounter((value) => value + 1)}
                  className="ml-2 underline font-bold"
                >
                  Tentar sincronizar novamente
                </button>
              </div>
            )}
          />
          </React.Suspense>
        )}

        {/* v8 ignore start */}
        {activeNav === 'escala' && isAdminOwner && (
          <React.Suspense fallback={<div role="status" className="p-4 text-xs text-slate-400">Carregando escala e uso…</div>}>
          <ScaleAnalyticsCommandCenter
            todayISO={todayISO}
            currentUserEmail={userEmail}
            currentActivePlan={activePlan}
            currentDayOfUsage={currentDayOfUsage}
            currentRecordsCount={records.length}
            onNotify={showNotification}
          />
          </React.Suspense>
        )}
        {/* v8 ignore stop */}

        {activeNav === 'webhooks' && authUserId && isAdminAuthorized && (
          <div className="space-y-4">
            <section className="rounded-xl border border-amber-500/30 bg-[#111a2e] px-4 py-3">
              <h2 className="text-sm font-extrabold text-white">Conexões e Conciliação Asaas · Homologação</h2>
              <p className="mt-1 text-xs text-slate-400">
                Teste de conexão, auditoria de leitura e conciliação de reservas existentes.
                Nenhuma cobrança ou assinatura será criada por esta tela.
              </p>
              {!isAdminOwner && (
                <p role="status" className="mt-2 text-xs text-amber-200">
                  Seu perfil tem acesso administrativo de equipe. Operações exclusivas do owner permanecem bloqueadas.
                </p>
              )}
            </section>
            <React.Suspense fallback={<div role="status" className="p-4 text-xs text-slate-400">Carregando conexões e conciliação…</div>}>
              <WebhookSaasPanel
                adminRole={adminRole}
                showBillingControls={isAdminOwner}
                todayISO={todayISO}
                onAddRecord={handleAddRecord}
                onNotify={showNotification}
              />
            </React.Suspense>
          </div>
        )}

        {activeNav === 'openfinance' && (
          <div className="space-y-5">
            <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-6 space-y-4">
              <h2 className="text-xl font-bold text-white flex items-center gap-2">
                <Cpu className="w-5 h-5 text-amber-400" />
                Auditoria por extratos — sem Open Finance
              </h2>
              <p className="text-sm text-slate-300">
                O Copiloto não precisa acessar sua conta bancária nem contratar um agregador de Open Finance para conferir taxas de cartão.
                A conferência usa somente o contrato da maquininha e o extrato operacional exportado pelo próprio adquirente.
              </p>
              <ol className="list-decimal pl-5 space-y-2 text-sm text-slate-300">
                <li>Cadastre a taxa contratada para cada maquininha, modalidade, número de parcelas e período de vigência.</li>
                <li>Exporte no portal da adquirente o CSV detalhado das vendas, com NSU, valor bruto, taxa descontada e valor líquido.</li>
                <li>Importe o CSV no Radar Financeiro. O Copiloto valida cada operação e compara a taxa efetiva com a condição contratual válida naquela data.</li>
              </ol>
              <p className="text-xs text-amber-200">
                Só diferenças positivas comprovadas entram como excedente para conferência. O valor não será marcado como recuperado até existir devolução ou crédito efetivamente comprovado.
              </p>
              <button
                type="button"
                onClick={() => setActiveNav('painel')}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                Abrir Radar Financeiro
              </button>
              <p className="text-xs text-slate-500">Sem conexão bancária, sem fornecedor de Open Finance e sem custo de integração.</p>
            </div>
          </div>
        )}

        {activeNav === 'perfil' && (
          <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <User className="w-5 h-5 text-amber-400" />
                  Perfil da Empresa & Preferências de Relatório
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Conta conectada:{' '}
                  <strong className="text-white">{userEmail}</strong> · Seus
                  lançamentos de Vendas, Contas a Receber e Contas a Pagar são
                  sincronizados com sua conta no Supabase e mantidos em cache neste dispositivo.
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2 text-xs font-semibold bg-rose-600/20 hover:bg-rose-600/30 text-rose-200 rounded-lg border border-rose-500/40 cursor-pointer"
              >
                Sair da Conta
              </button>
            </div>
            <section aria-label="Minha assinatura" className="rounded-xl border border-emerald-500/30 bg-[#0b1120] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-white">💳 Minha assinatura</h3>
                  <p className="text-xs text-slate-400">Contratação, cobrança e situação do pagamento</p>
                </div>
                <button
                  type="button"
                  onClick={() => setBillingRefreshCounter((value) => value + 1)}
                  className="px-3 py-2 rounded-lg border border-[#2b3b59] text-xs font-bold text-slate-200 hover:bg-[#17233d]"
                >
                  Atualizar
                </button>
              </div>

              {billingAccessStatus === 'loading' ? (
                <p className="text-sm text-slate-300">Consultando sua assinatura…</p>
              ) : billingAccessStatus === 'unavailable' ? (
                <p role="alert" className="text-sm text-amber-300">{billingValidationError || 'Não foi possível consultar sua assinatura.'}</p>
              ) : subscriptionDetails ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="rounded-lg border border-[#263653] p-3">
                      <p className="text-xs text-slate-400">Plano contratado</p>
                      <p className="mt-1 font-bold text-white">{subscriptionDetails.planName}</p>
                    </div>
                    <div className="rounded-lg border border-[#263653] p-3">
                      <p className="text-xs text-slate-400">Valor recorrente</p>
                      <p className="mt-1 font-bold text-white">{Number(subscriptionDetails.value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}/mês</p>
                    </div>
                    <div className="rounded-lg border border-[#263653] p-3">
                      <p className="text-xs text-slate-400">Assinatura no Asaas</p>
                      <p className="mt-1 font-bold text-white">{subscriptionDetails.gatewayStatus || subscriptionDetails.status}</p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-[#263653] p-3 space-y-2 text-sm">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-slate-400">Situação da contratação</span>
                      <strong className="text-white">{subscriptionDetails.status === 'pending' ? 'Criada · aguardando pagamento' : subscriptionDetails.status}</strong>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-slate-400">Forma de pagamento</span>
                      <strong className="text-white">{subscriptionDetails.payment?.billingType || subscriptionDetails.billingType || '—'}</strong>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-slate-400">Vencimento da cobrança</span>
                      <strong className="text-white">{(subscriptionDetails.payment?.dueDate || subscriptionDetails.nextDueDate)
                        ? new Date((subscriptionDetails.payment?.dueDate || subscriptionDetails.nextDueDate || '') + 'T00:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC' })
                        : 'Não informado'}</strong>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="text-slate-400">Situação do pagamento</span>
                      <strong className={['confirmed', 'received'].includes((subscriptionDetails.payment?.gatewayStatus || subscriptionDetails.payment?.status || '').toLowerCase()) ? 'text-emerald-300' : 'text-amber-300'}>
                        {['confirmed', 'received'].includes((subscriptionDetails.payment?.gatewayStatus || subscriptionDetails.payment?.status || '').toLowerCase())
                          ? 'Pagamento confirmado'
                          : (subscriptionDetails.payment?.gatewayStatus || subscriptionDetails.payment?.status || '').toLowerCase() === 'pending'
                            ? 'Pendente'
                            : subscriptionDetails.payment?.gatewayStatus || subscriptionDetails.payment?.status || 'Aguardando cobrança'}
                      </strong>
                    </div>
                    {subscriptionDetails.payment?.paymentDate && (
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="text-slate-400">Data do pagamento</span>
                        <strong className="text-white">{new Date(subscriptionDetails.payment.paymentDate).toLocaleDateString('pt-BR')}</strong>
                      </div>
                    )}
                  </div>
                  {subscriptionDetails.payment?.invoiceUrl && (
                    <a
                      href={subscriptionDetails.payment.invoiceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center rounded-lg bg-emerald-500 px-4 py-2.5 text-sm font-extrabold text-slate-950 hover:bg-emerald-400"
                    >
                      Abrir cobrança / pagar no Asaas
                    </a>
                  )}
                  {subscriptionDetails.providerSubscriptionId && subscriptionDetails.status !== 'canceled' && (
                    <button type="button" onClick={() => { setSubscriptionCancellationError(null); setIsCancelConfirmOpen(true); }} disabled={isCancelingSubscription} className="inline-flex items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50">
                      Solicitar cancelamento da assinatura
                    </button>
                  )}
                  {subscriptionDetails.status === 'canceled' && (
                    <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">Assinatura cancelada. Não serão criadas novas cobranças recorrentes.{subscriptionDetails.accessEndsAt ? ` O acesso permanece até ${new Date(subscriptionDetails.accessEndsAt).toLocaleString('pt-BR')}.` : ' O acesso já foi encerrado.'} Os lançamentos financeiros foram preservados.</p>
                  )}
                  {subscriptionCancellationError && <p role="alert" className="text-xs text-rose-300">{subscriptionCancellationError}</p>}
                  <p className="text-[11px] text-slate-400">
                    O cadastro da assinatura não significa pagamento confirmado. O acesso pago só é liberado após confirmação recebida e processada pelo sistema.
                  </p>
                </>
              ) : (
                <div className="space-y-1 text-sm">
                  <p className="font-semibold text-white">Nenhuma contratação vinculada a esta conta.</p>
                  <p className="text-xs text-slate-400">
                    {billingAccessStatus === 'trial' ? 'Seu período gratuito está ativo. Consulte Planos e contratação para escolher um plano.' : 'Não há uma assinatura registrada para exibir.'}
                  </p>
                </div>
              )}
            </section>

            {isCancelConfirmOpen && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/5 p-4 space-y-3" role="dialog" aria-modal="true" aria-labelledby="cancel-subscription-title">
                <h3 id="cancel-subscription-title" className="font-bold text-white">Confirmar cancelamento da assinatura?</h3>
                <p className="text-xs text-slate-300">O pedido será enviado ao Asaas para interromper as próximas cobranças recorrentes. Os lançamentos financeiros e os dados da conta não serão apagados.</p>
                {subscriptionCancellationError && <p role="alert" className="text-xs text-rose-300">{subscriptionCancellationError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setIsCancelConfirmOpen(false)} disabled={isCancelingSubscription} className="rounded-lg border border-[#2b3b59] px-4 py-2 text-xs font-semibold text-slate-200">Manter assinatura</button>
                  <button type="button" onClick={() => { void handleCancelSubscription(); }} disabled={isCancelingSubscription} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-extrabold text-white disabled:opacity-50">{isCancelingSubscription ? 'Enviando ao Asaas…' : 'Confirmar cancelamento'}</button>
                </div>
              </div>
            )}

            <section aria-label="Privacidade e exclusão da conta" className="rounded-xl border border-rose-500/30 bg-[#0b1120] p-4 space-y-3">
              <h3 className="font-bold text-white">Privacidade e exclusão da conta</h3>
              <p className="text-xs text-slate-300">Ao confirmar, a conta e os dados operacionais vinculados são excluídos depois das verificações de segurança. A exclusão é bloqueada enquanto houver assinatura recorrente, cobrança avulsa pendente ou vencida, ou impossibilidade de verificar essas pendências. Em pagamentos e contratos, o vínculo interno da conta é removido, mas identificadores do Asaas, referências externas, URLs de cobrança e metadados podem permanecer para conciliação: isso não equivale a anonimização completa. A retenção desses campos ainda exige minimização e base legal documentada. Dados mantidos no Asaas, Brevo, Vercel e backups externos seguem processos próprios e não são apagados automaticamente.</p>
              {deletionRequestMessage && <p role="status" className="text-xs text-emerald-300">{deletionRequestMessage}</p>}
              {deletionRequestError && <p role="alert" className="text-xs text-rose-300">{deletionRequestError}</p>}
              <button type="button" onClick={() => { setDeletionRequestError(null); setIsDeletionConfirmOpen(true); }} className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/20">
                Excluir minha conta
              </button>
              {isDeletionConfirmOpen && (
                <div role="dialog" aria-modal="true" aria-labelledby="deletion-confirm-title" className="rounded-lg border border-rose-500/40 p-4 space-y-3">
                  <h4 id="deletion-confirm-title" className="font-bold text-white">Confirmar exclusão da conta?</h4>
                  <p className="text-xs text-slate-300">A confirmação inicia a exclusão da conta no Supabase e dos dados operacionais vinculados. Se houver assinatura recorrente, cobrança avulsa pendente ou vencida, ou se não for possível verificar as cobranças, a exclusão será bloqueada. O vínculo interno de usuário é removido dos registros de conciliação, mas identificadores do Asaas, URLs e metadados podem continuar armazenados; a base legal e a necessidade desses campos ainda precisam de revisão. Dados nos fornecedores externos e backups não são apagados por esta ação.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setIsDeletionConfirmOpen(false)} disabled={isSubmittingDeletionRequest} className="rounded-lg border border-[#2b3b59] px-4 py-2 text-xs font-semibold text-slate-200">Cancelar</button>
                    <input aria-label="Confirmação de exclusão" value={deletionConfirmationText} onChange={(event) => setDeletionConfirmationText(event.target.value)} placeholder="Digite EXCLUIR MINHA CONTA" className="min-w-[240px] rounded-lg border border-rose-500/40 bg-[#111a2e] px-3 py-2 text-xs text-white" />
                    <button type="button" onClick={() => { void handleRequestAccountDeletion(); }} disabled={isSubmittingDeletionRequest || deletionConfirmationText !== 'EXCLUIR MINHA CONTA'} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50">{isSubmittingDeletionRequest ? 'Excluindo…' : 'Confirmar exclusão da conta'}</button>
                  </div>
                </div>
              )}
            </section>

            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="https://wa.me/?text=Ol%C3%A1!%20Conhe%C3%A7a%20o%20Copiloto%20Financeiro%20para%20controlar%20Vendas%2C%20Contas%20a%20Receber%2C%20Contas%20a%20Pagar%20e%20Taxas%20de%20Maquininha%20por%20voz%20(Relat%C3%B3rios%20Di%C3%A1rio%2C%20Semanal%20e%20Mensal).%20Acesse%20gr%C3%A1tis%3A%20https%3A%2F%2Fcopilotofinanc.app.br"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 rounded-lg border border-emerald-500/40 cursor-pointer"
              >
                <span role="img" aria-label="WhatsApp">📲</span>
                Indicar para um Amigo Empreendedor (WhatsApp)
              </a>
              <button
                type="button"
                onClick={handleExportMultiDeviceBackup}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 rounded-lg border border-sky-500/40 cursor-pointer"
              >
                ☁️ Exportar lançamentos e simulações (.JSON)
              </button>
              {!isTrialExpiredDay31 && (
                <label className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 rounded-lg border border-indigo-500/40 cursor-pointer">
                  <span>🔄 Restaurar / Sincronizar Backup (.JSON)</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportMultiDeviceBackup}
                    className="hidden"
                  />
                </label>
              )}
              <button
                type="button"
                onClick={handleReviewLgpdModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 rounded-lg border border-emerald-500/40 cursor-pointer"
              >
                🛡️ Termo de Conformidade LGPD (Lei 13.709/2018)
              </button>
              <button
                type="button"
                onClick={() => { void handleToggleAnalyticsConsent(); }}
                aria-pressed={analyticsConsent}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 rounded-lg border border-sky-500/40 cursor-pointer"
              >
                {analyticsConsent ? 'Desativar métricas opcionais' : 'Ativar métricas opcionais'}
              </button>
              {/* v8 ignore start */}
              {isAdminAuthorized && (
                <>
                  {isAdminOwner && (
                    <button
                      type="button"
                      onClick={() => setActiveNav('escala')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-extrabold bg-amber-500 text-slate-950 rounded-lg shadow-md hover:bg-amber-400 cursor-pointer"
                    >
                      <Crown className="w-4 h-4" />
                      📊 Relatórios Diário, Semanal e Mensal de Quem Usa o App (Escala)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={toggleSupportModal}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 rounded-lg border border-sky-500/40 cursor-pointer"
                  >
                    <span role="img" aria-label="Suporte">💬</span>
                    Central de Suporte & Relacionamento (Admin)
                  </button>
                  <span className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-slate-500/10 text-slate-300 rounded-lg border border-slate-500/30">
                    🔒 Período gratuito validado pelo servidor
                  </span>
                </>
              )}
              {/* v8 ignore stop */}
            </div>
          </div>
        )}

        {checkoutPlan && (
          <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/80 text-sm text-slate-300">Preparando checkout seguro…</div>}>
            <BillingCheckoutModal
              planKey={checkoutPlan}
              legalSupplierProfile={legalSupplierProfile}
              onClose={() => setCheckoutPlan(null)}
              onCompleted={() => setBillingRefreshCounter((value) => value + 1)}
            />
          </React.Suspense>
        )}

        {/* Modals */}
        {isNewModalOpen && (
          <React.Suspense fallback={<div role="status" className="sr-only">Preparando novo lançamento…</div>}>
            <LazyNewTransactionModal
              isOpen={true}
              defaultType={newModalDefaultType}
              todayISO={referenceDate}
              machines={machines}
              onClose={() => setIsNewModalOpen(false)}
              onSave={handleAddRecord}
            />
          </React.Suspense>
        )}

        {isMachinesModalOpen && (
          <React.Suspense fallback={<div role="status" className="sr-only">Preparando maquininhas…</div>}>
            <LazyCardMachinesModal
              isOpen={true}
              machines={machines}
              isSaving={isMachinesSaving}
              onClose={() => setIsMachinesModalOpen(false)}
              onToggleMachine={handleToggleMachine}
              onSimulateMachineSync={handleSimulateMachineSync}
            />
          </React.Suspense>
        )}

        {/* v8 ignore start */}
        {isSupportModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#111a2e] border border-[#1e2d4a] rounded-2xl w-full max-w-xl p-6 space-y-5 max-h-[90vh] overflow-y-auto shadow-2xl">
              <div className="flex items-start justify-between gap-3 border-b border-[#1e2d4a] pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      ● Central de Relacionamento & Cuidado ao Empreendedor
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#0b1120] border border-[#24334a] text-[10px] font-mono-num text-amber-300 font-bold">
                      Protocolo #{supportProtocol}
                    </span>
                  </div>
                  <h3 className="text-lg font-extrabold text-white pt-1">
                    🤝 Estamos Aqui por Você e pelo Seu Negócio
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Sabemos o quanto o seu dia a dia é corrido e que cada centavo do seu caixa importa.
                    Abaixo estão respostas imediatas para você não perder nem 1 minuto — e, se precisar da nossa equipe, você será atendido com total prioridade e respeito.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleSupportModal}
                  className="p-1.5 rounded-lg bg-[#162032] text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Selo de Compromisso, Seriedade e SLA */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] flex items-center gap-2">
                  <span>🛡️</span>
                  <div>
                    <strong className="text-white block">Sigilo Total</strong>
                    <span className="text-slate-400">Dados 100% protegidos</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] flex items-center gap-2">
                  <span>⚡</span>
                  <div>
                    <strong className="text-white block">Retorno Ágil</strong>
                    <span className="text-slate-400">Prioridade ao lojista</span>
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] flex items-center gap-2">
                  <span>❤️</span>
                  <div>
                    <strong className="text-white block">Atendimento Humano</strong>
                    <span className="text-slate-400">De empreendedor p/ empreendedor</span>
                  </div>
                </div>
              </div>

              {/* Autoatendimento Instantâneo (Filtra 90% dos chamados) */}
              <div className="space-y-2.5 text-xs">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                  Soluções Imediatas (Em 5 Segundos):
                </span>
                <div className="p-3 rounded-xl bg-[#0b1120] border border-[#1e2d4a]">
                  <strong className="text-amber-400 block mb-0.5">1. Como lançar por Comando de Voz?</strong>
                  <span className="text-slate-300">Clique no ícone de Microfone (🎙️) em qualquer card e fale naturalmente, ex: &ldquo;Vendi 250 reais no PIX&rdquo; ou &ldquo;Pagar fornecedor 180&rdquo;.</span>
                </div>
                <div className="p-3 rounded-xl bg-[#0b1120] border border-[#1e2d4a]">
                  <strong className="text-emerald-400 block mb-0.5">2. Como cobrar cliente no Fiado / A Receber com elegância?</strong>
                  <span className="text-slate-300">Na tabela da Central de Relatórios, clique no botão verde &ldquo;📲 Cobrar&rdquo; ao lado do lançamento de Contas a Receber.</span>
                </div>
                <div className="p-3 rounded-xl bg-[#0b1120] border border-[#1e2d4a]">
                  <strong className="text-sky-400 block mb-0.5">3. Como transferir ou salvar meus dados entre Celular e Computador?</strong>
                  <span className="text-slate-300">Vá à aba Perfil &rarr; exporte &ldquo;☁️ lançamentos e simulações (.JSON)&rdquo; e importe o arquivo no outro aparelho. O arquivo contém lançamentos e configurações de simulação, não inclui autenticação, assinaturas nem consentimentos.</span>
                </div>
              </div>

              {/* Triagem de Chamado para o WhatsApp Virtual / Canal Oficial */}
              <div className="pt-3 border-t border-[#1e2d4a] space-y-3">
                <label className="block text-xs font-semibold text-slate-200">
                  Deseja falar com nosso Especialista? Selecione o tema e conte como podemos ajudar:
                </label>
                <select
                  value={supportTopic}
                  onChange={(e) => setSupportTopic(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] text-xs text-white"
                >
                  <option value="Dúvida sobre Comando de Voz">🎙️ Dúvida sobre Comando de Voz</option>
                  <option value="Assinatura e Planos (19,90 / 29,90 / 39,90)">💳 Assinatura e Planos (19,90 / 29,90 / 39,90)</option>
                  <option value="Taxas de Maquininha e Calculadora">🧮 Taxas de Maquininha e Calculadora</option>
                  <option value="Exportação para Contador (CSV / PDF)">🛡️ Exportação para Contador (CSV / PDF)</option>
                  <option value="Sugestão, Elogio ou Apoio Operacional">🤝 Sugestão, Elogio ou Apoio Operacional</option>
                </select>

                <textarea
                  rows={2}
                  value={supportUserMessage}
                  onChange={(e) => setSupportUserMessage(e.target.value)}
                  placeholder="Conte brevemente como podemos te ajudar hoje (opcional)..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0b1120] border border-[#1e2d4a] text-xs text-white placeholder-slate-500"
                />

                {isAdminAuthorized && (
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                    <label className="block text-[11px] font-bold text-amber-300">
                      ⚙️ Configurador Admin: Número do WhatsApp Virtual da Central (com DDI 55 + DDD)
                    </label>
                    <input
                      type="text"
                      value={supportVirtualNumber}
                      onChange={(e) => handleSaveVirtualWhatsapp(e.target.value)}
                      placeholder="Ex: 5511999999999 (Número Virtual / WhatsApp Business)"
                      className="w-full px-3 py-2 rounded-lg bg-[#0b1120] border border-[#1e2d4a] text-xs text-white"
                    />
                    <p className="text-[10px] text-slate-400">
                      Dica: Coloque aqui o seu Número Virtual (WhatsApp Business com eSIM ou Número Fixo Virtual). O cliente falará apenas com o número virtual sem nunca ver seu número pessoal!
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <a
                    href={
                      supportVirtualNumber
                        ? `https://wa.me/${supportVirtualNumber}?text=${encodeURIComponent(
                            `Olá, Equipe de Relacionamento Copiloto Financeiro! 🤝\n\n• Protocolo: #${supportProtocol}\n• Conta: ${userEmail}\n• Plano: ${activePlan || `Período Grátis (Dia ${currentDayOfUsage}/30)`}\n• Tema: ${supportTopic}\n• Mensagem: ${supportUserMessage || 'Gostaria de auxílio personalizado neste tema.'}\n\nAguardo retorno, muito obrigado!`
                          )}`
                        : `mailto:contato@copilotofinanc.app.br?subject=${encodeURIComponent(
                            `[Protocolo #${supportProtocol}] ${supportTopic} - ${userEmail}`
                          )}&body=${encodeURIComponent(
                            `Olá, Equipe de Relacionamento Copiloto Financeiro!\n\n• Protocolo: #${supportProtocol}\n• Conta: ${userEmail}\n• Plano: ${activePlan || `Dia ${currentDayOfUsage}/30 Grátis`}\n• Tema: ${supportTopic}\n• Mensagem: ${supportUserMessage || 'Gostaria de auxílio personalizado neste tema.'}\n`
                          )}`
                    }
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs text-center transition-colors cursor-pointer"
                  >
                    {supportVirtualNumber
                      ? `📲 Enviar Protocolo #${supportProtocol} via WhatsApp Oficial`
                      : `✉️ Enviar Protocolo #${supportProtocol} para Central de Relacionamento`}
                  </a>
                  <button
                    type="button"
                    onClick={toggleSupportModal}
                    className="py-2.5 px-4 rounded-xl bg-[#162032] hover:bg-[#1f2c42] text-slate-300 font-semibold text-xs cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
        {isDemoVideoModalOpen && (
          <React.Suspense fallback={<div role="status" className="sr-only">Carregando vídeo…</div>}>
            <OrganicGrowthHubModal
              isOpen={true}
              onClose={() => setIsDemoVideoModalOpen(false)}
              videoOnlyMode={true}
              onNavigateTab={(tab) => setActiveNav(tab)}
            />
          </React.Suspense>
        )}
        {isGrowthHubOpen && (
          <React.Suspense fallback={<div role="status" className="sr-only">Carregando central de crescimento…</div>}>
            <OrganicGrowthHubModal
              isOpen={true}
              onClose={() => setIsGrowthHubOpen(false)}
              isAdminMode={isAdminAuthorized}
              onNavigateTab={(tab) => setActiveNav(tab)}
            />
          </React.Suspense>
        )}
        {/* v8 ignore stop */}
      </div>
    </div>
  );
}
