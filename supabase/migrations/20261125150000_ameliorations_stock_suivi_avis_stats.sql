-- Migration appliquée le 25/11/2026 sur le projet Supabase (branche feat/ameliorations).
-- Conservée ici pour l'historique : NE PAS la rejouer, elle est déjà en place.
-- Contenu : stock, suivi des commandes (préparée / expédiée), avis clients vérifiés,
-- statistiques de visite anonymes, nettoyage automatique quotidien (pg_cron).

-- Stock
alter table public.produits add constraint produits_stock_positif check (stock is null or stock >= 0);

-- Suivi des commandes
alter table public.commandes drop constraint if exists commandes_statut_check;
alter table public.commandes add constraint commandes_statut_check
  check (statut in ('en_attente','payee','preparee','expediee','annulee','expiree'));
alter table public.commandes add column if not exists transporteur text check (transporteur is null or char_length(transporteur) <= 60);
alter table public.commandes add column if not exists numero_suivi text check (numero_suivi is null or char_length(numero_suivi) <= 100);
alter table public.commandes add column if not exists expedie_le timestamptz;
alter table public.commandes add column if not exists avis_token text not null default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
create unique index if not exists commandes_avis_token_idx on public.commandes (avis_token);

-- Trigger : seul le serveur (service_role) modifie les champs de paiement ;
-- un admin ne change que l'étape (payée -> préparée -> expédiée) et le suivi colis.
create or replace function public.forcer_statut_commande()
returns trigger language plpgsql set search_path to '' as $$
declare
  v public.commandes;
  etapes text[] := array['payee','preparee','expediee'];
begin
  if coalesce(auth.role(), '') = 'service_role' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.statut := 'en_attente';
    new.stripe_session_id := null;
    new.stripe_payment_intent := null;
    new.paye_le := null;
    new.email_envoye := false;
    return new;
  end if;
  if new.statut is distinct from old.statut
     and not (old.statut = any(etapes) and new.statut = any(etapes)) then
    raise exception 'Changement de statut non autorisé (% vers %)', old.statut, new.statut;
  end if;
  v := old;
  v.statut := new.statut;
  v.transporteur := nullif(btrim(new.transporteur), '');
  v.numero_suivi := nullif(btrim(new.numero_suivi), '');
  if new.statut = 'expediee' and old.statut <> 'expediee' then
    v.expedie_le := now();
  elsif new.statut <> 'expediee' then
    v.expedie_le := null;
  end if;
  return v;
end;
$$;

create policy "Mise a jour des commandes par les admins" on public.commandes
  for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
grant update (statut, transporteur, numero_suivi) on public.commandes to authenticated;

-- Décompte du stock quand une commande devient payée (une seule fois)
create or replace function public.decompter_stock()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.statut = 'payee' and old.statut in ('en_attente','expiree','annulee') then
    update public.produits p
       set stock = greatest(p.stock - l.total, 0)
      from (select produit_id, sum(quantite) as total
              from public.commande_lignes where commande_id = new.id group by produit_id) l
     where p.slug = l.produit_id and p.stock is not null;
  end if;
  return null;
end;
$$;
create trigger commandes_decompter_stock after update of statut on public.commandes
  for each row execute function public.decompter_stock();
revoke all on function public.decompter_stock() from public, anon, authenticated;
revoke all on function public.forcer_statut_commande() from public, anon, authenticated;

-- Avis clients (vérifiés : lien personnel lié à une commande payée, publiés après modération)
create table if not exists public.avis (
  id uuid primary key default gen_random_uuid(),
  commande_id uuid not null references public.commandes(id) on delete cascade,
  produit_slug text not null check (char_length(produit_slug) <= 120),
  nom text not null check (char_length(nom) between 1 and 60),
  note smallint not null check (note between 1 and 5),
  commentaire text check (commentaire is null or char_length(commentaire) <= 1500),
  statut text not null default 'en_attente' check (statut in ('en_attente','publie')),
  created_at timestamptz not null default now(),
  unique (commande_id, produit_slug)
);
create index if not exists avis_produit_idx on public.avis (produit_slug) where statut = 'publie';
alter table public.avis enable row level security;
revoke all on public.avis from anon, authenticated;
grant select (id, produit_slug, nom, note, commentaire, created_at, statut) on public.avis to anon;
grant select on public.avis to authenticated;
grant update (statut) on public.avis to authenticated;
grant delete on public.avis to authenticated;
create policy "Lecture publique des avis publies" on public.avis for select to anon, authenticated using (statut = 'publie');
create policy "Lecture de tous les avis par les admins" on public.avis for select to authenticated using ((select private.is_admin()));
create policy "Moderation des avis par les admins" on public.avis for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Suppression des avis par les admins" on public.avis for delete to authenticated using ((select private.is_admin()));

