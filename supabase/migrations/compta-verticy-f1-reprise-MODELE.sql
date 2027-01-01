-- Lot F1 — tâche planifiée de REPRISE des envois Pennylane (toutes les 15 minutes). MODÈLE : ne jamais enregistrer ici un vrai secret.
-- À coller dans le SQL Editor de Supabase APRÈS la migration compta-verticy-f1-envoi-pennylane.sql, en remplaçant __SECRET_A_REMPLACER__
-- par la valeur du secret Supabase PENNYLANE_CRON_SECRET (voir le guide de déploiement). Le même secret sert au webhook Stripe.
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;
SELECT cron.unschedule('pennylane-reprise') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'pennylane-reprise');
SELECT cron.schedule(
  'pennylane-reprise',
  '*/15 * * * *',
  $$ SELECT net.http_post(
       url := 'https://tzivizoacdyopwfzerrb.supabase.co/functions/v1/pennylane-envoi',
       headers := '{"Content-Type": "application/json", "x-cron-secret": "__SECRET_A_REMPLACER__"}'::jsonb,
       body := '{"action": "traiter"}'::jsonb,
       timeout_milliseconds := 30000) $$);
-- Vérifier : SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'pennylane-reprise';
-- Arrêter   : SELECT cron.unschedule('pennylane-reprise');
