-- Monthly Favs: three stable slots per user and month.
-- Friends can read rows only when the follow relationship is mutual.

create table if not exists public.monthly_favorites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'Music lover',
  month_key text not null,
  slot_index smallint not null,
  track_id text not null,
  track_name text not null,
  artist_name text not null default '',
  cover_url text not null default '',
  spotify_url text not null default '',
  comment text not null default '',
  picked_at timestamptz not null default now()
);

create unique index if not exists monthly_favorites_user_month_slot_unique
  on public.monthly_favorites (user_id, month_key, slot_index);

create index if not exists monthly_favorites_month_picked_at_idx
  on public.monthly_favorites (month_key, picked_at desc);

alter table public.monthly_favorites enable row level security;

drop policy if exists "Users can read own and mutual friends monthly favorites"
  on public.monthly_favorites;
create policy "Users can read own and mutual friends monthly favorites"
  on public.monthly_favorites
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.friendships as outgoing
      where outgoing.user_id = auth.uid()
        and outgoing.friend_id = monthly_favorites.user_id
        and exists (
          select 1
          from public.friendships as incoming
          where incoming.user_id = monthly_favorites.user_id
            and incoming.friend_id = auth.uid()
        )
    )
  );

drop policy if exists "Users can insert own monthly favorites"
  on public.monthly_favorites;
create policy "Users can insert own monthly favorites"
  on public.monthly_favorites
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists "Users can update own monthly favorites"
  on public.monthly_favorites;
create policy "Users can update own monthly favorites"
  on public.monthly_favorites
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "Users can delete own monthly favorites"
  on public.monthly_favorites;
create policy "Users can delete own monthly favorites"
  on public.monthly_favorites
  for delete to authenticated
  using (user_id = auth.uid());

revoke all on public.monthly_favorites from anon;
grant select, insert, update, delete on public.monthly_favorites to authenticated;
grant all on public.monthly_favorites to service_role;
