-- =====================================================================
-- R-CONSTRUCT : schéma de base de données et Row Level Security (lot 1)
-- Source de vérité fonctionnelle : docs/01-cahier-des-charges.md et
-- docs/02-matrice-permissions.md. Principes :
--   * refus par défaut : RLS activée sur toutes les tables ;
--   * aucune suppression : archivage uniquement (colonne archived) ;
--   * visible_client = false par défaut, publiable par le staff seul ;
--   * le client ne lit JAMAIS les tables de base, seulement les vues portal_*.
-- =====================================================================

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- ---------- Types ----------------------------------------------------
create type public.app_role        as enum ('admin','conducteur','compagnon','client','sous_traitant');
create type public.site_status     as enum ('en_attente','en_cours','termine');
create type public.reserve_status  as enum ('ouverte','en_cours','levee');
create type public.pointage_status as enum ('en_cours','cloture');
create type public.meteo           as enum ('soleil','nuages','pluie','orage');

-- ---------- Tables ---------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete restrict,
  role        public.app_role not null,
  nom         text not null check (length(trim(nom)) > 0),
  email       text,
  telephone   text,
  actif       boolean not null default true,      -- false = accès révoqué (archivage)
  created_at  timestamptz not null default now()
);

create table public.sites (
  id                uuid primary key default gen_random_uuid(),
  code              text unique,                  -- ex. CH-001
  nom               text not null,
  adresse           text,
  statut            public.site_status not null default 'en_attente',
  date_debut        date,
  date_fin_prevue   date,
  cover_path        text,
  archived          boolean not null default false,
  created_by        uuid references public.profiles (id),
  created_at        timestamptz not null default now()
);

create table public.zones (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references public.sites (id),
  nom         text not null,
  archived    boolean not null default false,
  created_at  timestamptz not null default now(),
  unique (id, site_id),
  unique (site_id, nom)
);

-- Affectations. zone_id = lot du sous-traitant (NULL pour les autres rôles).
create table public.site_members (
  site_id  uuid not null references public.sites (id),
  user_id  uuid not null references public.profiles (id),
  zone_id  uuid,
  primary key (site_id, user_id),
  foreign key (zone_id, site_id) references public.zones (id, site_id)
);

create table public.photos (
  id            uuid primary key default gen_random_uuid(),
  site_id       uuid not null references public.sites (id),
  zone_id       uuid,
  author_id     uuid not null default auth.uid() references public.profiles (id),
  storage_path  text not null unique,             -- {site_id}/{uuid}.jpg
  commentaire   text,
  visible_client boolean not null default false,
  latitude      numeric(9,6),                     -- optionnel, voir docs/04
  longitude     numeric(9,6),
  taken_at      timestamptz not null default now(),
  archived      boolean not null default false,
  client_uuid   uuid unique,                      -- idempotence hors ligne
  created_at    timestamptz not null default now(),
  foreign key (zone_id, site_id) references public.zones (id, site_id)
);

create table public.reserves (
  id             uuid primary key default gen_random_uuid(),
  site_id        uuid not null references public.sites (id),
  zone_id        uuid,
  description    text not null check (length(trim(description)) > 0),
  photo_id       uuid references public.photos (id),
  statut         public.reserve_status not null default 'ouverte',
  assignee_id    uuid references public.profiles (id),
  echeance       date,
  visible_client boolean not null default false,
  created_by     uuid not null default auth.uid() references public.profiles (id),
  created_at     timestamptz not null default now(),
  levee_at       timestamptz,
  levee_by       uuid references public.profiles (id),
  version        integer not null default 1,      -- verrouillage optimiste
  archived       boolean not null default false,
  client_uuid    uuid unique,
  foreign key (zone_id, site_id) references public.zones (id, site_id)
);

create table public.daily_reports (
  id               uuid primary key default gen_random_uuid(),
  site_id          uuid not null references public.sites (id),
  zone_id          uuid,
  report_date      date not null default current_date,
  author_id        uuid not null default auth.uid() references public.profiles (id),
  meteo            public.meteo,
  effectif         integer check (effectif >= 0),
  travaux_realises text not null,
  incidents        text,
  visible_client   boolean not null default false,
  validated_by     uuid references public.profiles (id),
  validated_at     timestamptz,
  archived         boolean not null default false,
  client_uuid      uuid unique,
  created_at       timestamptz not null default now(),
  foreign key (zone_id, site_id) references public.zones (id, site_id)
);

