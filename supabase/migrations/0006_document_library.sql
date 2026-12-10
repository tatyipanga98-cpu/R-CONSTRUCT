-- Bibliothèque documentaire par chantier.
-- Les versions sont immuables : une nouvelle révision crée une nouvelle ligne.
-- Les documents sont privés et les droits sont appliqués par RLS + Storage.

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null,
  site_id uuid not null references public.sites(id),
  zone_id uuid,
  title text not null check (length(trim(title)) between 2 and 180),
  category text not null check (category in (
    'plan_architecture','plan_technique','devis','contrat','cahier_charges',
    'rapport_technique','facture','autre'
  )),
  description text,
  file_name text not null,
  storage_path text not null unique,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 52428800),
  version_number integer not null check (version_number > 0),
  visible_client boolean not null default false,
  created_by uuid not null default auth.uid() references public.profiles(id),
  created_at timestamptz not null default now(),
  archived boolean not null default false,
  foreign key (zone_id, site_id) references public.zones(id, site_id),
  unique (document_id, version_number)
);

create index documents_site_created_idx
  on public.documents(site_id, created_at desc) where not archived;
create index documents_group_version_idx
  on public.documents(document_id, version_number desc) where not archived;
create index documents_site_category_idx
  on public.documents(site_id, category) where not archived;

alter table public.documents enable row level security;

create policy documents_select on public.documents
  for select to authenticated
  using (
    not archived
    and app.is_member(site_id)
    and ((select app.my_role()) <> 'client' or visible_client)
    and (
      (select app.my_role()) <> 'sous_traitant'
      or (zone_id is not null and app.can_see_zone(site_id, zone_id))
    )
  );

create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    (select app.my_role()) in ('admin','conducteur')
    and app.is_member(site_id)
    and created_by = (select auth.uid())
    and version_number = coalesce((
      select max(d.version_number) + 1
      from public.documents d
      where d.document_id = documents.document_id
    ), 1)
  );

create policy documents_update on public.documents
  for update to authenticated
  using (
    (select app.my_role()) in ('admin','conducteur')
    and app.is_member(site_id)
    and not archived
  )
  with check (
    (select app.my_role()) in ('admin','conducteur')
    and app.is_member(site_id)
  );

create trigger no_delete_documents before delete on public.documents
  for each row execute function app.block_delete();

-- Les métadonnées d'une version sont immuables ; seules publication et archive changent.
create function app.guard_document() returns trigger
language plpgsql set search_path = '' as $guard$
begin
  if tg_op = 'UPDATE' then
    if (new.id, new.document_id, new.site_id, new.zone_id, new.title, new.category,
        new.description, new.file_name, new.storage_path, new.mime_type,
        new.size_bytes, new.version_number, new.created_by, new.created_at)
       is distinct from
       (old.id, old.document_id, old.site_id, old.zone_id, old.title, old.category,
        old.description, old.file_name, old.storage_path, old.mime_type,
        old.size_bytes, old.version_number, old.created_by, old.created_at) then
      raise exception 'Les métadonnées et le fichier d’une version sont immuables ; créez une nouvelle version'
        using errcode = 'insufficient_privilege';
    end if;
    if old.archived and not new.archived then
      raise exception 'Un document archivé ne peut pas être restauré directement'
        using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $guard$;

create trigger guard_documents before update on public.documents
  for each row execute function app.guard_document();

create trigger audit_documents after insert or update on public.documents
  for each row execute function app.audit('title','category','visible_client','archived','version_number');

grant select, insert, update on public.documents to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 52428800,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel.sheet.macroEnabled.12',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/jpeg','image/png','image/webp',
    'application/acad','application/x-autocad','application/octet-stream'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy documents_objects_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (select app.my_role()) in ('admin','conducteur')
    and app.is_member(app.path_site(name))
    and (
      lower(name) like '%.pdf' or lower(name) like '%.doc' or lower(name) like '%.docx'
      or lower(name) like '%.xls' or lower(name) like '%.xlsx' or lower(name) like '%.xlsm'
      or lower(name) like '%.ppt' or lower(name) like '%.pptx'
      or lower(name) like '%.jpg' or lower(name) like '%.jpeg'
      or lower(name) like '%.png' or lower(name) like '%.webp'
      or lower(name) like '%.dwg' or lower(name) like '%.dxf'
    )
  );

create policy documents_objects_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'documents'
    and exists (
      select 1 from public.documents d
      where d.storage_path = name and not d.archived
    )
  );
