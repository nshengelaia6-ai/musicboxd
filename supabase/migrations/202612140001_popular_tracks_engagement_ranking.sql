-- Letterboxd-inspired weekly track popularity.
-- Uses a rolling seven-day window and anonymized aggregate counts only.
-- Listening reach is the primary signal; reviews and likes add meaningful engagement.

create index if not exists user_activity_weekly_track_popularity_idx
  on public.user_activity (created_at desc, item_key)
  where activity_type in ('listened', 'reviewed');

create index if not exists music_review_likes_weekly_popularity_idx
  on public.music_review_likes (created_at desc, review_id);

create or replace function public.get_popular_tracks_this_week()
returns table (
  item_id text,
  item_name text,
  artist_name text,
  cover_url text,
  listener_count bigint,
  listen_count bigint,
  review_count bigint,
  review_like_count bigint,
  popularity_score numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with recent_activity as (
    select
      ua.user_id,
      ua.activity_type,
      ua.item_key::text as item_id,
      ua.data,
      ua.created_at
    from public.user_activity as ua
    where ua.activity_type in ('listened', 'reviewed')
      and ua.created_at >= now() - interval '7 days'
      and ua.data ->> 'type' = 'track'
      and ua.item_key is not null
  ),
  activity_metrics as (
    select
      item_id,
      count(distinct user_id) filter (
        where activity_type = 'listened'
      )::bigint as listener_count,
      count(*) filter (
        where activity_type = 'listened'
      )::bigint as listen_count,
      count(distinct user_id) filter (
        where activity_type = 'reviewed'
      )::bigint as review_count,
      max(created_at) as latest_activity_at
    from recent_activity
    group by item_id
  ),
  latest_item_data as (
    select distinct on (item_id)
      item_id,
      coalesce(data ->> 'name', data ->> 'item_name', 'Unknown track') as item_name,
      coalesce(
        data ->> 'artist_name',
        data ->> 'artistName',
        data ->> 'artist',
        data ->> 'artists',
        ''
      ) as artist_name,
      coalesce(data ->> 'cover', data ->> 'cover_url', '') as cover_url
    from recent_activity
    order by item_id, created_at desc
  ),
  recent_review_likes as (
    select
      r.item_id,
      count(*)::bigint as review_like_count
    from public.music_review_likes as l
    join public.music_reviews as r
      on r.id = l.review_id
    where r.item_type = 'track'
      and l.created_at >= now() - interval '7 days'
    group by r.item_id
  ),
  scored_tracks as (
    select
      m.item_id,
      d.item_name,
      d.artist_name,
      d.cover_url,
      m.listener_count,
      m.listen_count,
      m.review_count,
      coalesce(rl.review_like_count, 0)::bigint as review_like_count,
      (
        m.listener_count * 3
        + m.review_count * 4
        + coalesce(rl.review_like_count, 0) * 2
      )::numeric as popularity_score,
      m.latest_activity_at
    from activity_metrics as m
    join latest_item_data as d using (item_id)
    left join recent_review_likes as rl using (item_id)
  )
  select
    item_id,
    item_name,
    artist_name,
    cover_url,
    listener_count,
    listen_count,
    review_count,
    review_like_count,
    popularity_score
  from scored_tracks
  order by
    popularity_score desc,
    listener_count desc,
    review_count desc,
    review_like_count desc,
    listen_count desc,
    latest_activity_at desc
  limit 100;
$$;

revoke all on function public.get_popular_tracks_this_week() from public;
revoke all on function public.get_popular_tracks_this_week() from anon;
grant execute on function public.get_popular_tracks_this_week() to authenticated;

-- Keep review-like changes live in the app when Supabase Realtime is enabled.
do $$
begin
  if exists (
    select 1 from pg_publication where pubname = 'supabase_realtime'
  ) and not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'music_review_likes'
  ) then
    execute 'alter publication supabase_realtime add table public.music_review_likes';
  end if;
end;
$$;
