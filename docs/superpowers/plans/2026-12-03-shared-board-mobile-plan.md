# Shared Board, Deal Price, Form Subtraction & Mobile Polish Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove personal budget exposure from shared property/map/compare views (moving all budget sizing solely into local Calculator), split price into listing (`price`) and deal (`dealPrice`), simplify property modal entry, and polish mobile responsiveness & touch gestures.

**Architecture:** SQLite gains a nullable `deal_price` column on `properties` mapped through `db.js`, `routes/properties.js`, and `/api/import`. `public/index.html` drops `#budgetBar` and all per-card/list/PK/map budget & mortgage columns, uses `dealPrice || price` across pricing/sorting/calculator prefill, tucks auto-filled location/metro details into a collapsible `<details>` inside `#addModal`, and applies mobile CSS + touch swipe in `#photoLightbox`.

**Tech Stack:** Node.js, Express 4, SQLite (`better-sqlite3`), Vanilla HTML/CSS/JS.

---

### Task 1: Backend `deal_price` schema, API routes & tests

**Files:**
- Modify: `server/db.js`, `server/routes/properties.js`, `server/index.js`, `tests/api.test.js`

- [ ] Add `deal_price REAL` migration and `dealPrice` mapping in `server/db.js`.
- [ ] Persist `deal_price` in `POST`/`PUT` (`server/routes/properties.js`) and `/api/import` (`server/index.js`).
- [ ] Add API test coverage for `dealPrice` CRUD, preservation on partial `PUT`, and export/import roundtrip in `tests/api.test.js`.

### Task 2: Frontend Option-B privacy cleanup, dual prices, form subtraction & mobile adaptation

**Files:**
- Modify: `public/index.html`, `README.md`

- [ ] Remove `#budgetBar`, `#filterBudgetBtn`, `renderBudgetBar`, `evalPropertyFinance`, `syncBudgets`, and budget/monthly indicators from cards, list table, PK matrix, and map floating card.
- [ ] Add `calcMaxMonthly` (local-only) & neutral reset button inside `#tab-calculator` and display optional budget check + max affordable price inside `#calcResults`.
- [ ] Render `挂牌价` vs `成交价` across cards (3-cell strip), list view, PK matrix, map pins/floating card, sorting, and `calcProperty`.
- [ ] Streamline `#addModal` with `inputDealPrice`, inline location summary pill, and collapsible `<details>` for auto-filled location/metro/propertyType.
- [ ] Enhance mobile styles (`16px` input font, bottom-sheet modal, sticky list community column, scrollable map anchor strip, touch swipe lightbox).

### Task 3: Verify locally and launch preview server

- [ ] Run frontend syntax/DOM verification script and `npm test` (confirm 100% pass).
- [ ] Launch local `node server/index.js` daemon and verify HTTP 200 & updated UI/API locally.
