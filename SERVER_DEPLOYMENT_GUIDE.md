# Ma's 妙妙屋服务器上线操作指南

> 文档日期：2026-07-30  
> 适用项目：`myProjectMA`  
> 推荐架构：Ubuntu Linux + Nginx + PM2 + Node.js 22.x + MySQL 8

## 1. 上线前必须阅读

### 1.1 推荐部署结构

```text
浏览器
  |
  | HTTPS 443
  v
Nginx
  |-- /           -> frontend/dist（Vue 静态文件）
  `-- /api/*      -> 127.0.0.1:8889（Express）
                              |
                              v
                       MySQL 8（仅本机访问）
```

服务器只需对外开放 `80`、`443`，以及用于管理服务器的 SSH 端口。不要将 `8889`、`3306` 直接暴露到公网。

### 1.2 超级管理员登录安全确认

当前 `MAMA` 超级管理员采用双重校验：登录时必须同时输入动态令牌和密码。前端会同时提交这两项，后端会依次校验动态令牌和密码；如果数据库没有完整的密码哈希配置，服务端会直接拒绝登录，不会退化为仅验证动态令牌。

标准数据库初始化脚本会为 `MAMA` 写入密码哈希。若使用的是旧数据库或迁移数据，上线前仍须确认 `MAMA` 已配置密码，不能只验证动态令牌：

```sql
SELECT
  username,
  auth_type,
  password_hash IS NOT NULL AS password_configured
FROM users
WHERE username = 'MAMA';
```

期望 `auth_type` 为 `dynamic`，`password_configured` 为 `1`。如果为 `0`，应先通过受信任的管理流程为 `MAMA` 设置强密码，再开放服务。

公网环境还应确保 `MAMA` 使用独立的高强度密码、登录限流配置生效并启用 HTTPS；条件允许时可进一步增加 MFA。

此外，`database/init.sql` 中包含初始化账号数据。不要把数据库文件、`backend/.env`、备份文件或服务器日志放到 Nginx 可访问的静态目录中。

## 2. 上线参数准备

执行前先确定以下值，文档中的占位符必须替换：

| 参数 | 示例 | 说明 |
|---|---|---|
| 域名 | `ma.example.com` | 公网部署应提前设置 DNS A/AAAA 记录 |
| 项目目录 | `/opt/ma-light-app` | 本文默认值 |
| 后端端口 | `8889` | 仅监听并访问于服务器内部 |
| 数据库名 | `ma_light_app` | 与初始化脚本一致 |
| 数据库用户 | `ma_app` | 不要让应用使用 MySQL `root` |
| 数据库密码 | 随机强密码 | 不要提交到 Git |
| 前端来源 | `https://ma.example.com` | 必须包含协议，多个来源用英文逗号分隔 |

本项目的超级管理员动态口令依赖服务器本地时间。服务器时区和时间同步必须正确。

## 3. 服务器基础环境

以下命令以 Ubuntu 和具有 `sudo` 权限的普通用户为例。

```bash
sudo timedatectl set-timezone Asia/Shanghai
timedatectl status

sudo apt update
sudo apt install -y nginx mysql-server git curl
```

安装 Node.js 22.x，尽量与开发验证环境的 Node.js `22.17.1` 保持同一主版本。安装后确认：

```bash
node --version
npm --version
```

期望 Node.js 输出为 `v22.x.x`。随后安装 PM2：

```bash
sudo npm install -g pm2
pm2 --version
```

如启用 UFW：

```bash
sudo ufw allow OpenSSH
sudo ufw allow "Nginx Full"
sudo ufw enable
sudo ufw status
```

若 SSH 使用了自定义端口，应先放行实际 SSH 端口，确认新连接可用后再启用 UFW。

## 4. 上传项目代码

### 4.1 使用 Git 拉取

```bash
sudo mkdir -p /opt/ma-light-app
sudo chown -R "$USER":"$USER" /opt/ma-light-app
git clone <你的仓库地址> /opt/ma-light-app
cd /opt/ma-light-app
```

私有仓库建议为服务器配置只读 Deploy Key，不要在命令或脚本中明文保存个人账号密码。

### 4.2 不通过 Git 上传

也可以从本机上传项目，但应排除以下内容：

```text
.git/
node_modules/
frontend/dist/
frontend/dist-packages/
frontend/dist-releases/
backend/.env
backend/logs/
```

上传完成后进入 `/opt/ma-light-app`。

### 4.3 表格笔记的共享模块必须一并上传

后端 `backend/src/noteService.js` 和 `backend/src/noteStore.js` 会直接导入项目根目录中的 `shared/noteSpreadsheet.mjs`。只上传 `backend/src/` 和前端 `dist/` 会漏掉这个运行时文件，导致后端启动报 `ERR_MODULE_NOT_FOUND`。

保留以下目录层级（Linux 文件名大小写必须一致）：

```text
项目根目录/
├── backend/
│   └── src/
│       ├── server.js
│       ├── noteService.js
│       └── noteStore.js
├── shared/
│   └── noteSpreadsheet.mjs
└── frontend/
    └── dist/
```

`npm run build` 仅构建前端，不会将共享模块复制到 `backend/src/`。每次发布应将 `shared/` 与后端源码作为同一版本上传；不要将它放入 `backend/shared/` 或 `frontend/dist/shared/`。

若服务器项目目录为 `/www/wwwroot/MAMAProject`，补传后的文件应位于：

```text
/www/wwwroot/MAMAProject/shared/noteSpreadsheet.mjs
```

在服务器项目根目录执行以下只检查模块、不启动服务或连接数据库的命令：

```bash
test -f shared/noteSpreadsheet.mjs
node --input-type=module -e "await import('./backend/src/noteService.js'); await import('./backend/src/noteStore.js'); console.log('note modules OK')"
```

检查通过后，再按实际进程管理方式手动重启后端。这仅验证笔记模块可加载，不代表完整服务健康检查已通过。

## 5. 首次上线安装依赖并构建前端

以下构建命令仅用于尚未提供服务的全新目录。已有站点更新前端时请直接按第 12.1 节在本地构建，避免构建工具清空正在使用的资源。

```bash
cd /opt/ma-light-app
npm ci
npm run build
test -f frontend/dist/index.html
```

`npm ci` 会按 `package-lock.json` 安装固定版本依赖。构建成功后，静态文件位于：

```text
/opt/ma-light-app/frontend/dist
```

当前前端默认以同源方式请求 `/api`，采用本文 Nginx 反向代理方案时，不需要设置 `VITE_API_BASE_URL`。

## 6. 初始化 MySQL

### 6.1 仅首次上线执行初始化脚本

```bash
cd /opt/ma-light-app
sudo mysql < database/init.sql
```

该脚本使用 MySQL 8 的 `utf8mb4_0900_ai_ci`，不要使用 MySQL 5.7 或不兼容的 MariaDB 版本。

### 6.2 创建应用专用数据库账号

进入 MySQL：

```bash
sudo mysql
```

执行以下 SQL，并替换强密码：

```sql
CREATE USER IF NOT EXISTS 'ma_app'@'127.0.0.1'
  IDENTIFIED BY '请替换为随机强密码';

GRANT ALL PRIVILEGES ON ma_light_app.*
  TO 'ma_app'@'127.0.0.1';

FLUSH PRIVILEGES;
EXIT;
```

验证应用账号：

```bash
mysql -h 127.0.0.1 -u ma_app -p -e "SELECT 1; USE ma_light_app; SHOW TABLES;"
```

不要把密码直接写进上述命令，否则可能进入 Shell 历史记录。

同时确认 `MAMA` 已启用密码校验：

```bash
mysql -h 127.0.0.1 -u ma_app -p ma_light_app
```

进入 MySQL 后执行：

```sql
SELECT
  username,
  auth_type,
  password_hash IS NOT NULL AS password_configured
FROM users
WHERE username = 'MAMA';
```

期望查询结果中的 `password_configured` 为 `1`。不要查询、复制或导出实际密码哈希。

## 7. 配置生产环境变量

复制示例文件：

```bash
cd /opt/ma-light-app
cp backend/.env.example backend/.env
nano backend/.env
```

推荐配置如下：

```dotenv
PORT=8889
FRONTEND_ORIGIN=https://ma.example.com

DB_HOST=127.0.0.1
DB_PORT=3306
DB_NAME=ma_light_app
DB_USER=ma_app
DB_PASSWORD=请替换为数据库强密码

SESSION_IDLE_MINUTES=10
LOGIN_MAX_ATTEMPTS=5
LOGIN_WINDOW_MINUTES=10
LOGIN_LOCK_MINUTES=10

TRUST_PROXY=loopback

# 可选的和风天气配置。两项需同时填写，缺少任一项时基础预报使用 Open-Meteo。
# 在和风天气控制台的“设置”复制独立 API Host，仅填以 .qweatherapi.com 结尾的域名。
# 实况、逐小时和逐日预报使用 Weather v1，昨日温差仍需天气时光机 v7 的访问权限。
QWEATHER_KEY=
QWEATHER_HOST=

# 可选：附近美食功能
AMAP_KEY=

# 可选：AI 对话，至少配置一个供应商
DEEPSEEK_API_KEY=
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODELS=deepseek-v4-flash,deepseek-v4-pro
DEEPSEEK_DEFAULT_MODEL=deepseek-v4-flash
DEEPSEEK_WEB_SEARCH_MODELS=deepseek-v4-flash

ZHIPU_API_KEY=
ZHIPU_BASE_URL=https://open.bigmodel.cn/api/paas/v4
ZHIPU_MODELS=glm-5.2,glm-4.7-flash
ZHIPU_DEFAULT_MODEL=glm-5.2
ZHIPU_WEB_SEARCH_MODELS=glm-5.3-flash,glm-5.2,glm-4.7-flash
ZHIPU_WEB_SEARCH_ENGINE=search_std

AI_CHAT_DEFAULT_PROVIDER=deepseek
AI_CHAT_MAX_MESSAGE_CHARS=12000
AI_CHAT_MAX_CONTEXT_MESSAGES=40
AI_CHAT_MAX_OUTPUT_TOKENS=4096
AI_CHAT_WEB_SEARCH_RESULT_COUNT=5
AI_CHAT_REQUEST_TIMEOUT_MS=180000
```

注意：

- `FRONTEND_ORIGIN` 必须与用户实际访问地址完全一致，包括 `http/https` 和非默认端口。
- 同时允许多个站点时用英文逗号分隔，例如  
  `https://ma.example.com,https://ma-backup.example.com`。
- 正式环境不要继续保留 `http://localhost:8787`，除非确实需要从该来源访问。
- `.env` 中不要加多余引号和行尾注释。
- 联网搜索默认由页面开关控制且初始关闭；开启后会调用供应商官方搜索工具，通常会产生模型调用之外的搜索费用。
- 部署主机必须允许访问 DeepSeek `/responses` 与智谱 `/chat/completions`；若出口防火墙按路径或域名限制，需要同时放行这两条 API 路径。
- DeepSeek Responses 能力和智谱搜索引擎档位受账户及模型权限影响，上线前应分别用实际 API Key 完成一次联网请求联调。

限制配置文件权限：

```bash
chmod 600 backend/.env
```

### 7.1 手表待办链接的密钥与升级

先更新并重启后端，再发布前端。后端启动时会给 `watch_todo_links` 自动补充可空的 `token_ciphertext` 列。升级前仍有效的书签可继续使用。用原书签成功刷新一次待办后，在个人待办的“手表访问”中点“重新检查”，即可查看和复制原链接。请勿为此重新生成链接，重新生成会立即替换原书签。

- 单机默认在首次生成或补存时，将密钥写入后端运行账号的 `~/.miaomiaohouse/watch-link.key`。请确保该目录可写且持久化，单独安全备份密钥。换机或变更运行账号时，在启动服务前把同一份密钥恢复到对应目录，仅允许运行账号读取。
- 多台主机或无持久化主目录的环境，应在首次启用前为所有实例配置相同的 `WATCH_LINK_ENCRYPTION_KEY`，使用 32 字节随机值的 Base64 编码。此变量优先于本地文件，不要提交到 Git 或传给前端。
- 密钥丢失或更换会导致已有密文无法读取，仍在有效期内的手表书签可继续使用。请先恢复原密钥。数据库中仅有摘要、又没有保存任何原书签的链接，无法直接找回。

## 8. 使用 PM2 启动后端

项目当前 `backend/package.json` 的 `npm start` 使用 Windows `set` 语法，不能直接作为 Linux 生产启动命令。请直接让 PM2 运行入口文件：

```bash
cd /opt/ma-light-app
NODE_ENV=production pm2 start backend/src/server.js \
  --name ma-light-app-api \
  --cwd /opt/ma-light-app \
  --time

pm2 status
pm2 logs ma-light-app-api --lines 100
```

验证后端与数据库：

```bash
curl -i http://127.0.0.1:8889/api/health
```

正常结果应为 HTTP `200`，JSON 中包含：

```json
{
  "ok": true,
  "database": "ok"
}
```

保存 PM2 进程并配置开机自启：

```bash
pm2 save
pm2 startup
```

`pm2 startup` 会输出一条带 `sudo` 的命令。复制并执行它，然后再次执行：

```bash
pm2 save
```

重启服务器后可通过 `pm2 status` 确认自启是否成功。

## 9. 配置 Nginx

首次部署先安装[前端缓存规则](./frontend/deploy/nginx-frontend.conf)，然后创建站点配置。已有站点按第 12.1 节备份并调整当前配置。

```bash
cd /opt/ma-light-app
sudo install -D -m 0644 frontend/deploy/nginx-frontend.conf /etc/nginx/snippets/ma-frontend.conf
```

```bash
sudo nano /etc/nginx/sites-available/ma-light-app
```

写入以下内容并替换域名：

```nginx
server {
    listen 80;
    listen [::]:80;
    server_name ma.example.com;

    root /opt/ma-light-app/frontend/dist;
    index index.html;

    client_max_body_size 1m;

    # AI 对话使用 POST + SSE 流式返回，必须关闭代理缓冲并允许较长响应时间。
    location ^~ /api/ai-chat/ {
        proxy_pass http://127.0.0.1:8889;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_buffering off;
        proxy_cache off;
        proxy_connect_timeout 10s;
        proxy_read_timeout 300s;
    }

    location ^~ /api/ {
        proxy_pass http://127.0.0.1:8889;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 10s;
        proxy_read_timeout 60s;
    }

    include /etc/nginx/snippets/ma-frontend.conf;
}
```

启用站点并检查：

```bash
sudo ln -s /etc/nginx/sites-available/ma-light-app \
  /etc/nginx/sites-enabled/ma-light-app

sudo nginx -t
sudo systemctl reload nginx
sudo systemctl status nginx --no-pager
```

如果 `/etc/nginx/sites-enabled/ma-light-app` 已存在，不要重复创建软链接。

先通过 HTTP 验证：

```bash
curl -i http://ma.example.com/api/health
```

## 10. 配置 HTTPS

公网域名应启用 HTTPS。确认域名已经解析到服务器，并且 80/443 端口可访问后：

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d ma.example.com
```

验证自动续期：

```bash
sudo certbot renew --dry-run
```

HTTPS 启用后再次检查：

```bash
curl -i https://ma.example.com/api/health
```

如果此前临时使用了 `http://ma.example.com`，请确认 `backend/.env` 中的 `FRONTEND_ORIGIN` 已改为 `https://ma.example.com`，然后执行：

```bash
pm2 restart ma-light-app-api --update-env
```

## 11. 上线验收清单

按顺序完成：

- [ ] `pm2 status` 显示 `ma-light-app-api` 为 `online`。
- [ ] `curl http://127.0.0.1:8889/api/health` 返回 HTTP 200。
- [ ] `curl https://你的域名/api/health` 返回 HTTP 200。
- [ ] 浏览器首页可以加载，刷新任意前端路由不会出现 Nginx 404。
- [ ] 登录成功，查询和保存数据正常。
- [ ] 错误来源访问 API 时不会被 CORS 放行。
- [ ] MySQL `3306` 和后端 `8889` 未向公网开放。
- [ ] HTTPS 证书有效，HTTP 会跳转到 HTTPS。
- [ ] 服务器时区为 `Asia/Shanghai`，时间同步正常。
- [ ] `MAMA` 登录必须同时通过动态令牌和密码校验。
- [ ] 数据库中 `MAMA` 的 `password_configured` 检查结果为 `1`。
- [ ] PM2 和 Nginx 已配置开机自启。
- [ ] 已完成首次数据库备份并验证备份文件不为空。

浏览器控制台若出现 CORS 错误，优先核对 `FRONTEND_ORIGIN` 是否与地址栏来源完全一致，然后重启 PM2。

## 12. 日常更新发布

### 12.1 手动更新前端

只更新前端时执行本节。线上目录始终可读，禁止清空、镜像删除、直接覆盖上传或在里面重新构建。只把前端发布包上传到服务器，后端、数据库和 PM2 都无需调整。

#### 本地构建与上传

在本机项目根目录执行，依赖未安装或锁文件有变化时先运行 `npm ci`。每条命令成功后再继续。

```bash
npm run build
node frontend/scripts/release.mjs pack
```

用 SFTP 或 SCP 把脚本打印的整个 `frontend/dist-packages/release-XXXXXX` 目录上传到当前 SSH 用户的 `~/ma-uploads/`。每次用新目录，保留原始文件字节。目录应包含 `dist/`、`release.mjs` 和 `nginx-frontend.conf`。不要把上传目录、备份或脚本放进网站根目录。

通过 SSH 进入本次上传目录。以下命令按 Linux、Node.js 22 和第 9 节的站点路径编写。将目录名换成实际发布包名，核对当前域名生效的 Nginx `root`，把 `LIVE` 改成该绝对路径。发布用户需要能写入该目录和它的父目录，Nginx 用户需要能读取新文件。

```bash
cd "$HOME/ma-uploads/release-XXXXXX"
LIVE=/opt/ma-light-app/frontend/dist
node --version
test -f "$LIVE/index.html" && sha256sum "$LIVE/index.html"
df -h "$LIVE"
du -sh "$LIVE" ./dist
node release.mjs verify
```

已有站点读不到入口、校验失败或磁盘不足时停止。给发布和一次回退预留两份完整备份和新增资源的空间。SHA-256 清单检查漏传和损坏，上传前请确认使用可信的本机构建包和正确的 SSH 主机。

#### 首次接入缓存规则

在切换新版之前执行一次。已有站点先确认实际配置文件名，在站点和 Nginx 自动加载目录之外保存原配置。以下示例假定使用第 9 节中的文件名。

```bash
SITE=/etc/nginx/sites-available/ma-light-app
SNIPPET=/etc/nginx/snippets/ma-frontend.conf
CONF_BACKUP=$(mktemp -d "$HOME/ma-nginx-XXXXXXXX")
echo "$CONF_BACKUP"
sudo cp -p "$SITE" "$CONF_BACKUP/site"
if sudo test -f "$SNIPPET"; then sudo cp -p "$SNIPPET" "$CONF_BACKUP/snippet"; fi
sudo install -D -m 0644 ./nginx-frontend.conf "$SNIPPET"
sudo nano "$SITE"
```

按第 9 节调整实际提供 HTTPS 页面的 `server` 块。用 `include /etc/nginx/snippets/ma-frontend.conf;` 替换原来的 `location /` 和前端静态文件正则，移除重复的入口、资源缓存规则。保留原域名、证书、重定向、`root`、`index index.html` 和接口代理内容。示例使用 `^~` 让两个 API 前缀优先于静态文件正则。

```bash
sudo nginx -t && sudo systemctl reload nginx
```

记录配置备份路径。先按下方验收步骤验证旧站点的响应头，符合预期后再发布。检查失败时停止切换，恢复原站点文件及原有片段，再检查和重载。首次新增且已不被引用的片段可保留在 snippets 目录。以后缓存规则没有变更时跳过本小节。

入口 HTML、前端路由和 `/sw.js` 每次向服务器取新内容，避免同秒同大小的文件被误判为未变化。带哈希的资源按文件名区分版本，缓存 7 天。规则使用 [Nginx 的 expires 指令](https://nginx.org/en/docs/http/ngx_http_headers_module.html#expires)。已更新的 Service Worker 在线打开页面时[绕过本地 HTTP 缓存](https://developer.mozilla.org/en-US/docs/Web/API/Request/cache#value)，断网时仍可使用已缓存的页面。新响应头无法撤回浏览器已经保存的旧响应，首次遇到旧页面时先保存内容，普通刷新一次。若仍旧，使用下方带版本号的验收链接打开。

#### 切换与验收

保持在上传目录内，确认 `LIVE` 仍指向正在提供服务的前端目录。

```bash
node release.mjs publish --live "$LIVE"
```

**切换后立即记录输出的「切换前备份」编号和入口校验值。** 脚本再次校验上传清单，备份当前前端到同级 `dist-releases/<编号>/`，校验后依次写入带哈希资源、固定文件、`sw.js`，最后在同目录改名切换 `index.html`。每个文件独立替换。重复发布相同内容会跳过。出现同名资源冲突或并发锁时先停止并排查，禁止直接覆盖。异常断电后先核对入口校验值、备份和是否仍有发布进程，确认没有进行中的发布后才可移除遗留的空目录 `$LIVE-releases/.publishing`。

```bash
ORIGIN=https://ma.example.com
curl -fsSI "$ORIGIN/"
curl -fsSI "$ORIGIN/calendar"
curl -fsSI "$ORIGIN/sw.js"
curl -fsS "$ORIGIN/index.html" | sha256sum
sha256sum "$LIVE/index.html"
ASSET=$(grep -oE '/assets/index-[A-Za-z0-9_-]+\.js' "$LIVE/index.html" | head -1)
test -n "$ASSET" && curl -fsSI "$ORIGIN$ASSET"
curl -sSI "$ORIGIN/assets/no-such-chunk.js"
ENTRY=${ASSET##*/}
test -n "$ENTRY" && echo "$ORIGIN/?release=${ENTRY%.js}"
```

把 `ORIGIN` 换成实际域名。首次迁移时用最后打印的带版本号链接新开一个标签页验收，避免复用旧首页。链接使用本次构建的文件名，日常访问仍用原网址。首页、路由和 `sw.js` 应返回 200 和 `Cache-Control: no-cache`。入口校验值应一致，真实脚本应返回 200 和 `max-age=604800`，缺失脚本应返回 404。若使用 CDN，还需核对外层缓存。保留发布前打开的页面进入未访问的日历，再新开页面验证新版并刷新。发现入口或资源异常时执行第 13.1 节。

脚本不会清除旧版 `assets/`，已打开的页面仍可加载旧代码。每次切换都会备份当前管理的全部静态资源。定期检查磁盘用量，保留可回退版本。浏览器的 7 天缓存时间不能用来判断旧标签页是否已经关闭，清理前需同时考虑旧页面和保留的发布版本。

### 12.2 后端更新前备份数据库

```bash
sudo mkdir -p /opt/ma-backups
sudo chown "$USER":"$USER" /opt/ma-backups

