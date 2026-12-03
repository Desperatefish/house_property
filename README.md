# 🏠 买房决策看板 · 南京

面向家庭与中介协作的南京购房看房看板：支持房源录入与实拍照片管理、挂牌/成交双价格对比、横排 PK、高德地图板块识别与多锚点通勤测算，以及完全保存在本机浏览器的个人南京购房政策/月供试算台（不在共享页泄露买方资金底牌）。支持白天（暖白纸感）/ 夜间（深蓝科技风）一键切换与手机端适配。

## 核心功能

- **🏘️ 房源双视图（决策卡片 / 紧凑清单）**
  - **决策卡片**：直接展示挂牌价与成交参考价（自动算真实单价与优惠幅度）、面积/户型/楼层/年份、南京片区、最近地铁站步行距离、到各常用锚点的驾车/公共交通耗时；底部支持看房笔记内联编辑与 **📷 实拍照片多选上传 / 缩略图条 / 高清原图灯箱放大 / 备注与同步删除**（对接自建兰空图床，见 [兰空图床说明文档](docs/lsky-pro-setup.md)）。
  - **紧凑清单**：高密度表格一屏浏览全部房源，支持按关键词、南京片区、收藏筛选，以及按价格/单价/面积/房龄或到锚点距离/两点最折中排序；手机端支持首列名称冻结横向滑动。
- **⚖️ 横排 PK**
  - 可勾选 2～5 套房源进行客观参数对比（挂牌价、成交价、单价、面积户型、片区、年份、楼层、地铁与通勤距离），高亮各项最优值。
- **🗺️ 全宽地图、片区识别与多锚点通勤**
  - 顶部紧凑药丸条管理「我家」「女朋友家」「我的公司」等常用地点锚点（支持搜索定位或直接在地图上点选），支持「🎯 聚焦房源 / 🗺️ 看全城」一键视角切换；点击房源气泡弹出悬浮详情卡与通勤连线。
  - 接入高德地图 JS API 2.0 + Web 服务，自动识别南京行政区与房产片区（九龙湖、百家湖、东山、青龙山国际新城、科学园/竹山路等 24 个板块），自动测算最近地铁口及真实步行距离，并计算/缓存驾车距离耗时与公共交通耗时。
  - 未配置高德 Key 时自动降级为本地 Leaflet 浅色/反色瓦片地图 + 内置南京地标与直线距离测算。
- **🧮 南京买房政策计算器（仅本机私密试算）**
  - 首付预算、公积金申请、月供心理上限、缴存基数等个人财务参数仅保存于当前浏览器 `localStorage`，不在共享房源页暴露底牌，支持一键清空本机输入。
  - 覆盖首套/二套切换、组合贷/纯商贷 15% 首付（纯公积金 20%、公积金 ≤ 总价 80%）、5 年以上/以下公积金利率（首套 2.6% / 2.1%，二套 3.075% / 2.525%）、商业贷款 LPR 参考利率可调，支持多子女/绿建/改善型/青年人才房票、140㎡ 契税分档、2026 新规 3% 增值税、上车总现金汇总与理论购买力反推。
- **🎨 双皮肤一键切换**
  - 默认 **☀️ 白天纸感居住风**（高德清新浅色 / 标准地图），右上角一键切换 **🌙 夜间科技风**（高德极夜蓝 / 幻影黑地图）。

## 技术栈

| 层级 | 技术 |
| :--- | :--- |
| 前端 | 原生 HTML / CSS / JS，无构建步骤；Leaflet 1.9.4 本地静态兜底；高德 JS API 2.0 |
| 后端 | Node.js 24 + Express 4 |
| 数据库 | SQLite (`better-sqlite3`，WAL 模式) |
| 测试 | Node 内置测试框架 (`node --test`) |
| 部署 | Docker Compose + Nginx / OpenResty HTTPS |

## 项目结构

