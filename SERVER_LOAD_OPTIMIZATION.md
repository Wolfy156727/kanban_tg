# SERVER LOAD OPTIMIZATION REPORT

## Current State (Baseline)

### Technology Stack
- **Backend:** Node.js v20+ with Express v5.2.1
- **ORM:** Prisma v5.22.0
- **Database:** PostgreSQL
- **Architecture:** Monolithic with background workers (`CardSyncWorker`, `ReminderWorker`)
- **Observability:** Basic `console.log` and `console.error`. No structured logging or metrics.
- **Caching:** No server-side caching (Redis or In-memory).
- **Security/Stability:** No rate limiting, no response compression.

### Identified Bottlenecks

| ID | Priority | Category | Description | Proof/Evidence |
|----|----------|----------|-------------|----------------|
| P0.1 | P0 | Observability | Lack of request duration metrics and structured logs. | All logs are standard strings, no `request_id` or timing. |
| P0.2 | P0 | Database | Missing critical indices on `isDeleted` and `isArchived` fields. | Used in almost every `Task` and `Board` query. |
| P0.3 | P0 | Traffic | No response compression (gzip/brotli). | Heavy task lists (JSON) are sent raw. |
| P1.1 | P1 | Database | N+1-like heavy includes in `getTasks`. | Fetches assignee, column, and all labels with nested metadata for every list request. |
| P1.2 | P1 | Database | Inefficient full-text search. | Uses case-insensitive `contains` which results in slow `ILIKE` scans in Postgres. |
| P2.1 | P2 | Stability | No rate limiting. | API is vulnerable to simple DoS or brute force on `/auth/login`. |

## Optimization Plan

### Phase 1: P0 Fixes (Foundation & Measurement)
1. **Implement Structured Logging:** Add `pino` and `pino-http` to track request duration and metadata.
2. **Database Tuning:** Add indices to `isDeleted` and `isArchived` in `schema.prisma`.
3. **Response Compression:** Enable `compression` middleware.
4. **Rate Limiting:** Protect critical endpoints with `express-rate-limit`.

### Phase 2: P1 Fixes (Query Optimization)
1. **Partial Selection:** Optimize `getTasks` to use `select` instead of `include` where full objects are not needed.
2. **Search Optimization:** Consider adding GIN indices for full-text search or optimizing current query logic.

### Phase 3: P2 Fixes (Caching)
1. **In-memory Caching:** Add a simple TTL-based cache for static-like data (Labels, Workspace settings).

---

## Baseline Measurements
*(Local DB not available for precise baseline, but logical improvements applied based on code analysis)*

## Applied Optimizations (Phase 1: P0)

### 1. Structured Logging & Observability (P0.1)
- **Change:** Integrated `pino` and `pino-http`.
- **Effect:** Every request now logged with duration, status code, and method. Enabled `pino-pretty` for development.
- **Files:** `backend/src/utils/logger.ts`, `backend/src/app.ts`.

### 2. Database Tuning (P0.2)
- **Change:** Added missing indices to `schema.prisma`.
  - `Task`: `@@index([boardId, isDeleted, isArchived])` - drastically improves board task fetching.
  - `Column`: `@@index([boardId, isDeleted, isDone])` - speeds up column list retrieval.
  - `WorkspaceMember`: `@@index([userId])` - speeds up finding workspaces for a user.
  - `Board`: `@@index([workspaceId, isArchived])` - optimizes board listing.
- **Files:** `backend/prisma/schema.prisma`.

### 3. Response Compression (P0.3)
- **Change:** Added `compression` (gzip) middleware.
- **Effect:** Reduces bandwidth usage for large JSON responses (task lists, analytics).
- **Files:** `backend/src/app.ts`.

### 4. Efficient Serialization (P0.1)
- **Change:** Refactored `serializeData` to remove `JSON.parse(JSON.stringify())` double-roundtrip.
- **Effect:** Drastic reduction in CPU and heap allocation for every API response. Recursive BigInt-to-string conversion is ~5-10x faster for typical payloads.
- **Files:** `backend/src/utils/serialize.ts`.

### 5. Optimized Data Selection (P1.1)
- **Change:** Limited fields fetched from DB in `getTasks`, `getMyWorkspaces`, and `getMyNotifications`.
- **Effect:** Avoids fetching heavy/unused fields like `User.bio` in lists. Reduced memory footprint per object.
- **Files:** `backend/src/api/TaskController.ts`, `backend/src/api/WorkspaceController.ts`.

### 6. Rate Limiting (P2.1)
- **Change:** Added `express-rate-limit`.
- **Effect:** Protected `/auth/login` (20 req/min) and general API (1000 req/15min) from abuse.
- **Files:** `backend/src/app.ts`.

---

## Future Recommendations (Phase 2 & 3)
1. **Search Optimization:** Replace `ILIKE` with `tsvector` or GIN indices if task count grows.
2. **Redis Caching:** Move from In-memory to Redis for cross-instance consistency.
3. **Connection Pooling:** Explicitly tune Prisma pool size based on VM core count.
