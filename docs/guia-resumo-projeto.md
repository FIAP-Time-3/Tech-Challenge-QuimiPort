# Guia Resumido do Projeto — QuimiPort

Resumo técnico completo do **QuimiPort** (Sistema de Gestão de Cargas Químicas em Ambiente Portuário), atualizado conforme o estado atual da branch `fase3/dev`.

---

## 1. O que é o projeto?

O **QuimiPort** organiza e controla o ciclo operacional de **produtos químicos** e **cargas químicas** em ambiente portuário (inspirado no Porto de Santos). Em vez de um CRUD livre, cada carga segue uma **máquina de estados rígida**, com rastreabilidade completa (histórico de movimentações), controle de acesso por perfil e exigência de documentação obrigatória validada em PDF antes da liberação.

- **Fase 1:** Modelagem de domínio (DDD), casos de uso e arquitetura (`docs/`).
- **Fase 2:** API REST funcional (`backend/`), PostgreSQL, Prisma, Docker, Swagger, testes e CI.
- **Fase 3 (atual):** Evolução da API (perfis simplificados para 3 papéis, upload de PDFs, paginação/ordenação, `numeroONU`, rotas por perfil de usuário) e desenvolvimento da aplicação web (`frontend/`).

---

## 2. Stacks Tecnológicas

### Backend (`backend/`)
| Camada | Tecnologia |
|---|---|
| Runtime & Linguagem | Node.js 24, TypeScript 6 (ESM) |
| Framework HTTP | NestJS 12 (Express 5) |
| Banco de Dados | PostgreSQL 18 (Docker: `postgres:18-alpine3.24`) |
| ORM & Migrations | Prisma 7 (`@prisma/adapter-pg` + driver `pg`) |
| Autenticação | JWT (`@nestjs/jwt`, access token 60 min / refresh 4320 min) + `bcrypt` |
| Validação | `class-validator` + `class-transformer` (`ValidationPipe` global com `whitelist` e `forbidNonWhitelisted`) |
| Documentação API | Swagger / OpenAPI (`@nestjs/swagger`) em `/api/api-docs` |
| Upload de Arquivos | Multer (`FileInterceptor`, PDF até 10 MiB) |
| Testes | Vitest 4, Supertest, `@vitest/coverage-v8` (unitários, e2e e integração) |
| Qualidade | ESLint 10, Prettier 3, Husky (`pre-commit` no backend) |

### Frontend (`frontend/`)
| Camada | Tecnologia |
|---|---|
| Framework & Build | React 19, Vite 8, TypeScript 6 |
| Roteamento | React Router 8 (modo SPA declarativo) |
| Estilização & UI | Tailwind CSS v4, shadcn/ui (preset Nova), Radix UI, Lucide Icons |
| Cliente HTTP | Axios (com interceptor Bearer + refresh automático de token) |
| Qualidade | ESLint 10, TypeScript (`tsc -b`), Prettier 3 |

### Infraestrutura & CI
- **Docker Compose:** 3 containers — `postgres` (`5432`), `api` (`3000`) e `frontend` via Nginx (`8080`, com proxy `/api/` → `api:3000`).
- **CI (GitHub Actions):**
  - `.github/workflows/backend.yml`: lint, build, `test:all` (com PostgreSQL de teste) + build/healthcheck Docker.
  - `.github/workflows/frontend.yml`: lint, typecheck/build + smoke test Docker/Nginx.
- **CD:** não possui deploy automático em nuvem.

---

## 3. Estrutura do Repositório

```text
Tech-Challenge-QuimiPort/
├── .docker/                  # Dockerfile (API), Dockerfile.frontend e nginx.conf
├── .github/workflows/        # CI separado para backend e frontend
├── backend/
│   ├── prisma/               # schema.prisma e migrations versionadas
│   └── src/
│       ├── infra/            # database (Prisma), security (JWT/guards/users/login), health, swagger, paginação
│       └── modules/
│           ├── produto-quimico/   # domain, application, infrastructure (controller/dtos)
│           └── carga-quimica/     # domain (transições, docs, código), application, infrastructure
├── frontend/
│   └── src/
│       ├── infrastructure/   # api.ts, dtos/, routes/ e defaultPages/ (NotFound, AccessDenied)
│       ├── modules/          # auth, dashboard, administracao, produtoQuimico, health
│       └── shared/           # layout (AppLayout, Sidebar), components/ui (shadcn), feedback, navigation
├── docs/                     # Documentação da Fase 1 e guias
├── docker-compose.yml        # Stack completa (Postgres + API + Frontend)
└── TODO                      # Checklist vivo das entregas do frontend na Fase 3
```

