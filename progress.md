Original prompt: 修复练习站的空 JSON 报错、ESC 菜单卡死和误入非苦痛之路房间后的黑屏；误入其他房间时自动返回出生点长椅并坐下。ESC 菜单只保留返回出生点、创建标记点、返回标记点；提供 1–9 槽位列表，数字键选择，` 返回，+ 创建。默认加载 1.5.78.11833，确保大资源可由浏览器长期缓存，并增加中文与英文 i18n。先在本地完成并展示，不部署线上。

- 2026-09-19：开始本地修复。已确认活动项目为 Next.js 子项目 pop；现有 Unity 源码已经有单槽标记返回、暂停菜单返回出生点和越界出口守卫，但缺少九槽状态、完整暂停菜单改造和对实际已进入非法场景的二次恢复。
- TODO：修复统一 JSON 响应读取；默认版本；缓存响应；Unity 九槽与热键；暂停菜单；非法房间恢复；双语；构建；完整浏览器验收。
- 2026-09-19：统一修复所有相关接口的 JSON 读取。现在先读取文本并检查空响应、内容类型和 JSON 完整性；空构建清单会显示 Build manifest: 服务器返回了空响应，不再抛出 Unexpected end of JSON input。
- 2026-09-19：默认版本改为 1.5.78.11833，并用偏好修订号迁移旧的默认选择；用户之后主动选择的版本仍会保留。
- 2026-09-19：完成中文和英文界面。练习菜单、九个槽位、快捷键、房间榜单、Replay 相关提示均可随语言切换，偏好保存在 openpop-locale。
- 2026-09-19：ESC 练习菜单只显示返回出生点、创建标记点、返回标记点，并显示九槽列表。已验证数字 1–9 选槽、加号创建、反引号返回；第三槽创建后保存房间与坐标，切换语言后状态保持。
- 2026-09-19：网页运行桥增加非法房间检测。进入非苦痛之路房间时只发送一次 ReturnToPracticeSpawn，等待回到 White_Palace_06 且 atBench=true 后恢复正常状态。
- 2026-09-19：两个 Unity 工程的 OriginalPracticeDebugController.cs 均完成九槽接口、快捷键、非法房间二次恢复，以及同场景返回出生椅的结构性修复。两个控制器已使用 Unity 2020.2.2f1 的实际依赖独立编译通过。
- 2026-09-19：确认普通 HTTP 缓存会让约 92.8 MB 的 data.br 在刷新时重新下载，因此增加 Cache Storage Service Worker。真实浏览器第二次刷新时 framework.js.br、data.br、wasm.br 的 encodedDataLength 全部为 0。
- 2026-09-19：最终通过 npm run typecheck、npm test、npm run build、九槽与双语浏览器测试、非法房间恢复测试、浏览器缓存测试和 npm run verify:site:1578。真实旧活动包进入 White_Palace_06，atBench=true，unexpectedErrors 为空。
- 2026-09-19：Unity 2020.2.2f1 批处理构建被本机许可证阻断，日志为 Unity license has expired 和 Current license is invalid and cannot be activated。因此新九槽 C# 逻辑尚未编进活动 WebGL 包；当前线上和本地真实包仍是 original-practice-1.5.78.11833-marked-return-v2。本轮未部署线上，也未更新 R2。
- TODO：恢复 Unity 许可证后重新构建 1.5.78.11833 WebGL 包，再用真实包验收九槽创建与返回、同场景出生点返回、跨房间出生点返回、非法房间回椅；验收通过后再决定是否上传 R2 和部署服务器。

- 2026-09-19：根据用户纠正，撤销网页自制 ESC 练习弹窗。ESC 继续使用游戏原生暂停菜单；网页不再根据 paused 状态盖层、不再抢走焦点，也不再拦截 1–9、反引号和加号。九槽按键只由 Unity OriginalPracticeDebugController.Update 直接处理。
- 2026-09-19：真实 1.5.78.11833 WebGL 包验证通过。第一次 ESC 后 practice.paused=true，显示 Unity 原生继续、选项、退出到菜单界面；页面不存在 #practice-menu。第二次 ESC 后 practice.paused=false。截图位于 output/playwright/original-escape/original-unity-escape.png。
- 2026-09-19：更新轻量浏览器测试，验证外层菜单不存在；模拟 Unity 画布直接接收 3、Shift+Equal 和反引号后，第三槽创建并返回 White_Palace_18。该测试只验证网页没有截获按键；真实九槽仍需恢复 Unity 许可证并重建运行包后验收。

- 2026-09-21：用户实测旧 WebGL 输入路径中数字键 1–9、加号和反引号均无响应。确认根因不是九槽业务逻辑，而是浏览器焦点、键盘布局与 Unity WebGL 旧输入链路不稳定。
- 2026-09-21：第一次浏览器桥通过 SendMessage 调用字符串方法，在最终发布包中没有产生可验证的 Unity 行为，已舍弃该入口。
- 2026-09-21：最终改为浏览器窗口捕获物理键码并写入整数队列，Unity 控制器每帧主动消费队列。无画布焦点且 event.key=Process 的端到端验证已通过：Digit3 选中第三槽、Shift+Equal 创建第三槽标记、Backquote 返回第三槽标记，页面错误为空。
- 2026-09-21：新本地候选包位于 output/original-practice-1.5.78.11833-keyboard-queue-candidate3，本地测试地址为 http://127.0.0.1:8130/?keyboard-fix=queue1。构建与浏览器验证均通过，尚未上传 R2、部署服务器或提交 Git。
- 2026-09-21：补做全部快捷键遍历验证，数字键 1–9 逐个选槽全部通过；主键盘加号与小键盘加号均可创建标记；反引号返回成功，返回后画面与 HUD 正常。
- 2026-09-21：真实浏览器按键检查发现候选包 3 会被浏览器队列与 Unity 旧输入各处理一次。最终候选包 4 在 WebGL 中只启用浏览器队列，桌面与编辑器保留旧输入；真实按键计数已从 2 次降为 1 次。最终本地地址改为 http://127.0.0.1:8131/?keyboard-fix=final。

## 2026-09-21 最终键盘修复复核

- 最终本地包仍为 `output/original-practice-1.5.78.11833-keyboard-queue-candidate4`，本地地址 `http://127.0.0.1:8131/?keyboard-fix=final` 返回 HTTP 200。
- 回滚脚本以 `-ValidateOnly` 复核通过，退出状态 0；未执行真实回滚。
- 重新运行全部快捷键测试：数字键 1–9、主键盘 Shift+Equal、NumpadAdd、Backquote 全部通过，返回后仍在 `White_Palace_06` 椅子处，页面错误为空，退出状态 0。
- 重新运行真实键盘重复触发测试：选槽和创建标记均只执行一次，退出状态 0。
- 已人工检查复测截图 `output/verification/keyboard-command-queue-candidate4-rerun/all-practice-keys-passed.png`，游戏画面正常，无网页槽位栏。
- 已删除本轮淘汰包 candidate2 和 candidate3，保留最终 candidate4；8131 服务仍可访问。
- 已再次用 Edge 打开最终测试页。未上传 R2、未部署服务器、未提交 Git。

