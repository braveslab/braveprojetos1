-- ============================================================================
-- BRAVE PROJETOS — Migração 003
-- Envolvidos na tarefa (além do responsável) e link de arquivo.
-- ============================================================================
-- Rode no SQL Editor do Supabase DEPOIS das migrações 001 e 002.
-- ============================================================================

-- 1) Link de arquivo na tarefa
alter table public.tarefas add column if not exists link_arquivo text default '';

-- 2) Envolvidos: pessoas além do responsável que participam da tarefa
create table if not exists public.tarefas_envolvidos (
  tarefa_id  uuid not null references public.tarefas(id) on delete cascade,
  membro_id  uuid not null references public.equipe(id) on delete cascade,
  primary key (tarefa_id, membro_id)
);
create index if not exists idx_envolvidos_tarefa on public.tarefas_envolvidos(tarefa_id);
create index if not exists idx_envolvidos_membro on public.tarefas_envolvidos(membro_id);

alter table public.tarefas_envolvidos enable row level security;

create policy "tarefas_env_select" on public.tarefas_envolvidos for select using (
  public.pode_ver_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
);
create policy "tarefas_env_write" on public.tarefas_envolvidos for all using (
  public.pode_editar_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
) with check (
  public.pode_editar_projeto((select e.projeto_id from public.tarefas t join public.etapas e on e.id = t.etapa_id where t.id = tarefa_id))
);

grant select, insert, update, delete on public.tarefas_envolvidos to authenticated;

-- FIM DA MIGRAÇÃO 003
