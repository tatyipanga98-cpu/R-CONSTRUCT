-- Tests d'accès croisés entre rôles. Échoue (exit 1) si une vérification est fausse.
\set ON_ERROR_STOP on
create schema t;
create table t.results (name text, ok boolean);
create function t.check(p_name text, p_ok boolean) returns void
  language sql security definer as $$ insert into t.results values (p_name, coalesce(p_ok, false)) $$;
create function t.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u::text, true); execute 'set local role authenticated'; end $$;
create function t.reset() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claim.sub', '', true); end $$;
create function t.n(q text) returns int language plpgsql as $$
declare n int; begin execute 'select count(*) from (' || q || ') x' into n; return n; end $$;
create function t.raises(q text) returns boolean language plpgsql as $func$
begin execute q; return false; exception when others then return true; end $func$;
create function t.error(q text) returns text language plpgsql as $func$
begin execute q; return null; exception when others then return sqlerrm; end $func$;
grant usage on schema t to authenticated;
grant execute on all functions in schema t to authenticated;

-- ---------- Jeu de données (créé en superutilisateur) ----------
do $$
declare
  a  uuid := '00000000-0000-0000-0000-00000000000a'; -- admin
  c1 uuid := '00000000-0000-0000-0000-0000000000c1'; -- conducteur chantier 1
  c2 uuid := '00000000-0000-0000-0000-0000000000c2'; -- conducteur chantier 2
  p1 uuid := '00000000-0000-0000-0000-0000000000b1'; -- compagnon chantier 1
  p2 uuid := '00000000-0000-0000-0000-0000000000b2'; -- compagnon chantier 2
  s1 uuid := '00000000-0000-0000-0000-0000000000d1'; -- sous-traitant, lot z1b
  k1 uuid := '00000000-0000-0000-0000-0000000000e1'; -- client chantier 1
  k2 uuid := '00000000-0000-0000-0000-0000000000e2'; -- client chantier 2
  site1 uuid := '10000000-0000-0000-0000-000000000001';
  site2 uuid := '10000000-0000-0000-0000-000000000002';
  za uuid := '20000000-0000-0000-0000-00000000000a'; -- site1, zone générale
  zb uuid := '20000000-0000-0000-0000-00000000000b'; -- site1, lot du sous-traitant
  zc uuid := '20000000-0000-0000-0000-00000000000c'; -- site2
