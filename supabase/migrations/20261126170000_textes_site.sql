-- Textes du site modifiables depuis l'admin (DÉJÀ APPLIQUÉE sur Supabase le 26/11/2026 : ne pas rejouer)
-- Une ligne = un texte remplacé. La clé est calculée par assets/js/textes.js à partir du texte d'origine.
create table if not exists public.textes_site (
  cle text primary key check (cle ~ '^[0-9a-z]{1,16}$'),
  valeur text not null check (char_length(valeur) between 1 and 5000),
  original text check (original is null or char_length(original) <= 5000),
  page text check (page is null or char_length(page) <= 60),
  maj_le timestamptz not null default now()
);
alter table public.textes_site enable row level security;
revoke all on public.textes_site from anon, authenticated;
grant select on public.textes_site to anon, authenticated;
grant insert, update, delete on public.textes_site to authenticated;
create policy "Lecture publique des textes" on public.textes_site
  for select to anon, authenticated using (true);
create policy "Ajout des textes par les admins" on public.textes_site
  for insert to authenticated with check ((select private.is_admin()));
create policy "Modification des textes par les admins" on public.textes_site
  for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy "Suppression des textes par les admins" on public.textes_site
  for delete to authenticated using ((select private.is_admin()));