---

## 4. Perfis e Autorização (Fase 3)

Na Fase 3, cada usuário possui **exatamente 1 perfil** (`RolesEnum`) e faz login via **e-mail + senha**:

| Perfil | Permissões principais |
|---|---|
| `ADMINISTRADOR` | Acesso total: gerencia administradores, operadores e despachantes; cadastra/edita/inativa/exclui produtos; cria/edita/transiciona/cancela cargas e gerencia/valida documentos. Pode ser responsável técnico de uma carga. |
| `OPERADOR` | Gerencia **despachantes**; cadastra/edita/inativa/exclui produtos; cria/edita/transiciona/bloqueia/libera/cancela cargas e anexa/valida documentos. Pode ser responsável técnico de uma carga. |
| `DESPACHANTE` | Perfil de consulta: visualiza produtos, cargas, histórico e faz download de documentos. Também acessa a própria conta (`/me`). |

> **Guards globais:** todas as rotas exigem `Authorization: Bearer <access_token>`, exceto rotas marcadas com `@SetPublic()` (`/api/login*`, `/api/health*`, `/api/users/first_access`, `/api/public/:file`).

---

## 5. Modelo de Dados (PostgreSQL / Prisma)

| Tabela | Descrição e regras-chave |
|---|---|
| `User` | `id`, `name`, `email` (`citext` único), `password` (hash bcrypt), `role`, `status`. |
| `ProdutosQuimicos` | `id`, `numeroONU` (4 dígitos, `!= 0000`), `nome` (único), `descricao`, `classeRisco` (`1..9`), `status`. |
| `CargaQuimicas` | `id` (código público `CQ-000001`), `produtoQuimicoId`, `responsavelTecnicoId`, `quantidade`, `unidadeMedida`, `origem`, `destino`, `dataEntrada`, `statusCarga`, `classeRiscoONU` (herdada do produto). |
| `Movimentacoes` | Histórico imutável de transições: `step` único por carga, `statusAnterior`, `statusAtual`, `notes` (motivo), `usuarioId`, `date`. |
| `DocumentoCargas` | Documentos da carga: `tipoDocumento` (`FISPQ` ou `NOTA_FISCAL`, único por carga), `validado` (`boolean`), `arquivo` (PDF armazenado). |
| `Inspecoes` | Tabela estruturada para evolução futura de inspeções detalhadas. |

---

## 6. Ciclo de Vida da Carga Química

```mermaid
stateDiagram-v2
    [*] --> CADASTRADA
    CADASTRADA --> EM_PREPARACAO
    EM_PREPARACAO --> EM_INSPECAO
    EM_INSPECAO --> LIBERADA : FISPQ + NOTA_FISCAL validados
    EM_INSPECAO --> BLOQUEADA : motivo obrigatório
    BLOQUEADA --> EM_PREPARACAO : correção
    LIBERADA --> EM_MOVIMENTACAO
    EM_MOVIMENTACAO --> FINALIZADA

    CADASTRADA --> CANCELADA : motivo obrigatório
    EM_PREPARACAO --> CANCELADA : motivo obrigatório
    EM_INSPECAO --> CANCELADA : motivo obrigatório
    BLOQUEADA --> CANCELADA : motivo obrigatório
    LIBERADA --> CANCELADA : motivo obrigatório
    EM_MOVIMENTACAO --> CANCELADA : motivo obrigatório

    FINALIZADA --> [*]
    CANCELADA --> [*]
```

