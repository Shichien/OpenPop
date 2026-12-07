# 练习存档

槽位按游戏版本保存。每个槽位包含房间、坐标、朝向，以及保存时完整序列化的 PlayerData 和 SceneData。血量、灵魂、技能等级、护符和场景持久状态均随快照恢复。动作中的临时施法、冲刺和攻击状态通过原版取消事件结束，恢复后重新接受操作。

实现依据为 Shichien/MiniSavestates 的 15xx/15xxSaveStatesPatch.cs 和 public-beta/1.5.12301.cs。两者使用完整角色数据和场景数据，并先退出原场景，再通过 dreamGate 进入保存房间。WebGL 包同时包含原项目使用的 Room_Sly_Storeroom 中转房间，按原版加载流程重建目标房间。

登录用户通过 /api/practice/profile 保存到 practice_profiles 表，以会话账号和游戏版本为联合主键。请求中的账号必须与当前会话一致。未登录用户按版本存入 localStorage。登录与退出登录会重新加载对应身份的存档，游客数据不自动覆盖账号数据。

飞行、无限生命和无限灵魂开关随用户设置保存。账号写入按顺序执行，上传前先保存该账号的待同步记录；服务器成功确认后清除。刷新后会继续上传待同步内容。保存失败会在槽位区域显示错误。

升级时需要先通过现有数据库初始化命令创建 practice_profiles 表，再发布包含 ImportPracticeProfile 和 OriginalPracticeSaveProfile 的两版 WebGL 包，最后同时更新游戏资源清单和网页。旧游戏包没有完整快照桥接接口，不能只发布网页脚本。

验证入口：npm run test、npm run typecheck，以及仓库根目录的 tools/verify_practice_savestates.cjs。浏览器验证脚本接受游戏版本和构建修订号，读取 output/original-practice-{版本}-lifecycle-20261126-{修订号}，检查完整快照、血量与灵魂恢复、恢复后施法、施法途中恢复，以及刷新后的槽位与辅助设置。

## 已执行验证

2026-12-07，两版浏览器验证均通过：完整角色与场景快照，恢复 3 点血量和 66 点灵魂，施法后灵魂下降到 33；施法途中读档后能够再次施法；跨房间恢复；飞行期间读档后继续保持飞行；刷新后保留槽位、飞行与无限生命，并能重新加载第一房存档。最终源代码验收使用共用的 keybindings-20261207-v1 构建中间产物。使用原版 F 快捷施法键，避免 A 键长按进入回血。两版截图均确认显示 3 个面具；刷新后读档仍为 3 点血量、66 点灵魂。汇总结果位于 output/playwright/savestate-verification.json，逐版结果位于 output/playwright/savestate-版本-keybindings/result.json。

血量显示通过原版 CHARM INDICATOR CHECK 重新读取当前值，不额外触发补血动画。灵魂槽调用原版 SetMPCharge 更新，保留存档内的灵魂值。

80 项网页测试通过，包含账号与版本隔离、游客本地保存、请求顺序、失败后待同步数据恢复、身份变化与请求校验。独立测试数据库的真实 HTTP 接口完成账号写入、读取及另一账号和游客隔离验证。测试账号仅存在于 output/savestate-api-test.sqlite3。生产构建在 output/savestate-site-check 完成，避免覆盖正在运行的 .next 目录。

2026-12-08 已发布：正式 Turso 数据库已具备 practice_profiles 表，线上网页与两个 keybindings-20261207-v3 游戏包同时启用。正式站点为 https://play.oinkie.top，部署编号 dpl_bmV7wt641CkcqijzuZRApnSQSPe3；健康检查、游客存档读取、两版游戏启动与清晰度切换均通过。