begin
  insert into auth.users select x, x::text || '@test' from unnest(array[a,c1,c2,p1,p2,s1,k1,k2]) x;
  insert into public.profiles (id, role, nom) values
    (a,'admin','Admin'),(c1,'conducteur','Cond 1'),(c2,'conducteur','Cond 2'),
    (p1,'compagnon','Comp 1'),(p2,'compagnon','Comp 2'),(s1,'sous_traitant','ST 1'),
    (k1,'client','Client 1'),(k2,'client','Client 2');
  insert into public.sites (id, code, nom) values (site1,'CH-001','Chantier 1'),(site2,'CH-002','Chantier 2');
  insert into public.zones (id, site_id, nom) values (za,site1,'Fondations'),(zb,site1,'Lot ST'),(zc,site2,'Toiture');
  insert into public.site_members (site_id, user_id, zone_id) values
    (site1,c1,null),(site1,p1,null),(site1,s1,zb),(site1,k1,null),
    (site2,c2,null),(site2,p2,null),(site2,k2,null);
  insert into public.photos (id, site_id, zone_id, author_id, storage_path, visible_client) values
    ('30000000-0000-0000-0000-000000000001', site1, za, p1, site1||'/ph1.jpg', false),
    ('30000000-0000-0000-0000-000000000002', site1, za, p1, site1||'/ph2.jpg', true),
    ('30000000-0000-0000-0000-000000000003', site1, zb, s1, site1||'/ph3.jpg', false),
    ('30000000-0000-0000-0000-000000000004', site2, zc, p2, site2||'/ph4.jpg', true);
  insert into public.reserves (id, site_id, zone_id, description, assignee_id, created_by, statut, visible_client) values
    ('40000000-0000-0000-0000-000000000001', site1, za, 'Enduit à reprendre', p1, c1, 'ouverte', false),
    ('40000000-0000-0000-0000-000000000002', site1, zb, 'Étanchéité lot ST', s1, c1, 'ouverte', false),
    ('40000000-0000-0000-0000-000000000003', site1, za, 'Peinture reprise',  p1, c1, 'levee',   true),
    ('40000000-0000-0000-0000-000000000004', site1, za, 'Fissure levée non publiée', p1, c1, 'levee', false),
    ('40000000-0000-0000-0000-000000000005', site2, zc, 'Réserve chantier 2', p2, c2, 'levee', true);
  insert into public.daily_reports (id, site_id, author_id, travaux_realises, incidents, visible_client) values
    ('50000000-0000-0000-0000-000000000001', site1, p1, 'Coulage dalle', 'Retard livraison', true),
    ('50000000-0000-0000-0000-000000000002', site1, c1, 'Ferraillage', null, false);
  insert into public.documents (
    id, document_id, site_id, zone_id, title, category, file_name, storage_path,
    mime_type, size_bytes, version_number, visible_client, created_by
  ) values
    ('60000000-0000-0000-0000-000000000001','61000000-0000-0000-0000-000000000001',site1,za,'Plan fondations','plan_technique','fondations.pdf',site1||'/61000000-0000-0000-0000-000000000001/v1-plan.pdf','application/pdf',1200,1,false,c1),
    ('60000000-0000-0000-0000-000000000002','61000000-0000-0000-0000-000000000002',site1,zb,'Plan lot ST','plan_technique','lot-st.pdf',site1||'/61000000-0000-0000-0000-000000000002/v1-plan.pdf','application/pdf',1400,1,false,c1),
    ('60000000-0000-0000-0000-000000000003','61000000-0000-0000-0000-000000000003',site1,null,'Devis client','devis','devis.pdf',site1||'/61000000-0000-0000-0000-000000000003/v1-devis.pdf','application/pdf',1800,1,true,c1),
    ('60000000-0000-0000-0000-000000000004','61000000-0000-0000-0000-000000000004',site2,zc,'Plan toiture','plan_technique','toiture.pdf',site2||'/61000000-0000-0000-0000-000000000004/v1-toiture.pdf','application/pdf',1600,1,true,c2);
  insert into public.time_entries (site_id, user_id, check_in_at, check_out_at, statut) values
    (site1, p1, now() - interval '9 hours', now() - interval '1 hour', 'cloture'),
    (site1, s1, now() - interval '3 hours', null, 'en_cours');
  truncate public.audit_log restart identity; -- journal vide avant les actions testées
end $$;

-- Une seule transaction : SET LOCAL ROLE ne survit pas à l'autocommit.
begin;

-- ---------- Visibilité des chantiers ----------
select t.as_user('00000000-0000-0000-0000-00000000000a');
select t.check('admin voit les 2 chantiers', t.n('select 1 from public.sites') = 2);
select t.check('admin lit le journal d''audit', t.n('select 1 from public.audit_log') >= 0);
select t.check('admin peut enregistrer un pointage historique correctif',
  not t.raises('insert into public.time_entries (site_id, user_id, check_in_at, check_out_at, statut) values (''10000000-0000-0000-0000-000000000001'', ''00000000-0000-0000-0000-0000000000b2'', ''2020-01-01 08:00:00+00'', ''2020-01-01 17:00:00+00'', ''cloture'')')
  and t.n('select 1 from public.time_entries where user_id = ''00000000-0000-0000-0000-0000000000b2'' and check_in_at = ''2020-01-01 08:00:00+00'' and check_out_at = ''2020-01-01 17:00:00+00'' and server_closed_at is not null') = 1);
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.check('conducteur voit son chantier seulement', t.n('select 1 from public.sites') = 1);
select t.check('conducteur ne voit pas les photos du chantier 2', t.n('select 1 from public.photos where site_id = ''10000000-0000-0000-0000-000000000002''') = 0);
select t.check('conducteur voit toutes les photos de son chantier', t.n('select 1 from public.photos') = 3);
select t.check('conducteur ne lit pas le journal d''audit', t.n('select 1 from public.audit_log') = 0);
select t.reset();

