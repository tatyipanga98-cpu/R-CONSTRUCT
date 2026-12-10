-- Durcissement anti-fraude des pointages.
-- Les heures d'arrivée et de départ des utilisateurs terrain sont imposées par PostgreSQL.
create or replace function app.guard_time_entry() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_server_time timestamptz;
begin
  if tg_op = 'INSERT' then
    v_server_time := clock_timestamp();
    new.server_recorded_at := v_server_time;

    if auth.uid() is not null and not app.is_staff() then
      -- Un utilisateur terrain ne peut ni choisir l'identité ni antidater son entrée,
      -- ni créer directement un pointage clôturé ou archivé.
      new.user_id := auth.uid();
      new.check_in_at := v_server_time;
      new.check_out_at := null;
      new.statut := 'en_cours';
      new.archived := false;
      new.server_closed_at := null;
    else
      -- Les créations administratives restent possibles, mais l'horodatage serveur
      -- ne peut jamais être fourni par le client.
      if new.statut = 'cloture' then
        new.server_closed_at := v_server_time;
        new.check_out_at := coalesce(new.check_out_at, v_server_time);
      else
        new.server_closed_at := null;
      end if;
    end if;
    return new;
  end if;

  if auth.uid() is not null and not app.is_staff() then
    if old.statut = 'cloture' then
      raise exception 'Un pointage clôturé ne peut plus être modifié'
        using errcode = 'insufficient_privilege';
    end if;

    if (new.site_id, new.user_id, new.check_in_at, new.latitude_in, new.longitude_in,
        new.server_recorded_at, new.archived, new.client_uuid)
       is distinct from
       (old.site_id, old.user_id, old.check_in_at, old.latitude_in, old.longitude_in,
        old.server_recorded_at, old.archived, old.client_uuid) then
      raise exception 'Les données initiales du pointage sont immuables'
        using errcode = 'insufficient_privilege';
    end if;

    if new.statut <> 'cloture' then
      raise exception 'Seule la clôture du pointage est autorisée'
        using errcode = 'insufficient_privilege';
    end if;

    -- L'heure de sortie vient du serveur, même si le client transmet une autre valeur.
    v_server_time := clock_timestamp();
    new.check_out_at := v_server_time;
    new.server_closed_at := v_server_time;
    return new;
  end if;

  -- Les responsables peuvent corriger les données métier ; les horodatages
  -- de référence restent générés et conservés par le serveur.
  new.server_recorded_at := old.server_recorded_at;
  if new.statut = 'cloture' and old.statut <> 'cloture' then
    v_server_time := clock_timestamp();
    new.server_closed_at := v_server_time;
    new.check_out_at := coalesce(new.check_out_at, v_server_time);
  else
    new.server_closed_at := old.server_closed_at;
  end if;
  return new;
end $$;
