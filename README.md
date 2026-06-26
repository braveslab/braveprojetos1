# Brave Projetos

Sistema de gestão de projetos (PMBOK) com React + Vite no front-end e Supabase
(Postgres + Auth) no back-end.

## 1. Antes de tudo, no Supabase

No SQL Editor do seu projeto Supabase, rode, **nesta ordem**:

1. `schema_supabase.sql` (se ainda não rodou)
2. `migracao_001_auth.sql`
3. `migracao_002_config_e_permissoes.sql`
4. `migracao_003_envolvidos_e_arquivo.sql`

A migração 001 desacopla o cadastro de "Equipe" do login: você consegue
cadastrar uma pessoa (nome/cargo/e-mail/perfil) sem que ela já tenha acesso
ao sistema.

A migração 002 adiciona Empresas/Setores/Tipos de Atividade, novos campos
em projetos e tarefas (emoji, marco, definida em reunião, descrição), troca
o perfil de acesso para só admin/membro (líder, equipe e stakeholder agora
são papéis por projeto, não mais globais), e restringe a exclusão de
etapas/tarefas/projetos só para administradores.

### Como virar o primeiro administrador

```sql
insert into public.equipe (nome, email, perfil)
values ('Seu Nome', 'voce@empresa.com.br', 'admin');
```

Depois, no painel do Supabase: **Authentication > Users > Add user** (ou
**Invite**), usando esse **mesmo e-mail**. O sistema liga as duas pontas
automaticamente — você já entra como admin.

Para dar acesso a qualquer outra pessoa depois: cadastre-a na tela de
Equipes do app (sem login ainda) e, quando ela precisar entrar, convide-a
pelo mesmo painel do Supabase usando o e-mail já cadastrado.

## 2. Rodando localmente

```bash
npm install
cp .env.example .env
```

Edite o `.env` com a URL e a chave **anon** do seu projeto Supabase
(Project Settings > API). Depois:

```bash
npm run dev
```

## 3. Publicando no Cloudflare Pages (via GitHub)

1. Crie um repositório no GitHub e suba este projeto:
   ```bash
   git remote add origin <url-do-seu-repositorio>
   git branch -M main
   git push -u origin main
   ```
2. No painel do Cloudflare: **Workers & Pages > Create > Pages > Connect to Git**,
   escolha o repositório.
3. Configurações de build:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
4. Em **Settings > Environment variables**, adicione (em Production *e* Preview):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
5. Salve e publique. Todo `git push` na branch principal a partir de agora
   gera um novo deploy automaticamente.

## 4. Estrutura do projeto

```
src/
  lib/
    supabase.js   -> cria o cliente Supabase (lê as variáveis de ambiente)
    api.js        -> todas as funções que conversam com o banco
  components/
    Login.jsx     -> tela de login (e-mail/senha)
  App.jsx         -> todo o resto do sistema (telas, permissões, gráficos)
```

As regras de quem pode ver/editar o quê (admin, líder, membro, stakeholder)
estão garantidas em dois lugares: no `App.jsx` (para a interface esconder
botões que a pessoa não pode usar) e no banco via RLS (para realmente
impedir o acesso, mesmo que alguém tente pular a interface).

## 5. Limitações conhecidas (próximos passos possíveis)

- Erros de salvamento aparecem hoje como um alerta simples do navegador —
  dá pra trocar por uma notificação mais bonita depois.
- O bundle de produção está em torno de 230 KB (gzip); para um sistema deste
  tamanho não é um problema, mas se crescer muito vale dividir em partes
  menores (`code splitting`).