### Regras de negócio críticas
- **Cadastro:** exige produto **ativo**, quantidade inteira `> 0` e responsável técnico **ativo** (`ADMINISTRADOR` ou `OPERADOR`). Herda `classeRiscoONU` do produto e grava automaticamente a movimentação `step = 1`.
- **Edição (`PUT`):** produto só pode ser alterado enquanto a carga estiver em `CADASTRADA`. Cargas `FINALIZADA` ou `CANCELADA` são imutáveis.
- **Documentos obrigatórios:** para sair de `EM_INSPECAO` para `LIBERADA`, os dois documentos (`FISPQ` e `NOTA_FISCAL`) precisam estar **anexados (PDF válido até 10 MiB)** e **validados**. Caso contrário, a API retorna `409 Conflict`.
- **Bloqueio e Cancelamento:** exigem campo `motivo` não vazio, gravado em `Movimentacoes.notes`.
- **Estados terminais:** `FINALIZADA` e `CANCELADA` não aceitam novas transições nem alterações.

---

## 7. Catálogo de Endpoints da API

- **Base URL (Docker):** `http://localhost:3000/api` (ou via proxy do frontend: `http://localhost:8080/api`)
- **Base URL (Local dev):** `http://localhost:3010/api`
- **Swagger UI:** `/api/api-docs`

### Saúde e Públicos
| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| `GET` | `/api/health` | Público | Saúde geral da API, uptime e banco |
| `GET` | `/api/health/db` | Público | Conectividade com o PostgreSQL |
| `GET` | `/api/public/:file` | Público | Baixa especificação OpenAPI (`openapi.json`) |

### Autenticação
| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| `GET` | `/api/login/setup` | Público | Indica se é necessário criar o 1º administrador |
| `POST` | `/api/login` | Público | Login com `email` e `password`; retorna `access_token` e `refresh_token` |
| `POST` | `/api/login/refresh` | Público | Renova os tokens enviando `{ refresh_token }` |

### Usuários e Minha Conta
Em `/api/{perfil}`, os grupos são: `administradores`, `operadores` e `despachantes`.

| Método | Rota | Perfis permitidos | Descrição |
|---|---|---|---|
| `POST` | `/api/users/first_access` | Público* | Cria o 1º administrador (só funciona enquanto não existir admin ativo) |
| `GET` | `/api/me` | Qualquer autenticado | Retorna os dados da conta logada |
| `PATCH` | `/api/me/password` | Qualquer autenticado | Troca a própria senha (`currentPassword`, `newPassword`) |
| `POST` | `/api/{perfil}` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Cadastra usuário no perfil da rota |
| `GET` | `/api/{perfil}` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Lista paginada (`page`, `limit`, filtro `email`) |
| `GET` | `/api/{perfil}/:id` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Consulta usuário por ID |
| `PUT` | `/api/{perfil}/:id` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Atualiza `name`, `email` e `status` |
| `DELETE` | `/api/{perfil}/:id` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Inativa o usuário (impede inativar último admin ativo) |
| `PATCH` | `/api/{perfil}/password/:id` | `ADMIN` (todos) / `OPERADOR` (`despachantes`) | Reset administrativo de senha (`newPassword`) |

### Produtos Químicos
| Método | Rota | Perfis permitidos | Descrição |
|---|---|---|---|
| `POST` | `/api/produtos-quimicos` | `ADMINISTRADOR`, `OPERADOR` | Cadastra produto (`nome`, `numeroONU`, `classeRisco`, `descricao?`, `status?`) |
| `GET` | `/api/produtos-quimicos` | Qualquer autenticado | Lista paginada e ordenável (`page`, `limit`, `sortBy`, `sortOrder`) |
| `GET` | `/api/produtos-quimicos/:id` | Qualquer autenticado | Busca produto por ID |
| `PUT` | `/api/produtos-quimicos/:id` | `ADMINISTRADOR`, `OPERADOR` | Atualiza produto |
| `PATCH` | `/api/produtos-quimicos/:id/inativar` | `ADMINISTRADOR`, `OPERADOR` | Inativação lógica (`status = false`, idempotente) |
| `DELETE` | `/api/produtos-quimicos/:id` | `ADMINISTRADOR`, `OPERADOR` | Exclui produto (bloqueia com `409` se houver cargas vinculadas) |

