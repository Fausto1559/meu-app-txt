-- Recovered baseline for the server-managed Asaas webhook queue.
-- The 2026-12-27 homologation structural snapshot contains this table, but
-- no tracked migration in the repository creates it. This migration is placed
-- before 20261124120015_harden_admin_and_webhook_rls.sql, which creates the
-- deny-client policy on this table.
--
-- Create only when absent. Existing hosted tables are deliberately left
-- untouched, including the known production/homologation schema differences.
-- processing_started_at is intentionally omitted: the later
-- 20261124190644 migration adds that column and its lease index.

DO $migration$
BEGIN
  IF to_regclass('public.webhook_events') IS NULL THEN
    CREATE TABLE public.webhook_events (
      id uuid DEFAULT gen_random_uuid() NOT NULL,
      provider text DEFAULT 'asaas'::text NOT NULL,
      provider_event_id character varying(200) NOT NULL,
      event_type character varying(120) NOT NULL,
      provider_payment_id character varying(200),
      provider_subscription_id character varying(200),
      payload jsonb NOT NULL,
      processing_status character varying(20) DEFAULT 'received'::character varying NOT NULL,
      attempts integer DEFAULT 1 NOT NULL,
      last_error text,
      received_at timestamp with time zone DEFAULT now() NOT NULL,
      processed_at timestamp with time zone,
      CONSTRAINT webhook_events_pkey PRIMARY KEY (id),
      CONSTRAINT webhook_events_attempts_positive CHECK (attempts >= 1),
      CONSTRAINT webhook_events_event_type_not_blank CHECK (btrim(event_type::text) <> ''),
      CONSTRAINT webhook_events_payload_object CHECK (jsonb_typeof(payload) = 'object'),
      CONSTRAINT webhook_events_payment_id_valid CHECK (
        provider_payment_id IS NULL OR
        (btrim(provider_payment_id::text) <> '' AND length(provider_payment_id::text) <= 200)
      ),
      CONSTRAINT webhook_events_provider_event_not_blank CHECK (btrim(provider_event_id::text) <> ''),
      CONSTRAINT webhook_events_provider_event_unique UNIQUE (provider, provider_event_id),
      CONSTRAINT webhook_events_provider_not_blank CHECK (btrim(provider) <> ''),
      CONSTRAINT webhook_events_resource_valid CHECK (
        (left(event_type::text, 8) = 'PAYMENT_' AND provider_payment_id IS NOT NULL)
        OR
        (left(event_type::text, 13) = 'SUBSCRIPTION_' AND provider_subscription_id IS NOT NULL)
      ),
      CONSTRAINT webhook_events_status_valid CHECK (
        processing_status::text = ANY (ARRAY['received','processing','processed','failed'])
      ),
      CONSTRAINT webhook_events_subscription_id_valid CHECK (
        provider_subscription_id IS NULL OR
        (btrim(provider_subscription_id::text) <> '' AND length(provider_subscription_id::text) <= 200)
      )
    );

    CREATE INDEX webhook_events_processing_queue_idx
      ON public.webhook_events (processing_status, received_at);

    ALTER TABLE public.webhook_events ENABLE ROW LEVEL SECURITY;
  ELSE
    RAISE NOTICE 'public.webhook_events already exists; preserving the existing table definition.';
  END IF;
END
$migration$;