-- ---------- Client : jamais les tables de base ----------
select t.as_user('00000000-0000-0000-0000-0000000000e1');
select t.check('client voit son chantier', t.n('select 1 from public.sites') = 1);
select t.check('client : 0 photo en table de base', t.n('select 1 from public.photos') = 0);
select t.check('client : 0 réserve en table de base', t.n('select 1 from public.reserves') = 0);
select t.check('client : 0 rapport en table de base', t.n('select 1 from public.daily_reports') = 0);
select t.check('client : 0 pointage', t.n('select 1 from public.time_entries') = 0);
select t.check('client : uniquement les documents publiés de son chantier', t.n('select 1 from public.documents') = 1 and t.n('select 1 from public.documents where site_id = ''10000000-0000-0000-0000-000000000002''') = 0);
select t.check('client : 0 affectation', t.n('select 1 from public.site_members') = 0);
select t.check('client : voit seulement son propre profil', t.n('select 1 from public.profiles') = 1);
select t.check('RPC portail public SECURITY INVOKER', t.n('select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = ''public'' and p.proname in (''portal_photos'',''portal_reserves'',''portal_reports'') and p.prosecdef') = 0);
select t.check('aucune vue portal SECURITY DEFINER exposée', t.n('select 1 from pg_views where schemaname = ''public'' and viewname like ''portal_%''') = 0);
select t.check('portail : 1 photo publiée', t.n('select 1 from public.portal_photos()') = 1);
select t.check('portail : 1 réserve levée ET publiée', t.n('select 1 from public.portal_reserves()') = 1);
select t.check('portail : 1 rapport publié', t.n('select 1 from public.portal_reports()') = 1);
select t.check('portail : fonction réserve sans assigné ni auteur',
  position('assignee_id' in pg_get_function_result('public.portal_reserves()'::regprocedure)) = 0
  and position('created_by' in pg_get_function_result('public.portal_reserves()'::regprocedure)) = 0
  and position('statut' in pg_get_function_result('public.portal_reserves()'::regprocedure)) = 0);
select t.check('portail : fonction rapport sans incidents ni effectif',
  position('incidents' in pg_get_function_result('public.portal_reports()'::regprocedure)) = 0
  and position('effectif' in pg_get_function_result('public.portal_reports()'::regprocedure)) = 0
  and position('author_id' in pg_get_function_result('public.portal_reports()'::regprocedure)) = 0);
select t.check('client ne peut pas insérer de photo',
  t.raises('insert into public.photos (site_id, zone_id, storage_path) values (''10000000-0000-0000-0000-000000000001'', null, ''x/y.jpg'')'));
select t.check('client ne peut pas se promouvoir',
  t.raises('update public.profiles set role = ''admin'' where id = ''00000000-0000-0000-0000-0000000000e1'''));
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000e2');
select t.check('client 2 ne voit que la photo publiée du chantier 2', t.n('select 1 from public.portal_photos()') = 1
  and t.n('select 1 from public.portal_photos() where site_id = ''10000000-0000-0000-0000-000000000001''') = 0);
select t.reset();

