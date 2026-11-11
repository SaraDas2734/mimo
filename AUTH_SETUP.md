# mimo: Google login and Supabase setup

The code is already integrated into your existing project. You do not need to paste replacement application files. Gemini, ElevenLabs, the study guide, exams, and viva endpoints remain in place, behind authentication.

**Current status:** local frontend build and backend tests can run without a Supabase project. Real sign-in and cloud persistence require the dashboard configuration below. There is no anonymous fallback to your old shared data.

## 1. Packages and terminals on Windows

The official `@supabase/supabase-js` package has been installed and recorded in `frontend/package.json` and `frontend/package-lock.json`. Backend integration uses your existing `httpx`, FastAPI, Pydantic, and python-dotenv packages; no Python Supabase SDK or service-role key is needed.

For a new checkout, from the project folder:

```powershell
cd frontend
npm ci
cd ../backend
py -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

The existing requirements file had mixed UTF-16/UTF-8 encoding. It is now UTF-8 with the same dependency entries, so pip can read it normally.

## 2. Create your Supabase project

1. Open https://supabase.com/dashboard and create a project. Keep the database password private.
2. Copy the **Project URL** and **publishable key** from the project connection/API settings. A legacy public `anon` key also works.
3. Do not use the `service_role` key or secret key in either `.env` file. mimo deliberately uses the signed-in user's token and RLS for database/storage operations.
4. Open **SQL Editor**, paste all of [supabase/migration.sql](supabase/migration.sql), and run it **once**. This migration creates new tables; it is not an idempotent reset script. Review existing tables before running it against an existing database.

The migration creates `profiles`, `subjects`, `study_materials`, `ai_notes`, `study_plans`, `pyq_analyses`, `mock_exams`, `mock_attempts`, `answer_evaluations`, `viva_sessions`, `chat_history`, `user_preferences`, and the internal `workspace_files` manifest.

Every student table has RLS. Profiles use `auth.uid() = id`; other tables use `auth.uid() = user_id` for reads and writes. Composite subject foreign keys prevent linking records to another student's subject. Generated feature data is stored as JSON alongside indexed UUID/user/subject/timestamp fields to preserve existing feature response formats.

## 3. Configure Google OAuth

1. Open https://console.cloud.google.com and select/create a Google Cloud project.
2. In **Google Auth Platform**, configure the app branding, audience, and contact details. During testing, add your own Google address and any teammates as test users.
3. Create an **OAuth client ID**, application type **Web application**.
4. Add the Google **Authorized redirect URI** shown in Supabase's Google provider configuration, usually:

   `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback`

   This Google redirect goes to Supabase. The frontend `/auth/callback` is a separate, later redirect.
5. In Supabase **Authentication → Sign In / Providers → Google**, enable Google and enter the Google client ID and client secret. Keep the client secret in the Supabase dashboard.
6. Disable email/password signup and other providers so Google is the only sign-in method. Keep new user signups enabled if new students should join.
7. Under Supabase **Authentication → URL Configuration**, set Site URL to `http://localhost:5173` for local work. Add these redirect URLs:

   - `http://localhost:5173/auth/callback`
   - `http://127.0.0.1:5173/auth/callback` if using that hostname
   - `https://YOUR_FRONTEND_DOMAIN/auth/callback` when deploying

In production, set Site URL to your HTTPS frontend domain. Use exact allowed redirect URLs.

