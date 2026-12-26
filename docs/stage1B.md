# 浮生命晷 · 阶段 1B 维护说明

> 历史阶段记录。749 路由与授权仍沿用。挂件、存档、剧本及验收以[轻核心维护说明](light-core.md)和当前源码为准。下文的后续阶段安排仅供追溯。

本阶段接续 1A 基线 `e75d47f`。01–04 仍从本地独立文件加载，版本和四份组件代码保持不变。05–16 提供路由和准入规则，验收用的临时描述对象只在测试进程内注册。1C 的完整动作账本、数值结算和后续组件翻新另行实施。

## 使用与边界

右侧气运录的“本次聊天 · 访问范围”默认仅普通。满足明确资格后，可分别确认主角、目标和暗匣。未确认、身份不明、或目标为灵宠时，相关受限内容不开放。目标离场后仍可查看已授权的历史，需要在场的动作失效。切换聊天、切换普通卡或刷新页面后要重新确认。授权和待办只存在内存中。

- 749 个 ID 对应 748 个名称。普通和进阶只按实际持有、压制与配对关系处理。同名或来源冲突时保留允许显示的原卡说明。
- 153 条主项和 352 条副项走组件规则。副项不单独开面板。未确认的 42 条暂按受限处理。244 条常规记录中 53 条只保留在原卡叙事，另外四池合计 28 条有斗法标记。
- 已持有的自定义效果按存档显示。角色标签、未定义的芯片挂接编号和差异说明均不产生奖励。01、02 既有结算代码未迁移。
- 03、04 旧记录按 `user::姓名` 与 `char::姓名` 分开。旧档缺少身份时以本聊天首次能核实的分支为依据。首次出现时已重名的记录不自动认领。后续实际改动时在兼容的 `v2` 下记录归属，同名替代对象单独保存。无从恢复在旧档里已经被覆盖的内容。
- 读取和撤权不会主动改写旧档。通用缓存不重放受限报告。私有记录在回滚时从楼层基线恢复。主聊天以实际注入和对应回复楼层为准，立即推演和额外 API 核对请求初始快照。切人、撤权、换分支、卸载及失去有效钥匙会作废关联操作。

## 维护路径

| 文件 | 用途 |
| --- | --- |
| `scripts/data/fortune-routes.tsv`、`widgets.tsv` | 目录和组别源表 |
| `scripts/data/fortune-decisions.tsv` | 49 条效果与 25 条范围差异的采用版本、理由、限制与来源指纹 |
| `scripts/sync-fortune-routes.mjs` | 验证源表并生成运行时索引。卡片原文、目录、蓝图行或范围变化时重新复核对应差异 |
| `modules/fortuneRoutes.js`、`fortuneRules.js`、`fortuneView.js` | 旧档识别、逐项规则、视图筛选、对外快照 |
| `modules/fortuneSession.js`、`l2Access.js`、`l2WidgetAccess.js` | 当前聊天、目标、组合钥匙、主副项资格 |
| `modules/l2WidgetRegistry.js`、`l2Requests.js`、`l2ScopedState.js` | 普通与无界面桥、请求核对、分人和分区读写 |
| `modules/fortunePanel.js`、`l2Coverage.js` | 气运录、接管与原卡回退 |

## 复验

在源码根目录使用 Node 24。浏览器脚本另外需要 Playwright 和 Chromium，可用 `CHROME_PATH` 指定浏览器。设置 `EVIDENCE_DIR` 保存截图及测量结果。无需真实模型或酒馆账号。

```sh
node scripts/sync-l2-manifest.mjs --check
node scripts/sync-fortune-routes.mjs --check
node --test --test-reporter=spec tests/*.test.mjs
EVIDENCE_DIR=./progress/access node tests/browser/fortuneAccess.cjs
EVIDENCE_DIR=./progress/layout node tests/browser/hudLayout.cjs
EVIDENCE_DIR=./progress/zoom node tests/browser/hudZoom.cjs
```

`tests/fortuneRoutes.test.mjs` 逐行核对 749 条向量。`tests/l2Access.test.mjs` 使用实际组件及两条桥。`tests/l2Host.test.mjs` 调用真实宿主适配器，并用可延迟的本地替身控制模型应答顺序。实机验收另见交付包。严格 UI 检查仍报告 01 内部半步超脱和超脱为 300 与 315，原卡和宿主是 666 与 999，保留给阶段 2。
