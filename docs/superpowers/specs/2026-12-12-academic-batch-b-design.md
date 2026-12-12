# nook. — Batch B: HK2 Capstone Project Workspace Design Spec

**Date:** 2026-12-12  
**Scope:** Add a dedicated **`Dự án`** (`work-projects`) workspace inside `nook.` for preparing and managing the HK2 IT capstone project (and any future personal/team projects):
1. **Minimalist Milestone Kanban Board** (`Ý tưởng` · `Đang làm` · `Chờ duyệt` · `Xong`) with multi-project selector, 1-click 7-milestone IT capstone starter template, 1-tap mobile-friendly stage transitions (plus optional desktop drag-and-drop), priority/stage tags, and optional **Calendar deadline sync** directly to `users/{uid}/events` without colliding with Note-synced events.
2. **References & Citations Vault** (`users/{uid}/projectResources`) to capture papers, technical docs, libraries, and design references with author/year/tags/takeaways and 1-click **IEEE** & **APA** bibliography export.
3. **Read-Only GitHub Tracker** (`GET /api/projects/github?repo=owner/repo`) displaying repo overview, open Pull Requests, open Issues (strictly separated from PRs), and latest 10 Commits for any public repository out of the box, with optional server-side `GITHUB_TOKEN` support for private repositories or higher rate limits.
4. **Workspace Integration:** Desktop sidebar link + top item in mobile `"Thêm"` bottom sheet (keeping mobile bottom nav strictly at 5 tabs), active open-task badge, and `Ctrl + K` Command Palette navigation, quick actions, and live search over project tasks & resources.

**Stack Cost Constraint:** Strictly \$0/month (reuses Firebase Spark Firestore with **zero new composite indexes**, existing Vercel Next.js serverless API route + `verifyAllowedRequest`, native `fetch` against GitHub REST API — **zero new runtime npm dependencies**).

---

## 1. Goals, Non-Goals & Anti-Goals

### Goals
1. **Multi-Project & Kanban Board (`ProjectKanbanPanel` + `users/{uid}/projects` + `users/{uid}/projectTasks`):**
   - Create, switch, edit (name, description, courseCode, targetDate, githubRepo), and cascade-delete projects (cleaning up tasks, resources, and any synced calendar deadline events in chunked Firestore batches).
   - 4 columns: `Ý tưởng` (`idea`), `Đang làm` (`in_progress`), `Chờ duyệt` (`review`), `Xong` (`done`).
   - 1-click **"Nạp 7 mốc đồ án CNTT"** starter template populating realistic HK2 capstone milestones.
   - Task fields: `title`, `description`, `column`, `priority` (`low | medium | high`), `stage` (optional short label), `dueAt` (optional date), `syncToCalendar` (boolean), `linkedEventId` (deterministic `proj_<taskId>` when synced).
   - Calendar sync reads `getDoc` on existing linked event before writing so `createdAt` remains immutable under `isValidCalendarEvent`, sets `sourceNoteId: null`, `sourceLineKey: null`, `autoDetected: false`, `allDay: true`, `completed: column === "done"`, and cleanly deletes the linked event if `syncToCalendar` is disabled, `dueAt` is cleared, or the task/project is deleted.
2. **References & Citations Vault (`ProjectResourcesPanel` + `users/{uid}/projectResources`):**
   - CRUD for resources: `title`, `url` (`http://` or `https://`), `kind` (`paper | docs | library | design | other`), `authors`, `year`, `tags` (`<= 8`), `takeaway`.
   - Search & filter by resource kind; external link opens cleanly with `rel="noopener noreferrer"`.
   - 1-click **"Sao chép IEEE"** and **"Sao chép APA"** bibliography export for currently filtered/project resources.
