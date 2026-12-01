# 买房看板接入兰空图床（看房实拍照片）设计文档

## 1. 目标

为买房决策看板增加「实地看房照片」管理能力，直接对接部署于自有云服务器的 **Lsky Pro（`https://img.desperatefish.qzz.io`）**，实现：
1. 房源卡片底部直接展示横向缩略图条与上传入口；
2. 支持手机/桌面端多选照片一键上传，显示进度；
3. 点击缩略图打开全屏高清灯箱（默认加载兰空原图、支持放大细节、左右切换、编辑单张备注与确认删除）；
4. 删除单张照片或删除整套房源时同步清理兰空图床文件；
5. API Token 严禁暴露给前端浏览器，统一由 Node/Express 后端代理转发。

## 2. 数据库与后端接口

### 2.1 SQLite 表结构（`server/db.js`）

新增 `property_photos` 表：

```sql
CREATE TABLE IF NOT EXISTS property_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id INTEGER NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  lsky_key TEXT NOT NULL,
  url TEXT NOT NULL,
  thumbnail_url TEXT NOT NULL,
  origin_name TEXT DEFAULT '',
  caption TEXT DEFAULT '',
  size_kb REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
```

`GET /api/properties`、`POST /api/properties` 与 `PUT /api/properties/:id` 均附带每套房源的 `photos` 数组。`GET /api/export` 与 `POST /api/import` 同步兼容导出与恢复 `photos`（并向后兼容旧版无 `photos` 备份）。

### 2.2 兰空图床客户端（`server/lsky.js`）

- 读取 `process.env.LSKY_BASE_URL` 与 `process.env.LSKY_TOKEN`；
- `uploadPhoto({ buffer, filename, mimetype })`：利用 Node 原生 `FormData` + `Blob` + `fetch` 向 `${LSKY_BASE_URL}/api/v1/upload` 发送 `multipart/form-data`，提取返回 `key`、`links.url`、`links.thumbnail_url`、`origin_name`、`size`；
- `deletePhoto(key, { ignoreMissing = true })`：调用 `DELETE ${LSKY_BASE_URL}/api/v1/images/${key}` 删除远程文件与记录。

### 2.3 路由（`server/routes/photos.js`）

- `POST /api/properties/:id/photos`：使用 Express 内置 `express.raw({ type: ['image/*', 'application/octet-stream'], limit: '32mb' })` 接收单张图片流，文件名从 `X-File-Name` 读取，备注从查询参数 `caption` 读取，上传至兰空后写入 SQLite 返回 `201`；
- `PATCH /api/photos/:photoId`：更新单张照片的 `caption`；
- `DELETE /api/photos/:photoId`：先调用兰空删图（远程不存在时幂等继续），再删除 SQLite 记录；
- `DELETE /api/properties/:id`（`server/routes/properties.js`）：级联删除前先提取关联 `lsky_key` 列表并在删库后逐一调用兰空删图。

## 3. 前端交互设计（`public/index.html`）

1. **卡片缩略图条**：
   - 卡片笔记栏附近增加 `.card-photos-bar`，有图时渲染横向可滚动缩略图（使用轻量 `thumbnailUrl`）和数量标识 `📷 N张`；无图时仅展示紧凑一行「📷 实拍照片 · ＋ 传照片」入口；
   - 清单视图与地图悬浮详情卡在有照片时也展示 `📷 N` 小按钮，点击直达该房源灯箱。
2. **多选上传与格式兼容**：
   - 使用隐藏 `<input type="file" accept="image/*" multiple>`，单张限制 `<= 30MB`；
   - 若遇到浏览器可解码的 `.heic/.heif` 文件，利用 `<canvas>` 以 `0.92` 质量转为 `.jpg` 后上传；若浏览器无法解码则给出清晰提示；
   - 逐张顺序上传并实时提示 `上传中 i/n`，每成功一张立即更新视图。
3. **全屏灯箱（`#photoLightbox`）**：
   - 加载 `photo.url` 高清原图，支持点击图片或「🔍 放大看细节」切换原图放大检视，支持 `←` / `→` 切换上一张/下一张、`Esc` 关闭；
   - 底部支持直接修改备注并保存、右上角提供二次确认的「🗑 删除」按钮。