Official guides: [Google provider](https://supabase.com/docs/guides/auth/social-login/auth-google), [OAuth sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithoauth), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## 4. Configure environment variables

Create `frontend/.env` from `frontend/.env.example`:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY
VITE_API_URL=http://localhost:8000
```

Add these values to your **existing** `backend/.env`; retain your working Gemini and ElevenLabs settings:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY
FRONTEND_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

Frontend `VITE_*` values are public build configuration. They must never contain Gemini keys, ElevenLabs keys, a Google client secret, or a Supabase secret/service-role key. Both `.env` files are ignored by git. Example files contain placeholders only.

Restart **both** processes after configuring environment variables. Changing Vite values in production requires rebuilding the frontend.

## 5. Start mimo

Backend terminal:

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 --workers 1
```

Frontend terminal:

```powershell
cd frontend
npm run dev
```

Open http://localhost:5173. If Windows or your execution environment blocks outbound sockets (`WinError 10013`), the backend needs permitted network access to Supabase, Gemini, and ElevenLabs. Changing API keys does not solve that OS/network restriction.

## 6. How existing features persist

- `AuthGate.tsx` handles Google OAuth, PKCE redirects, session restoration, `/login`, and login protection. Signed-in users enter the existing Dashboard. The account menu shows their Google name/avatar and logout.
- `auth/api.ts` supplies a refreshed Supabase access token to every application API request. File downloads use authenticated fetch and temporary blob URLs rather than putting tokens in URLs.
- FastAPI validates the token through Supabase `/auth/v1/user` **before** calling protected endpoints. User IDs are taken from that verified response. The database and Storage independently enforce RLS with the same token.
- Subjects live in PostgreSQL. Preferences are read from and saved to PostgreSQL, including the six supported palettes and light/dark mode.
- Your existing AI pipeline reads documents, syllabus structures, plans, and attempt histories from files. Each authenticated request gets a private temporary workspace hydrated from private Supabase Storage. New/changed files are uploaded under the verified user UUID. A SQL transaction commits the workspace manifest, document metadata, and generated feature record together before the request is reported as successful. Temporary local files are removed afterwards.
- Existing analytics reads these authenticated cloud-backed attempt/plan files. It does not show other students' files or invented progress.
- AI Notes, PYQ Analyzer, Mock Exams, Answer Evaluator, Viva Coach, and Ask mimo show saved history. Use **Refresh history** after generating work, or reopen the tool. History shows the latest 100 records; older records remain in the database. Viva turns and their history are saved; resuming an unfinished live viva is not implemented.
- Study Planner restores saved schedules through its existing API. Existing study guide and subjective test tools remain reachable from Dashboard cards.

Private bucket: `mimo-documents`, maximum object size 20 MiB, public access disabled. Storage RLS permits paths whose first directory is the authenticated user's UUID. The manifest tracks content hashes. Superseded objects are removed after a successful database commit. A failed cleanup or interrupted upload can leave private orphan objects; periodically remove unreferenced objects after a retention window. They are not public or accessible to other students.

**Existing local data:** old browser subjects and `backend/uploads` are left on disk and are not assigned to a newly signed-in student automatically. Recreate subjects and reupload files under the intended Google account. This avoids assigning shared local data to the wrong person. Keep a backup until you verify your new cloud data.

## 7. Test locally and with two accounts

Automated checks:

```powershell
cd frontend
npm run build
cd ../backend
.\.venv\Scripts\python.exe -m unittest discover -p "test_*.py"
```

Manual acceptance checks after dashboard setup:

1. Open a private browser window. Dashboard requests without an access token must return 401. The frontend should show the login card.
2. Sign in with Google account A. Verify the account name/avatar, create a subject, upload a document, generate notes, create a plan, complete a mock attempt, and run viva/chat. Reload and check saved work and analytics.
3. Change palette and display mode. Log into account A on a second device/browser and verify subjects, uploaded documents, saved history, and preferences.
4. Log out. Sign in as account B. Its first Dashboard should be empty. Attempt to request an account A subject/file UUID while signed in as B: no A data may be returned. Direct Supabase queries using B's token must also return no A rows; attempted inserts linking to A's subject must fail.
5. Verify logout, refresh after logout, OAuth cancellation, offline save errors, and expired sessions. Confirm no tokens appear in URLs or logs.
6. In Supabase confirm all tables have RLS enabled and the Storage bucket is private. Check that authenticated users can only access their own object prefix.

Local automated tests cover invalid/missing tokens, per-user temporary-file isolation, traversal rejection, failed upload behavior, and failed-save responses. They do **not** replace live Google OAuth and two-account RLS/Storage testing against your Supabase project.

## 8. Deployment preparation and current limits

1. Serve the Vite `frontend/dist` output over HTTPS. Set the production `VITE_API_URL`, Supabase URL, and public key before `npm run build`.
2. Configure your frontend host to rewrite unknown paths (including `/login` and `/auth/callback`) to `index.html`.
3. Deploy FastAPI with your backend environment variables. Set `FRONTEND_ORIGINS=https://YOUR_FRONTEND_DOMAIN` (comma-separated exact origins if needed). The backend allows only configured origins; do not use `*`.
4. Use **one backend process/worker and one replica** for this implementation. Per-user locks prevent concurrent requests/devices from overwriting the same workspace within that process. Before using multiple workers/replicas, add distributed locking/versioned transactions or move the remaining AI file operations to direct database/storage services. Do not enable autoscaling with the current workspace bridge.
5. The bridge downloads a user's current files for document/AI requests. This preserves your existing pipeline, but bandwidth and latency grow with library size. Large deployments need subject-scoped hydration, server-side pagination, queues, and direct relational repositories.
6. Long AI/background mapping jobs complete before a successful cloud-save response. Configure reverse-proxy timeouts for your existing AI workloads and a writable temporary directory. Audio requests authenticate without downloading the study workspace.
7. Add host-level rate limits and request/upload limits before inviting public traffic, monitor quota/usage, configure backups, and complete Google's production consent-screen requirements for your audience.

Do not label the app production-verified until live OAuth, account isolation, restore-on-another-device, and deployment smoke tests pass.

## Gemini overload recovery

`backend/gemini_recovery.py` centrally manages generation recovery: two attempts on `GEMINI_MODEL`, followed by one on `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash`). The backup was verified with a live JSON response on the configured account. Recovery uses short exponential backoff with jitter, a 75-second generation budget and per-attempt timeouts. SDK retries are disabled for these calls so nested retries do not multiply. Planner and guide wrappers do not retry an already exhausted sequence. Prompt, JSON and multimodal settings are preserved when switching models.