create or replace function public.avis_commande(p_token text)
returns table (slug text, nom text, deja_note boolean)
language sql stable security definer set search_path to '' as $$
  select l.produit_id, max(l.nom_produit),
         exists (select 1 from public.avis a where a.commande_id = c.id and a.produit_slug = l.produit_id)
    from public.commandes c
    join public.commande_lignes l on l.commande_id = c.id
   where char_length(p_token) = 64 and c.avis_token = p_token
     and c.statut in ('payee','preparee','expediee')
   group by c.id, l.produit_id;
$$;

create or replace function public.deposer_avis(p_token text, p_slug text, p_note int, p_nom text, p_commentaire text)
returns void language plpgsql security definer set search_path to '' as $$
declare v_commande uuid;
begin
  select c.id into v_commande from public.commandes c
   where char_length(p_token) = 64 and c.avis_token = p_token
     and c.statut in ('payee','preparee','expediee')
     and exists (select 1 from public.commande_lignes l where l.commande_id = c.id and l.produit_id = p_slug);
  if v_commande is null then
    raise exception 'Lien d''avis invalide';
  end if;
  insert into public.avis (commande_id, produit_slug, nom, note, commentaire)
  values (v_commande, p_slug, btrim(p_nom), p_note, nullif(btrim(p_commentaire), ''));
end;
$$;
revoke all on function public.avis_commande(text) from public;
revoke all on function public.deposer_avis(text, text, int, text, text) from public;
grant execute on function public.avis_commande(text) to anon, authenticated;
grant execute on function public.deposer_avis(text, text, int, text, text) to anon, authenticated;

-- Statistiques de visite (sans cookie, sans adresse IP)
create table if not exists public.visites (
  id bigint generated always as identity primary key,
  page text not null check (page in ('index','boutique','produit','panier','contact','cgv','mentions-legales','avis','404')),
  produit text check (produit is null or (char_length(produit) <= 120 and produit ~ '^[a-z0-9-]+$')),
  source text check (source is null or (char_length(source) <= 100 and source ~ '^[a-z0-9.-]+$')),
  created_at timestamptz not null default now()
);
create index if not exists visites_created_idx on public.visites (created_at);
alter table public.visites enable row level security;
revoke all on public.visites from anon, authenticated;
grant insert (page, produit, source) on public.visites to anon, authenticated;
grant select on public.visites to authenticated;
create policy "Enregistrement anonyme des visites" on public.visites for insert to anon, authenticated with check (true);
create policy "Lecture des visites par les admins" on public.visites for select to authenticated using ((select private.is_admin()));

create or replace function public.stats_visites(p_jours int default 30)
returns json language sql stable security invoker set search_path to '' as $$
  with v as (
    select * from public.visites
     where created_at >= current_date - (least(greatest(p_jours, 1), 400) - 1)
  )
  select json_build_object(
    'total', (select count(*) from v),
    'par_jour', (select coalesce(json_agg(json_build_object('jour', j, 'n', n) order by j), '[]')
                   from (select created_at::date j, count(*) n from v group by 1) t),
    'pages', (select coalesce(json_agg(json_build_object('page', page, 'n', n) order by n desc), '[]')
                from (select page, count(*) n from v group by 1) t),
    'produits', (select coalesce(json_agg(json_build_object('produit', produit, 'n', n) order by n desc), '[]')
                   from (select produit, count(*) n from v where produit is not null group by 1 order by 2 desc limit 10) t),
    'sources', (select coalesce(json_agg(json_build_object('source', source, 'n', n) order by n desc), '[]')
                  from (select source, count(*) n from v where source is not null group by 1 order by 2 desc limit 10) t)
  );
$$;
revoke all on function public.stats_visites(int) from public, anon;
grant execute on function public.stats_visites(int) to authenticated;

-- Nettoyage automatique quotidien (3h15 UTC)
create extension if not exists pg_cron;
select cron.schedule('nettoyage-quotidien', '15 3 * * *', $$
  delete from public.commandes
   where statut in ('en_attente','expiree','annulee') and created_at < now() - interval '30 days';
  delete from public.visites where created_at < now() - interval '13 months';
$$);
