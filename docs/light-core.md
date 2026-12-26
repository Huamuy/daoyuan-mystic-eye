# 浮生命晷 · 轻核心维护说明

适用于已接入 `core/parallelFloorStore.js` 和 `core/xmlPlaybookProtocol.js` 的检出。插件版本看 `manifest.json`。原卡 v5.6 与 v5.7.1 的差异查 `core/cardRules.js` 和 `tests/v571Compat.test.mjs`。旧阶段 1B 的路由和授权仍在使用，旧阶段 1C 的独立账本已于 `717b713` 清退。轻核心的四个实施阶段与旧七阶段编号分开理解。

## 从现象找代码

| 要核对的行为 | 入口与边界 |
| --- | --- |
| 气运归属和可见性 | 从 `scripts/data/fortune-routes.tsv`、`modules/fortuneRoutes.js` 查目录编号和来源池。按当前聊天、目标和 `l2Access.js` 验权，无法消歧时停止写入。 |
| 楼层继承与旧档 | `core/parallelFloorStore.js` 的 `readParallelFloorState` 分别回查灵汐与气运的有效楼层。没有灵汐基线时由 `extractLegacyLingxiReadOnly` 只读提取旧进度。迁移不复制旧动作锁，不删除旧档。 |
| 写入和多聊天 | 经 `modules/l2Requests.js` 与 `writeParallelFloorStateSerialized` 协调楼层写入。复核聊天、楼层和当前回复分支（Swipe），等待原卡变量更新，保留同楼其他字段。聊天元数据仍有独立读写路径，检查 `l2WidgetRegistry.js`、`l2HostStoreCoordinator.js` 与 `tauriChat.js`。 |
| 挂件状态 | W01 寸阴灵阙使用 `dy_lingxi`。W02 诸天聊天群、W03 道躯玉牒、W04 绯印灵契有 `dy_qiyun.widgets[组件 ID]` 快照同步路径。核实每个动作实际写入和恢复来源，内存镜像不能证明落盘。 |
| 剧本选择与回复 | `modules/defaultPlaybooks.js` 定义内置剧本，`settingsHubPopover.js` 提供编辑和绑定。查 `core/promptManager.js`、`xmlPlaybookProtocol.js` 的选择、限量、解析与历史清理，再查 `l2Requests.js` 的回填和防重。插件的 `<dy_scene>`、`<dy_patch>` 与原卡 `<UpdateVariable>` 分离。插件私有字段不得塞入 `stat_data`。 |
| 刷新与性能 | 查 `core/hostPerfCache.js`、`index.js`、`modules/hudRenderer.js` 和挂件自身刷新。主面板跳过重建时，挂件仍须更新。核对切聊天、替换桥接、重载、旧回包迟到和操作重复触发。 |

## 验证与回退

1. 运行 `node scripts/sync-l2-manifest.mjs --check`、`node scripts/sync-fortune-routes.mjs --check` 和 `node --test`。重点看 `parallelFloorStore`、`xmlPlaybookProtocol`、`stage2BridgeIntegration`、`stage3UiAndHost`、`stage4FinalAcceptance`、`perfHotPaths` 与具体挂件测试。旧 1C 用例只验证对应历史检出。
2. 隔离酒馆用副本验证旧档首次继承、空白楼层、同楼原卡更新、切换回复分支、删楼、切聊天、迟到回包与冷重载。连续 16 层回退仍作回归场景，逐步核对实际落盘和停用组件。去重记录数上限不等于可回退层数。
3. 传输失败、结果已返回但保存失败、外部结果未知要分开处理。后两者保留核对线索，禁止盲目重发、重复扣费。检查原有版本保护、备份和只读路径，不套用已删除的账本接口。
4. 发现串档、越权、重复扣费或回档失步时停用受影响写入，保留原始数据并退回原卡展示。按聊天和分支使用已确认的备份恢复。回退插件代码和配套清单不能恢复玩家存档。