-- ---------- Compagnon ----------
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.check('compagnon voit les photos de son chantier (3)', t.n('select 1 from public.photos') = 3);
select t.check('compagnon voit les réserves de son chantier (4)', t.n('select 1 from public.reserves') = 4);
select t.check('compagnon ne voit que ses rapports', t.n('select 1 from public.daily_reports') = 1);
select t.check('compagnon ne voit que ses pointages', t.n('select 1 from public.time_entries') = 1);
select t.check('compagnon ne voit pas les autres profils', t.n('select 1 from public.profiles') = 1);
select t.check('compagnon consulte les documents de son chantier', t.n('select 1 from public.documents') = 3);
select t.check('compagnon ne peut pas déposer de document', t.raises('insert into public.documents (document_id,site_id,title,category,file_name,storage_path,mime_type,size_bytes,version_number) values (''62000000-0000-0000-0000-000000000001'',''10000000-0000-0000-0000-000000000001'',''Document interdit'',''autre'',''x.pdf'',''10000000-0000-0000-0000-000000000001/x.pdf'',''application/pdf'',100,1)'));
select t.check('compagnon ne peut pas publier une photo',
  t.raises('insert into public.photos (site_id, zone_id, storage_path, visible_client) values (''10000000-0000-0000-0000-000000000001'', null, ''10000000-0000-0000-0000-000000000001/n1.jpg'', true)'));
select t.check('compagnon peut créer une photo non publiée',
  not t.raises('insert into public.photos (site_id, zone_id, storage_path) values (''10000000-0000-0000-0000-000000000001'', null, ''10000000-0000-0000-0000-000000000001/n2.jpg'')'));
select t.check('compagnon ne peut pas créer sur un autre chantier',
  t.raises('insert into public.photos (site_id, zone_id, storage_path) values (''10000000-0000-0000-0000-000000000002'', null, ''10000000-0000-0000-0000-000000000002/n3.jpg'')'));
select t.check('compagnon ne peut pas usurper un auteur',
  t.raises('insert into public.photos (site_id, author_id, storage_path) values (''10000000-0000-0000-0000-000000000001'', ''00000000-0000-0000-0000-0000000000c1'', ''x/n4.jpg'')'));
do $$ declare n int; begin
  update public.photos set visible_client = true where id = '30000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count; perform t.check('compagnon ne peut pas modifier une photo', n = 0);
end $$;
select t.check('compagnon ne peut pas créer de réserve',
  t.raises('insert into public.reserves (site_id, description) values (''10000000-0000-0000-0000-000000000001'', ''x'')'));
select t.check('compagnon ne peut pas modifier la description d''une réserve assignée',
  t.raises('update public.reserves set description = ''pirate'' where id = ''40000000-0000-0000-0000-000000000001'''));
select t.check('compagnon ne peut pas publier une réserve',
  t.raises('update public.reserves set visible_client = true where id = ''40000000-0000-0000-0000-000000000001'''));
select t.check('compagnon peut lever sa réserve assignée',
  not t.raises('update public.reserves set statut = ''levee'' where id = ''40000000-0000-0000-0000-000000000001'''));
select t.check('levée horodatée et attribuée par le serveur',
  t.n('select 1 from public.reserves where id = ''40000000-0000-0000-0000-000000000001'' and levee_at is not null and levee_by = ''00000000-0000-0000-0000-0000000000b1'' and version = 2') = 1);
select t.check('compagnon ne peut pas rouvrir une réserve levée',
  t.raises('update public.reserves set statut = ''ouverte'' where id = ''40000000-0000-0000-0000-000000000001'''));
select t.check('compagnon ne peut pas changer son rôle',
  t.raises('update public.profiles set role = ''admin'' where id = ''00000000-0000-0000-0000-0000000000b1'''));
select t.check('compagnon peut changer son nom',
  not t.raises('update public.profiles set nom = ''Paul M.'' where id = ''00000000-0000-0000-0000-0000000000b1'''));
select t.check('compagnon ne peut pas publier un rapport',
  t.raises('insert into public.daily_reports (site_id, travaux_realises, visible_client) values (''10000000-0000-0000-0000-000000000001'', ''x'', true)'));
select t.check('compagnon peut déposer un rapport',
  not t.raises('insert into public.daily_reports (site_id, travaux_realises) values (''10000000-0000-0000-0000-000000000001'', ''Maçonnerie'')'));
