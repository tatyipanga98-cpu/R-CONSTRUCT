-- Remplace les vues SECURITY DEFINER exposées dans public par des RPC invoker.
-- Les fonctions SECURITY DEFINER restent dans le schéma privé app (non exposé par PostgREST).
-- Elles ne renvoient que les colonnes autorisées au portail client et vérifient le JWT courant.

drop policy if exists photos_objects_select on storage.objects;

drop view if exists public.portal_photos;
drop view if exists public.portal_reserves;
drop view if exists public.portal_reports;

create or replace function app.portal_photos()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  storage_path text,
  commentaire text,
  taken_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.site_id, p.zone_id, p.storage_path, p.commentaire, p.taken_at
  from public.photos p
  where p.visible_client
    and not p.archived
    and app.my_role() = 'client'
    and app.is_member(p.site_id)
  order by p.taken_at desc
$$;

create or replace function app.portal_reserves()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  description text,
  levee_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.site_id, r.zone_id, r.description, r.levee_at
  from public.reserves r
  where r.visible_client
    and r.statut = 'levee'
    and not r.archived
    and app.my_role() = 'client'
    and app.is_member(r.site_id)
  order by r.levee_at desc nulls last
$$;

create or replace function app.portal_reports()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  report_date date,
  meteo public.meteo,
  travaux_realises text
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.site_id, d.zone_id, d.report_date, d.meteo, d.travaux_realises
  from public.daily_reports d
  where d.visible_client
    and not d.archived
    and app.my_role() = 'client'
    and app.is_member(d.site_id)
  order by d.report_date desc
$$;

create or replace function app.portal_photo_path_allowed(p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.my_role() = 'client'
    and exists (
      select 1
      from public.photos p
      where p.storage_path = p_path
        and p.visible_client
        and not p.archived
        and app.is_member(p.site_id)
    )
$$;

grant usage on schema app to authenticated;
grant execute on function app.portal_photos() to authenticated;
grant execute on function app.portal_reserves() to authenticated;
grant execute on function app.portal_reports() to authenticated;
grant execute on function app.portal_photo_path_allowed(text) to authenticated;

-- Les fonctions publiques sont des wrappers SECURITY INVOKER ; les fonctions
-- privilégiées ne sont pas exposées dans le schéma API public.
create or replace function public.portal_photos()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  storage_path text,
  commentaire text,
  taken_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select * from app.portal_photos()
$$;

create or replace function public.portal_reserves()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  description text,
  levee_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select * from app.portal_reserves()
$$;

create or replace function public.portal_reports()
returns table (
  id uuid,
  site_id uuid,
  zone_id uuid,
  report_date date,
  meteo public.meteo,
  travaux_realises text
)
language sql
stable
set search_path = ''
as $$
  select * from app.portal_reports()
$$;

revoke all on function public.portal_photos() from public, anon;
revoke all on function public.portal_reserves() from public, anon;
revoke all on function public.portal_reports() from public, anon;
grant execute on function public.portal_photos() to authenticated;
grant execute on function public.portal_reserves() to authenticated;
grant execute on function public.portal_reports() to authenticated;

-- Le chemin d'une photo publiée au client est vérifié par une fonction privée,
-- car le client ne dispose volontairement d'aucun SELECT sur public.photos.
create policy photos_objects_select on storage.objects
for select to authenticated
using (
  bucket_id = 'photos'
  and (
    exists (select 1 from public.photos p where p.storage_path = objects.name)
    or app.portal_photo_path_allowed(objects.name)
  )
);

-- Le bootstrap initial est une opération serveur ; le navigateur ne peut pas
-- sonder directement l'état du bootstrap par une fonction SECURITY DEFINER.
do $block$
begin
  if to_regprocedure('public.needs_bootstrap()') is not null then
    execute 'revoke all on function public.needs_bootstrap() from public, anon, authenticated';
  end if;
end $block$;
