你是本仓库（SillyTavern 插件 st-npc-life「活世界」）的实现工程师。请按设计案实现「工坊 v3」。

## 必读
1. `docs/workshop-design.md`：总设计案，是唯一权威。与本提示冲突时以设计案为准，有疑问先停下来问，不要自行发挥。
2. 现有代码：`src/workshop.js`（现工坊）、`src/engine.js`（`COMPACT_SYSTEM_PROMPT` / `FULL_SYSTEM_PROMPT` / `getEffectiveSystemPrompt` / `buildUpdateMessages` / 约 3819 行起的托底重跑 / `reloadActiveWorkshop` / `applyChatPreset`）、`src/livingWorld.js`（`ARBITER_SYSTEM_PROMPT` / `runBackstageArbiter` / `planWorldEventDirectives` / `applyWorldEventUpdates` / 欲念轨）、`src/packs/index.js`、`src/ui.js`（工坊页约 3550～4000 行）、`src/storage.js`（world 字段规范化）。

## 已定决策（设计案 §14）
- 首版 8 个槽位；界面默认只展开改过的槽位。
- `mild` 烈度下越界事件直接丢弃（记诊断日志），不降级为传闻。
- `customSystemPrompt` 保留为专家功能，移入「高级」折叠区；不为空时工坊提示「主推演槽位不生效」。
- v2 旧预设自动迁移到 v3，并提示玩家可再融写一次；`STNPCLIFE1:` 分享码仍可导入。

## 红线（违反任一条即视为失败）
- 默认模式（无生效预设）拼出的三段提示词必须与当前 `COMPACT_SYSTEM_PROMPT`、`FULL_SYSTEM_PROMPT`、`ARBITER_SYSTEM_PROMPT` **逐字一致**。先写这条回归测试，再动模板。
- 骨架（JSON 协议、输出结构、防全知、台上照抄、建档命名、字段边界、OOC 优先）不可被任何槽位、导入或 AI 融写改动。
- 冷启动 / 分片速读 / 增量追平（`catchUp.js`）提示词不开槽位、不改。
- 任何插件自带文字（槽位默认、胶囊指导语、融写/识别提示词）不得包含越狱/破限措辞；不得出现规定角色说话语气、台词文风的指令。
- 只有「确定启用」能改变 `chatState.world.activePresetId`；打开工坊、点选、识别、融写、导入、回退都只改草稿。
- 识别角色卡只在用户点击按钮时调用副 API。
- 不引入新依赖；优先改核心路径，删除被替代的旧逻辑（如 `buildPresetDirectorAddon` 的追加段），不要叠兼容补丁。
- 不做 Git 提交/推送、不发布、不安装任何东西，除非用户另行授权。

## 分阶段实施（每阶段完成后跑测试、汇报，再进下一阶段）

**阶段 1 · 骨架与槽位（设计案 §3、§4）**
- 在 `workshop.js` 建 `PROMPT_SLOTS` 注册表（8 个：world_tone / daily_rhythm / event_intensity / event_flavor / psychology / intimacy / canon_guard / stage_landing），含 label、大白话 help、maxChars、default、targets。
- 默认文本从现有原文逐字切出；把三段核心提示词改成 `{{slot:id}}` 模板，实现 `renderPromptTemplate`；`getEffectiveSystemPrompt(settings, preset)` 与 `runBackstageArbiter` 都走模板；`stage_landing` 接入主对话注入，OOC 第 1 条升级为骨架。
- 预设 v3 结构、`normalizeWorkshopPreset` v3、v2→v3 迁移、`STNPCLIFE3:` 分享码（只带 name/base/knobs/slots/featureToggles/layers）。
- 本地检查器 `lintSlotText`（设计案 §7.4 六类检查）。
- 测试：默认逐字一致；改单槽位后原位替换且骨架不变；迁移；分享码往返；检查器各类命中。

**阶段 2 · 代码级兜底与统一托底（§3.4、§9）**
- `applyWorldEventUpdates`：`l3Cap=mild` 时 L3 降为 L2，命中暴力犯罪词表的事件丢弃并记诊断。`allowHighRiskNsfw` 闸门保持只由设置页控制。
- 原作角色名单 `canonNames`：新建档命中则拒绝；世界事件/传闻/幕后交集出现名单人物则整条丢弃；已在主对话正文登场者放行。
- 抽出 `callWithWorkshopGuard`，覆盖主推演、群像推演、欲念结算；按 §9.2 区分「预设导致」与「基础设施错误」（超时/401/429/余额/模型不存在不重跑）；每轮每类最多 1 次默认重跑，重跑本身 `noGuard`；连续 2 轮自动暂停；托底计入费用与诊断（`workshop-fallback`）。
- 切换到别的角色卡回到默认；按卡绑定默认不勾，自动套用时必须弹提示。
- 测试：三类失败的重跑行为、自动暂停、烈度硬闸、防串戏、切卡重置。

**阶段 3 · 融写与识别（§6 步骤 1/3、§10）**
- 识别卡面改为只产出事实档案（§10.2 提示词原样使用），结果按卡缓存（复用 `cardDrafts`）。
- AI 融写按 §10.1 提示词原样实现；只接收白名单槽位，未返回的槽位保持不变；后处理跑检查器、截断、写 `history`（最多 10 版）。
- `WORKSHOP_GUIDES` 静态指导语库：题材 9、烈度 3 档示例、事件口味 8、私密尺度 4，按 §10.1 规则撰写，防一刀切（按性格差异化、保留拒绝犹豫等反应、只对有铺垫角色）。
- 差异计算支持「对比上一版」与「对比出厂默认」两种。
- 测试：用假副 API 返回验证白名单过滤、非法字段丢弃、历史追加、失败时草稿不变。

**阶段 4 · 界面（§5、§6、§7、§11）**
- 布局：生效条 → 我的版本（含导入按钮、官方预设入口）→ 四步调教台 → 「我想要…」指南 → 底部常驻操作条。
- 四步：选底子（含识别按钮与卡面档案核对）→ 叠偏好（4 组胶囊 + 一句话 + 冲突提示 + 本次叠加汇总）→ AI 融写 → 检查（改动清单视图：保留/撤回这条/手改；完整提示词视图：骨架灰底锁定、槽位高亮可点）。
- 修订历史时间线、确定启用确认框与强反馈（§7.2）、顶部状态栏同步显示自定义名字和 ✕ 一键回默认（带撤销）、托底暂停状态。
- 指南卡「带我去」只跳转和预选，不启用。
- 窄屏可用，沿用现有 `nl4-` 样式前缀。

**阶段 5（可选，需用户确认后再做）**：联动卡 `workshop` 声明（basePreset / lockedSlots / featureToggles）与官方更新合并（§8）、试跑一轮预览。

## 每阶段汇报格式
1. 改了哪些文件、各改了什么（一句话一条）
2. 自动化测试结果（命令 + 通过/失败数）
3. 未测试的边界和需要在真实 SillyTavern 里验证的项
4. 遇到的与设计案不一致之处及你的处理（未经同意的偏离要明确标出）
5. 下一阶段计划

自动化通过不等于完成；真实 SillyTavern 验证和作者人工验收由用户另行确认。
