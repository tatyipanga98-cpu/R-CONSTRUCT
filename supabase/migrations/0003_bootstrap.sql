-- Premier démarrage : le premier administrateur est créé avec un code à usage unique
-- remis hors application. Seul l'empreinte (SHA-256) du code est stockée, jamais le code.
-- L'empreinte est insérée à la main (jamais dans le dépôt) :
--   insert into app.bootstrap (code_hash) values (encode(extensions.digest('CODE_SANS_TIRETS','sha256'),'hex'));
create table app.bootstrap (
  id         boolean primary key default true check (id),   -- une seule ligne
  code_hash  text not null,
  attempts   integer not null default 0
);
alter table app.bootstrap enable row level security;
revoke all on app.bootstrap from public, anon, authenticated;

-- Vrai tant qu'aucun administrateur actif n'existe.
create function public.needs_bootstrap() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.profiles where role = 'admin' and actif)
$$;
revoke all on function public.needs_bootstrap() from public;
grant execute on function public.needs_bootstrap() to anon, authenticated;

-- Contrôle du code (appelé uniquement par la fonction serveur). Dix échecs verrouillent le démarrage.
-- Pas d'exception sur un mauvais code : le compteur d'échecs doit être conservé.
create function public.bootstrap_check(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare b record; ok boolean;
begin
  select * into b from app.bootstrap;
  if not found or b.attempts >= 10 or not public.needs_bootstrap() then return false; end if;
  ok := b.code_hash = encode(extensions.digest(p_code, 'sha256'), 'hex');
  if not ok then update app.bootstrap set attempts = attempts + 1; end if;
  return ok;
end $$;
revoke all on function public.bootstrap_check(text) from public, anon, authenticated;
grant execute on function public.bootstrap_check(text) to service_role;