Authentication, invalid-input, quota and primary-model-not-found errors stop immediately. Only provider generation is retried, before application data is saved. Written evaluation and transcription use the same helper; diagnostics still probe the primary directly. Set `GEMINI_FALLBACK_MODEL` to an empty value to disable switching, retaining at most three primary attempts. Both models use the same Gemini account and applicable quota/billing. A backup cannot guarantee availability during a provider/account-wide outage.

`test_gemini_recovery.py` covers transient recovery, prompt/JSON preservation, failover, terminal errors, deadlines, exhaustion and preventing nested wrapper retries. `/health` now includes the deployed revision when Render supplies `RENDER_GIT_COMMIT`.

## Cloud loading performance

Cloud calls reuse a connection pool for the request, and workspace downloads run with at most four concurrent transfers. Every request still verifies its token and reads the current RLS-protected manifest. Hash-verified immutable objects can be restored from a private disk cache keyed by project, verified owner, object path and digest. The cache is bounded to 128 MiB and expires entries after ten minutes of inactivity; it is ephemeral, not a replacement for Supabase persistence.

Allow-listed metadata GET routes hydrate only JSON and never commit that partial workspace. Other document routes retain full hydration/save semantics. Account reads and audio calls do not wait for the user's document-workspace lock. Synchronous Gemini calls in asynchronous transcription and written-evaluation handlers run in worker threads. Material-status polling stops when no mapping job is pending and avoids overlapping requests.

`mimo_request` logs include path, duration, downloaded-file count and cache-hit count for deployment diagnosis. `test_workspace_performance.py` covers cache isolation/freshness, checksum checks, bounded concurrency, partial-read safety, connection cleanup and event-loop offloading. Cold host startup and Gemini generation time remain external sources of latency.

## Files changed or added

New complete source files: `frontend/src/auth/{supabase.ts,api.ts,authContext.ts,AuthGate.tsx,auth.css}`, `frontend/src/components/SavedHistory.tsx`, `backend/{cloud_workspace.py,user_workspace.py,test_cloud_workspace.py}`, `supabase/migration.sql`, and both `.env.example` files.

Modified existing files: `frontend/src/main.tsx`, `frontend/src/App.tsx`, `frontend/src/themes/themes.css`, `frontend/package.json`, `frontend/package-lock.json`, all existing API-using components (AITool, MaterialsList, ExamManager, MyLibrary, smart_study_guide, StudyAnalytics, SubjectiveTest, UploadMaterial, SyllabusManager), `backend/main.py`, `backend/ai_features.py`, and `backend/requirements.txt` encoding. Complete code is in these files in your workspace; no chat snippets need to be pasted into them.