### Cargas Químicas
| Método | Rota | Perfis permitidos | Descrição |
|---|---|---|---|
| `GET` | `/api/cargas-quimicas/transicoes/:status` | Qualquer autenticado | Lista próximos status permitidos na matriz |
| `POST` | `/api/cargas-quimicas` | `ADMINISTRADOR`, `OPERADOR` | Registra nova carga em `CADASTRADA` (gera `step 1`) |
| `GET` | `/api/cargas-quimicas` | Qualquer autenticado | Lista paginada e ordenável de cargas |
| `GET` | `/api/cargas-quimicas/:id` | Qualquer autenticado | Detalhes da carga com produto, técnico e documentos |
| `GET` | `/api/cargas-quimicas/:id/historico` | Qualquer autenticado | Histórico paginado de movimentações (`step` crescente) |
| `PUT` | `/api/cargas-quimicas/:id` | `ADMINISTRADOR`, `OPERADOR` | Atualiza dados cadastrais (sem mudar status) |
| `PATCH` | `/api/cargas-quimicas/:id/status` | `ADMINISTRADOR`, `OPERADOR` | Avança status (`{ statusCarga, motivo? }`) |
| `PATCH` | `/api/cargas-quimicas/:id/bloquear` | `ADMINISTRADOR`, `OPERADOR` | Bloqueia a partir de `EM_INSPECAO` (`{ motivo }`) |
| `PATCH` | `/api/cargas-quimicas/:id/liberar` | `ADMINISTRADOR`, `OPERADOR` | Libera a partir de `EM_INSPECAO` (exige docs validados) |
| `PATCH` | `/api/cargas-quimicas/:id/cancelar` | `ADMINISTRADOR`, `OPERADOR` | Cancelamento lógico em qualquer status não terminal (`{ motivo }`) |
| `POST` | `/api/cargas-quimicas/:id/documentos` | `ADMINISTRADOR`, `OPERADOR` | Upload `multipart/form-data` (`tipoDocumento` + `arquivo` PDF ≤ 10 MiB) |
| `GET` | `/api/cargas-quimicas/:id/documentos/:docId` | Qualquer autenticado | Download do PDF do documento |
| `PATCH` | `/api/cargas-quimicas/:id/documentos/:docId/validar` | `ADMINISTRADOR`, `OPERADOR` | Marca documento como validado (`validado = true`) |

---

## 8. Estado Atual do Frontend (Resumo do `TODO`)

- **Pronto:** Login, Primeiro Acesso, Refresh Token automático, `ProtectedRoute` + `AccessDeniedPage` + `NotFound`, Menu dinâmico por perfil, Dashboard com métricas e cargas recentes (com bloquear/cancelar), CRUD v1 de Produtos Químicos, listagem/inativação de Usuários e página `/health`.
- **Pendente:**
  - Módulo completo de **Cargas Químicas** (listagem própria, detalhe + histórico, cadastro/edição, transições de status, upload/download/validação de PDFs).
  - Em **Usuários**: busca por e-mail, telas de cadastro/detalhe/edição, reset de senha e tela **Minha Conta**.
  - Em **Produtos Químicos**: incluir campo `numeroONU` e ocultar ações de escrita para `DESPACHANTE`.
  - **UX geral:** estados de lista vazia com limpar filtros, erros por campo e validações de formulário alinhadas aos DTOs.

---

## 9. Comandos Essenciais

```bash
# Tudo no Docker (Frontend :8080 | API :3000 | Postgres :5432)
docker compose up -d --build
docker compose down

# Seed do administrador inicial (no container da API)
docker compose exec api node --import dotenv/config dist/infra/security/user/seed-admin.js

# Desenvolvimento local (Postgres no Docker + hot-reload local)
docker compose up -d postgres
npm --prefix backend run prisma:prepare
npm run dev   # API :3010 + Frontend Vite

# Qualidade e testes
npm --prefix backend test             # Testes unitários (Vitest)
npm --prefix backend run lint         # ESLint backend
npm --prefix frontend run typecheck   # tsc -b
npm --prefix frontend run lint        # ESLint frontend
npm --prefix frontend run build       # Build de produção frontend
```