```text
├── server/
│   ├── index.js              # Express 入口、无依赖 .env 加载器、静态服务与路由挂载
│   ├── db.js                 # SQLite 建表、安全增量迁移、锚点预置与数据映射
│   ├── nanjingPlates.js      # 南京 24 个核心买房板块匹配与离线地标兜底
│   ├── amap.js               # 高德 POI 搜索(带缓存)、逆地理、路径规划与最近地铁步行测算
│   └── routes/
│       ├── properties.js     # 房源 CRUD + 自动片区/距离/地铁测算
│       ├── map.js            # /api/map/* 地图代理与 /api/anchors 锚点 CRUD
│       ├── timeline.js       # 时间线 CRUD
│       └── checklist.js      # 历史保留清单接口
├── public/
│   ├── index.html            # 单页主看板界面
│   ├── js/
│   │   ├── nanjing-policy.js # 南京信贷与税费计算共享模块（前端与单测共用）
│   │   └── map-engine.js     # 高德 JS 2.0 / Leaflet 双引擎地图封装
│   └── vendor/leaflet/       # 本地化的 Leaflet 1.9.4 资源
├── tests/
│   ├── policy.test.js        # 南京政策与购买力测算单元测试
│   ├── plates.test.js        # 南京片区判定与地铁解析单元测试
│   └── api.test.js           # 数据库迁移、锚点、地图接口与兼容性集成测试
├── docs/superpowers/         # 设计规范与实现计划
├── data/                     # SQLite 数据库持久化目录（.gitignore 忽略）
├── .env.example              # 环境变量模板
├── Dockerfile
├── docker-compose.yml
├── deploy.ps1                # Windows 一键部署到云服务器脚本
└── deploy.sh                 # Linux 服务器初始化脚本
```

## 环境变量配置 (`.env`)

复制 `.env.example` 为 `.env`：

```ini
PORT=3000
NODE_ENV=production
ALLOWED_ORIGIN=
ACCESS_PIN=

# 高德开放平台个人开发者 Key（免费申请；留空会自动降级为免 Key 地图与直线距离）
AMAP_WEB_KEY=你的Web服务Key
AMAP_JS_KEY=你的Web端JS_API_Key
AMAP_JS_SECURITY=你的Web端安全密钥
```

> 配额保护说明：为避免触发高德个人免费版「搜索服务 5,000 次/月」上限，搜索仅在点击搜索或回车时请求且后端缓存 10 分钟；锚点与路径规划结果缓存在 SQLite `distance_cache` 中，仅在位置变更或手动刷新时请求。

## 本地开发与测试

```bash
# 安装依赖
npm install

# 运行自动化测试（17 项单测与集成测试）
npm test

# 启动开发/生产服务
npm run dev
# 或
npm start
```

访问 `http://localhost:3000`。

## API 概览

| 方法 | 路径 | 说明 |
| :--- | :--- | :--- |
| `GET/POST/PUT/DELETE` | `/api/properties(/:id)` | 房源增删改查（保存坐标时自动补片区、算距离与最近地铁） |
| `GET/POST/PUT/DELETE` | `/api/anchors(/:id)` | 常用地点锚点管理（修改坐标后自动重算关联距离） |
| `GET` | `/api/map/config` | 获取前端地图 JS Key（不暴露 `AMAP_WEB_KEY`）及南京板块列表 |
| `GET` | `/api/map/search?q=` | 搜索南京小区/地标（带内存缓存与离线兜底） |
| `GET` | `/api/map/regeo?lng=&lat=` | 经纬度逆地理与南京板块判定 |
| `GET` | `/api/map/nearest-metro?lng=&lat=` | 自动搜索最近开通地铁站并规划真实步行距离 |
| `POST` | `/api/map/refresh-distances` | 批量计算并缓存各房源到全部锚点的驾车/公共交通耗时 |
| `GET/POST/PUT/DELETE` | `/api/timeline(/:id)` | 买房时间线记录 |
| `GET/POST` | `/api/export`, `/api/import` | 后台 JSON 全量数据备份与恢复接口 |

## 云端部署与数据同步说明

1. **代码部署**：在 Windows 本地运行 `.\deploy.ps1`（如更新了 `package.json` 需加 `-Build`），脚本会自动提交推送到 GitHub 并触发服务器 `git pull` 与容器重启。
2. **敏感配置与数据库**：由于 `.env` 与 `data/house.db` 均在 `.gitignore` 中，首次配置高德 Key 或迁移本地标记好的数据时，需通过 `scp` 单独上传 `.env` 与 `data/house.db`（上传 `house.db` 前建议先停容器并清理旧的 `house.db-wal`/`house.db-shm`）。
3. **手机使用**：在 Safari 选择「添加到主屏幕」或在 Chrome 选择「安装应用」，即可像原生 App 一样使用。