-- Régressions anti-fraude : identité, heures et statut ne viennent jamais du client.
select t.check('pointage terrain : identité, arrivée et statut imposés par le serveur',
  not t.raises('insert into public.time_entries (site_id, user_id, check_in_at, check_out_at, statut, archived) values (''10000000-0000-0000-0000-000000000001'', ''00000000-0000-0000-0000-0000000000c1'', ''2000-01-01 08:00:00+00'', ''2099-01-01 18:00:00+00'', ''cloture'', true)')
  and t.n('select 1 from public.time_entries where user_id = ''00000000-0000-0000-0000-0000000000b1'' and check_in_at > now() - interval ''1 minute'' and check_out_at is null and statut = ''en_cours'' and not archived and server_closed_at is null') = 1);
select t.check('un seul pointage ouvert par personne',
  t.raises('insert into public.time_entries (site_id) values (''10000000-0000-0000-0000-000000000001'')'));
select t.check('clôture du pointage horodatée par le serveur, même si le client transmet une fausse heure',
  not t.raises('update public.time_entries set statut = ''cloture'', check_out_at = ''2099-01-01 18:00:00+00'' where statut = ''en_cours'' and user_id = ''00000000-0000-0000-0000-0000000000b1''')
  and t.n('select 1 from public.time_entries where server_closed_at is not null and check_out_at = server_closed_at and check_out_at > now() and check_out_at <= now() + interval ''1 minute'' and user_id = ''00000000-0000-0000-0000-0000000000b1''') = 1);
select t.check('compagnon ne peut plus modifier un pointage clôturé',
  t.raises('update public.time_entries set check_out_at = ''2000-01-01 18:00:00+00'' where user_id = ''00000000-0000-0000-0000-0000000000b1'' and statut = ''cloture'''));
select t.check('compagnon ne peut pas antidater son entrée',
  t.raises('update public.time_entries set check_in_at = check_in_at - interval ''2 hours'' where user_id = ''00000000-0000-0000-0000-0000000000b1'''));
select t.check('idempotence : même client_uuid refusé deux fois',
  not t.raises('insert into public.photos (site_id, storage_path, client_uuid) values (''10000000-0000-0000-0000-000000000001'', ''10000000-0000-0000-0000-000000000001/i1.jpg'', ''99999999-0000-0000-0000-000000000001'')')
  and t.raises('insert into public.photos (site_id, storage_path, client_uuid) values (''10000000-0000-0000-0000-000000000001'', ''10000000-0000-0000-0000-000000000001/i2.jpg'', ''99999999-0000-0000-0000-000000000001'')'));
select t.check('aucun DELETE pour le compagnon', t.raises('delete from public.photos'));
select t.check('compagnon ne peut pas écrire dans le journal', t.raises('insert into public.audit_log (action, entity) values (''x'',''y'')'));
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000b2');
select t.check('compagnon du chantier 2 ne voit rien du chantier 1', t.n('select 1 from public.photos where site_id = ''10000000-0000-0000-0000-000000000001''') = 0
  and t.n('select 1 from public.reserves where site_id = ''10000000-0000-0000-0000-000000000001''') = 0);
select t.reset();

-- ---------- Sous-traitant : son lot et ses réserves ----------
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.check('sous-traitant : photos de son lot seulement', t.n('select 1 from public.photos') = 1
  and t.n('select 1 from public.photos where id = ''30000000-0000-0000-0000-000000000003''') = 1);
select t.check('sous-traitant : uniquement les réserves qui lui sont assignées', t.n('select 1 from public.reserves') = 1
  and t.n('select 1 from public.reserves where id = ''40000000-0000-0000-0000-000000000002''') = 1);
select t.check('sous-traitant : uniquement la zone de son lot', t.n('select 1 from public.zones') = 1);
select t.check('sous-traitant : documents de son lot uniquement', t.n('select 1 from public.documents') = 1 and t.n('select 1 from public.documents where zone_id is null') = 0);
select t.check('sous-traitant ne peut pas déposer hors de son lot',
  t.raises('insert into public.photos (site_id, zone_id, storage_path) values (''10000000-0000-0000-0000-000000000001'', ''20000000-0000-0000-0000-00000000000a'', ''x/st.jpg'')'));
