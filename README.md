# Photorange

Take three photos for a solo strip or four for a solo grid. In Split Duo, each person can crop or replace any of their four photos before sharing the set with one button. Shared photos appear in both previews, and both people can download the four-row JPEG once all eight photos are in.

After picking a layout, choose a theme or upload your own JPEG, PNG, or WebP artwork. Use a 2400 × 2400 px master with details near the center. Photorange fills the print with a centered crop, so the same artwork also works as the wide backdrop behind each Duo pair. Split Duo uses the host’s choices for both links and both downloads.

Split Duo also supports a shared backdrop across each photo pair. The browser cuts out the person with the [MediaPipe Selfie Segmenter](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square), and the server receives transparent crops after users choose to share them.

Timed shoots capture each remaining photo in order. Turn on pose prompts or countdown sound, then review and retake individual photos. In a fresh Duo room, both people can open their cameras and tap **Ready together** to share a countdown. They can also shoot on their own time.

Active hosted rooms can use private Supabase Realtime notifications to refresh photos and readiness. Requests still check the room links before reading or changing room data. Polling covers connection failures and ends when both participants have shared their photos.

The live AR props use the [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker). The bundled [float16 model](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task) runs in the browser after a filter is selected. The selected props are drawn into the captured photo.

## Local development

Install Node.js 24. From `frontend/`:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Next.js. To try both sides locally, create a Duo room and open its guest link in a separate browser profile or private window. SQLite stores local Duo rooms under `frontend/.data/`. Run a production build locally with `PHOTO_STORAGE=local` set when starting the server if you want to keep using SQLite.

```sh
npm run format:check
npm run lint
npm run typecheck
npx playwright install chromium
npm test
npm run build
```

## Vercel and Supabase deployment

1. Create a Supabase project. In its SQL editor, run the migrations in `backend/supabase/migrations/` in filename order. Apply each once.
2. Create a Vercel project with the Next.js preset, `frontend` as its root directory, and Node.js 24 as its runtime. Set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and a randomly generated `CRON_SECRET` in its production environment, then deploy. Keep all three variables server-side. The production URL must be reachable by both participants and by the cleanup job.
3. In Supabase Vault, create `photorange_url` with the deployed HTTPS origin and `photorange_cron_secret` with the same value as `CRON_SECRET`. The scheduled job calls the cleanup endpoint at minute 11 each hour. It removes images before deleting room records. Access ends at 24 hours, and cleanup handles records whose expiry was at least 10 minutes ago so in-flight requests can settle.
4. Open a room across two devices on the production URL. Try both roles and download the result from each. Verify camera access on iOS Safari and Android Chrome. To verify cleanup, use a test room, move its `expires_at` into the past via the SQL editor, and confirm the next job removes both photos and the record. Check the Vercel request log for cleanup failures.

Use separate Supabase projects for production and previews if you enable hosted previews. Solo photos stay in browser memory. Duo room links act as role credentials, so share only the guest link and keep the host link for re-entry.

To enable private Realtime, apply the Duo Realtime migration and set `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_REALTIME_JWT_SECRET` in the same Vercel environment. Use a publishable key and the project's enabled legacy JWT signing secret from that same Supabase project. Keep the signing secret server-side. The room API gives each verified participant a short-lived token scoped to that room. When either variable is missing, Duo uses polling.
