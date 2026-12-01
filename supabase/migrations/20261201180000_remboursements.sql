-- Remboursements (bug 5 de l'audit).
-- Appliquée sur Supabase le 01/12/2026 : NE PAS la rejouer.
--
--  - Nouveau statut « remboursee » (remboursement complet), posé uniquement par le serveur
--    (webhook Stripe charge.refunded ou bouton « Annuler et rembourser » de l'admin).
--  - Montant remboursé gardé sur la commande (remboursements partiels compris).
--  - Stock remis automatiquement si la commande n'était pas encore expédiée ; sinon l'admin
--    le remet à la main (bouton « Remettre en stock ») à réception du retour.
--  - Les commandes remboursées ne sont jamais supprimées par le nettoyage automatique
--    (il ne touche que en_attente, expiree, annulee) : elles restent dans la comptabilité.

alter table public.commandes
  add column if not exists rembourse numeric not null default 0,
  add column if not exists rembourse_le timestamptz,
  add column if not exists rembourse_notifie numeric not null default 0,
  add column if not exists stock_remis boolean not null default false;
grant select (rembourse, rembourse_le, stock_remis) on public.commandes to authenticated;

alter table public.commandes drop constraint if exists commandes_statut_check;
alter table public.commandes add constraint commandes_statut_check
  check (statut in ('en_attente','payee','preparee','expediee','annulee','expiree','remboursee'));

create index if not exists commandes_payment_intent_idx on public.commandes (stripe_payment_intent)
  where stripe_payment_intent is not null;

-- Le trigger de protection garde aussi stock_remis (modifiable seulement par remettre_stock_commande :
-- les admins n'ont pas le droit d'écrire cette colonne directement).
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
    new.rembourse := 0;
    new.rembourse_le := null;
    new.rembourse_notifie := 0;
    new.stock_remis := false;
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
  v.stock_remis := old.stock_remis or new.stock_remis;
  if new.statut = 'expediee' and old.statut <> 'expediee' then
    v.expedie_le := now();
  elsif new.statut <> 'expediee' then
    v.expedie_le := null;
  end if;
  return v;
end;
$$;

-- Remet en stock les pièces d'une commande (une seule fois). Interne.
create or replace function private.remettre_stock(p_commande uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  update public.commandes set stock_remis = true
   where id = p_commande and stock_remis = false;
  if not found then
    return false;
  end if;
  update public.produits p
     set stock = p.stock + l.total
    from (select produit_id, sum(quantite) as total
            from public.commande_lignes where commande_id = p_commande group by produit_id) l
   where p.slug = l.produit_id and p.stock is not null;
  return true;
end;
$$;
revoke all on function private.remettre_stock(uuid) from public, anon, authenticated;

-- Bouton « Remettre en stock » de l'admin (commandes remboursées uniquement).
create or replace function public.remettre_stock_commande(p_commande uuid)
returns boolean language plpgsql security definer set search_path to '' as $$
begin
  if not (select private.is_admin()) then
    raise exception 'Accès refusé';
  end if;
  if not exists (select 1 from public.commandes where id = p_commande and statut = 'remboursee') then
    raise exception 'Seule une commande remboursée peut être remise en stock';
  end if;
  return private.remettre_stock(p_commande);
end;
$$;
revoke all on function public.remettre_stock_commande(uuid) from public, anon;
grant execute on function public.remettre_stock_commande(uuid) to authenticated;

-- Enregistre un remboursement signalé par Stripe (appelée par le serveur uniquement).
-- p_montant = total remboursé à ce jour (en euros), p_complet = paiement entièrement remboursé.
create or replace function public.enregistrer_remboursement(p_commande uuid, p_montant numeric, p_complet boolean)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  c public.commandes;
  v_stock boolean := false;
begin
  select * into c from public.commandes where id = p_commande for update;
  if not found then
    return null;
  end if;

  update public.commandes
     set rembourse = greatest(rembourse, p_montant),
         rembourse_le = case when p_montant > rembourse then now() else rembourse_le end,
         statut = case when p_complet and statut in ('payee','preparee','expediee') then 'remboursee' else statut end
   where id = p_commande;

  -- Pas encore expédiée : les pièces sont toujours à l'atelier, on les remet en vente.
  -- Sauf si la commande avait été payée sans stock suffisant (la pièce n'existait plus).
  if p_complet and c.statut in ('payee','preparee') and not c.alerte_stock then
    v_stock := private.remettre_stock(p_commande);
  end if;

  return jsonb_build_object('commande_id', c.id, 'statut_avant', c.statut, 'stock_remis', v_stock);
end;
$$;
revoke all on function public.enregistrer_remboursement(uuid, numeric, boolean) from public, anon, authenticated;
grant execute on function public.enregistrer_remboursement(uuid, numeric, boolean) to service_role;