create table public.report_photos (
  report_id  uuid not null references public.daily_reports (id),
  photo_id   uuid not null references public.photos (id),
  primary key (report_id, photo_id)
);

create table public.time_entries (
  id                 uuid primary key default gen_random_uuid(),
  site_id            uuid not null references public.sites (id),
  user_id            uuid not null default auth.uid() references public.profiles (id),
  check_in_at        timestamptz not null default now(),
  check_out_at       timestamptz,
  latitude_in        numeric(9,6),
  longitude_in       numeric(9,6),
  statut             public.pointage_status not null default 'en_cours',
  server_recorded_at timestamptz not null default now(),   -- référence anti-fraude
  server_closed_at   timestamptz,
  archived           boolean not null default false,
  client_uuid        uuid unique,
  check (check_out_at is null or check_out_at >= check_in_at)
);
-- un seul pointage ouvert par personne
create unique index time_entries_one_open
  on public.time_entries (user_id) where statut = 'en_cours' and not archived;

create table public.client_messages (
  id          uuid primary key default gen_random_uuid(),
  site_id     uuid not null references public.sites (id),
  author_id   uuid not null default auth.uid() references public.profiles (id),
  body        text not null check (length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);

create table public.audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid,
  action     text not null,
  entity     text not null,
  entity_id  uuid,
  payload    jsonb,
  at         timestamptz not null default now()
);

create index on public.zones (site_id);
create index on public.site_members (user_id);
create index on public.photos (site_id, taken_at desc);
create index on public.reserves (site_id, statut);
create index on public.reserves (assignee_id);
create index on public.daily_reports (site_id, report_date desc);
create index on public.time_entries (site_id, check_in_at desc);
create index on public.audit_log (entity, entity_id);

-- ---------- Fonctions d'aide (SECURITY DEFINER : évitent la récursion RLS)
create function app.my_role() returns public.app_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.actif
$$;

create function app.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() = 'admin', false)
$$;

create function app.is_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(app.my_role() in ('admin','conducteur'), false)
$$;

