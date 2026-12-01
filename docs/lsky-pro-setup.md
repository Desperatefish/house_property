# 兰空图床（Lsky Pro）自建与多项目共享说明

本项目已将「看房实拍照片」接入部署在自有云服务器上的 **Lsky Pro（兰空图床 v2）**。该图床作为服务器上的独立通用图片服务运行，**不仅服务于当前买房决策看板，后续也可以直接复用到你的个人 QQ 空间、笔记或博客项目**。

> 安全提示：本文档不记录真实管理员密码与 API Token。真实凭证仅保存在被 `.gitignore` 忽略的本地与服务器 `.env` 文件中。

---

## 1. 服务部署架构（云服务器 `217.142.237.36`）

- **Docker 镜像**：`halcyonazure/lsky-pro-docker:latest`（原生支持 `linux/arm64`）
- **容器名称**：`lsky-pro`（可在 **1Panel → 容器** 中直接查看、启停、重启、查看日志）
- **监听端口**：宿主机与容器均为 `8089`（`WEB_PORT=8089`），已加入 `1panel-network`
- **目录结构**：
  - 编排文件：`/opt/1panel/docker/compose/lsky-pro/docker-compose.yml`
  - 持久化数据与照片目录：`/opt/1panel/apps/lsky-pro/web`
    - SQLite 数据库：`/opt/1panel/apps/lsky-pro/web/database/database.sqlite`
    - 原始图片存储：`/opt/1panel/apps/lsky-pro/web/storage/app/uploads`
    - 自动生成的缩略图：`/opt/1panel/apps/lsky-pro/web/public/thumbnails`
- **公网访问与反向代理**：
  - 域名：`https://img.desperatefish.qzz.io`（通过 Cloudflare 代理指向云服务器）
  - OpenResty 主配置：`/opt/1panel/apps/openresty/openresty/conf/conf.d/img.desperatefish.qzz.io.conf`（`client_max_body_size 50m;`）
  - OpenResty 反代配置：`/opt/1panel/apps/openresty/openresty/www/sites/img.desperatefish.qzz.io/proxy/root.conf`（反代至 `http://127.0.0.1:8089`，透传 `X-Forwarded-Proto`）

---

## 2. 已调整的后台配置项

为兼顾公网安全性与看房原图清晰度，初始化后已在兰空图床后台完成以下配置：

| 配置项 | 当前设定 | 说明 |
| :--- | :--- | :--- |
| `is_enable_registration` | `0`（关闭） | 禁止公网陌生人注册账号（访问 `/register` 返回 404） |
| `is_allow_guest_upload` | `0`（关闭） | 禁止未登录游客上传（未登录访问首页跳转到 `/login`） |
| `is_enable_gallery` | `0`（关闭） | 关闭公共画廊，防止个人照片被公开浏览 |
| `is_enable_api` | `1`（开启） | 允许通过 Bearer Token 调用 `/api/v1/*` 接口 |
| 单文件大小上限 (`maximum_file_size`) | `30720` KB（30MB） | 兼容手机直出高清实拍大图 |
| 保存画质 (`image_save_quality`) | `100` | 保留原图画质不做二次有损重编码；缩略图由图床自动另存一份用于卡片浏览 |
| 上传频次限制 | `60/分`、`600/时`、`5000/天`、`50000/月` | 避免现场看房多选批量上传触发限流 |
| 账号与默认容量 (`capacity`) | `20971520` KB（20GB） | 避免默认 500MB 额度很快用满 |
| 专用相册 | `house_property`（`id=1`，简介「买房实地看房实拍照片」） | 设为当前默认上传相册 |

---

## 3. 买房看板接入配置（`.env`）

买房看板后端通过以下环境变量连接兰空图床（**Token 仅保存在服务端，不暴露到前端页面源码**）：

```ini
LSKY_BASE_URL=https://img.desperatefish.qzz.io
LSKY_TOKEN=你的兰空BearerToken
LSKY_ALBUM_ID=1
```

如未来重置密码或重新生成了 Token，可在本地或服务器终端重新请求 `POST https://img.desperatefish.qzz.io/api/v1/tokens`（传入 `email` 和 `password`），并将新 Token 更新到 `.env` 后重启看板服务即可：

```bash
# 仅在云服务器重新更新环境变量并重启买房看板
cd /home/ubuntu/house_property
sudo docker compose restart
```

---

## 4. 后续「个人 QQ 空间」等其他项目如何共用这台图床

由于 Lsky Pro 原生支持多用户与多相册管理，但 `/api/v1/upload` 上传接口默认归入账号配置的「默认相册」（不支持单次请求传 `album_id` 切换相册），后续接入新项目推荐采用以下任一方式做到数据隔离：

1. **方式一：在兰空后台新建一个专用子账号（最推荐）**
   - 登录 `https://img.desperatefish.qzz.io` 后台 →「用户管理」创建第二个账号（如专门给 QQ 空间使用）。
   - 用该账号登录后新建 `qzone` 相册并设为它的默认相册，再通过 `/api/v1/tokens` 拿到第二个 Token 配给 QQ 空间项目。
   - 两个项目共用同一套图床服务与域名，但相册、图片列表和清理操作彼此完全隔离。
2. **方式二：复用同一账号，在后台网页手动移动相册**
   - 直接用同一个 Token 上传，需要整理时登录兰空网页后台将图片归类到不同相册即可。

---

## 5. 日常运维与备份

- **备份图床全部数据**：只需定期备份云服务器 `/opt/1panel/apps/lsky-pro/web`（包含 SQLite 数据库、uploads 原图与缩略图）。
- **查看容器日志**：
  ```bash
  sudo docker logs --tail 50 lsky-pro
  ```
- **重启图床容器**（也可直接在 **1Panel → 容器** 中点击操作）：
  ```bash
  cd /opt/1panel/docker/compose/lsky-pro && sudo docker compose restart
  ```
