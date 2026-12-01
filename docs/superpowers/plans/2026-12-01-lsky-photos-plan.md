# Lsky Pro Real-Shot Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add multi-upload, card thumbnail strip, fullscreen zoomable lightbox, caption editing, and deletion for property photos backed by self-hosted Lsky Pro (`https://img.desperatefish.qzz.io`).

**Architecture:** Express backend proxies image uploads and deletions to Lsky Pro via Node's native `fetch` + `FormData` + `express.raw` (zero new npm dependencies, token kept server-side in `.env`), storing image keys/URLs in SQLite `property_photos`. Frontend renders lightweight thumbnails on property cards and loads lossless originals in an interactive lightbox.

**Tech Stack:** Node.js 20/24, Express 4, SQLite (`better-sqlite3`), Vanilla JS/HTML/CSS, Lsky Pro REST API v1.

---

### Task 1: Database schema & Lsky client (`server/db.js`, `server/lsky.js`)

**Files:**
- Modify: `server/db.js`
- Create: `server/lsky.js`

- [ ] Add `property_photos` table and `rowToPhoto` mapper in `server/db.js`.
- [ ] Implement `isConfigured`, `uploadPhoto`, and `deletePhoto` (with configurable `fetchImpl` for testing) in `server/lsky.js`.

### Task 2: Express photo routes & property/export hooks (`server/routes/photos.js`, `server/routes/properties.js`, `server/index.js`)

**Files:**
- Create: `server/routes/photos.js`
- Modify: `server/routes/properties.js`
- Modify: `server/index.js`

- [ ] Implement `POST /api/properties/:id/photos`, `PATCH /api/photos/:photoId`, and `DELETE /api/photos/:photoId` in `server/routes/photos.js`.
- [ ] Attach `photos` arrays to `GET/POST/PUT /api/properties` and trigger Lsky deletion on `DELETE /api/properties/:id`.
- [ ] Mount `/api` photo router and support `photos` in `/api/export` & `/api/import` inside `server/index.js`.

### Task 3: Frontend thumbnail strip, multi-upload & lightbox (`public/index.html`, `README.md`)

**Files:**
- Modify: `public/index.html`
- Modify: `README.md`

- [ ] Add card thumbnail strip CSS, lightbox modal CSS, and responsive styles in `public/index.html`.
- [ ] Add multi-file photo upload (with progress & HEIC guard), thumbnail rendering on cards/list/map card, and fullscreen zoomable lightbox with caption edit & delete in `public/index.html`.
- [ ] Mention photo feature and link `docs/lsky-pro-setup.md` in `README.md`.

### Task 4: Automated tests & live verification

**Files:**
- Create: `tests/photos.test.js`

- [ ] Add tests covering `server/lsky.js`, photo upload/caption/delete APIs, property cascade delete, and export/import compatibility.
- [ ] Run `npm test`, frontend syntax/DOM verification, commit, push, deploy (`-Build` not required since no `package.json` dependency added), and verify live upload/delete + cloud UI.
