# Deploy mimo on Render

The root Dockerfile builds React and serves it from FastAPI in **one web service**. The deployed frontend uses the same origin as the API, so no production request points at your computer's localhost. Google login callbacks and static assets are public; student API routes still require authentication.

## What is prepared

- `Dockerfile`: Node 24 frontend build, Python 3.13 runtime, Graphviz and DejaVu fonts for PDF/diagram generation, unprivileged runtime user.
- `.dockerignore`: excludes both `.env` files, virtual environments, local uploads, caches, and local outputs from the Docker build context.
- `backend/requirements-deploy.txt`: runtime packages pinned to the versions installed locally.
- `backend/serve.py`: listens on `0.0.0.0:$PORT`, with **one worker**.
- `render.yaml`: one Docker web service on the Free plan, health check `/health`, and dashboard-supplied environment variables.

Docker is not installed on the development computer, so the complete Linux image build must be verified by the hosting build. Local React builds and backend tests do not prove the container build or external OAuth setup.

## 1. Connect hosting and source

Install/connect the Render ChatGPT plugin if you want the assistant to operate the deployment. If those tools do not become available, use https://dashboard.render.com directly.

Render can deploy this Dockerfile from a GitHub/GitLab/Bitbucket repository. Use a private repository, and ensure `.env`, local uploads, and generated outputs are excluded before pushing. This workspace currently has no confirmed deployment repository. Do not upload your entire folder through an interface that ignores `.gitignore`.

## 2. Create the service

Use a Blueprint from `render.yaml`, or create **New → Web Service**, select the repository and Docker runtime, with the repository root as build context and `/Dockerfile` as Dockerfile path. Select the **Free** instance for the initial test. Keep one instance/replica; do not enable autoscaling. No separate Render database or persistent disk is required because student data lives in Supabase.

Free services can sleep when idle, so the first request can take longer. PDF generation and large libraries may exceed a small instance's memory/time limits; measure before inviting public traffic. Do not select a paid plan without checking its price and agreeing to the cost.

Official references: [Docker on Render](https://render.com/docs/docker), [web services and port binding](https://render.com/docs/web-services), [Free plan limits](https://render.com/docs/free).

## 3. Set environment variables in Render

Copy actual values from your local environment into Render's secure environment settings. Do not paste secrets in chat or commit them to source.

```dotenv
SUPABASE_URL=YOUR_ACTUAL_SUPABASE_PROJECT_URL
SUPABASE_PUBLISHABLE_KEY=YOUR_ACTUAL_PUBLIC_KEY
VITE_SUPABASE_URL=YOUR_ACTUAL_SUPABASE_PROJECT_URL
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_ACTUAL_PUBLIC_KEY
GEMINI_API_KEY=YOUR_ACTUAL_GEMINI_KEY
GEMINI_MODEL=gemini-3.5-flash-lite
GEMINI_FALLBACK_MODEL=gemini-3.5-flash
ELEVENLABS_API_KEY=YOUR_ACTUAL_ELEVENLABS_KEY
ELEVENLABS_VOICE_ID=YOUR_ACTUAL_VOICE_ID
ELEVENLABS_MULTILINGUAL_MODEL=eleven_v3
```

These are field names and placeholders, **not usable credentials**. Use your existing configured model values if different. The `VITE_` public values are required during the Docker frontend build; Render exposes environment settings as Docker build arguments. Secret API keys are used only in the Python runtime; the Dockerfile does not declare them as frontend build arguments or copy your `.env` files.

Do not set `VITE_API_URL=http://localhost:8000` on Render. The Dockerfile explicitly builds with `VITE_API_URL=/` for same-origin API calls. `PORT` and `FRONTEND_DIST` already have container defaults.

Deploy and wait for the build and `/health` checks to pass. If a pinned package has no compatible Linux distribution, inspect the build log and resolve the specific dependency before retrying. Do not assume success from service creation alone.

## 4. Configure the final live URL

Once Render gives you the service's actual HTTPS URL:

1. Supabase → Authentication → URL Configuration: set **Site URL** to that URL and add its exact `/auth/callback` URL to allowed Redirect URLs. Keep localhost entries only if you still want local development.
2. Google Cloud → Google Auth Platform → Clients → your Web client: add the live origin under **Authorized JavaScript origins**. The **Authorized redirect URI remains the Supabase callback URL** already configured; it does not become the Render callback.
3. If Google remains in Testing, add every permitted tester in Google Cloud → Audience → Test users. To open registration broadly, complete Google's publishing requirements for your chosen scopes/audience.
4. For this same-origin deployment, no cross-origin browser permission is needed. If you later split frontend and backend, set `FRONTEND_ORIGINS` to exact HTTPS frontend origins and rebuild with the deployed backend's `VITE_API_URL`.

## 5. Smoke test before sharing

From a private browser window, test login, subject creation, upload/open/delete, one AI request, voice, a saved plan, logout/login, and restore from another browser. Confirm a second Google account cannot access the first account's data. Verify `/auth/callback` works on a direct page load and that browser API requests go to the live host, not localhost.

The current workspace adapter requires **one worker and one replica**, including deployment overlap. Complete and drain in-flight requests before a manual redeploy; avoid deployments during active study sessions. Multi-instance/zero-downtime concurrent writers need distributed locking or a versioned database transaction before scaling.

For a public launch, add hosting-level rate limits and usage monitoring for paid AI providers. Existing library hydration grows with each user's file count; see `AUTH_SETUP.md` for architecture limits. The first deployment is a functional pilot until the live smoke and account-isolation checks pass.
