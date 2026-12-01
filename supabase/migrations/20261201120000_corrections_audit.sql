-- Corrections de l'audit du 01/12/2026 (branche fix/BugArtefact011236).
-- Appliquée sur Supabase le 01/12/2026 : NE PAS la rejouer.
-- Toutes les modifications restent compatibles avec l'ancienne version du site.

-- =====================================================================
-- Bug 1 : une pièce unique ne peut plus être vendue deux fois
-- =====================================================================
-- Le stock des commandes en cours de paiement (35 minutes maximum, la session Stripe
-- expire au bout de 30) est réservé. La commande est créée par une seule fonction qui
-- verrouille les produits : deux paiements simultanés ne peuvent pas réserver la même pièce.

alter table public.commandes add column if not exists alerte_stock boolean not null default false;
grant select (alerte_stock) on public.commandes to authenticated;

create index if not exists commandes_en_attente_idx on public.commandes (created_at) where statut = 'en_attente';
create index if not exists commande_lignes_produit_idx on public.commande_lignes (produit_id);

create or replace function public.creer_commande_reservee(p_commande jsonb, p_lignes jsonb)
returns jsonb language plpgsql set search_path to '' as $$
declare
  l record;
  v_produit record;
  v_reserve integer;
  v_id uuid;
  v_email text := lower(btrim(p_commande->>'email_client'));
begin
  if jsonb_typeof(p_lignes) <> 'array' or jsonb_array_length(p_lignes) = 0 then
    return jsonb_build_object('erreur', 'panier_vide');
  end if;

  -- Verrou des pièces commandées (ordre fixe pour éviter les interblocages)
  perform 1 from public.produits
   where slug in (select x->>'produit_id' from jsonb_array_elements(p_lignes) x)
   order by slug for update;

  -- Une nouvelle tentative de la même cliente libère sa réservation précédente
  update public.commandes set statut = 'annulee'
   where email_client = v_email and statut = 'en_attente';

  for l in
    select x->>'produit_id' as slug, sum((x->>'quantite')::int) as quantite
      from jsonb_array_elements(p_lignes) x group by 1
  loop
    select nom, stock into v_produit from public.produits where slug = l.slug;
    if not found then
      return jsonb_build_object('erreur', 'introuvable', 'slug', l.slug);
    end if;
    if v_produit.stock is not null then
      select coalesce(sum(cl.quantite), 0) into v_reserve
        from public.commande_lignes cl
        join public.commandes c on c.id = cl.commande_id
       where cl.produit_id = l.slug
         and c.statut = 'en_attente'
         and c.created_at > now() - interval '35 minutes';
      if l.quantite > v_produit.stock - v_reserve then
        return jsonb_build_object('erreur', 'stock', 'slug', l.slug, 'nom', v_produit.nom,
          'stock', v_produit.stock, 'disponible', greatest(v_produit.stock - v_reserve, 0));
      end if;
    end if;
  end loop;

  insert into public.commandes (nom_client, email_client, adresse, sous_total, livraison, total, statut)
  values (p_commande->>'nom_client', v_email, p_commande->>'adresse',
          (p_commande->>'sous_total')::numeric, (p_commande->>'livraison')::numeric,
          (p_commande->>'total')::numeric, 'en_attente')
  returning id into v_id;

  insert into public.commande_lignes (commande_id, produit_id, nom_produit, quantite, prix_unitaire)
  select v_id, x->>'produit_id', x->>'nom_produit', (x->>'quantite')::int, (x->>'prix_unitaire')::numeric
    from jsonb_array_elements(p_lignes) x;

  return jsonb_build_object('commande_id', v_id);
