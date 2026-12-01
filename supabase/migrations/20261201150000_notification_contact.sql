-- Alerte e-mail à l'atelier pour chaque nouveau message de contact (bug 10 de l'audit).
-- Appliquée sur Supabase le 01/12/2026 : NE PAS la rejouer.
-- Après l'enregistrement d'un message, la base appelle la fonction notifier-message (pg_net,
-- appel asynchrone) avec le secret « newsletter_cron » rangé dans Vault. Un échec d'envoi
-- n'empêche jamais l'enregistrement du message : il reste visible dans l'admin.

create or replace function public.notifier_message_contact()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  begin
    perform net.http_post(
      url := 'https://ylqfehmmqsvmidycttfj.supabase.co/functions/v1/notifier-message',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-notification-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'newsletter_cron')),
      body := jsonb_build_object('id', new.id),
      timeout_milliseconds := 10000
    );
  exception when others then
    raise warning 'Alerte de nouveau message non envoyée : %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function public.notifier_message_contact() from public, anon, authenticated;

drop trigger if exists messages_contact_notifier on public.messages_contact;
create trigger messages_contact_notifier after insert on public.messages_contact
  for each row execute function public.notifier_message_contact();
