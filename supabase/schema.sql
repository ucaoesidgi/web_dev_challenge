-- À exécuter dans Supabase > SQL Editor.
create extension if not exists pgcrypto;
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 2 and 100),
  description text not null default '',
  team_name text not null default '',
  category text,
  project_url text,
  image_url text,
  status text not null default 'draft' check (status in ('draft','published')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  published_at timestamptz,
  vote_count integer not null default 0
);
create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(project_id,user_id)
);
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  unique(user_id,endpoint)
);
alter table public.projects enable row level security;
alter table public.votes enable row level security;
alter table public.admin_users enable row level security;
alter table public.push_subscriptions enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.admin_users where user_id=auth.uid()); $$;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "Published projects are public" on public.projects;
create policy "Published projects are public" on public.projects for select using (status='published' or public.is_admin());
drop policy if exists "Admins manage projects" on public.projects;
create policy "Admins manage projects" on public.projects for all to authenticated using(public.is_admin()) with check(public.is_admin());

drop policy if exists "Users see own votes" on public.votes;
create policy "Users see own votes" on public.votes for select to authenticated using(user_id=auth.uid() or public.is_admin());
drop policy if exists "Users vote once" on public.votes;
create policy "Users vote once" on public.votes for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.projects p where p.id=project_id and p.status='published'));
drop policy if exists "Users remove own vote" on public.votes;
create policy "Users remove own vote" on public.votes for delete to authenticated using(user_id=auth.uid());
drop policy if exists "Admin manage votes" on public.votes;
create policy "Admin manage votes" on public.votes for all to authenticated using(public.is_admin()) with check(public.is_admin());

drop policy if exists "Users manage own push subscriptions" on public.push_subscriptions;
create policy "Users manage own push subscriptions" on public.push_subscriptions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());

-- Maintient le compteur de votes automatiquement.
create or replace function public.refresh_vote_count()
returns trigger language plpgsql security definer set search_path=public
as $$ begin
 if tg_op='INSERT' then update public.projects set vote_count=(select count(*) from public.votes where project_id=new.project_id) where id=new.project_id; return new;
 else update public.projects set vote_count=(select count(*) from public.votes where project_id=old.project_id) where id=old.project_id; return old; end if;
end; $$;
drop trigger if exists votes_count_trigger on public.votes;
create trigger votes_count_trigger after insert or delete on public.votes for each row execute function public.refresh_vote_count();

-- IMPORTANT : après création de votre compte via la page publique,
-- remplacez UUID_DU_COMPTE par son UUID (Authentication > Users).
-- insert into public.admin_users(user_id) values ('UUID_DU_COMPTE');


-- ==========================================
-- DEV WEB CHALLENGE
-- SYSTEME D'EVENEMENTS ADMINISTRATEUR
-- ==========================================

-- 1. Table des événements administrateur
CREATE TABLE IF NOT EXISTS public.admin_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    event_type text NOT NULL CHECK (
        event_type IN ('signup', 'project_published', 'vote')
    ),

    user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    user_email text,

    project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
    project_title text,

    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz
);

-- 2. Protection des données
ALTER TABLE public.admin_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read admin events"
ON public.admin_events;

CREATE POLICY "Admins read admin events"
ON public.admin_events
FOR SELECT
TO authenticated
USING (public.is_admin());

GRANT SELECT ON public.admin_events TO authenticated;

-- 3. Détection des nouvelles inscriptions
CREATE OR REPLACE FUNCTION public.log_new_signup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.admin_events (
        event_type,
        user_id,
        user_email
    )
    VALUES (
        'signup',
        NEW.id,
        NEW.email
    );

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_admin
ON auth.users;

CREATE TRIGGER on_auth_user_created_admin
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.log_new_signup();

-- 4. Détection des nouveaux projets publiés
CREATE OR REPLACE FUNCTION public.log_project_published()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'published' THEN
            INSERT INTO public.admin_events (
                event_type,
                project_id,
                project_title
            )
            VALUES (
                'project_published',
                NEW.id,
                NEW.title
            );
        END IF;

    ELSIF NEW.status = 'published'
       AND OLD.status IS DISTINCT FROM 'published' THEN

        INSERT INTO public.admin_events (
            event_type,
            project_id,
            project_title
        )
        VALUES (
            'project_published',
            NEW.id,
            NEW.title
        );
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_project_published_admin
ON public.projects;

CREATE TRIGGER on_project_published_admin
AFTER INSERT OR UPDATE OF status
ON public.projects
FOR EACH ROW
EXECUTE FUNCTION public.log_project_published();

-- 5. Détection des nouveaux votes
CREATE OR REPLACE FUNCTION public.log_new_vote()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_title text;
BEGIN
    SELECT title
    INTO v_title
    FROM public.projects
    WHERE id = NEW.project_id;

    INSERT INTO public.admin_events (
        event_type,
        user_id,
        project_id,
        project_title
    )
    VALUES (
        'vote',
        NEW.user_id,
        NEW.project_id,
        v_title
    );

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_new_vote_admin
ON public.votes;

CREATE TRIGGER on_new_vote_admin
AFTER INSERT ON public.votes
FOR EACH ROW
EXECUTE FUNCTION public.log_new_vote();