end;
$$;
revoke all on function public.creer_commande_reservee(jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.creer_commande_reservee(jsonb, jsonb) to service_role;

-- Filet de sécurité : si malgré tout le stock ne suffit pas au paiement (paiement très
-- tardif), la commande est signalée dans l'admin au lieu de passer inaperçue.
create or replace function public.decompter_stock()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.statut = 'payee' and old.statut in ('en_attente','expiree','annulee') then
    if exists (
      select 1
        from (select produit_id, sum(quantite) as total
                from public.commande_lignes where commande_id = new.id group by produit_id) l
        join public.produits p on p.slug = l.produit_id
       where p.stock is not null and p.stock < l.total
    ) then
      update public.commandes set alerte_stock = true where id = new.id;
    end if;
    update public.produits p
       set stock = greatest(p.stock - l.total, 0)
      from (select produit_id, sum(quantite) as total
              from public.commande_lignes where commande_id = new.id group by produit_id) l
     where p.slug = l.produit_id and p.stock is not null;
  end if;
  return null;
end;
$$;

-- =====================================================================
-- Bug 2 : l'identifiant web (slug) d'un produit ne change plus après création
-- =====================================================================
-- Il relie le produit aux commandes, aux avis, aux paniers et aux liens déjà partagés.
create or replace function public.figer_slug_produit()
returns trigger language plpgsql set search_path to '' as $$
begin
  if new.slug is distinct from old.slug and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Identifiant web non modifiable'
      using hint = 'Créez un nouveau produit si un autre identifiant est nécessaire.';
  end if;
  return new;
end;
$$;
revoke all on function public.figer_slug_produit() from public, anon, authenticated;
drop trigger if exists produits_figer_slug on public.produits;
create trigger produits_figer_slug before update of slug on public.produits
  for each row execute function public.figer_slug_produit();

-- =====================================================================
-- Bug 8 : règles de livraison à un seul endroit (lues par le site ET par le paiement)
-- =====================================================================
create table if not exists public.reglages_boutique (
  id smallint primary key default 1 check (id = 1),
  livraison_frais numeric(6,2) not null default 4.90 check (livraison_frais >= 0 and livraison_frais <= 100),
  livraison_offerte_des numeric(8,2) check (livraison_offerte_des is null or (livraison_offerte_des > 0 and livraison_offerte_des <= 100000)),
  main_propre boolean not null default true,
  main_propre_libelle text not null default 'Remise en main propre à Pau (sur rendez-vous)'
    check (char_length(main_propre_libelle) between 3 and 100),
  maj_le timestamptz not null default now()
);
insert into public.reglages_boutique (id, livraison_frais, livraison_offerte_des, main_propre)
values (1, 4.90, 60, true) on conflict (id) do nothing;
alter table public.reglages_boutique enable row level security;
revoke all on public.reglages_boutique from anon, authenticated;
grant select on public.reglages_boutique to anon, authenticated;
grant update (livraison_frais, livraison_offerte_des, main_propre, main_propre_libelle, maj_le)
  on public.reglages_boutique to authenticated;
create policy "Lecture publique des reglages" on public.reglages_boutique
  for select to anon, authenticated using (true);
create policy "Modification des reglages par les admins" on public.reglages_boutique
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

-- =====================================================================
-- Bug 11 : statistiques comptées en heure de Paris
-- =====================================================================
create or replace function public.stats_visites(p_jours int default 30)
returns json language sql stable security invoker set search_path to '' as $$
  with v as (
    select *, (created_at at time zone 'Europe/Paris')::date as jour from public.visites
     where created_at >= (((now() at time zone 'Europe/Paris')::date
                            - (least(greatest(p_jours, 1), 400) - 1))::timestamp at time zone 'Europe/Paris')
  )
  select json_build_object(
    'total', (select count(*) from v),
    'par_jour', (select coalesce(json_agg(json_build_object('jour', jour, 'n', n) order by jour), '[]')
                   from (select jour, count(*) n from v group by 1) t),
    'pages', (select coalesce(json_agg(json_build_object('page', page, 'n', n) order by n desc), '[]')
                from (select page, count(*) n from v group by 1) t),
    'produits', (select coalesce(json_agg(json_build_object('produit', produit, 'n', n) order by n desc), '[]')
                   from (select produit, count(*) n from v where produit is not null group by 1 order by 2 desc limit 10) t),
    'sources', (select coalesce(json_agg(json_build_object('source', source, 'n', n) order by n desc), '[]')
                  from (select source, count(*) n from v where source is not null group by 1 order by 2 desc limit 10) t)
  );
$$;

-- =====================================================================
-- Bug 15 : catégories gérées depuis l'admin
-- =====================================================================
create table if not exists public.categories (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  nom text not null check (char_length(btrim(nom)) between 1 and 60),
  ordre integer not null default 0 check (ordre between 0 and 1000),
  created_at timestamptz not null default now()
);
insert into public.categories (slug, nom, ordre) values
  ('bijoux', 'Bijoux', 1),
  ('couronnes', 'Couronnes de fleurs', 2)
on conflict (slug) do nothing;
alter table public.categories enable row level security;
revoke all on public.categories from anon, authenticated;
grant select on public.categories to anon, authenticated;
grant insert (slug, nom, ordre), update (nom, ordre), delete on public.categories to authenticated;
create policy "Lecture publique des categories" on public.categories
  for select to anon, authenticated using (true);
create policy "Ajout des categories par les admins" on public.categories
  for insert to authenticated with check ((select private.is_admin()));
create policy "Modification des categories par les admins" on public.categories
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Suppression des categories par les admins" on public.categories
  for delete to authenticated using ((select private.is_admin()));

-- La liste fixe (bijoux, couronnes) est remplacée par un lien vers la table :
-- une catégorie encore utilisée par un produit ne peut pas être supprimée.
alter table public.produits drop constraint if exists produits_categorie_valide;
alter table public.produits add constraint produits_categorie_fkey
  foreign key (categorie) references public.categories (slug) on update restrict on delete restrict;
create index if not exists produits_categorie_idx on public.produits (categorie);

-- =====================================================================
-- Bug 10 (partie automatique) : limite d'envoi du formulaire de contact
-- =====================================================================
create or replace function public.limiter_messages_contact()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if (select count(*) from public.messages_contact
       where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Trop de messages envoyés, merci de réessayer plus tard.';
  end if;
  if (select count(*) from public.messages_contact where created_at > now() - interval '10 minutes') >= 20 then
    raise exception 'Trop de messages envoyés, merci de réessayer plus tard.';
  end if;
  return new;
end;
$$;
revoke all on function public.limiter_messages_contact() from public, anon, authenticated;
drop trigger if exists messages_contact_limite on public.messages_contact;
create trigger messages_contact_limite before insert on public.messages_contact
  for each row execute function public.limiter_messages_contact();
