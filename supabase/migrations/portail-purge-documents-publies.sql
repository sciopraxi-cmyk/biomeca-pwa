-- Purge RGPD : le praticien peut supprimer les fichiers publiés (bucket patient-documents) du dossier
-- d'une fiche QUI LUI APPARTIENT, uniquement. Aucune suppression générale, aucune purge automatique.
-- Utilisée par l'application à « Supprimer ce patient » (avant la suppression de la ligne patients).
-- À appliquer sur Supabase par Joël (SQL Editor), après la fusion.
DROP POLICY IF EXISTS pd_praticien_delete ON storage.objects;
CREATE POLICY pd_praticien_delete ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'patient-documents'
    AND (auth.jwt() -> 'app_metadata' ->> 'role') IS DISTINCT FROM 'patient'
    AND (storage.foldername(name))[1] IN (SELECT p.id::text FROM public.patients p WHERE p.user_id = auth.uid()));
