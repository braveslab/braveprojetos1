-- ============================================================================
-- BRAVE PROJETOS — Migração 001
-- Desacopla o cadastro de equipe do login (Supabase Auth)
-- ============================================================================
-- Por quê: no schema original, "equipe.id" tinha que ser EXATAMENTE o id do
-- usuário logado (auth.users.id). Isso obrigava a convidar a pessoa por
-- e-mail ANTES de conseguir cadastrá-la na tela de Equipes — o que não bate
-- com o fluxo do app (admin cadastra nome/cargo/e-mail/perfil livremente).
--
-- Com esta migração:
--   - "equipe" passa a ter um id próprio (gerado automaticamente).
--   - Uma nova coluna "auth_user_id" guarda o id do login (Supabase Auth),
--     e só é preenchida quando essa pessoa realmente ganha acesso.
--   - Ao cadastrar alguém na tela de Equipes, "auth_user_id" fica em branco
--     (ela ainda não tem login).
--   - Quando o admin convidar essa pessoa pelo painel do Supabase
--     (Authentication > Users > Invite), usando o MESMO e-mail já
--     cadastrado, o gatilho abaixo liga as duas pontas automaticamente.
--
-- Rode este arquivo no SQL Editor do Supabase DEPOIS do schema_supabase.sql.
-- ============================================================================

-- 1) Remove o vínculo direto entre equipe.id e auth.users (mantém a chave
--    primária "equipe_pkey" intacta — outras tabelas dependem dela)
alter table public.equipe drop constraint if exists equipe_id_fkey;
alter table public.equipe alter column id set default gen_random_uuid();

alter table public.equipe add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null;

-- 2) Atualiza o gatilho de novo login: tenta achar um cadastro existente pelo
--    e-mail; se não achar, cria um registro novo com perfil "membro".
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.equipe
    set auth_user_id = new.id
    where email = new.email and auth_user_id is null;

  if not found then
    insert into public.equipe (nome, email, perfil, auth_user_id)
    values (coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)), new.email, 'membro', new.id);
  end if;
  return new;
end;
$$;

-- 3) Função utilitária: id do registro de equipe da pessoa logada agora
create or replace function public.meu_equipe_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.equipe where auth_user_id = auth.uid()
$$;

-- 4) Funções de permissão passam a resolver pelo login (auth_user_id), não
--    mais pelo id direto da equipe.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select perfil = 'admin' from public.equipe where auth_user_id = auth.uid()), false)
$$;

create or replace function public.is_stakeholder()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select perfil = 'stakeholder' from public.equipe where auth_user_id = auth.uid()), false)
$$;

create or replace function public.is_lider_do_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.projetos where id = p_projeto_id and lider_id = public.meu_equipe_id()
  )
$$;

create or replace function public.is_membro_do_projeto(p_projeto_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(
    select 1 from public.equipe_projeto where projeto_id = p_projeto_id and membro_id = public.meu_equipe_id()
  )
$$;

-- 5) A função que o Membro de equipe usa para atualizar status/progresso da
--    própria tarefa também passa a comparar pelo equipe_id (via login), não
--    mais pelo auth.uid() puro.
create or replace function public.atualizar_progresso_tarefa(
  p_tarefa_id uuid, p_status text, p_progresso int
) returns public.tarefas
language plpgsql security definer set search_path = public as $$
declare
  v_responsavel uuid;
  v_projeto_id  uuid;
  v_resultado   public.tarefas;
begin
  select t.responsavel_id, e.projeto_id into v_responsavel, v_projeto_id
  from public.tarefas t join public.etapas e on e.id = t.etapa_id
  where t.id = p_tarefa_id;

  if v_projeto_id is null then
    raise exception 'Tarefa não encontrada';
  end if;

  if not (public.pode_editar_projeto(v_projeto_id) or v_responsavel = public.meu_equipe_id()) then
    raise exception 'Sem permissão para atualizar esta tarefa';
  end if;

  if p_status not in ('nao_iniciada', 'em_andamento', 'concluida') then
    raise exception 'Status inválido: %', p_status;
  end if;
  if p_progresso < 0 or p_progresso > 100 then
    raise exception 'Progresso deve estar entre 0 e 100';
  end if;

  update public.tarefas set status = p_status, progresso = p_progresso
    where id = p_tarefa_id
    returning * into v_resultado;

  return v_resultado;
end;
$$;

-- ============================================================================
-- BOOTSTRAP: como virar o primeiro administrador
-- ============================================================================
-- 1. Rode (trocando o e-mail) ANTES de criar seu login:
--      insert into public.equipe (nome, email, perfil) values ('Seu Nome', 'voce@empresa.com.br', 'admin');
-- 2. No painel do Supabase: Authentication > Users > Add user (ou Invite),
--    usando ESSE MESMO e-mail.
-- 3. O gatilho liga as duas pontas automaticamente — você já entra como admin.
-- ============================================================================

-- FIM DA MIGRAÇÃO 001
