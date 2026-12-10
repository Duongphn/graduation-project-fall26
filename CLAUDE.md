# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

ToyFlow is a graduation project: a marketplace where parents rent, buy, sell and donate toys. Two independent npm projects live side by side, each with its own `package.json` and lockfile (no workspace tooling at the root):

- `server/` — Express 5 + TypeScript (ESM, Node 20+) + Mongoose + Socket.IO backend.
- `frontend/` — React 19 + Vite + TypeScript, antd 6 + Tailwind 4, TanStack Query, react-hook-form + zod.

User-facing text, error messages, test names and most commit messages are written in Vietnamese. Keep that convention.

## Commands

Run everything from inside `server/` or `frontend/`. CI (`.github/workflows/ci.yml`) runs `lint`, `test`, `build` for both on pushes/PRs to `main` and `develop`.

Backend (`server/`):

```bash
npm run dev            # tsx watch src/server.ts, port 3000
npm run typecheck
npm run lint           # also enforces layer boundaries, see below
npm test               # all tests, in-memory MongoDB replica set
npx vitest run tests/rental-create.test.ts          # one file
npx vitest run -t "tên test"                         # by test name
npx vitest run --config vitest.unit.config.ts        # fast pure-logic tests in tests/unit/, no MongoDB
npm run build
npm run db:seed-categories   # other one-off scripts: see package.json "jobs:*" / "db:*"
```

Frontend (`frontend/`):

```bash
npm run dev            # Vite on 5173, proxies /api and /socket.io to localhost:3000
npm run lint
npm test               # vitest + jsdom
npx vitest run src/features/rentals/rental-orders-api.test.tsx
npm run build          # tsc -b && vite build
```

`.claude/launch.json` defines `backend` and `frontend` preview configs.

Local backend setup: copy `server/.env.example` to `.env`. The server refuses to start without `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`. MongoDB **must** be a replica set (`mongod --replSet rs0`, then `rs.initiate()`), because rental, wallet and listing flows use `withTransaction`. Toy search uses Atlas Search (index definitions in `server/infra/atlas-search/`).

## Backend architecture

Read `server/docs/backend-architecture.md` before adding a module. Key points:

- Layered MVC, files named `<singular-kebab-name>.<layer>.ts`. Request flow: `routes → controllers → services → repositories / models`.
- Services depend only on ports in `src/interfaces/`. Implementations (Cloudinary, email, PayOS, Gemini, event notifiers) live in `src/integrations/`. `src/container.ts` is the **only** place that wires integrations into services; `createApp(overrides)` / `createContainer(overrides)` let tests swap adapters or whole services.
- ESLint `no-restricted-imports` enforces the boundaries: services can't import integrations/controllers/routes; controllers can't import models/repositories/integrations; routes can't import models/repositories; models may only import constants/types.
- Features never import each other to react to events. Cross-feature reactions are subscriptions registered in `src/event-handlers.ts` (e.g. `notification.subscriptions.ts`, `donation.subscriptions.ts`).
- Adding a module: model (+ export in `models/index.ts`) → ports → service with ports via constructor → validation, controller, `create<X>Router(service)` → build in `container.ts` and mount in `routes/index.ts` → tests.
- Errors: services throw `AppError` (`src/utils/app-error.ts`); the error middleware produces the envelope. All responses follow `server/docs/api-conventions.md`: `{ success: true, data, message?, pagination? }` or `{ success: false, error: { code, message, details? } }`. OpenAPI is generated from zod (`src/config/openapi.ts`).
- Status catalogs and allowed transitions live in `src/constants/` (e.g. `rental-order-status.ts`, `donation-request-transitions.ts`). Every order status change is also recorded in `OrderStatusHistory`.
- Business timings (deadlines, fees) are read from the `SystemSetting` collection via `SystemSettingService.getNumbers(prefix, defaults)`, not hard-coded. Dates are reasoned about in Vietnam time (see `services/rental-time.ts`).
- Background interval jobs start in `server.ts` (`src/jobs/`): order timers (every minute), donation expiry, PayOS payment expiry, account unlock. A new order flow with deadlines implements `DueTimerSource` (`interfaces/order-timer.ports.ts`) and is passed to `startOrderTimersJob([...])`.
- Scope guardrails: `Shipping` is only a status (no carriers, fees or tracking). AI is advisory; admins make the final moderation and dispute decisions. The AI toy advisor (`POST /api/v1/ai/toy-advice`, Gemini) is feature-flagged by `AI_ADVISOR_ENABLED`; design in `server/docs/ai-advisor-design.md` explains the `US-xx` / `BR-xx` codes in comments.

Reference docs: `server/docs/models.md` (collections), `server/docs/api/*.md` (endpoints), `docs/superpowers/specs/` (feature designs, e.g. the UC06–UC11 rental flow).

### Backend tests

- `vitest.config.ts` starts one shared `MongoMemoryReplSet` (`tests/setup/mongo-global-setup.ts`); each test file calls `useTestDatabase()` from `tests/support/test-database.ts` to get its own database, so files run in parallel.
- Feature tests mount routers with `testAuth` (`tests/support/test-auth.ts`): headers `x-test-user` / `x-test-role` set `req.auth` without real JWTs. Fixtures are in `tests/helpers/`; `tests/support/fake-advisor-llm.ts` replaces Gemini.
- `tests/unit/*.unit.test.ts` cover pure logic only (no DB) and are run with `vitest.unit.config.ts`; test IDs like `UT-RT-01` in the names map to the QA report in `docs/qa/`.

## Frontend architecture

- Code is organized by feature in `src/features/<feature>/` (API module + `components/`), with shared pieces in `src/components`, `layouts`, `hooks`, `schemas`, `utils`. Routes and path constants are in `src/routes/` (`paths.ts`, `app-routes.tsx`, `admin-routes.tsx`, lazy-loaded pages).
- HTTP goes through `src/services/http.ts` (`apiGet`, etc. over the axios `httpClient`): it unwraps the success envelope and turns backend errors into `ApiError` with Vietnamese fallback messages. Realtime notifications/chat use `services/realtime-socket.ts`.
- `src/utils/text.ts` `normalizeText` must stay identical to `server/src/utils/text.ts`; a test compares them.
- Tests (see `frontend/README.md`): `*.test.ts(x)` next to the file under test; render with `renderWithProviders` / `renderHookWithProviders` from `src/test/render.tsx`; mock at module level (`vi.mock('../api')` or `vi.mock('../services/http')`), never hit the network; query by role/label/text with `userEvent`, no snapshots or class assertions. Test files are excluded from `tsconfig.app.json` and type-checked by `tsconfig.test.json`.

## Deployment

- Backend staging: Render (`render.yaml`, `rootDir: server`, health check `/api/v1/health`).
- Frontend: Vercel, deployed by `.github/workflows/deploy-frontend.yml` on pushes to `develop` touching `frontend/**`; API base URL via `VITE_API_BASE_URL`.

## Workflow

- Day-to-day branch is `develop`; feature/fix branches merge into it via PR. Commit messages use conventional prefixes with a module scope and a Vietnamese description, e.g. `fix(rentals): ...`.
- Do not commit on your own; give the user the commit commands instead.
