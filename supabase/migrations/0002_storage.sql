-- Stockage des photos : bucket privé, un dossier par chantier ({site_id}/{uuid}.jpg).
-- Les objets sont immuables (pas de politique update/delete) ; l'accès en lecture
-- suit exactement la visibilité de la table photos (staff/compagnon/sous-traitant)
-- ou de la vue portal_photos (client).
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
  on conflict (id) do nothing;

create policy photos_objects_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'photos'
  and (select app.my_role()) in ('admin','conducteur','compagnon','sous_traitant')
  and app.is_member(app.path_site(name)));

create policy photos_objects_select on storage.objects for select to authenticated using (
  bucket_id = 'photos'
  and (exists (select 1 from public.photos p where p.storage_path = name)
       or exists (select 1 from public.portal_photos pp where pp.storage_path = name)));
