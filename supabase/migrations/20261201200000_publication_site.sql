-- Publication du site depuis l'admin (bug 9 de l'audit).
-- Appliquée sur Supabase le 01/12/2026 : NE PAS la rejouer.
--
-- Les pages fixes produit-….html et sitemap.xml sont fabriquées par le workflow GitHub
-- « Publier le site ». Ici :
--  - publication_site garde l'heure de la dernière modification d'un produit ou d'une catégorie,
--    et celle de la dernière publication demandée ;
--  - toutes les 5 minutes, si quelque chose a changé depuis la dernière publication et que plus
--    rien n'a bougé depuis 10 minutes, la base appelle la fonction publier-site (pg_net, secret
--    « newsletter_cron » rangé dans Vault). Après un échec, nouvel essai automatique au bout d'une heure.

create table if not exists public.publication_site (
  id int primary key default 1 check (id = 1),
  derniere_modif timestamptz,
  derniere_demande timestamptz,
  derniere_erreur text,
  derniere_erreur_le timestamptz
);
insert into public.publication_site (id) values (1) on conflict (id) do nothing;
alter table public.publication_site enable row level security;
revoke all on public.publication_site from anon, authenticated;
grant select on public.publication_site to authenticated;
create policy "Lecture de la publication par les admins" on public.publication_site
  for select to authenticated using ((select private.is_admin()));

-- Toute modification d'un produit ou d'une catégorie est « à publier »
create or replace function public.marquer_a_publier()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  update public.publication_site set derniere_modif = now() where id = 1;
  return null;
end;
$$;
revoke all on function public.marquer_a_publier() from public, anon, authenticated;

drop trigger if exists produits_a_publier on public.produits;
create trigger produits_a_publier after insert or update or delete on public.produits
  for each statement execute function public.marquer_a_publier();
drop trigger if exists categories_a_publier on public.categories;
create trigger categories_a_publier after insert or update or delete on public.categories
  for each statement execute function public.marquer_a_publier();

-- Une vente qui fait baisser le stock compte aussi : les pages fixes indiquent à Google si la pièce
-- est disponible ou épuisée.

create or replace function public.publier_site_si_besoin()
returns void language plpgsql security definer set search_path to '' as $$
declare
  p public.publication_site;
begin
  select * into p from public.publication_site where id = 1;
  if p.derniere_modif is null
     or p.derniere_modif <= coalesce(p.derniere_demande, '-infinity')
     or p.derniere_modif > now() - interval '10 minutes'
     or (p.derniere_erreur_le is not null and p.derniere_erreur_le > now() - interval '1 hour') then
    return;
  end if;
  perform net.http_post(
    url := 'https://ylqfehmmqsvmidycttfj.supabase.co/functions/v1/publier-site',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-notification-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'newsletter_cron')),
    body := '{"action":"publier","auto":true}'::jsonb,
    timeout_milliseconds := 10000
  );
end;
$$;
revoke all on function public.publier_site_si_besoin() from public, anon, authenticated;

select cron.schedule('publication-automatique', '*/5 * * * *', $$ select public.publier_site_si_besoin(); $$);
