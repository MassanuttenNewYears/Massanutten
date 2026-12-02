-- Optional per-person profile details: phone, pronouns, and a small profile picture.
-- No API grants on the table; read and written only through the security definer RPCs below.
-- Profiles of other people are visible only for active yes RSVPs, and phone numbers only to
-- callers who are themselves active yes RSVPs. Row data is entered by each person on /account.

create table if not exists public.person_details (
  person_id bigint primary key references public.people (id) on delete cascade,
  phone text,
  pronouns text,
  avatar text,
  updated_at timestamptz not null default now(),
  constraint person_details_phone_format
    check (phone is null or (char_length(phone) <= 25 and phone ~ '^[0-9 +().-]+$')),
  constraint person_details_pronouns_format
    check (pronouns is null or (char_length(pronouns) <= 40 and pronouns !~ '[[:cntrl:]]')),
  constraint person_details_avatar_format
    check (avatar is null or (
      char_length(avatar) <= 100000
      and avatar ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
    ))
);

alter table public.person_details enable row level security;
revoke all on table public.person_details from public, anon, authenticated;

create or replace function public.my_details()
returns table (person_id bigint, display_name text, phone text, pronouns text, avatar text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.display_name, d.phone, d.pronouns, d.avatar
    from public.people p
    left join public.person_details d on d.person_id = p.id
   where p.user_id = (select auth.uid());
$$;

create or replace function public.update_my_details(p_phone text, p_pronouns text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person bigint;
begin
  select p.id into v_person from public.people p where p.user_id = (select auth.uid());
  if v_person is null then
    raise exception 'no roster entry for this account';
  end if;

  insert into public.person_details (person_id, phone, pronouns, updated_at)
  values (v_person, nullif(trim(p_phone), ''), nullif(trim(p_pronouns), ''), now())
  on conflict (person_id) do update
     set phone = excluded.phone,
         pronouns = excluded.pronouns,
         updated_at = now();
end;
$$;

create or replace function public.set_my_avatar(p_avatar text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_person bigint;
begin
  select p.id into v_person from public.people p where p.user_id = (select auth.uid());
  if v_person is null then
    raise exception 'no roster entry for this account';
  end if;

  insert into public.person_details (person_id, avatar, updated_at)
  values (v_person, nullif(p_avatar, ''), now())
  on conflict (person_id) do update
     set avatar = excluded.avatar,
         updated_at = now();
end;
$$;

create or replace function public.get_person_profile(p_person_id bigint)
returns table (display_name text, pronouns text, phone text, avatar text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.display_name,
         d.pronouns,
         case when exists (
           select 1
             from public.people me
            where me.user_id = (select auth.uid())
              and me.first_signed_in_at is not null
              and me.declined_at is null
              and me.maybe_at is null
         ) then d.phone end,
         d.avatar
    from public.people p
    left join public.person_details d on d.person_id = p.id
   where (select auth.uid()) is not null
     and p.id = p_person_id
     and p.first_signed_in_at is not null
     and p.declined_at is null
     and p.maybe_at is null;
$$;

create or replace function public.list_avatars()
returns table (person_id bigint, avatar text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, d.avatar
    from public.people p
    join public.person_details d on d.person_id = p.id
   where (select auth.uid()) is not null
     and d.avatar is not null
     and p.first_signed_in_at is not null
     and p.declined_at is null
     and p.maybe_at is null;
$$;

revoke execute on function public.my_details() from public, anon;
revoke execute on function public.update_my_details(text, text) from public, anon;
revoke execute on function public.set_my_avatar(text) from public, anon;
revoke execute on function public.get_person_profile(bigint) from public, anon;
revoke execute on function public.list_avatars() from public, anon;

grant execute on function public.my_details() to authenticated;
grant execute on function public.update_my_details(text, text) to authenticated;
grant execute on function public.set_my_avatar(text) to authenticated;
grant execute on function public.get_person_profile(bigint) to authenticated;
grant execute on function public.list_avatars() to authenticated;

notify pgrst, 'reload schema';