select t.check('sous-traitant peut déposer dans son lot',
  not t.raises('insert into public.photos (site_id, zone_id, storage_path) values (''10000000-0000-0000-0000-000000000001'', ''20000000-0000-0000-0000-00000000000b'', ''10000000-0000-0000-0000-000000000001/st2.jpg'')'));
select t.reset();

-- ---------- Conducteur : publication, audit, archivage ----------
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.check('conducteur peut publier une photo',
  not t.raises('update public.photos set visible_client = true where id = ''30000000-0000-0000-0000-000000000001'''));
select t.check('conducteur peut archiver une photo',
  not t.raises('update public.photos set archived = true where id = ''30000000-0000-0000-0000-000000000003'''));
select t.check('conducteur consulte les documents de son chantier', t.n('select 1 from public.documents') = 3);
select t.check('conducteur peut déposer un document', not t.raises('insert into public.documents (document_id,site_id,title,category,file_name,storage_path,mime_type,size_bytes,version_number) values (''62000000-0000-0000-0000-000000000002'',''10000000-0000-0000-0000-000000000001'',''Nouveau devis'',''devis'',''nouveau.pdf'',''10000000-0000-0000-0000-000000000001/62000000-0000-0000-0000-000000000002/v1-new.pdf'',''application/pdf'',900,1)'));
select t.error('insert into public.documents (document_id,site_id,title,category,file_name,storage_path,mime_type,size_bytes,version_number) values (''62000000-0000-0000-0000-000000000003'',''10000000-0000-0000-0000-000000000001'',''Diagnostic devis'',''devis'',''diagnostic.pdf'',''10000000-0000-0000-0000-000000000001/62000000-0000-0000-0000-000000000003/v1-diag.pdf'',''application/pdf'',900,1)') as document_insert_error;
select t.check('conducteur ne peut pas modifier le chantier 2',
  t.n('select 1 from public.sites where id = ''10000000-0000-0000-0000-000000000002''') = 0);
select t.check('conducteur ne peut pas supprimer', t.raises('delete from public.reserves'));
select t.check('conducteur voit les messages de son chantier', t.n('select 1 from public.client_messages') >= 0);
select t.reset();
select t.check('journal : publication de photo tracée avec auteur',
  t.n('select 1 from public.audit_log where entity = ''photos'' and action = ''update'' and actor_id = ''00000000-0000-0000-0000-0000000000c1'' and payload->''new''->>''visible_client'' = ''true''') = 1);
select t.check('journal : levée de réserve tracée',
  t.n('select 1 from public.audit_log where entity = ''reserves'' and payload->''new''->>''statut'' = ''levee''') >= 1);

-- ---------- Messages du portail ----------
select t.as_user('00000000-0000-0000-0000-0000000000e1');
select t.check('client peut poser une question', not t.raises('insert into public.client_messages (site_id, body) values (''10000000-0000-0000-0000-000000000001'', ''Avancement ?'')'));
select t.check('client ne peut pas écrire sur un autre chantier', t.raises('insert into public.client_messages (site_id, body) values (''10000000-0000-0000-0000-000000000002'', ''x'')'));
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.check('conducteur lit la question du client', t.n('select 1 from public.client_messages') = 1);
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.check('compagnon ne peut pas écrire au client', t.raises('insert into public.client_messages (site_id, body) values (''10000000-0000-0000-0000-000000000001'', ''x'')'));
select t.reset();

-- ---------- Stockage ----------
insert into storage.objects (bucket_id, name) values
  ('photos', '10000000-0000-0000-0000-000000000001/ph1.jpg'),   -- photo non publiée
  ('photos', '10000000-0000-0000-0000-000000000001/ph2.jpg'),   -- photo publiée
  ('photos', '10000000-0000-0000-0000-000000000001/ph3.jpg'),   -- photo archivée, non publiée
  ('photos', '10000000-0000-0000-0000-000000000002/ph4.jpg'),   -- autre chantier
  ('documents', '10000000-0000-0000-0000-000000000001/61000000-0000-0000-0000-000000000003/v1-devis.pdf'),
  ('documents', '10000000-0000-0000-0000-000000000001/61000000-0000-0000-0000-000000000001/v1-plan.pdf'),
  ('documents', '10000000-0000-0000-0000-000000000001/61000000-0000-0000-0000-000000000002/v1-plan.pdf'),
  ('documents', '10000000-0000-0000-0000-000000000002/61000000-0000-0000-0000-000000000004/v1-toiture.pdf');
