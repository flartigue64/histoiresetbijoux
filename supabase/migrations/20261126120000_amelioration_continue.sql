-- Migration appliquée le 26/11/2026 sur le projet Supabase (branche fix/ameliorationContinue).
-- Conservée ici pour l'historique : NE PAS la rejouer, elle est déjà en place.
-- Contenu : photos supplémentaires par produit, mode de livraison et remise (codes promo)
-- sur les commandes, inscriptions à la newsletter, page « L'atelier » dans les statistiques.

-- 1) Plusieurs photos par produit (la photo principale reste dans image_url)
create or replace function private.urls_https(p_urls text[])
returns boolean language sql immutable set search_path to '' as $$
  select coalesce(bool_and(u ~ '^https://[^\s"<>]+$' and char_length(u) <= 500), true) from unnest(p_urls) u;
$$;
alter table public.produits add column if not exists images text[] not null default '{}';
alter table public.produits add constraint produits_images_valides
  check (cardinality(images) <= 8 and private.urls_https(images));
grant select (images) on public.produits to anon, authenticated;
grant insert (images), update (images) on public.produits to authenticated;

-- 2) Commandes : livraison choisie sur Stripe et remise des codes promo
alter table public.commandes add column if not exists mode_livraison text
  check (mode_livraison is null or char_length(mode_livraison) <= 100);
alter table public.commandes add column if not exists remise numeric not null default 0 check (remise >= 0);
grant select (mode_livraison, remise) on public.commandes to authenticated;

-- 3) Newsletter (consentement explicite, inscription via fonction : pas de lecture publique)
create table if not exists public.newsletter (
  id bigint generated always as identity primary key,
  email text not null unique check (char_length(email) between 3 and 320 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  consentement_le timestamptz not null default now()
);
alter table public.newsletter enable row level security;
revoke all on public.newsletter from anon, authenticated;
grant select, delete on public.newsletter to authenticated;
create policy "Lecture des inscrits par les admins" on public.newsletter
  for select to authenticated using ((select private.is_admin()));
create policy "Suppression des inscrits par les admins" on public.newsletter
  for delete to authenticated using ((select private.is_admin()));

create or replace function public.inscrire_newsletter(p_email text)
returns void language plpgsql security definer set search_path to '' as $$
begin
  insert into public.newsletter (email) values (lower(btrim(p_email)))
  on conflict (email) do nothing; -- même réponse si déjà inscrite (aucune information divulguée)
end;
$$;
revoke all on function public.inscrire_newsletter(text) from public;
grant execute on function public.inscrire_newsletter(text) to anon, authenticated;

-- 4) Statistiques : nouvelle page « L'atelier »
alter table public.visites drop constraint if exists visites_page_check;
alter table public.visites add constraint visites_page_check
  check (page in ('index','boutique','produit','panier','contact','cgv','mentions-legales','avis','404','atelier'));
