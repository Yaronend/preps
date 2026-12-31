-- Temps de révision par compte et par jour. La table profiles ne garde que le jour en cours :
-- sans celle-ci, la place de la veille serait perdue dès la première ouverture du lendemain.
-- Lecture : comptes connectés, 7 derniers jours. Écriture : chacun sa ligne. Rejouable.
create table if not exists public.classement_jours(
  user_id uuid not null references public.profiles(id) on delete cascade,
  jour date not null,
  temps integer not null check (temps between 0 and 86400),
  primary key (user_id, jour));
alter table public.classement_jours enable row level security;
revoke all on public.classement_jours from anon, authenticated;
grant select, insert, update on public.classement_jours to authenticated;
drop policy if exists "classement_jours lecture" on public.classement_jours;
create policy "classement_jours lecture" on public.classement_jours for select to authenticated
  using (jour >= current_date - 7);
drop policy if exists "classement_jours ajout" on public.classement_jours;
create policy "classement_jours ajout" on public.classement_jours for insert to authenticated
  with check ((select auth.uid()) = user_id);
drop policy if exists "classement_jours modification" on public.classement_jours;
create policy "classement_jours modification" on public.classement_jours for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
-- Reprise des 29 et 30 décembre 2026 depuis les sauvegardes de chaque compte.
insert into public.classement_jours(user_id,jour,temps)
select u.user_id, t.key::date, least(86400,t.value::numeric::int)
from public.user_data u join public.profiles p on p.id=u.user_id
cross join lateral jsonb_each_text((u.data->'reglages'->>'temps')::jsonb) t
where u.data->'reglages'->>'temps' is not null and t.key in ('2026-12-29','2026-12-30')
on conflict do nothing;