- 2026-11-26：根据完整调查修复每轮完成标记、自动重新起表、同房间原地椅子复活、结局直接坐椅、原版重力恢复、两版统一键盘队列及右侧九槽提示。录像采样与保存成绩统一使用官方分段计时。旧版独立 C# 编译通过；旧版 Unity 2020.3 编辑器缺少有效许可证，新版 Unity 6 正在重建。构建缓存已移到 G 盘；本轮临时副本因自动审批拒绝删除而保留压缩。

- 2026-11-27：修复坐椅期间状态轮询反复抢焦点的问题；真实旧包验收侧栏选槽、按钮标记、保存姓名输入和下载均通过。类型检查、16 项单元测试、生产构建、分房成绩桥接和同房间重开后第二轮八段录制检查通过。两版当前 C# 源码均已用各自官方程序集独立编译。旧版 2020.2/2020.3 编辑器均报告许可证无效；新版 Unity 6 正在首次资源导入。

- 2026-11-27：新增 `tools/verify_practice_lifecycle.cjs`，覆盖原地回椅不经过第一房、两轮真实结局自动坐椅、8 份分房录像及导出成绩一致性。新版候选目录为 `practice-1.5.12620-lifecycle-20261126-v1`，活动清单尚未切换；测试时设置 `PRACTICE_CANDIDATE_DIRECTORY` 可直接检查候选包。新版玩家程序集已确认包含最新的暂停返回协程和长椅结束动作；当前编译到 WebAssembly 优化阶段。

