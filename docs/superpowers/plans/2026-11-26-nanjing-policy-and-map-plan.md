# 南京买房政策校准与地图模块实现计划

> **For agentic workers:** Implementing inline per user approval. Steps tracked sequentially with verification.

**Goal:** 校准南京购房政策测算逻辑并修复已知缺陷，接入高德地图（支持免 Key 降级）、南京片区自动识别、以及房源到「我家」「女朋友家」「我的公司」的直线/驾车/地铁距离缓存与可视化。

**Architecture:** 共享 UMD 计算模块 `public/js/nanjing-policy.js` 供浏览器与 Node 测试共用；后端通过 `server/nanjingPlates.js`、`server/amap.js`、`server/routes/map.js` 提供安全代理与 SQLite 缓存；前端在 `public/index.html` 增设地图 Tab 与定位选择器。

**Tech Stack:** Node.js 24, Express 4, better-sqlite3, 原生 HTML/CSS/JS, 高德地图 JS API 2.0 + Web 服务 API, Leaflet 1.9.4 (本地离线降级)。

---

### Task 1: 共享南京政策计算模块 + 单元测试
- Create `public/js/nanjing-policy.js`
- Create `tests/policy.test.js`
- Run `node --test tests/policy.test.js`

### Task 2: 南京片区判定 + 高德服务代理 + 数据库迁移
- Create `server/nanjingPlates.js`
- Create `server/amap.js`
- Update `server/db.js` (允许通过 `HOUSE_DB_PATH` 环境变量覆盖以便测试隔离；安全迁移字段与默认 3 个锚点)
- Create `server/routes/map.js`
- Update `server/routes/properties.js` 与 `server/index.js`（`.env` 加载、路由挂载、export/import 升级）
- Create `.env.example` 与更新 `.env` 占位符
- Create `tests/plates.test.js` 与 `tests/api.test.js`
- Run `node --test`

### Task 3: 前端界面集成（政策计算器 + 对比/卡片/排序 + 地图 Tab + 定位拾取）
- Update `public/index.html`
- Update `README.md`
- 端到端启动服务器并用真实 HTTP 请求 + 无头检查验证接口与页面脚本无语法/运行时报错