-- vrai si l'utilisateur courant est actif et affecté au chantier (admin : tous)
create function app.is_member(p_site uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.is_admin() or exists (
    select 1 from public.site_members m
    join public.profiles p on p.id = m.user_id and p.actif
    where m.site_id = p_site and m.user_id = auth.uid())
$$;

-- sous-traitant : uniquement son lot ; autres rôles : toute zone du chantier
create function app.can_see_zone(p_site uuid, p_zone uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when app.my_role() = 'sous_traitant' then exists (
      select 1 from public.site_members m
      where m.site_id = p_site and m.user_id = auth.uid()
        and m.zone_id is not null and m.zone_id = p_zone)
    else app.is_member(p_site)
  end
$$;

create function app.shares_site(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.site_members a
    join public.site_members b on b.site_id = a.site_id
    where a.user_id = auth.uid() and b.user_id = p_user)
$$;

create function app.path_site(p_path text) returns uuid
language sql immutable set search_path = '' as $$
  select case when split_part(p_path, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_path, '/', 1)::uuid end
$$;

-- ---------- Triggers : aucune suppression, journal d'audit -----------
-- Seule une fonction de purge future (RGPD, rétention) pourra lever ce verrou
-- en posant app.allow_purge = 'on' ; elle devra journaliser chaque purge.
create function app.block_delete() returns trigger
language plpgsql set search_path = '' as $$
begin
  if coalesce(current_setting('app.allow_purge', true), '') = 'on' then
    return old;
  end if;
  raise exception 'Suppression interdite sur % : utilisez l''archivage', tg_table_name
    using errcode = 'insufficient_privilege';
end $$;

create function app.block_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Le journal d''audit est en lecture seule' using errcode = 'insufficient_privilege';
end $$;

create function app.audit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  old_j jsonb := '{}'; new_j jsonb := '{}'; c text;
begin
  foreach c in array tg_argv loop
    if tg_op = 'UPDATE' then
      if (to_jsonb(new) -> c) is distinct from (to_jsonb(old) -> c) then
        old_j := old_j || jsonb_build_object(c, to_jsonb(old) -> c);
        new_j := new_j || jsonb_build_object(c, to_jsonb(new) -> c);
      end if;
    else
      new_j := new_j || jsonb_build_object(c, to_jsonb(new) -> c);
    end if;
  end loop;
  if tg_op = 'UPDATE' and new_j = '{}'::jsonb then return new; end if;
  insert into public.audit_log (actor_id, action, entity, entity_id, payload)
  values (auth.uid(), lower(tg_op), tg_table_name, (to_jsonb(new) ->> 'id')::uuid,
          jsonb_build_object('old', old_j, 'new', new_j));
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['profiles','sites','zones','site_members','photos','reserves',
                           'daily_reports','report_photos','time_entries','client_messages','audit_log']
  loop
    execute format('create trigger no_delete before delete on public.%I
                    for each row execute function app.block_delete()', t);
  end loop;
end $$;

create trigger no_update before update on public.audit_log
  for each row execute function app.block_update();

create trigger audit_profiles after insert or update on public.profiles
  for each row execute function app.audit('role','actif');
create trigger audit_sites after insert or update on public.sites
  for each row execute function app.audit('statut','archived');
create trigger audit_photos after insert or update on public.photos
  for each row execute function app.audit('visible_client','archived','site_id','zone_id');
create trigger audit_reserves after insert or update on public.reserves
  for each row execute function app.audit('statut','visible_client','assignee_id','archived');
create trigger audit_reports after insert or update on public.daily_reports
  for each row execute function app.audit('visible_client','validated_by','archived');
create trigger audit_time_entries after insert or update on public.time_entries
  for each row execute function app.audit('statut','check_in_at','check_out_at','archived');

-- ---------- Triggers : règles métier côté serveur ---------------------
-- Un utilisateur ne peut jamais changer son rôle ni réactiver son compte.
create function app.guard_profile() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null or app.is_admin() then return new; end if;
  if new.id <> old.id or new.role <> old.role or new.actif <> old.actif
     or new.email is distinct from old.email then
    raise exception 'Modification de rôle, d''accès ou d''e-mail réservée à la direction'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end $$;
create trigger guard_profile before update on public.profiles
  for each row execute function app.guard_profile();

-- Réserves : les non-staff n'agissent que sur le statut ; levée horodatée serveur.
create function app.guard_reserve() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null and not app.is_staff() then
      if (new.site_id, new.zone_id, new.description, new.photo_id, new.assignee_id,
          new.echeance, new.visible_client, new.created_by, new.created_at, new.archived)
         is distinct from
         (old.site_id, old.zone_id, old.description, old.photo_id, old.assignee_id,
          old.echeance, old.visible_client, old.created_by, old.created_at, old.archived) then
        raise exception 'Seul le statut de la réserve peut être modifié par un compagnon ou un sous-traitant'
          using errcode = 'insufficient_privilege';
      end if;
      if old.statut = 'levee' and new.statut <> 'levee' then
        raise exception 'Une réserve levée ne peut être rouverte que par un conducteur'
          using errcode = 'insufficient_privilege';
      end if;
    end if;
    new.version := old.version + 1;
    if new.statut = 'levee' and old.statut <> 'levee' then
      new.levee_at := now(); new.levee_by := auth.uid();
    elsif new.statut <> 'levee' then
      new.levee_at := null; new.levee_by := null;
    else
      new.levee_at := old.levee_at; new.levee_by := old.levee_by;
    end if;
  elsif new.statut = 'levee' then
    new.levee_at := now(); new.levee_by := auth.uid();
  end if;
  return new;
end $$;
create trigger guard_reserve before insert or update on public.reserves
  for each row execute function app.guard_reserve();

-- Rapports : validation réservée au staff, horodatée serveur.
create function app.guard_report() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null and not app.is_staff() then
    if tg_op = 'INSERT' and (new.validated_by is not null or new.visible_client) then
      raise exception 'Validation et publication réservées au conducteur' using errcode = 'insufficient_privilege';
    end if;
    if tg_op = 'UPDATE' and (
        (new.site_id, new.zone_id, new.author_id, new.validated_by, new.validated_at,
         new.visible_client, new.archived)
        is distinct from
        (old.site_id, old.zone_id, old.author_id, old.validated_by, old.validated_at,
         old.visible_client, old.archived)) then
      raise exception 'Validation et publication réservées au conducteur' using errcode = 'insufficient_privilege';
    end if;
  end if;
  if new.validated_by is not null and (tg_op = 'INSERT' or old.validated_by is distinct from new.validated_by) then
    new.validated_at := now();
  end if;
  return new;
end $$;
create trigger guard_report before insert or update on public.daily_reports
  for each row execute function app.guard_report();

-- Pointage : heures serveur de référence ; le compagnon ne peut que clôturer.
create function app.guard_time_entry() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.server_recorded_at := now();
    new.server_closed_at := null;
    return new;
  end if;
  if auth.uid() is not null and not app.is_staff() then
    if (new.site_id, new.user_id, new.check_in_at, new.latitude_in, new.longitude_in,
        new.server_recorded_at, new.archived, new.client_uuid)
       is distinct from
       (old.site_id, old.user_id, old.check_in_at, old.latitude_in, old.longitude_in,
        old.server_recorded_at, old.archived, old.client_uuid) then
      raise exception 'Seule la clôture du pointage est autorisée' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.server_recorded_at := old.server_recorded_at;
  if new.statut = 'cloture' and old.statut <> 'cloture' then
    new.server_closed_at := now();
    new.check_out_at := coalesce(new.check_out_at, now());
  else
    new.server_closed_at := old.server_closed_at;
  end if;
  return new;
end $$;
create trigger guard_time_entry before insert or update on public.time_entries
  for each row execute function app.guard_time_entry();

-- ---------- Row Level Security ---------------------------------------
alter table public.profiles        enable row level security;
alter table public.sites           enable row level security;
alter table public.zones           enable row level security;
alter table public.site_members    enable row level security;
alter table public.photos          enable row level security;
alter table public.reserves        enable row level security;
alter table public.daily_reports   enable row level security;
alter table public.report_photos   enable row level security;
alter table public.time_entries    enable row level security;
alter table public.client_messages enable row level security;
alter table public.audit_log       enable row level security;

-- profiles : soi-même ; direction : tous ; conducteur : collègues de ses chantiers
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid()) or (select app.is_admin())
  or ((select app.my_role()) = 'conducteur' and app.shares_site(id)));
create policy profiles_insert on public.profiles for insert to authenticated
  with check ((select app.is_admin()));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select app.is_admin()))
  with check (id = (select auth.uid()) or (select app.is_admin()));

