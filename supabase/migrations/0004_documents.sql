-- Documents émis : devis et courriers, numérotés automatiquement.
-- Un document émis ne se modifie ni ne se supprime : une correction = un nouveau document.

create table public.documents (
  id            uuid primary key default gen_random_uuid(),
  type          text not null check (type in ('devis', 'courrier')),
  numero        text not null unique,
  date_doc      date not null default current_date,
  site_id       uuid references public.sites (id),
  destinataire  text not null check (length(destinataire) between 1 and 500),
  objet         text not null check (length(objet) between 1 and 300),
  contenu       jsonb not null default '{}'::jsonb,
  total         numeric(14, 2),
  devise        text not null default 'USD' check (devise in ('USD', 'CDF')),
  created_by    uuid not null default auth.uid() references public.profiles (id),
  created_at    timestamptz not null default now()
);

alter table public.documents enable row level security;
create policy documents_select on public.documents for select to authenticated
  using ((select app.is_staff()));
create policy documents_insert on public.documents for insert to authenticated
  with check ((select app.is_staff()) and created_by = (select auth.uid()));
grant select, insert on public.documents to authenticated;

-- Compteur unique (devis et courriers partagent la même suite de numéros).
create table app.doc_counters (
  cle    text primary key,
  annee  int not null,
  dernier int not null default 0
);
revoke all on app.doc_counters from public, anon, authenticated;

create function public.next_document_number(p_type text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_year int := extract(year from now())::int;
  v_n int;
begin
  if not (select app.is_staff()) then
    raise exception 'Réservé au personnel' using errcode = 'insufficient_privilege';
  end if;
  if p_type not in ('devis', 'courrier') then
    raise exception 'Type de document inconnu';
  end if;
  insert into app.doc_counters (cle, annee, dernier) values ('documents', v_year, 1)
  on conflict (cle) do update
    set dernier = case when app.doc_counters.annee = v_year then app.doc_counters.dernier + 1 else 1 end,
        annee = v_year
  returning dernier into v_n;
  return lpad(v_n::text, 4, '0') || '/R-C/DG/' || v_year;
end $$;
revoke all on function public.next_document_number(text) from public, anon;
grant execute on function public.next_document_number(text) to authenticated;
