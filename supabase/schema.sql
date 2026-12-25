-- Run this entire file in Supabase Dashboard > SQL Editor.
-- Creates profiles, books and genre preferences with moderation-aware RLS.

create type public.account_role as enum ('reader', 'writer', 'admin');
create type public.publication_status as enum ('pending', 'published', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  role public.account_role not null default 'reader',
  bio text,
  avatar_url text,
  preferred_genres text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  author_name text not null,
  title text not null,
  genre text not null,
  description text not null,
  cover_url text,
  status public.publication_status not null default 'pending',
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index books_status_genre_idx on public.books(status, genre);
create index books_author_idx on public.books(author_id);

alter table public.profiles enable row level security;
alter table public.books enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create policy "Profiles are viewable by everyone"
on public.profiles for select using (true);

create policy "Users can create their own profile"
on public.profiles for insert with check (auth.uid() = id and role <> 'admin');

create policy "Users can update their own profile"
on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

create policy "Published books are public"
on public.books for select using (status = 'published' or author_id = auth.uid() or public.is_admin());

create policy "Writers can submit books"
on public.books for insert with check (
  auth.uid() = author_id
  and exists (select 1 from public.profiles where id = auth.uid() and role = 'writer')
  and status = 'pending'
);

create policy "Authors can update their pending books"
on public.books for update using (author_id = auth.uid() and status = 'pending')
with check (author_id = auth.uid() and status = 'pending');

create policy "Admins can update publication status"
on public.books for update using (public.is_admin()) with check (public.is_admin());

-- Block role changes from ordinary profile updates. Admin promotion can still
-- be performed by an administrator or directly in the Supabase SQL Editor.
create or replace function public.prevent_profile_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role and not public.is_admin() then
    raise exception 'Only an administrator can change account roles.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

create trigger prevent_profile_role_escalation
before update of role on public.profiles
for each row execute function public.prevent_profile_role_escalation();

-- Create a profile automatically after Supabase Auth sign-up.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', ''),
    case when new.raw_user_meta_data->>'role' = 'writer' then 'writer'::public.account_role else 'reader'::public.account_role end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

-- IMPORTANT: After creating your own account, promote it to admin manually
-- from the Supabase SQL Editor, replacing the email below:
-- update public.profiles
-- set role = 'admin'
-- where id = (select id from auth.users where email = 'YOUR_EMAIL_HERE');
