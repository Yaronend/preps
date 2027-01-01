-- Accès privé aux cours de Preps. À exécuter une fois dans l'éditeur SQL de Supabase.
-- Les tables sont fermées (RLS sans aucune règle) : tout passe par les fonctions ci-dessous.
-- Remplacer avant exécution : :EMAIL (compte propriétaire), :DATE (inscrits avant = autorisés),
-- :HASH (sha-256 hexadécimal du jeton de publication). Ne jamais mettre ces valeurs dans ce dépôt public.
begin;

create table if not exists public.cours_acces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  statut text not null check (statut in ('autorise','refuse')),
  proprietaire boolean not null default false,
  maj timestamptz not null default now()
);
create table if not exists public.cours_versions (
  id bigint generated always as identity primary key,
  version text not null unique,
  contenu text not null,
  note text not null default '',
  cree_le timestamptz not null default now()
);
alter table public.cours_versions alter column contenu set storage external;
create table if not exists public.cours_jetons (
  hash text primary key,
  nom text not null,
  cree_le timestamptz not null default now()
);
alter table public.cours_acces enable row level security;
alter table public.cours_versions enable row level security;
alter table public.cours_jetons enable row level security;
revoke all on public.cours_acces, public.cours_versions, public.cours_jetons from public, anon, authenticated;

-- Qui suis-je ? Statut du compte connecté, version des cours, et pour le propriétaire le nombre de demandes.
create or replace function public.cours_mon_acces() returns json
language plpgsql stable security definer set search_path = '' as $$
declare a public.cours_acces;
begin
  if auth.uid() is null then raise exception 'connexion requise' using errcode = '42501'; end if;
  select * into a from public.cours_acces where user_id = auth.uid();
  return json_build_object(
    'statut', coalesce(a.statut, 'attente'),
    'proprietaire', coalesce(a.proprietaire, false),
    'version', case when a.statut = 'autorise' then (select version from public.cours_versions order by id desc limit 1) end,
    'demandes', case when a.proprietaire then (select count(*) from auth.users u
      where not exists (select 1 from public.cours_acces c where c.user_id = u.id)) else 0 end);
end $$;

create or replace function public.cours_autorise() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cours_acces where user_id = auth.uid() and statut = 'autorise') $$;

create or replace function public.cours_telecharger() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cours_autorise() then raise exception 'accès non autorisé' using errcode = '42501'; end if;
  return (select json_build_object('version', version, 'contenu', contenu)
    from public.cours_versions order by id desc limit 1);
end $$;

create or replace function public.cours_est_proprietaire() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cours_acces where user_id = auth.uid() and proprietaire) $$;

create or replace function public.cours_comptes() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cours_est_proprietaire() then raise exception 'réservé au propriétaire' using errcode = '42501'; end if;
  return (select coalesce(json_agg(json_build_object(
      'id', u.id, 'email', u.email, 'pseudo', coalesce(p.pseudo, u.raw_user_meta_data->>'pseudo', ''),
      'inscrit_le', u.created_at, 'statut', coalesce(a.statut, 'attente'), 'proprietaire', coalesce(a.proprietaire, false))
      order by u.created_at desc), '[]'::json)
    from auth.users u
    left join public.cours_acces a on a.user_id = u.id
    left join public.profiles p on p.id = u.id);
end $$;