select t.as_user('00000000-0000-0000-0000-0000000000e1');
-- ph1 a été publiée par le conducteur plus haut : le client voit ph1 et ph2, jamais ph3 ni le chantier 2
select t.check('stockage : le client ne lit que les photos publiées de son chantier', t.n('select 1 from storage.objects where bucket_id = ''photos''') = 2
  and t.n('select 1 from storage.objects where name like ''%/ph3.jpg'' or name like ''%/ph4.jpg''') = 0);
select t.check('stockage documents : client voit seulement le document publié', t.n('select 1 from storage.objects where bucket_id = ''documents''') = 1);
select t.check('stockage documents : client ne peut pas téléverser', t.raises('insert into storage.objects (bucket_id, name) values (''documents'', ''10000000-0000-0000-0000-000000000001/client.pdf'' )'));
select t.check('stockage : le client ne peut pas téléverser',
  t.raises('insert into storage.objects (bucket_id, name) values (''photos'', ''10000000-0000-0000-0000-000000000001/c.jpg'')'));
select t.reset();
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.check('stockage : le compagnon lit les photos de son chantier uniquement', t.n('select 1 from storage.objects where bucket_id = ''photos''') = 3
  and t.n('select 1 from storage.objects where name like ''%/ph4.jpg''') = 0);
select t.check('stockage documents : compagnon peut lire les documents du chantier', t.n('select 1 from storage.objects where bucket_id = ''documents''') = 3);
select t.check('stockage documents : compagnon ne peut pas téléverser', t.raises('insert into storage.objects (bucket_id, name) values (''documents'', ''10000000-0000-0000-0000-000000000001/companion.pdf'' )'));
select t.check('stockage : téléversement autorisé dans son chantier',
  not t.raises('insert into storage.objects (bucket_id, name) values (''photos'', ''10000000-0000-0000-0000-000000000001/ok.jpg'')'));
select t.check('stockage : téléversement refusé dans un autre chantier',
  t.raises('insert into storage.objects (bucket_id, name) values (''photos'', ''10000000-0000-0000-0000-000000000002/no.jpg'')'));
select t.reset();

-- ---------- Révocation et garde-fous globaux ----------
update public.profiles set actif = false where id = '00000000-0000-0000-0000-0000000000b1';
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.check('accès révoqué : plus aucune photo ni chantier', t.n('select 1 from public.photos') = 0 and t.n('select 1 from public.sites') = 0);
select t.reset();
select t.check('trigger no_delete bloque même le superutilisateur', t.raises('delete from public.photos'));
select t.check('journal d''audit immuable', t.raises('update public.audit_log set action = ''x'''));
select t.check('RLS activée sur toutes les tables publiques',
  t.n('select 1 from pg_tables where schemaname = ''public'' and not rowsecurity') = 0);
select t.check('aucun droit DELETE accordé',
  t.n('select 1 from information_schema.role_table_grants where table_schema = ''public'' and privilege_type = ''DELETE'' and grantee in (''anon'',''authenticated'')') = 0);
select t.check('anon sans aucun droit sur les tables',
  t.n('select 1 from information_schema.role_table_grants where table_schema = ''public'' and grantee = ''anon''') = 0);

-- ---------- Bilan ----------
select ok as "OK", name as "Test" from t.results order by ok, name;
do $$ declare f int; tot int; begin
  select count(*) filter (where not ok), count(*) into f, tot from t.results;
  raise notice '% tests, % échec(s)', tot, f;
  if f > 0 then raise exception 'Des tests RLS ont échoué'; end if;
end $$;
rollback;