- 2026-11-27：1.5.12620 的 lifecycle-20261126-v2 发布包构建成功并切换到本地活动清单，r2Enabled=false。实际游戏通过两次原生过场、自动坐椅、8 份分房录像导出、死亡满血坐椅、三次越界原地回椅、跨房间标记及三次同房间标记返回。压缩包正式页面启动与侧栏操作通过。另修 Next.js 16.4 过滤 Content-Encoding 导致本地 .br 包打不开的问题：压缩资源响应头改由 next.config.ts 的 headers 配置提供。旧版 1.5.78.11833 源码已同步且独立编译通过，但两个 Unity 2020 编辑器均无有效许可证，活动旧包未替换，仍需激活后构建与验收。

- 2026-11-30：Unity Hub 已登录并列出个人许可证，Unity 2020.3.48f1 批处理启动实测返回 0，旧版许可证阻塞解除。发现现有旧版 v4 和新版 v5 构建进程正在占用两个工程，本轮未中断这些进程；重复启动的 v2 因工程占用退出。
- 2026-11-30：已在 GitHub 的 Shichien 账号下创建 OpenPop 本地练习站 OAuth 应用 4067359，回调为 http://127.0.0.1:8011/auth/github/callback。检测到用户已生成一把密钥，未删除或替换；本地仅补入 Client ID，仍需用户填写已生成的 Client Secret。Discord 已登录，OpenPop 新应用表单填好待确认提交。用户已在 .env 填入 X 凭据，本轮保留，现有服务确认 x.enabled=true；只检查本地授权跳转和 PKCE，未进行收费 API 调用或修改计费计划。当前 26 项测试通过。

- 2026-11-30：GitHub OAuth 应用 4067359 已新增客户端密钥并写入本机 .env，原密钥保留，未在输出中显示新密钥；本地服务重启后 github.enabled=true。已从真实 /auth/github 流程打开只读公开资料授权页，等待账号本人确认授权，尚未宣称真实登录成功。Discord 应用 1576850677421052016 已创建，http://127.0.0.1:8011/auth/discord/callback 保存成功；生成客户端密钥时触发本人多重认证，已保留窗口，Client ID 已写入本地，Client Secret 尚待取得。X 现有配置与计费设置均保留。26 项测试通过。.env 确认被 Git 忽略。
- 2026-11-30：旧版 Unity 许可证已可用，现有 1.5.78.11833 v4 构建日志显示成功退出；该构建由原有进程完成，本轮未替换其活动包或覆盖其他正在进行的构建。

- 2026-11-30：纠正公网配置遗漏。已在 GitHub 应用 4067359 和 Discord 应用 1576850677421052016 保留原本地回调，并实际加入、保存 https://play.oinkie.top/auth/github/callback 与 https://play.oinkie.top/auth/discord/callback。GitHub 页面返回 Application updated successfully；Discord 已保存双地址。Discord 生成的密钥已写入本机 .env，未打印，剪贴板已清空，本地服务已重启。
- 公网实测 https://play.oinkie.top/api/auth/me 返回 github.enabled=false、discord.enabled=false，且没有 x provider；公网 GitHub 回调返回 404 和该登录方式尚未配置。由此确认线上还未部署完整登录配置及 X 接入，不能把平台后台已登记或本地启用视为公网验收通过。本机 .env 保留 localhost，不改成公网以免破坏本地登录；生产服务需设置 POP_PUBLIC_URL=https://play.oinkie.top、SESSION_COOKIE_SECURE=true，并安全注入三家凭据，部署新版后重启。未获取或更改线上服务器配置。

