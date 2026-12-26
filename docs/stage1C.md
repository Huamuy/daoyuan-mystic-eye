# 浮生命晷 · 阶段 1C 维护与回退说明

> 历史检出专用。独立账本等六个模块已在 `717b713` 清退。当前维护请读[轻核心维护说明](light-core.md)。请勿根据下文重建模块、执行旧档回退或沿用旧验收结果。

本阶段接续 1B 提交 `d6d19b67ae8b9f5b9812728c0a00af43a1c2d115`（分支 `stage1c`）。保留 1A 外壳、1B 的 749 路由、灵宠与男对男直男对象屏蔽、同名歧义保护，以及 01–04 独立组件源码与字节哈希不变；按制作人要求移除「本次聊天 · 访问范围」手动勾选面板及无意义的未成年/18 岁限制（在《道渊》角色卡内自动生效）；不开发 05–16 新组件，不改 01 灵汐内部 300 / 315 差异，不进入阶段 2。

## 新增与变更模块

| 文件 | 职责 |
| :--- | :--- |
| `modules/l2ActionLedger.js` | 纯函数动作状态机（`draft → queued → sending → retryable / settling / needs_review → settled / invalidated`）、`actionId` 与 `requestId` 分离、按 `(chatId, widgetId)` 隔离的 20 条上限队列、并发防重与最小持久化投影 |
| `modules/l2StatePersistence.js` | 旧档零迁移读与首写前备份、高版本只读、循环引用/非有限数/重复编号/超长值拦截、同组件与共享资源串行锁、`rev + lastOpId + 内容` 读回核对、三段式抗中断结算与宿主 `stat_data` 边界检查 |
| `modules/l2ReplyValidator.js` | 三包严格优先级（`l2Widgets > userSystems > ext_panels`，非法高优先级不降级）、v2 紧凑元组逐项校验与纯文本隔离、异步结算协调器 |
| `modules/l2FloorRollback.js` | 连续 16 层非递归楼层日志（同层多操作占 1 位、空白楼计距离、超窗只读）、宿主非数字楼层先定位后清缓存、停用/未挂载组件宿主独立幂等清理 |
| `modules/l2ActionBar.js` | 仅在存在获准草稿/待办/待核对项时显示的 Shadow DOM 动作状态条（限高独立滚动、入队实时重绘、单条撤销、重试实发、人工双选核对）与 A–D 四套内部样板外壳 |
| `modules/l2WidgetRegistry.js`、`modules/l2Requests.js`、`core/promptManager.js`、`core/s012Protocol.js`、`index.js`、`modules/hudLayout.js`、`modules/hudLayoutStyles.js`、`core/stHostAdapter.js` | 单一账本接入、03/04 空闲零增量过滤、S0 纯本地零请求、三通道互斥、S2 三槽跨轮公平排队、按聊天解绑与前置回滚校验 |
| `tests/verify-1c.html`、`tests/serve-1c.mjs` | 阶段 1C 独立本地验证页与启动器（仅测试用，严禁从 `index.js` 引入或打入正式运行包） |

## 复验命令

```powershell
# 1. 全量自动化测试（94 既有 1B + 38 新增 1C = 132 项）
node --test --test-reporter=spec tests/*.test.mjs

# 2. 扩展清单、原生 ESM 语法与 L2 6/6 护栏核验
node .agents/skills/daoyuan-quality-and-ship/scripts/verify_plugin.mjs
node .agents/skills/daoyuan-l2-widget-factory/scripts/audit_l2_widget.mjs

# 3. 1B/1C 清单与 749 路由同步校验
node scripts/sync-l2-manifest.mjs --check
node scripts/sync-fortune-routes.mjs --check

# 4. 四大高危文件累计预算复核（基线 ab3120f）
git diff --numstat ab3120f -- core/stHostAdapter.js modules/hudRenderer.js modules/nypDualPaneCore.js modules/nypStyles.js
git diff --check d6d19b6

# 5. 启动独立验证页（仅本地测试，按 Ctrl+C 结束）
node tests/serve-1c.mjs
```

## 存档兼容与回退步骤

1. **旧档零破坏**：首次读取不迁移旧档；首次写入 `v2` 前在 `v2.preMigrationBackup` 留存原状；若遇 `v2.version > 2` 的未来版本，自动切换为严格只读。
2. **故障止损**：若出现串写、越权、重复结算、误接管或回档异常，先停止对应动作与在途请求并恢复原卡显示。
3. **代码回退**：切回 `main`（`d6d19b6`）或使用交接包内 `baseline/daoyuan-mystic-eye-v0.98-stage1B.zip` 整目录回退（保持 01–04 组件与 `modules/l2Widgets/index.js` 配套一致）。
4. **存档恢复**：代码回退不会倒回玩家存档；仅按对应聊天与分支的已知备份恢复，随后复跑失败用例与 `G02 / G03 / G05 / G09 / G10 / G11`。