-- sites
create policy sites_select on public.sites for select to authenticated
  using (app.is_member(id));
create policy sites_insert on public.sites for insert to authenticated
  with check ((select app.is_admin()));
create policy sites_update on public.sites for update to authenticated
  using ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(id)))
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(id)));

-- zones
create policy zones_select on public.zones for select to authenticated
  using (app.can_see_zone(site_id, id));
create policy zones_insert on public.zones for insert to authenticated
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)));
create policy zones_update on public.zones for update to authenticated
  using ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)))
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)));

-- affectations : le client ne les voit jamais ; compagnon/sous-traitant : la leur
create policy members_select on public.site_members for select to authenticated using (
  (select app.is_admin())
  or ((select app.my_role()) = 'conducteur' and app.is_member(site_id))
  or (user_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant')));
create policy members_insert on public.site_members for insert to authenticated
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)));
create policy members_update on public.site_members for update to authenticated
  using ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)))
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)));

-- photos : le client passe exclusivement par portal_photos
create policy photos_select on public.photos for select to authenticated using (
  (select app.my_role()) in ('admin','conducteur','compagnon','sous_traitant')
  and app.can_see_zone(site_id, zone_id));
create policy photos_insert on public.photos for insert to authenticated with check (
  author_id = (select auth.uid())
  and (select app.my_role()) in ('admin','conducteur','compagnon','sous_traitant')
  and app.can_see_zone(site_id, zone_id)
  and (visible_client = false or (select app.is_staff())));
create policy photos_update on public.photos for update to authenticated
  using ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)))
  with check ((select app.is_admin()) or ((select app.my_role()) = 'conducteur' and app.is_member(site_id)));

-- réserves : le sous-traitant ne voit que celles qui lui sont assignées
create policy reserves_select on public.reserves for select to authenticated using (
  (select app.is_staff()) and app.is_member(site_id)
  or ((select app.my_role()) = 'compagnon' and app.is_member(site_id))
  or ((select app.my_role()) = 'sous_traitant' and assignee_id = (select auth.uid()) and app.is_member(site_id)));
create policy reserves_insert on public.reserves for insert to authenticated with check (
  (select app.is_staff()) and app.is_member(site_id) and created_by = (select auth.uid()));
create policy reserves_update on public.reserves for update to authenticated using (
  ((select app.is_staff()) and app.is_member(site_id))
  or ((select app.my_role()) in ('compagnon','sous_traitant') and assignee_id = (select auth.uid()) and app.is_member(site_id)))
  with check (
  ((select app.is_staff()) and app.is_member(site_id))
  or ((select app.my_role()) in ('compagnon','sous_traitant') and assignee_id = (select auth.uid()) and app.is_member(site_id)));

