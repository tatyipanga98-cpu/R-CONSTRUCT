-- Indexe les clés étrangères utilisées par les jointures et les contrôles RLS.
create index if not exists client_messages_author_id_idx
  on public.client_messages (author_id);
create index if not exists client_messages_site_id_idx
  on public.client_messages (site_id);

create index if not exists daily_reports_author_id_idx
  on public.daily_reports (author_id);
create index if not exists daily_reports_validated_by_idx
  on public.daily_reports (validated_by);
create index if not exists daily_reports_zone_id_site_id_idx
  on public.daily_reports (zone_id, site_id);

create index if not exists photos_author_id_idx
  on public.photos (author_id);
create index if not exists photos_zone_id_site_id_idx
  on public.photos (zone_id, site_id);

create index if not exists report_photos_photo_id_idx
  on public.report_photos (photo_id);

create index if not exists reserves_created_by_idx
  on public.reserves (created_by);
create index if not exists reserves_levee_by_idx
  on public.reserves (levee_by);
create index if not exists reserves_photo_id_idx
  on public.reserves (photo_id);
create index if not exists reserves_zone_id_site_id_idx
  on public.reserves (zone_id, site_id);

create index if not exists site_members_zone_id_site_id_idx
  on public.site_members (zone_id, site_id);

create index if not exists sites_created_by_idx
  on public.sites (created_by);
