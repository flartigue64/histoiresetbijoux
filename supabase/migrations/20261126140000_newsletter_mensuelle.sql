-- Newsletter mensuelle automatique (DÉJÀ APPLIQUÉE sur Supabase le 26/11/2026 : ne pas rejouer)
-- Le 1er de chaque mois, pg_cron appelle la fonction newsletter-mensuelle, qui envoie aux inscrits
-- les pièces ajoutées depuis la lettre précédente (rien n'est envoyé s'il n'y a pas de nouveauté).

create extension if not exists pg_net;

alter table public.newsletter
  add column if not exists desinscription_token text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  add column if not exists derniere_lettre bigint;
create unique index if not exists newsletter_desinscription_token_key on public.newsletter (desinscription_token);

create table if not exists public.newsletter_envois (
  id bigint generated always as identity primary key,
  cree_le timestamptz not null default now(),
  depuis timestamptz not null,
  produits jsonb not null default '[]'::jsonb,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'termine')),
  nb_envoyes integer not null default 0,
  termine_le timestamptz
);
alter table public.newsletter_envois enable row level security;
revoke all on public.newsletter_envois from anon, authenticated;
grant select on public.newsletter_envois to authenticated;
create policy "Lecture des envois par les admins" on public.newsletter_envois
  for select to authenticated using ((select private.is_admin()));

create or replace function public.desinscrire_newsletter(p_token text)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{48}$' then return false; end if;
  delete from public.newsletter where desinscription_token = p_token;
  return found;
end;
$$;
revoke all on function public.desinscrire_newsletter(text) from public;
grant execute on function public.desinscrire_newsletter(text) to anon, authenticated;

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'newsletter_cron', 'Appel de la fonction newsletter-mensuelle par pg_cron')
where not exists (select 1 from vault.secrets where name = 'newsletter_cron');

create or replace function public.verifier_secret_newsletter(p_secret text)
returns boolean language sql security definer set search_path to '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'newsletter_cron' and decrypted_secret = p_secret);
$$;
revoke all on function public.verifier_secret_newsletter(text) from public, anon, authenticated;
grant execute on function public.verifier_secret_newsletter(text) to service_role;

select cron.schedule('newsletter-mensuelle', '17 8-20 1 * *', $cron$
  select net.http_post(
    url := 'https://ylqfehmmqsvmidycttfj.supabase.co/functions/v1/newsletter-mensuelle',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-newsletter-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'newsletter_cron')),
    body := '{"action":"mensuel"}'::jsonb,
    timeout_milliseconds := 5000
  );
$cron$);