- 2026-11-30：使用用户提供的 SUB2API_DEPLOY_* 凭据部署公网登录。仅更新 /opt/openpop 的认证代码及 X 按钮，登录专用镜像 openpop-web:auth-20261130-154910；生产 POP_PUBLIC_URL=https://play.oinkie.top，三家凭据均注入，Secure Cookie 启用。候选容器与公网检查全部通过，实际 GitHub 浏览器回调成功，页面识别账号并启用上传。Discord、X 公网授权页已实际打开，最终账号授权待用户本人确认。游戏包清单不变，成绩数据保留，其他容器未操作。备份与回滚位于 /opt/openpop/releases/auth-20261130-154910；临时检查容器已清理。修复 GitHub iss 为 https://github.com/login/oauth 并通过 26 项测试。本机 .env 保持 localhost，不与生产混用。完整证据在 output/deploy-auth-20261130。

- 2026-11-30：用户反馈旧授权页 Expired，重新从公网发起 GitHub 登录再次成功，页面实际显示账号并启用上传。定位并修复不同登录平台共用 pop_oauth 临时 Cookie、后启动流程覆盖前流程的结构性问题；改为每个平台独立 Cookie，并同步登录起点、回调清理和退出清理。新增同时发起三种流程、回调只清理本平台状态、退出清理所有状态测试，类型检查及 29 项测试通过。
- 修复已发布到公网镜像 openpop-web:auth-cookies-20261130-163047，发布目录 /opt/openpop/releases/auth-cookies-20261130-163047。环境凭据与会话密钥未改，已有登录保留。公网实测三家分别设置 pop_oauth_github、pop_oauth_discord、pop_oauth_x，均为 HTTPS 公网回调和 Secure Cookie。新版本 GitHub 浏览器完整登录成功；Discord、X 新授权页接受回调并等待本人授权，尚未把两家最终回调宣称为成功。临时授权状态有效期仍为 10 分钟，正式登录会话为 30 天。

- 2026-12-04：按用户要求只读核查公网数据库和服务健康。oauth_identities 已存在 github、discord、x 三种真实身份，各一条；Discord 于 UTC 2026-12-01 03:25:17、X 于 UTC 2026-12-01 03:24:29 完成身份保存，说明两家实际授权、令牌交换和回调落库已成功。北京时间分别为 2026-12-01 11:25:17、11:24:29。公网三家 provider 均启用，openpop-web 运行且 healthy。本轮未修改账号、授权或生产配置。证据 output/auth-check-20261204/result.json。

- 2026-12-07：按用户要求实际试玩公网两版，重点切房和死亡。两版各三次死亡均满血椅子复活、计时清零；默认旧版掉刺复位和暂停计时正常。复现默认旧版同房间回椅、越界回椅绕行第一房闪屏；新版三次同房间回椅未绕行。新版完整走四房和原生过场，首次 finished/4段/4份录像，第二轮 completed 标记残留，返回前置房仍 running/3段/7份录像，确认重复通关漏记问题仍在公网。首次结局 atBench=false，人物落在椅子旁。侧栏折叠按钮另有 span 不存在的 JS 异常。公网仍加载 keyboard-queue-candidate4/marked-return-v2，与本地后续 startup/lifecycle 包不同。长距离测试使用调试飞行，若干移动超时只记录为测试限制。本轮未修改业务或部署游戏包。报告与证据 output/playwright/20261207-public-audit/试玩检查报告.md。

- 2026-12-07：按用户要求修复并发布游戏 BUG，额外关注死亡后的贴图。两版重新构建 v7，当前公网和本地清单均指向 respawn-20261207-v1：重复通关完成信号重置、原地回椅不绕行、结局自动坐椅、越界出口去除旧切换组件、原版重力恢复、录像/成绩统一计时、折叠侧栏 JS 修复及配套提示全部发布。增加手动渲染快照，逐项比较场景 Renderer/材质/贴图/相机/RenderTexture。两版本地各 4 死亡/4 回椅/1 掉刺通过，第一房四次重新进入的材质集合完全相同。公网默认版相同重复检查通过；公网新版 NVIDIA RTX 4060 实际显卡相同检查通过，无错贴/变形/相机残留。公网新版两轮通关 finished/4段/坐椅，完整 8 份导出通过；服务器旧版和新版两轮均通过。服务器旧版六次往返分段不重复。第四房死亡复活通过；扩展第二三房死亡测试受调试输入落点影响未完成，不扩大结论。无独立贴图损坏复现，因此没有盲改材质。镜像 openpop-web:game-respawn-20261207-113355，/opt/openpop/releases/game-respawn-20261207-113355，登录环境和数据库不变，保留 rollback.sh。报告 output/fix-respawn-20261207/修复验收报告.md。