-- rapports : staff = tous ; compagnon / sous-traitant = les leurs
create policy reports_select on public.daily_reports for select to authenticated using (
  ((select app.is_staff()) and app.is_member(site_id))
  or (author_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant') and app.is_member(site_id)));
create policy reports_insert on public.daily_reports for insert to authenticated with check (
  author_id = (select auth.uid())
  and (select app.my_role()) in ('admin','conducteur','compagnon','sous_traitant')
  and app.can_see_zone(site_id, zone_id));
create policy reports_update on public.daily_reports for update to authenticated using (
  ((select app.is_staff()) and app.is_member(site_id))
  or (author_id = (select auth.uid()) and validated_by is null
      and (select app.my_role()) in ('compagnon','sous_traitant') and app.is_member(site_id)))
  with check (
  ((select app.is_staff()) and app.is_member(site_id))
  or (author_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant')
      and app.is_member(site_id)));

create policy report_photos_select on public.report_photos for select to authenticated using (
  exists (select 1 from public.daily_reports r where r.id = report_id));
create policy report_photos_insert on public.report_photos for insert to authenticated with check (
  exists (select 1 from public.daily_reports r where r.id = report_id and
          (r.author_id = (select auth.uid()) or (select app.is_staff())))
  and exists (select 1 from public.photos p where p.id = photo_id));

-- pointages : jamais visibles du client ; compagnon / sous-traitant = les leurs
create policy time_select on public.time_entries for select to authenticated using (
  ((select app.is_staff()) and app.is_member(site_id))
  or (user_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant')));
create policy time_insert on public.time_entries for insert to authenticated with check (
  (select app.my_role()) in ('admin','conducteur','compagnon','sous_traitant')
  and app.is_member(site_id)
  and (user_id = (select auth.uid()) or (select app.is_staff())));
create policy time_update on public.time_entries for update to authenticated using (
  ((select app.is_staff()) and app.is_member(site_id))
  or (user_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant')))
  with check (
  ((select app.is_staff()) and app.is_member(site_id))
  or (user_id = (select auth.uid()) and (select app.my_role()) in ('compagnon','sous_traitant')));

-- messages du portail : le client écrit et relit les siens ; le staff lit
create policy messages_select on public.client_messages for select to authenticated using (
  author_id = (select auth.uid())
  or ((select app.is_staff()) and app.is_member(site_id)));
create policy messages_insert on public.client_messages for insert to authenticated with check (
  author_id = (select auth.uid()) and (select app.my_role()) = 'client' and app.is_member(site_id));

-- journal d'audit : lecture direction uniquement, écriture par triggers
create policy audit_select on public.audit_log for select to authenticated
  using ((select app.is_admin()));

-- ---------- Portail client : vues à colonnes limitées -----------------
-- Les vues s'exécutent avec les droits du propriétaire (contournent la RLS)
-- et appliquent elles-mêmes le filtre client + chantier + publication.
-- Aucune donnée nominative (auteur, assigné), aucun incident, aucun pointage.
create view public.portal_photos with (security_invoker = false) as
  select p.id, p.site_id, p.zone_id, p.storage_path, p.commentaire, p.taken_at
  from public.photos p
  where p.visible_client and not p.archived
    and app.my_role() = 'client' and app.is_member(p.site_id);

create view public.portal_reserves with (security_invoker = false) as
  select r.id, r.site_id, r.zone_id, r.description, r.levee_at
  from public.reserves r
  where r.visible_client and r.statut = 'levee' and not r.archived
    and app.my_role() = 'client' and app.is_member(r.site_id);

create view public.portal_reports with (security_invoker = false) as
  select d.id, d.site_id, d.zone_id, d.report_date, d.meteo, d.travaux_realises
  from public.daily_reports d
  where d.visible_client and not d.archived
    and app.my_role() = 'client' and app.is_member(d.site_id);

-- ---------- Droits ----------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema app from public;
grant execute on all functions in schema app to authenticated;

grant select, insert, update on public.profiles, public.sites, public.zones, public.site_members,
      public.photos, public.reserves, public.daily_reports, public.time_entries to authenticated;
grant select, insert on public.report_photos, public.client_messages to authenticated;
grant select on public.audit_log to authenticated;
grant select on public.portal_photos, public.portal_reserves, public.portal_reports to authenticated;
-- DELETE n'est accordé à personne : archivage uniquement (doublé par le trigger no_delete).