create or replace function public.cours_autoriser(p_user uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cours_est_proprietaire() then raise exception 'réservé au propriétaire' using errcode = '42501'; end if;
  insert into public.cours_acces (user_id, statut) values (p_user, case when p_oui then 'autorise' else 'refuse' end)
  on conflict (user_id) do update set statut = excluded.statut, maj = now()
    where not public.cours_acces.proprietaire;
end $$;

-- Publication par les outils (jeton secret, seul son hachage est gardé ici).
create or replace function public.cours_jeton_ok(p_jeton text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cours_jetons
    where hash = encode(sha256(convert_to(coalesce(p_jeton, ''), 'UTF8')), 'hex')) $$;

create or replace function public.cours_source(p_jeton text) returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cours_jeton_ok(p_jeton) then raise exception 'jeton refusé' using errcode = '42501'; end if;
  return (select json_build_object('version', version, 'contenu', contenu)
    from public.cours_versions order by id desc limit 1);
end $$;

-- p_base = version lue avant modification : refuse d'écraser le travail publié entre-temps.
-- 15 s pour cette fonction seulement : les cours pèsent plusieurs Mo et le rôle anon est limité à 3 s.
create or replace function public.cours_publier(p_jeton text, p_base text, p_version text, p_contenu text, p_note text)
returns text language plpgsql security definer set search_path = '' set statement_timeout = '15s' as $$
declare actuelle text;
begin
  if not public.cours_jeton_ok(p_jeton) then raise exception 'jeton refusé' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(727274);
  select version into actuelle from public.cours_versions order by id desc limit 1;
  if actuelle is distinct from p_base then
    raise exception 'version dépassée : la version en ligne est %', actuelle using errcode = 'P0001'; end if;
  if length(coalesce(p_contenu, '')) < 1000 then raise exception 'contenu vide' using errcode = 'P0001'; end if;
  insert into public.cours_versions (version, contenu, note) values (p_version, p_contenu, coalesce(p_note, ''));
  delete from public.cours_versions where id not in (select id from public.cours_versions order by id desc limit 10);
  return p_version;
end $$;

revoke all on function public.cours_mon_acces(), public.cours_autorise(), public.cours_telecharger(),
  public.cours_est_proprietaire(), public.cours_comptes(), public.cours_autoriser(uuid, boolean),
  public.cours_jeton_ok(text), public.cours_source(text), public.cours_publier(text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.cours_mon_acces(), public.cours_autorise(), public.cours_telecharger(),
  public.cours_comptes(), public.cours_autoriser(uuid, boolean) to authenticated;
grant execute on function public.cours_source(text), public.cours_publier(text, text, text, text, text) to anon, authenticated;

-- Contenu personnel partagé par le propriétaire : réservé aux comptes autorisés (était lisible par tous).
drop policy if exists "partage lecture" on public.contenu_partage;
create policy "partage lecture" on public.contenu_partage for select to authenticated using ((select public.cours_autorise()));

-- Copies complètes des cours envoyées pour Noopy : la table était lisible et modifiable par tous.
-- Elle est fermée ; l'appli écrit par cette fonction, Noopy lit toujours par noopy_snapshot_get et son code.
drop policy if exists "snapshot ecriture" on public.noopy_snapshot;
revoke all on public.noopy_snapshot from anon, authenticated;
create or replace function public.cours_instantane(p_device text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cours_autorise() then raise exception 'accès non autorisé' using errcode = '42501'; end if;
  if char_length(coalesce(p_device, '')) < 8 then raise exception 'appareil invalide' using errcode = 'P0001'; end if;
  insert into public.noopy_snapshot as s (device_id, user_id, data, updated_at) values (p_device, auth.uid(), p_data, now())
  on conflict (device_id) do update set user_id = excluded.user_id, data = excluded.data, updated_at = now()
    where s.user_id is null or s.user_id = excluded.user_id;
end $$;
revoke all on function public.cours_instantane(text, jsonb) from public, anon, authenticated;
grant execute on function public.cours_instantane(text, jsonb) to authenticated;

-- Comptes déjà inscrits : autorisés. Propriétaire : le compte de :EMAIL.
insert into public.cours_acces (user_id, statut)
  select id, 'autorise' from auth.users where created_at < :DATE on conflict do nothing;
do $$ begin
  if not exists (select 1 from auth.users where lower(email) = lower(:EMAIL)) then
    raise exception 'compte propriétaire introuvable'; end if; end $$;
insert into public.cours_acces (user_id, statut, proprietaire)
  select id, 'autorise', true from auth.users where lower(email) = lower(:EMAIL)
  on conflict (user_id) do update set statut = 'autorise', proprietaire = true;
insert into public.cours_jetons (hash, nom) values (:HASH, 'publication') on conflict do nothing;
commit;