mysqldump -h 127.0.0.1 -u ma_app -p \
  --single-transaction --routines --triggers \
  ma_light_app \
  > "/opt/ma-backups/ma_light_app_$(date +%Y%m%d_%H%M%S).sql"

ls -lh /opt/ma-backups
```

### 12.3 拉取、测试和重启后端

```bash
cd /opt/ma-light-app
git status --short
git fetch --all --prune
git pull --ff-only
npm ci
npm test
pm2 restart ma-light-app-api --update-env
pm2 status
curl -i http://127.0.0.1:8889/api/health
sudo nginx -t
```

若 `git status --short` 有输出，应先确认改动来源，不要直接覆盖服务器上的未提交文件。

**更新版本时不要重复执行 `database/init.sql`。** 当前项目没有独立的版本化迁移目录，后端启动时会执行部分兼容性迁移；每次更新前必须先备份数据库，并查看 PM2 日志确认迁移成功。

### 12.4 查看日志

```bash
pm2 logs ma-light-app-api --lines 200
sudo tail -n 200 /var/log/nginx/access.log
sudo tail -n 200 /var/log/nginx/error.log
```

应用还会在项目工作目录的 `logs/` 下写入日志。应配置日志轮转，并定期检查磁盘空间：

```bash
df -h
du -sh /opt/ma-light-app/logs
```

PM2 日志可使用 `pm2-logrotate` 模块进行轮转；安装第三方 PM2 模块前应遵循服务器的软件审批要求。

## 13. 回滚方案

### 13.1 前端手动回退

通过 SSH 进入本次发布包目录，填写原站点绝对路径和第 12.1 节记录的备份编号。确认空间足够再执行。

```bash
cd "$HOME/ma-uploads/release-XXXXXX"
LIVE=/opt/ma-light-app/frontend/dist
BACKUP=替换为切换前备份编号
node release.mjs rollback "$BACKUP" --live "$LIVE"
```

脚本校验备份，先备份当前版本，再恢复旧入口、Service Worker 和对应静态文件。记录新输出的编号，可用同一命令撤销这次回退。再次按第 12.1 节验收，在回退前打开的新版页面进入记事本，新开页面确认已回到旧版。无需清空浏览器存储、重启 PM2 或恢复数据库。

前端回退保留缓存保护规则。仅在 Nginx 本身需要回退时，填入首次配置时记录的目录和实际配置路径后执行以下命令。

```bash
CONF_BACKUP="$HOME/ma-nginx-XXXXXXXX"
SITE=/etc/nginx/sites-available/ma-light-app
SNIPPET=/etc/nginx/snippets/ma-frontend.conf
sudo cp -p "$CONF_BACKUP/site" "$SITE"
if sudo test -f "$CONF_BACKUP/snippet"; then sudo cp -p "$CONF_BACKUP/snippet" "$SNIPPET"; fi
sudo nginx -t && sudo systemctl reload nginx
```

### 13.2 后端代码回滚

发布前记录当前版本：

```bash
cd /opt/ma-light-app
git rev-parse HEAD
```

若新版本异常，可切回已确认可用的提交：

```bash
cd /opt/ma-light-app
git switch --detach <上一个可用提交哈希>
npm ci
pm2 restart ma-light-app-api --update-env
curl -i http://127.0.0.1:8889/api/health
```

确认恢复后，再决定如何让正式分支指向正确版本。不要在存在未提交修改时执行切换。

### 13.3 数据库回滚

数据库恢复会覆盖当前数据，属于高风险操作。应先停止写入、额外备份当前故障库，并确认备份时间点后再执行：

```bash
pm2 stop ma-light-app-api
mysql -h 127.0.0.1 -u ma_app -p ma_light_app \
  < /opt/ma-backups/<确认过的备份文件>.sql