3. **Read-Only GitHub Tracker (`ProjectGitHubPanel` + `GET /api/projects/github`):**
   - Authenticated route (`verifyAllowedRequest`), strict `owner/repo` / GitHub URL parser rejecting SSRF/traversal inputs, hardcoded `https://api.github.com/repos/${owner}/${repo}` upstream base.
   - Parallel upstream fetches (repo info, open PRs, open Issues filtered to exclude PRs, latest 10 commits; gracefully handles `409` empty-repo commits response).
   - Optional server env `GITHUB_TOKEN` attaches `Authorization: Bearer ...` header without ever exposing tokens to clients.
   - Friendly Vietnamese error states for invalid repo format (`400`), not found / private repo without token (`404`), GitHub rate limit (`429`), and upstream/network errors (`502`/`504`).
4. **Navigation & Command Palette Integration:**
   - Desktop sidebar: `Dự án` under `Cá nhân` immediately below `Ghi chú & Lịch`.
   - Mobile bottom bar: stays 5 tabs (`Ghi chú`, `Đánh giá`, `Từ vựng`, `Nghe`, `Thêm`); `Dự án` appears first inside `"Thêm"` sheet with live open-task badge.
   - `CommandPalette`: nav entry for `Dự án`, quick actions (`Thêm việc đồ án`, `Lưu tài liệu tham khảo`), and search results across tasks & resources.

### Non-Goals
- No GitHub OAuth flow or write actions (creating issues, merging PRs, committing from browser).
- No multi-user shared project boards (strictly isolated per-user under `users/{uid}/...`).
- No heavy third-party DnD or citation libraries (keep zero new runtime npm dependencies).

### Anti-Goals
- Never break any of the existing 454 unit/component/integration tests (`AppShell` 5-tab mobile layout, `page.test.tsx` desktop queries, `NotesCalendarView` sync isolation).
- Never use gradients, emojis, or internal technical jargon (`Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`) in visible Vietnamese UI copy (note: `"GitHub"`, `"Pull Request"`, `"Issue"`, `"Commit"`, `"IEEE"`, `"APA"`, `"Kanban"` are domain terms explicitly requested by the user).
- Never allow unauthenticated or non-allowlisted callers to use `/api/projects/github` or expose `GITHUB_TOKEN` / raw upstream errors.
- Never write `firebase/firestore.rules` directly in the main agent — delegate strictly to `firestore-rules-author`.

---

## 2. Approaches Considered

1. **Approach A — Dedicated `Dự án` View in Sidebar + First Item in Mobile `"Thêm"` Sheet with 3 Internal Sub-Tabs (Selected):**
   - Keeps `Ghi chú & Lịch` clean and uncluttered while giving Kanban, References, and GitHub breathing room across both desktop and mobile viewports without crowding the 5-button mobile bottom bar.
2. **Approach B — Embed Kanban/References/GitHub Inside `Ghi chú & Lịch` (Rejected):**
   - Overloads an already dense 2-column workspace and degrades mobile readability.

---

## 3. Global Constraints
- Flat monochrome Zinc aesthetic (`--bg`, `--surface`, `--surface-muted`, `--border`, `--text`, `--accent`, status tokens only); **zero gradients**, **zero emojis**, Lucide icons `strokeWidth={1.65}`–`1.75`.
- Natural Vietnamese user-facing copy free of internal backend/stack jargon (`Firestore`, `Firebase`, `API`, `SDK`, `Vercel`, `Render`, `JSON`, `Zod`).
- Zero new runtime npm dependencies in `apps/web/package.json`.
- Zero new Firestore composite indexes (`projects`, `projectTasks`, `projectResources` fetched via collection subscriptions + JS sorting/filtering).
- All Firestore security rule changes authored by mandatory `firestore-rules-author` subagent and verified live via positive + negative client probes.
- Mobile-first ergonomics (`min-h-10`/`h-10 sm:h-9`, `.no-scrollbar` horizontal pill rails, 16px mobile inputs, bottom-sheet modals with `pb-safe sm:pb-0`).
- Local repo strictly under `D:\AppCaNhan`.
