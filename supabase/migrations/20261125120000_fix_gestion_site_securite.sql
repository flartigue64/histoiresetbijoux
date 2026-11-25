-- Migration appliquée le 25/11/2026 sur le projet Supabase (branche fix/Gestion-site).
-- Conservée ici pour l'historique : NE PAS la rejouer, elle est déjà en place.

-- 1) Fonctions d'aide hors du schéma exposé par l'API (plus appelables via /rest/v1/rpc)
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon, authenticated, service_role;

alter function public.is_admin() set schema private;
revoke all on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated, service_role;

-- 2) Les commandes ne sont plus créées depuis le navigateur : uniquement par la
--    fonction creer-paiement (service_role).
drop policy if exists anon_insert_lignes on public.commande_lignes;
drop policy if exists anon_insert_commandes on public.commandes;
drop function if exists public.commande_modifiable(uuid);
revoke insert, update, delete on public.commandes from anon, authenticated;
revoke insert, update, delete on public.commande_lignes from anon, authenticated;

-- 3) Table admins : chaque utilisateur peut seulement savoir s'il est admin
drop policy if exists "Lecture de son propre statut admin" on public.admins;
create policy "Lecture de son propre statut admin" on public.admins
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.admins from anon;
revoke insert, update, delete on public.admins from authenticated;
grant select on public.admins to authenticated;

-- 4) Intégrité des produits (+ suppression de la contrainte UNIQUE(slug) en double)
alter table public.produits alter column slug set not null;
alter table public.produits alter column categorie set not null;
alter table public.produits add constraint produits_prix_positif check (prix > 0 and prix < 100000);
alter table public.produits add constraint produits_categorie_valide check (categorie in ('bijoux','couronnes'));
alter table public.produits add constraint produits_slug_format check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 120);
alter table public.produits add constraint produits_image_url_https check (image_url is null or image_url ~ '^https://');
alter table public.produits add constraint produits_details_objet check (details is null or jsonb_typeof(details) = 'object');

-- 5) Un seul favori par catégorie, garanti par la base
create unique index if not exists produits_un_favori_par_categorie on public.produits (categorie) where favori;

-- 6) Index utiles
create index if not exists commande_lignes_commande_id_idx on public.commande_lignes (commande_id);
create index if not exists commandes_stripe_session_idx on public.commandes (stripe_session_id);

-- 7) Messages de contact : sujet limité aux valeurs du formulaire
alter table public.messages_contact add constraint messages_sujet_valide
  check (sujet is null or sujet in ('question','sur-mesure','commande','autre'));

-- 8) Storage : l'admin peut lister/supprimer les anciennes photos
drop policy if exists "Admin peut lire les images" on storage.objects;
create policy "Admin peut lire les images" on storage.objects
  for select to authenticated
  using (bucket_id = 'produits' and (select private.is_admin()));
