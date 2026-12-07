# 苦痛之路练习

这是可独立部署的苦痛之路练习站。前端、页面路由和接口统一使用 Next.js 16、React 19 与 TypeScript；排行榜、登录、Replay 上传和导出由 Next Route Handlers 提供，不依赖 Python 服务。

## 运行内容

- Hollow Knight 1.5.12620 和 1.5.78.11833 两个 Unity WebGL 运行包
- 苦痛之路前置房与四个练习房间
- 官方人物控制、动画、场景、碰撞与机关逻辑
- 主键盘 `1–9` 选择返回槽，`+` 或 `F7` 记录位置，反引号返回当前槽
- 右侧显示快捷键、当前槽和已记录的位置；`F2–F6` 控制生命、灵魂、复位点和计时
- 调试面板、计时器、Replay 导出和显影
- 房间排行榜与最多八条 Replay 同屏显影
- 可选的 GitHub、Discord、X 登录和 Replay 上传

## 本地运行

需要 Node.js 22.18 或更高版本。

```powershell
cd F:\Project\hk-replay-map\pop
npm ci
npm run db:init
npm run build
.\start.ps1 -Port 8011
```

打开 [http://127.0.0.1:8011](http://127.0.0.1:8011)。默认只加载 1.5.78.11833，另一个版本在切换后才会下载。

游戏默认以 1280 × 720 渲染，可在右侧 Resolution 切换到 1080p、1440p 或 4K。切换即时生效，保留当前游戏进度；切换游戏版本时沿用当前清晰度，重新打开页面恢复 720p。各档共用原有贴图和游戏包，无需重复下载；更高分辨率会增加显卡负担。

游戏大文件按带版本的地址保存在浏览器 Cache Storage 中，再次进入、刷新或关闭浏览器后重开都可复用。服务端同时发送 `Cache-Control: public, max-age=31536000, immutable`。缓存程序更新时沿用当前缓存，不要求用户重新下载游戏包。发布新的游戏包时必须使用新的构建目录，不能覆盖同一地址的内容。用户清除站点数据或浏览器回收存储后，需要重新下载。

首次启动只下载当前游戏版本。回放人物清单在选择回放后读取，贴图按所选回放实际使用的动画加载，同一张贴图只请求一次。首页与游戏子页面共用一次版本清单请求，缓存注册和清单请求并行执行。

浏览器缓存验证会依次检查首次访问、禁用普通 HTTP 缓存后刷新、关闭浏览器后重开，并要求后两次游戏大文件没有网络请求。默认使用本机 Chrome，也可通过 `PLAYWRIGHT_CHROMIUM_EXECUTABLE` 指定浏览器：

```powershell
node tools/verify_browser_cache.cjs http://127.0.0.1:8011/ 1.5.78.11833
node tools/verify_browser_cache.cjs http://127.0.0.1:8011/ 1.5.12620 output/playwright/cache-12620
node tools/verify_replay_assets.cjs http://127.0.0.1:8011/
node tools/verify_render_resolution.cjs http://127.0.0.1:8011/
```

开发时使用：

```powershell
npm run dev -- --hostname 127.0.0.1 --port 8011
```

## 配置

将 `.env.example` 复制为 `.env`，按部署环境设置：

```text
POP_PUBLIC_URL=https://你的站点域名
POP_R2_PUBLIC_URL=https://你的资源域名
POP_HERO_MANIFEST_URL=https://你的资源域名/generated/hero/knight_manifest.20260805T033206.json
TURSO_DATABASE_URL=libsql://你的数据库地址
TURSO_AUTH_TOKEN=你的数据库令牌
SESSION_SECRET=足够长的随机值
SESSION_COOKIE_SECURE=true
```

OAuth 回调地址：

```text
https://你的站点域名/auth/github/callback
https://你的站点域名/auth/discord/callback
https://你的站点域名/auth/x/callback
```

没有配置 OAuth 时，练习、计时、调试和 Replay 导出仍可使用，登录按钮保持禁用。
### X 登录与正式域名

正式站点使用 `https://play.oinkie.top`。服务器环境变量设置为：

```text
POP_PUBLIC_URL=https://play.oinkie.top
SESSION_COOKIE_SECURE=true
X_CLIENT_ID=在 X 开发者后台生成的 OAuth 2.0 Client ID
X_CLIENT_SECRET=对应的 OAuth 2.0 Client Secret
```

客户端凭据只保存在服务器环境变量或未纳入版本管理的 `.env` 中，不要写入前端代码。X 后台使用网站应用类型，只读权限，不申请邮箱。已登记的回调地址：

```text
https://play.oinkie.top/auth/x/callback
http://127.0.0.1:8011/auth/x/callback
```


本机 Node.js 26 需要通过已设置的 `HTTPS_PROXY` 访问 X 接口时，在启动服务前启用 Node.js 的环境代理支持：

```powershell
$env:NODE_USE_ENV_PROXY = '1'
npm run dev -- --hostname 127.0.0.1 --port 8011
```
本地运行时保留 `POP_PUBLIC_URL=http://127.0.0.1:8011` 和 `SESSION_COOKIE_SECURE=false`。正式部署时改为上述 HTTPS 配置，并重启服务。Consumer Key、Consumer Key Secret 和应用级 Bearer Token 不用于这套 OAuth 2.0 登录。

## Turso 免费数据库与 Vercel 部署

网站已支持通过 HTTP 连接 Turso 的 libSQL 数据库。用户、OAuth 账号关联、成绩、上传记录和 Replay 数据都保存在同一个数据库。游戏资源继续由 R2 分发。所有运行文件都保存在 R2，仓库内无需 Unity 运行包。

在 Turso 控制台选择 Free 套餐，创建与 `@libsql/client` 兼容的 libSQL 数据库，取得数据库地址和读写令牌。将 `TURSO_DATABASE_URL` 和 `TURSO_AUTH_TOKEN` 填入本地 `.env`，并在 Vercel 项目的环境变量中设置相同的值。数据库令牌只放在服务端，不使用 `NEXT_PUBLIC_` 前缀。

首次创建数据库后，在 `pop` 目录运行：

```powershell
npm run db:init
npm run db:check
```

`db:init` 创建缺失的表，并升级旧表结构，可重复执行。网站请求只查询和写入业务数据，不执行建表或全表数据升级。`db:check` 检查五张业务表和外键关联，并显示各表记录数；只在部署或排查问题时手动运行。

Vercel 项目使用 Next.js 框架配置，部署包含本文件和 `package.json` 的目录。导入整个上层仓库时将 Root Directory 设置为 `pop`；单独导入 `pop` 仓库时使用默认根目录。设置：

```text
TURSO_DATABASE_URL=libsql://你的数据库地址
TURSO_AUTH_TOKEN=你的数据库读写令牌
SESSION_SECRET=足够长且固定的随机值
POP_PUBLIC_URL=https://你的站点域名
SESSION_COOKIE_SECURE=true
```

OAuth 凭据和回调地址按上文配置。Vercel 环境缺少 Turso 配置或会话密钥时会直接报出缺少的配置项，避免把数据写到临时目录。

两个当前版本的游戏大文件已同步到 R2，`build-manifest.json` 已开启 R2 加载。Vercel 发布时通过 `.vercelignore` 和 Next.js 文件追踪排除大型文件、数据库和本地输出。

Replay 上传支持 16 MB。浏览器先向 `/api/social/replays/prepare` 申请五分钟有效的上传地址，完成通知的校验凭据有效十五分钟，将文件直传 R2，再通知后端校验并写入 Turso。上传凭据绑定当前用户、文件大小和临时对象；完成处理后删除临时文件，未完成的文件由 R2 生命周期规则在一天后清理。R2 需要配置正式域名的 PUT 跨域权限。

```text
R2_ACCOUNT_ID=你的 Cloudflare 账户 ID
R2_BUCKET=openpop-assets
R2_ACCESS_KEY_ID=仅允许访问此存储桶的访问密钥
R2_SECRET_ACCESS_KEY=对应的机密访问密钥
```

网页录制数据先压缩再提交导出，Replay 读取接口使用流式响应。RTMC 格式本身要求每个坐标编码流不超过 65535 字节，超过时返回可读的格式限制提示。

正式地址为 `https://play.oinkie.top`，项目部署在 Vercel Hobby，数据库使用 Turso Free。两个游戏版本的加载器、游戏包和人物资源已通过线上验证。

### 从现有 SQLite 搬迁

先导出一致的数据快照，包含已经提交到 WAL 的记录：

```powershell
npm run db:export
```

默认写入 `data/turso-import.sqlite3`；目标已存在时命令会停止。需要再次导出时指定新的文件名：

```powershell
npm run db:export -- data/turso-import-next.sqlite3
```

在安装了 Turso CLI 的环境中，用快照创建云数据库。Windows 下 Turso CLI 使用 WSL，在 WSL 内进入当前目录后运行：

```bash
turso auth login
turso db create openpop --from-file ./data/turso-import.sqlite3
turso db show openpop --url
turso db tokens create openpop
```

将地址和令牌写入 `.env` 后，运行 `npm run db:init` 和 `npm run db:check`。快照中的账号、上传记录和 Replay ID 会保留。正式切换前先停止旧服务接收上传，再导出最终快照，避免快照生成后继续产生新记录。

也可以先在控制台创建空的 libSQL 数据库，配置 `.env` 并运行 `npm run db:init`，再通过应用连接迁移：

```powershell
npm run db:import -- data/turso-import-20261207-final.sqlite3
npm run db:verify -- data/turso-import-20261207-final.sqlite3
```

`db:import` 要求目标五张业务表均为空，并在同一事务中保留原记录 ID 和关联。`db:verify` 只读取数据，逐字段核对快照与云端内容。数值使用十进制文本传输，避免成绩小数在网络解析时出现精度差异。

不设置 `TURSO_DATABASE_URL` 时，本地开发使用 `POP_DATABASE_PATH` 指定的 SQLite 文件，默认是 `data/replays.sqlite3`，也需要首次运行 `npm run db:init`。配置了 Turso 后，连接失败会直接报错，不会转而写入本地文件。

## R2 与服务器流量

六个大型 Unity 文件、27 张人物图和人物清单由 Cloudflare R2 直接响应。浏览器拿到 `/api/practice/builds` 与 `/api/hero-animation` 的地址后，会直接向 R2 下载资源，文件内容不经过自托管服务器，因此不会计入服务器的出站流量。

当前 R2 对象约占 `241,088,336` 字节，也就是约 `230 MiB`：

- 六个 Unity 大文件：`217,964,371` 字节
- 人物图与清单：`23,123,965` 字节

R2 根地址显示对象不存在是正常现象，公开地址必须包含完整对象路径。

## 为什么不是 GitHub Pages

本站包含数据库写入、OAuth 回调、签名会话、Replay 上传和动态接口。GitHub Pages 只能托管静态文件，不能运行这些服务端功能，因此完整站点应部署到支持 Node.js 或容器的平台。R2 只承担大型静态资源分发。

## Docker

```powershell
docker build -t openpop .
docker run --rm -p 8011:8011 --env-file .env -v ${PWD}/data:/app/data openpop
```

也可以使用：

```powershell
docker compose up --build
```

镜像使用 Node.js 22 和 Next.js 独立生产输出，不包含 R2 上的大型 Unity 文件与人物 PNG。使用本地 SQLite 时，`data` 目录必须持久化；使用 Turso 并配置固定的 `SESSION_SECRET` 时，数据库和会话无需本地持久化。

## 检查

```powershell
npm run typecheck
npm test
npm run build
npm audit --audit-level=high
```

服务启动后可运行：

```powershell
npm run verify:site:12620
npm run verify:site:1578
```

健康检查地址为 `/health`。两个版本的 R2 地址和资源清单齐全时，返回值中的 `ok` 为 `true`。

## 目录

```text
src/app/                 页面与接口路由
src/components/          React 客户端组件
src/lib/                 Replay、数据库、OAuth 与配置
public/static/           Unity 浏览器桥和页面样式
runtime/unity-webgl/     仅保存活动游戏资源清单，文件本体由 R2 分发
data/                    SQLite 与会话密钥
tools/                   浏览器和运行包检查脚本
```

## 仓库边界

本仓库只维护 OpenPop 网站源码、测试、页面资源和活动游戏资源清单。Unity 加载器、StreamingAssets 和游戏大文件统一由 R2 分发；旧运行包、Unity 模板图片、Next.js 构建、浏览器测试输出、截图和缓存不进入 Git，也不进入 Vercel 发布包。Playwright 测试脚本属于可维护的源码，测试产生的文件属于本地输出。

`CineReplay` 已拆成独立仓库 `Shichien/CineReplay`，本地位于 `F:/Project/CineReplay`。

排行榜会检查固定 30 FPS 的时长、场景入口和出口及明显不合理的位移；使用调试辅助的网页录像只能导出。社区上传依然不能替代正式防作弊验证。完整参数依据见 `docs/replay-validation.md`。

## 浏览器插件提醒

练习页会检查当前页面和游戏子页面中的插件活动信号：Vimium 的可见操作界面或链接提示、Surfingkeys 的可见操作界面，以及 Dark Reader 正在应用的改色样式。命中后显示可关闭的提醒，每次页面加载最多显示一次；关闭后将焦点还给游戏。刷新或重新进入页面后会重新检测。

网页无法读取浏览器的插件列表或 Vimium 的启用状态，所以没有暴露活动信号的快捷键插件可能漏检。隐藏的插件界面、空样式和已停用的样式不会触发提醒。

运行浏览器验证：

```powershell
node tools/verify_extension_notice.cjs
```

## 练习快捷键改键

新游戏包在游戏内的选项、键盘菜单中加入六项调试操作、九个存档槽、记录位置、返回记录位置和暂停，共 18 项。列表可以滚动，键盘选择会自动滚动到当前项。改键后右侧提示同步更新，重置为默认值会一起恢复练习快捷键，键位保存在当前浏览器中。

共用的游戏源码位于 `tools/practice-keybindings/`。运行 `tools/install_practice_keybindings.ps1` 安装到两个本地 Unity 工程，再分别运行 `tools/build_practice_keybindings.ps1 -Version 版本号` 生成新包。发布时使用新的资源目录。

验证候选包：

```powershell
node tools/verify_practice_keybindings.cjs http://127.0.0.1:8032 1.5.78.11833 ../output/original-practice-1.5.78.11833-keybindings-20261207-v3
```
