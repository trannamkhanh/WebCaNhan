# nook. Batch B (HK2 Capstone Project Workspace) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy the `Dự án` (`work-projects`) workspace on `nook.` with multi-project Kanban + Calendar deadline sync, References & Citations vault (IEEE/APA export), read-only GitHub tracker (`GET /api/projects/github`), and full desktop/mobile/Command Palette integration on a strictly \$0/month stack.

**Architecture:** Isolate per-user project data into three flat Firestore subcollections (`users/{uid}/projects`, `users/{uid}/projectTasks`, `users/{uid}/projectResources`) requiring zero composite indexes, link task deadlines deterministically to `users/{uid}/events` while preserving immutable `createdAt`, isolate GitHub REST reads behind an authenticated server route (`GET /api/projects/github`) with strict SSRF validation, and compose `ProjectsView` from three focused sub-panels (`ProjectKanbanPanel`, `ProjectResourcesPanel`, `ProjectGitHubPanel`).

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS v4, Lucide React, Firebase Auth + Firestore (client + Admin SDK), Zod, Vitest + Testing Library. Zero new runtime dependencies.

**Spec:** `D:\AppCaNhan\docs\superpowers\specs\2026-12-12-academic-batch-b-design.md`

## Global Constraints

- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); **zero gradients**, **zero emojis**, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of internal stack jargon (`Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- Zero new runtime npm dependencies in `apps/web/package.json`.
- Zero new Firestore composite indexes (`projects`, `projectTasks`, `projectResources` fetched via simple collection subscriptions + client-side filtering/sorting).
- Every edit to `firebase/firestore.rules` MUST be authored by the mandatory `firestore-rules-author` subagent (never edited by task implementers directly).
- Never import server-only modules (`firebase-admin`, `github-server.ts`) inside `"use client"` files — keep shared types & parsers in `github-types.ts`.
- Mobile-first ergonomics (`min-h-10`/`h-10 sm:h-9`, `.no-scrollbar` horizontal pill rails, 16px mobile inputs, bottom-sheet modals with `pb-safe sm:pb-0`).
- Local repo strictly under `D:\AppCaNhan`. Windows PowerShell 5.1 shell (`;` instead of `&&`).

## Review Focus

1. **Calendar Event `createdAt` Immutability & Orphan Cleanup:** Updating a synced task's due date or title MUST read existing `users/{uid}/events/{linkedEventId}` to preserve immutable `createdAt`, and turning off `syncToCalendar`, clearing `dueAt`, deleting the task, or cascade-deleting the project MUST remove the linked calendar event without touching any Note-linked events (`sourceNoteId !== null`). Pinned in Task 1 + Task 3 tests.
2. **GitHub SSRF, PR-in-Issues Leak & Empty Repo `409`:** `parseGitHubRepoInput` MUST reject host spoofing, path traversal (`..`), query strings, and invalid owner/repo segments; `/api/projects/github` MUST filter out items with `pull_request` from `/issues` and gracefully return `commits: []` when GitHub returns `409` for an empty repository. Pinned in Task 2 tests.
3. **Stale-Response & Abort Race Safety in GitHub Panel:** Switching projects or clicking `"Làm mới"` rapidly while a prior `/api/projects/github` request is in flight MUST abort the stale request and prevent its `finally` block from clearing `isLoading` or overwriting the newer project's snapshot. Pinned in Task 4 tests.
4. **URL Scheme & Citation Safety in Resources Vault:** Only `http://` and `https://` URLs are accepted (rejecting `javascript:` / `data:` schemes both in UI validation and Firestore rules `isValidUrl`), tags are normalized and capped at `8`, and IEEE/APA exports handle missing authors/year gracefully without `"undefined"` or empty brackets. Pinned in Task 1 + Task 4 tests.
5. **Existing Mobile 5-Tab & `page.test.tsx` Compatibility:** Adding `work-projects` to `AppShell` MUST keep mobile bottom nav strictly at 5 buttons (`Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm`), place `Dự án` inside the `"Thêm"` sheet (marking `"Thêm"` active when `activeView === "work-projects"`), and preserve every existing desktop sidebar accessible-name query in `app-shell.test.tsx` and `page.test.tsx`. Pinned in Task 5 tests.

---

### Task 1: Domain Types, Firestore Security Rules (`firestore-rules-author`), Templates & Pure Helpers

**Files:**
- Modify: `firebase/firestore.rules` (authored via mandatory `firestore-rules-author` subagent FIRST, before Task 1 implementer commits)
- Modify: `apps/web/src/types/domain.ts`
- Create: `apps/web/src/lib/projects/helpers.ts`
- Create: `apps/web/src/lib/projects/helpers.test.ts`

**Interfaces:**
- Consumes: `CalendarEventDoc` from `apps/web/src/types/domain.ts`.
- Produces:
  - In `apps/web/src/types/domain.ts`:
    - `NavViewId` extended with `"work-projects"`
    - `ProjectTaskColumn = "idea" | "in_progress" | "review" | "done"`
    - `ProjectTaskPriority = "low" | "medium" | "high"`
    - `ProjectResourceKind = "paper" | "docs" | "library" | "design" | "other"`
    - `ProjectDoc`, `ProjectTaskDoc`, `ProjectResourceDoc`
  - In `apps/web/src/lib/projects/helpers.ts`:
    - `PROJECT_COLUMNS`, `PROJECT_PRIORITIES`, `PROJECT_RESOURCE_KINDS` metadata arrays
    - `HK2_MILESTONE_TEMPLATE`: 7 starter IT capstone milestone specs
    - `makeProjectDeadlineEventId(taskId: string): string`
    - `buildCalendarEventFromTask(projectName: string, task: ProjectTaskDoc, existingCreatedAt: number | null, nowMs?: number): CalendarEventDoc`
    - `buildTemplateTasksForProject(projectId: string, startOrder: number, nowMs?: number): ProjectTaskDoc[]`
    - `createDemoProjectsSeed(referenceDate?: Date): { projects: ProjectDoc[]; tasks: ProjectTaskDoc[]; resources: ProjectResourceDoc[] }`
    - `normalizeHttpUrl(raw: string): string | null`
    - `parseResourceTags(raw: string): string[]`
    - `formatCitations(resources: readonly ProjectResourceDoc[], style: "ieee" | "apa"): string`
    - `countOpenProjectTasks(tasks: readonly ProjectTaskDoc[]): number`

- [ ] **Step 1 (Controller):** Delegate `firebase/firestore.rules` update to `firestore-rules-author` adding `isValidProject(projectId)`, `isValidProjectTask(taskId)`, `isValidProjectResource(resourceId)` and `projects`, `projectTasks`, `projectResources` subcollections under `match /users/{uid}` with `areImmutableFieldsUnchanged(['createdAt'])`.
- [ ] **Step 2 (TDD RED):** Write `apps/web/src/lib/projects/helpers.test.ts` covering `makeProjectDeadlineEventId` length/determinism, `buildCalendarEventFromTask` (`sourceNoteId: null`, `autoDetected: false`, `allDay: true`, `createdAt` preservation, `completed` mirroring `done`), `buildTemplateTasksForProject` (7 milestones), `createDemoProjectsSeed`, `normalizeHttpUrl` (accepts `https://`/`http://`, rejects `javascript:`/`data:`/invalid), `parseResourceTags` (deduped, trimmed, max 8), `formatCitations` (IEEE & APA with and without authors/year), and `countOpenProjectTasks`.
- [ ] **Step 3:** Run `npx vitest run src/lib/projects/helpers.test.ts` and confirm RED failure.
- [ ] **Step 4 (GREEN):** Update `apps/web/src/types/domain.ts` and implement `apps/web/src/lib/projects/helpers.ts`.
- [ ] **Step 5:** Run `npx vitest run src/lib/projects/helpers.test.ts`, `npx tsc --noEmit`, `npm run lint`; confirm clean pass.
- [ ] **Step 6:** Commit `firebase/firestore.rules`, `apps/web/src/types/domain.ts`, `apps/web/src/lib/projects/helpers.ts`, `apps/web/src/lib/projects/helpers.test.ts` as `feat(projects): add project domain types, firestore rules, templates, and helpers`.

---

### Task 2: Read-Only GitHub Tracker Backend (`GET /api/projects/github`)

**Files:**
- Create: `apps/web/src/lib/projects/github-types.ts`
- Create: `apps/web/src/lib/projects/github-types.test.ts`
- Create: `apps/web/src/lib/projects/github-server.ts`
- Create: `apps/web/src/lib/projects/github-server.test.ts`
- Create: `apps/web/src/app/api/projects/github/route.ts`

**Interfaces:**
- Consumes: `AuthError`, `verifyAllowedRequest`, `VerifiedUserIdentity` from `@/lib/firebase/admin`.
- Produces:
  - In `apps/web/src/lib/projects/github-types.ts` (client-safe, zero server imports):
    - `ParsedGitHubRepo { owner: string; repo: string; fullName: string }`
    - `GitHubPullItem`, `GitHubIssueItem`, `GitHubCommitItem`, `GitHubRepoMeta`, `GitHubRepoSnapshot`
    - `parseGitHubRepoInput(raw: string): ParsedGitHubRepo | null`
    - `createDemoGitHubSnapshot(repoInput?: string | null): GitHubRepoSnapshot`
  - In `apps/web/src/lib/projects/github-server.ts`:
    - `GitHubServiceError` (`status`, `code`)
    - `fetchGitHubRepoSnapshot(repoInput: string, deps?: GitHubFetchDeps): Promise<GitHubRepoSnapshot>`
    - `handleGitHubProjectRequest(req: Request, deps?: GitHubRouteDeps): Promise<Response>`
  - In `apps/web/src/app/api/projects/github/route.ts`:
    - `export const runtime = "nodejs"; export const maxDuration = 20;`
    - `export async function GET(req: Request): Promise<Response>`

- [ ] **Step 1 (TDD RED):** Write `github-types.test.ts` (valid `owner/repo`, `https://github.com/owner/repo`, `.git` suffix, sub-paths `/pulls`, rejecting non-github hosts, traversal `..`, query strings, invalid chars; plus `createDemoGitHubSnapshot`) and `github-server.test.ts` (401/403 auth errors, 400 invalid repo, 200 happy path filtering `pull_request` items out of `issues`, empty repo `409` commits returning `commits: []`, optional `GITHUB_TOKEN` bearer header, 404 private/missing repo message, 429 rate-limit message, 502 upstream failure with zero raw secret/stack leak).
- [ ] **Step 2:** Run focused vitest and confirm RED failure.
- [ ] **Step 3 (GREEN):** Implement `github-types.ts`, `github-server.ts`, and `apps/web/src/app/api/projects/github/route.ts`.
- [ ] **Step 4:** Run `npx vitest run src/lib/projects/github-types.test.ts src/lib/projects/github-server.test.ts`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5:** Commit as `feat(projects): add authenticated read-only GitHub tracker route`.

---

### Task 3: Firestore Project Persistence Sync & Kanban Board Panel

**Files:**
- Create: `apps/web/src/lib/projects/sync.ts`
- Create: `apps/web/src/lib/projects/sync.test.ts`
- Create: `apps/web/src/components/work/project-kanban-panel.tsx`
- Create: `apps/web/src/components/work/project-kanban-panel.test.tsx`

**Interfaces:**
- Consumes:
  - `ProjectDoc`, `ProjectTaskDoc`, `ProjectResourceDoc`, `ProjectTaskColumn`, `ProjectTaskPriority` from `@/types/domain`
  - `makeProjectDeadlineEventId`, `buildCalendarEventFromTask`, `buildTemplateTasksForProject`, `PROJECT_COLUMNS`, `PROJECT_PRIORITIES` from `@/lib/projects/helpers`
  - `getFirestoreDb` from `@/lib/firebase/client`
- Produces:
  - In `apps/web/src/lib/projects/sync.ts`:
    - `saveProjectDoc(uid: string, project: ProjectDoc): Promise<ProjectDoc>`
    - `deleteProjectCascadeBatch(uid: string, projectId: string, tasks: readonly ProjectTaskDoc[], resources: readonly ProjectResourceDoc[]): Promise<void>`
    - `saveProjectTaskWithCalendar(uid: string, projectName: string, task: ProjectTaskDoc, prevLinkedEventId: string | null): Promise<ProjectTaskDoc>`
    - `deleteProjectTaskWithCalendar(uid: string, taskId: string, linkedEventId: string | null): Promise<void>`
    - `seedProjectTasksBatch(uid: string, tasks: readonly ProjectTaskDoc[]): Promise<void>`
    - `saveProjectResourceDoc(uid: string, resource: ProjectResourceDoc): Promise<ProjectResourceDoc>`
    - `deleteProjectResourceDoc(uid: string, resourceId: string): Promise<void>`
  - In `apps/web/src/components/work/project-kanban-panel.tsx`:
    - `ProjectKanbanPanel` (`project`, `tasks`, `onSaveTask`, `onMoveTask`, `onDeleteTask`, `onSeedTemplate`, `autoOpenCreateToken?`, `highlightTaskId?`)

- [ ] **Step 1 (TDD RED):** Write `sync.test.ts` (verifying `saveProjectTaskWithCalendar` preserves existing `createdAt` via `getDoc`, deletes linked event when `syncToCalendar=false` or `dueAt=null`, `deleteProjectCascadeBatch` chunks `<= 400` ops and removes project + tasks + resources + linked calendar events, and `saveProjectResourceDoc` enforces `normalizeHttpUrl` and `<= 8` tags) and `project-kanban-panel.test.tsx` (renders 4 columns + progress counts, mobile column filter pills, 1-click template seed button, create/edit/delete task modal with due date + `"Đồng bộ hạn sang Lịch"` toggle, 1-tap column move buttons, and Escape modal close).
- [ ] **Step 2:** Run focused vitest and confirm RED failure.
- [ ] **Step 3 (GREEN):** Implement `apps/web/src/lib/projects/sync.ts` and `apps/web/src/components/work/project-kanban-panel.tsx`.
- [ ] **Step 4:** Run `npx vitest run src/lib/projects/sync.test.ts src/components/work/project-kanban-panel.test.tsx`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5:** Commit as `feat(projects): add Firestore project sync helpers and Kanban board panel`.

---

### Task 4: References & Citations Panel + Read-Only GitHub Panel

**Files:**
- Create: `apps/web/src/components/work/project-resources-panel.tsx`
- Create: `apps/web/src/components/work/project-resources-panel.test.tsx`
- Create: `apps/web/src/components/work/project-github-panel.tsx`
- Create: `apps/web/src/components/work/project-github-panel.test.tsx`

**Interfaces:**
- Consumes:
  - `ProjectDoc`, `ProjectResourceDoc`, `ProjectResourceKind` from `@/types/domain`
  - `PROJECT_RESOURCE_KINDS`, `normalizeHttpUrl`, `parseResourceTags`, `formatCitations` from `@/lib/projects/helpers`
  - `parseGitHubRepoInput`, `createDemoGitHubSnapshot`, `GitHubRepoSnapshot` from `@/lib/projects/github-types`
  - `useOptionalAuth` from `@/components/auth/auth-provider`
- Produces:
  - `ProjectResourcesPanel` (`project`, `resources`, `onSaveResource`, `onDeleteResource`, `autoOpenCreateToken?`, `highlightResourceId?`)
  - `ProjectGitHubPanel` (`project`, `onSaveRepo`, `isDemoMode`)

- [ ] **Step 1 (TDD RED):** Write `project-resources-panel.test.tsx` (kind filter pills + search, create/edit/delete modal rejecting invalid/javascript URLs, external `rel="noopener noreferrer"` links, 1-click IEEE & APA clipboard copy with feedback) and `project-github-panel.test.tsx` (Demo Mode snapshot display, live fetch calling `/api/projects/github?repo=...` with Bearer token, invalid repo client validation, error state for 404/429, and overlapping refresh/project-switch abort race keeping `isLoading` accurate for the latest request).
- [ ] **Step 2:** Run focused vitest and confirm RED failure.
- [ ] **Step 3 (GREEN):** Implement `project-resources-panel.tsx` and `project-github-panel.tsx`.
- [ ] **Step 4:** Run `npx vitest run src/components/work/project-resources-panel.test.tsx src/components/work/project-github-panel.test.tsx`, `npx tsc --noEmit`, `npm run lint`.
- [ ] **Step 5:** Commit as `feat(projects): add references citation vault and read-only GitHub panel`.

---

### Task 5: `ProjectsView` Shell + `AppShell`, `HomePage`, and `CommandPalette` Integration

**Files:**
- Create: `apps/web/src/components/work/projects-view.tsx`
- Create: `apps/web/src/components/work/projects-view.test.tsx`
- Modify: `apps/web/src/components/layout/app-shell.tsx`
- Modify: `apps/web/src/components/layout/app-shell.test.tsx`
- Modify: `apps/web/src/lib/search/command-search.ts`
- Modify: `apps/web/src/components/layout/command-palette.tsx`
- Modify: `apps/web/src/components/layout/command-palette.test.tsx`
- Modify: `apps/web/src/app/page.tsx`
- Modify: `apps/web/src/app/page.test.tsx`

**Interfaces:**
- Consumes: `ProjectKanbanPanel`, `ProjectResourcesPanel`, `ProjectGitHubPanel`, `apps/web/src/lib/projects/sync.ts`, `apps/web/src/lib/projects/helpers.ts`, `useAuth`.
- Produces:
  - `ProjectsView` (`onOpenTaskCountChange?`, `initialSubTab?`, `initialProjectId?`, `initialTaskId?`, `initialResourceId?`, `pendingAction?`, `navigationToken?`)
  - `AppShellProps.projectOpenTaskCount?: number`
  - `CommandPaletteProps`: optional `onSelectProjectTask?`, `onSelectProjectResource?`, `onCreateProjectTask?`, `onCreateProjectResource?` (backward-compatible optional props so existing `CommandPalette` tests keep passing without breaking!).

- [ ] **Step 1 (TDD RED):** Write `projects-view.test.tsx` (Demo Mode multi-project switcher, create/edit/delete project, switching 3 sub-tabs `Bảng việc`, `Tài liệu & Trích dẫn`, `GitHub`, reporting open task count, deep-link tab & pendingAction handling, and Firestore subscription error isolation) and extend `app-shell.test.tsx`, `command-palette.test.tsx`, and `page.test.tsx` (verifying 5-tab mobile bottom bar unchanged, `Dự án` first in `"Thêm"` sheet + desktop sidebar, `Ctrl+K` navigation & task/resource search into `ProjectsView`).
- [ ] **Step 2:** Run focused vitest and confirm RED failure.
- [ ] **Step 3 (GREEN):** Implement `projects-view.tsx` and wire `app-shell.tsx`, `command-search.ts`, `command-palette.tsx`, and `page.tsx`.
- [ ] **Step 4:** Run full verification in `D:\AppCaNhan\apps\web`: `npm run lint`, `npx tsc --noEmit`, `npm test` (confirm ALL existing + new tests pass cleanly with 0 failures and 0 timeouts).
- [ ] **Step 5:** Commit as `feat(projects): integrate ProjectsView into AppShell, HomePage, and CommandPalette`.
