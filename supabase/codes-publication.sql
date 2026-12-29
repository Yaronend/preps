-- Codes de publication créés et retirés par le propriétaire depuis l'appli (après acces-cours.sql).
-- Le code n'est montré qu'une fois ; seul son hachage est gardé. Un code retiré reste listé ici, inactif.
alter table public.cours_jetons add column if not exists retire boolean not null default false;

create or replace function public.cours_jeton_ok(p_jeton text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cours_jetons where not retire
    and hash = encode(sha256(convert_to(coalesce(p_jeton, ''), 'UTF8')), 'hex')) $$;

create or replace function public.cours_codes() returns json
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.cours_est_proprietaire() then raise exception 'réservé au propriétaire' using errcode = '42501'; end if;
  return (select coalesce(json_agg(json_build_object('id', left(hash, 16), 'nom', nom, 'cree_le', cree_le) order by cree_le), '[]'::json)
    from public.cours_jetons where not retire);
end $$;

create or replace function public.cours_code_creer(p_nom text) returns json
language plpgsql security definer set search_path = '' as $$
declare code text := 'preps_pub_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not public.cours_est_proprietaire() then raise exception 'réservé au propriétaire' using errcode = '42501'; end if;
  insert into public.cours_jetons (hash, nom)
    values (encode(sha256(convert_to(code, 'UTF8')), 'hex'), left(coalesce(nullif(trim(p_nom), ''), 'sans nom'), 40));
  return json_build_object('code', code);
end $$;

create or replace function public.cours_code_retirer(p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.cours_est_proprietaire() then raise exception 'réservé au propriétaire' using errcode = '42501'; end if;
  update public.cours_jetons set retire = true where left(hash, 16) = p_id;
end $$;
