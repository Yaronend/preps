-- Chiffres du widget iPhone, dans la table publique des profils (comme le classement).
-- cartes_jour vaut pour la date de la colonne jour ; serie_jour est le dernier jour travaillé :
-- la série est perdue si serie_jour est avant hier.
alter table public.profiles
  add column if not exists cartes_jour integer not null default 0,
  add column if not exists serie integer not null default 0,
  add column if not exists serie_jour date,
  -- Maîtrise du mode Focus en %, envoyée seulement par le compte propriétaire.
  add column if not exists maitrise_focus smallint;