- 2026-12-07：修复排行榜切房请求竞态、上传凭据过期的空白响应、明显无效录像的成绩提交。房间门坐标来自两个正式场景，30 FPS 来自正式录像发布器，最大水平速度来自 Knight_0.prefab。调试辅助录像保留导出，网页禁止提交榜单。保留社区成绩未经过防作弊认证的说明。
- 2026-12-07：将全部活动游戏资源迁入 R2，仓库仅保留清单。移出旧运行包、Unity 模板文件与失效回滚脚本；浏览器会话、验收输出和部署凭据移到项目外。剪辑源码已独立到 F:/Project/CineReplay 和 Shichien/CineReplay 私有仓库。

- 2026-12-07：缓存优化已发布到 Vercel 正式站点 https://play.oinkie.top，部署 dpl_38frBz9RjjvsLUfRYzenCQqAAKu1。64 项测试、类型检查和生产构建通过。公网两版实际进入长椅出生点，禁用普通 HTTP 缓存后刷新、关闭浏览器再重开，三个游戏大文件均由 Service Worker 缓存提供，网络下载为 0；首次启动回放贴图请求为 0，版本清单请求为 1。回放按需加载浏览器验证通过，三个发布脚本与本地逐字一致。健康检查与三家登录配置正常。报告位于 F:/Project/_local/OpenPop/20261207/verification/cache-deployment.json。

- 2026-12-07：新增侧栏 720p、1080p、1440p、4K 清晰度切换，默认 720p。保留现有完整尺寸贴图，使用独立于页面尺寸的实际渲染分辨率；切换无需重启游戏或下载资源，换版本保留当次选择，刷新恢复默认。类型检查、80 项测试和独立目录生产构建通过。两版真实游戏在像素比例 2 的浏览器中验证四档绘图缓冲区尺寸、原场景与画布保留、额外下载为零、窗口变化和刷新行为通过；报告 output/playwright/render-resolution/report.json。尚未发布。

- 2026-12-07：按 Shichien/MiniSavestates 接入完整 PlayerData/SceneData 槽位快照与原版中转房间恢复，取消残留施法、超级冲刺和骨钉技状态；恢复护符后再写回血量/灵魂并刷新界面。新增按账号、游戏版本隔离的 practice_profiles 表和 API，游客使用本地浏览器保存，登录/退出切换对应存档，账号写入有顺序与待同步记录。两版共用 keybindings-20261207-v1 构建中间产物实测通过：3 血/66 灵魂恢复、快捷施法到 33、施法中读档、跨房间、飞行中读档、刷新后重新加载与图标核验。80 项网页测试、类型检查、独立目录生产构建及真实账号 API 隔离验证通过。报告 output/playwright/savestate-verification.json。正式数据库与游戏清单尚未切换，发布需同时包含新表、网页和两版新游戏包。

- 2026-12-08：统一发布当前网站修改到 https://play.oinkie.top，Vercel 部署 dpl_bmV7wt641CkcqijzuZRApnSQSPe3，状态 READY。包含回放 JSON 导出、账号与游客完整存档、18 项原生快捷键、计时器及侧栏布局、插件提醒和四档清晰度。两版使用 R2 的 keybindings-20261207-v3，八个主要资源响应 200；生产数据库创建 practice_profiles 表并核对原用户数量不变。81 项测试和类型检查通过，Vercel 生产构建成功。线上两版真实游戏在像素比例 2 下验证 720p/1080p/1440p/4K 绘图缓冲区、场景保留、切档额外资源下载为零、窗口缩放、换版本与刷新默认值，JS 异常为零；八个线上脚本/样式与本地逐字一致。报告 output/playwright/release-20261208/http-checks.json 与 output/playwright/release-20261208-resolution/report.json。
