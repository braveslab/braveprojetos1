-- ============================================================================
-- BRAVE PROJETOS — Migração 002
-- Empresas / Setores / Tipos de Atividade, novos campos em projetos e
-- tarefas, papel de acesso simplificado (admin/membro) e exclusão
-- restrita a administradores.
-- ============================================================================
-- Rode no SQL Editor do Supabase DEPOIS do schema_supabase.sql e da
-- migracao_001_auth.sql.
-- ============================================================================

-- ============================================================================
-- 1) NOVAS TABELAS DE CONFIGURAÇÃO (cadastradas só por admin)
-- ============================================================================
create table if not exists public.empresas (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.setores (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists public.tipos_atividade (
  id          uuid primary key default gen_random_uuid(),
  nome        text not null unique,
  created_at  timestamptz not null default now()
);

alter table public.empresas        enable row level security;
alter table public.setores         enable row level security;
alter table public.tipos_atividade enable row level security;

create policy "empresas_select_all"   on public.empresas        for select using (auth.role() = 'authenticated');
create policy "empresas_write_admin"  on public.empresas        for all using (public.is_admin()) with check (public.is_admin());
create policy "setores_select_all"    on public.setores         for select using (auth.role() = 'authenticated');
create policy "setores_write_admin"   on public.setores         for all using (public.is_admin()) with check (public.is_admin());
create policy "tipos_select_all"      on public.tipos_atividade for select using (auth.role() = 'authenticated');
create policy "tipos_write_admin"     on public.tipos_atividade for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.empresas, public.setores, public.tipos_atividade to authenticated;


-- ============================================================================
-- 2) PROJETOS — troca "unidade" (texto livre) por empresa/setor (cadastrados),
--    e adiciona o emoji do projeto
-- ============================================================================
alter table public.projetos add column if not exists empresa_id uuid references public.empresas(id);
alter table public.projetos add column if not exists setor_id   uuid references public.setores(id);
alter table public.projetos add column if not exists emoji      text default '📁';
alter table public.projetos drop column if exists unidade;


-- ============================================================================
-- 3) TAREFAS — descrição, marco, definida em reunião, tipo de atividade
-- ============================================================================
alter table public.tarefas add column if not exists descricao            text default '';
alter table public.tarefas add column if not exists eh_marco             boolean not null default false;
alter table public.tarefas add column if not exists definida_em_reuniao  boolean not null default false;
alter table public.tarefas add column if not exists tipo_atividade_id    uuid references public.tipos_atividade(id);


-- ============================================================================
-- 4) EQUIPE — o perfil de acesso fica só admin/membro; líder, equipe e
--    stakeholder passam a ser papéis DENTRO de cada projeto, não mais
--    uma característica fixa da pessoa.
-- ============================================================================
update public.equipe set perfil = 'membro' where perfil in ('lider', 'stakeholder');

do $$
declare
  cname text;
begin
  select conname into cname from pg_constraint
    where conrelid = 'public.equipe'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%perfil%';
  if cname is not null then
    execute format('alter table public.equipe drop constraint %I', cname);
  end if;
end $$;

alter table public.equipe add constraint equipe_perfil_check check (perfil in ('admin', 'membro'));
alter table public.equipe alter column perfil set default 'membro';

-- Não é mais um conceito global — quem é "stakeholder" agora é por projeto.
drop function if exists public.is_stakeholder();

-- Nova checagem: a pessoa é stakeholder DESTE projeto específico?
create or replace function public.is_stakeholder_do_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.stakeholders_projeto
    where projeto_id = p_projeto_id and membro_id = public.meu_equipe_id()
  )
$$;

-- Visão geral: só admin vê tudo. Todo o resto só vê os projetos onde
-- participa — como líder, equipe OU stakeholder DAQUELE projeto.
create or replace function public.pode_ver_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or public.is_lider_do_projeto(p_projeto_id)
      or public.is_membro_do_projeto(p_projeto_id)
      or public.is_stakeholder_do_projeto(p_projeto_id)
$$;


-- ============================================================================
-- 5) EXCLUSÃO de etapas e tarefas passa a ser exclusiva do admin
--    (criar/editar continua liberado para admin OU líder do projeto)
-- ============================================================================
drop policy if exists "etapas_write" on public.etapas;
create policy "etapas_insert"       on public.etapas for insert with check (public.pode_editar_projeto(projeto_id));
create policy "etapas_update"       on public.etapas for update using (public.pode_editar_projeto(projeto_id)) with check (public.pode_editar_projeto(projeto_id));
create policy "etapas_delete_admin" on public.etapas for delete using (public.is_admin());

drop policy if exists "tarefas_write_admin_lider" on public.tarefas;
create policy "tarefas_insert" on public.tarefas for insert with check (
  public.pode_editar_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
);
create policy "tarefas_update" on public.tarefas for update using (
  public.pode_editar_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
) with check (
  public.pode_editar_projeto((select e.projeto_id from public.etapas e where e.id = etapa_id))
);
create policy "tarefas_delete_admin" on public.tarefas for delete using (public.is_admin());

-- Exclusão de projetos já era exclusiva do admin (política "projetos_delete_admin"
-- criada no schema original) — nada a mudar aqui.

-- FIM DA MIGRAÇÃO 002