pm2 start ma-light-app-api
curl -i http://127.0.0.1:8889/api/health
```

如果新版本已经执行了不可逆的表结构变更，应由熟悉数据结构的人员制定专项恢复方案，不要盲目导入旧备份。

## 14. 常见故障

### 14.1 `/api/health` 返回 502

```bash
pm2 status
pm2 logs ma-light-app-api --lines 100
curl -i http://127.0.0.1:8889/api/health
sudo nginx -t
```

通常原因：PM2 进程未运行、后端端口配置不一致，或 Nginx `proxy_pass` 地址错误。

### 14.2 健康检查返回 503

表示 Node 服务已运行，但数据库连接失败。核对：

```bash
mysql -h 127.0.0.1 -u ma_app -p -e "SELECT 1;"
sudo systemctl status mysql --no-pager
pm2 logs ma-light-app-api --lines 100
```

同时检查 `DB_HOST`、`DB_PORT`、`DB_NAME`、`DB_USER`、`DB_PASSWORD`。

### 14.3 页面可打开，但 API 报 CORS 错误

确认浏览器地址栏的来源与 `FRONTEND_ORIGIN` 完全一致。例如：

```dotenv
FRONTEND_ORIGIN=https://ma.example.com
```

修改后：

```bash
pm2 restart ma-light-app-api --update-env
```

### 14.4 刷新页面出现 404

确认 Nginx 的前端配置包含：

```nginx
try_files $uri $uri/ /index.html;
```

然后运行 `sudo nginx -t` 并重新加载 Nginx。

### 14.5 MAMA 动态口令始终错误

先检查服务器时间和时区：

```bash
date
timedatectl status
```

服务器应使用 `Asia/Shanghai` 且 NTP 同步正常。`MAMA` 登录还必须输入密码；若动态令牌正确但仍无法登录，应确认密码正确，并检查数据库中的 `password_hash` 是否已经配置。

## 15. 推荐的后续工程化改进

为了降低后续上线风险，建议按优先级逐步完成：

1. 在现有“动态令牌 + 强密码”双重校验基础上，进一步增加 MFA、登录告警和管理员密码定期轮换机制。
2. 将后端启动脚本改为跨平台写法，或新增正式的 PM2 ecosystem 配置。
3. 增加版本化数据库迁移工具，避免依赖启动时自动修改表结构。
4. 增加 CI 流程：安装依赖、后端测试、前端构建、安全扫描。
5. 增加备份空间告警及版本资源引用检查，为分批清理历史文件提供依据。
6. 增加健康检查监控、告警、数据库自动备份和定期恢复演练。
