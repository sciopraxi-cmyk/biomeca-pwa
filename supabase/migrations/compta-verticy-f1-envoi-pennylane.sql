-- Lot F1 — envoi automatique des factures Stripe vers Pennylane (idempotent). Aucune donnée patient.
-- À coller dans le SQL Editor de Supabase AVANT de déployer la fonction pennylane-envoi et le nouveau stripe-webhook ; l'application v409 lit ces colonnes.
-- Les factures DÉJÀ présentes sont marquées « ignoree » : elles ne partent pas toutes seules (bouton « Renvoyer » possible).
-- État d'envoi Pennylane séparé du statut de paiement (statut = payee ne change pas).

ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS pennylane_statut text;
UPDATE public.factures_verticy SET pennylane_statut = 'ignoree' WHERE pennylane_statut IS NULL;
ALTER TABLE public.factures_verticy ALTER COLUMN pennylane_statut SET DEFAULT 'a_envoyer';
ALTER TABLE public.factures_verticy ALTER COLUMN pennylane_statut SET NOT NULL;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS pennylane_tentatives integer NOT NULL DEFAULT 0;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS pennylane_prochaine_tentative timestamptz;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS pennylane_derniere_tentative timestamptz;
ALTER TABLE public.factures_verticy ADD COLUMN IF NOT EXISTS pennylane_verrou_jusqua timestamptz;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_pennylane_statut_valeurs') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_pennylane_statut_valeurs
      CHECK (pennylane_statut IN ('a_envoyer', 'envoyee', 'en_erreur', 'abandonnee', 'ignoree'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_pennylane_tentatives_bornes') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_pennylane_tentatives_bornes
      CHECK (pennylane_tentatives BETWEEN 0 AND 50);
  END IF;
  -- « envoyee » exige l'identifiant Pennylane (jamais « envoyée » sans preuve).
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.factures_verticy'::regclass AND conname = 'factures_verticy_pennylane_envoyee_preuve') THEN
    ALTER TABLE public.factures_verticy ADD CONSTRAINT factures_verticy_pennylane_envoyee_preuve
      CHECK (pennylane_statut <> 'envoyee' OR pennylane_invoice_id IS NOT NULL);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS factures_verticy_pennylane_statut ON public.factures_verticy (pennylane_statut, pennylane_prochaine_tentative);

-- Journal d'audit des envois (lecture admin seul ; écriture par la fonction serveur uniquement).
CREATE TABLE IF NOT EXISTS public.envois_pennylane_verticy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  facture_id uuid NOT NULL REFERENCES public.factures_verticy(id),
  resultat text NOT NULL CHECK (resultat IN ('ok', 'erreur', 'ignore')),
  declencheur text NOT NULL CHECK (declencheur IN ('webhook', 'reprise', 'manuel')),
  detail text CHECK (detail IS NULL OR char_length(detail) <= 300),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS envois_pennylane_verticy_facture ON public.envois_pennylane_verticy (facture_id, created_at);
ALTER TABLE public.envois_pennylane_verticy ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.envois_pennylane_verticy FROM anon, authenticated;
GRANT SELECT ON public.envois_pennylane_verticy TO authenticated;
DROP POLICY IF EXISTS admin_lit ON public.envois_pennylane_verticy;
CREATE POLICY admin_lit ON public.envois_pennylane_verticy FOR SELECT TO authenticated USING (public.est_admin_verticy());

-- Réservation atomique : deux exécutions en même temps ne prennent jamais la même facture (verrou de 5 minutes).
-- Réservée au rôle serveur (service_role) : ni anon ni un utilisateur connecté ne peuvent l'appeler.
CREATE OR REPLACE FUNCTION public.pennylane_reserver(p_max integer DEFAULT 10, p_id uuid DEFAULT NULL)
RETURNS SETOF uuid LANGUAGE sql SET search_path = public AS $$
  UPDATE public.factures_verticy f
     SET pennylane_verrou_jusqua = now() + interval '5 minutes'
   WHERE f.id IN (
     SELECT g.id FROM public.factures_verticy g
      WHERE g.pennylane_statut IN ('a_envoyer', 'en_erreur')
        AND (p_id IS NULL OR g.id = p_id)
        AND (p_id IS NOT NULL OR coalesce(g.pennylane_prochaine_tentative, now()) <= now())
        AND coalesce(g.pennylane_verrou_jusqua, now() - interval '1 second') < now()
      ORDER BY g.created_at
      LIMIT greatest(1, least(p_max, 50))
      FOR UPDATE SKIP LOCKED)
  RETURNING f.id $$;
REVOKE ALL ON FUNCTION public.pennylane_reserver(integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pennylane_reserver(integer, uuid) TO service_role;
