# VOC 数据去噪与主页显示模式改造说明（端侧对接指南）

本文档说明工作台新增的**数据去噪（`#denoise`）**与**系统设置（`#settings`）**功能的完整前因后果、SQLite 表结构变更、级联清除逻辑、API 契约以及端侧 Agent（采集端 / 处理端）在对接时的改造规范。

---

## 1. 背景与设计目标

在 VOC 采集与分类过程中，原始数据流里常混入大量非目标噪声（如常规「账号咨询」、通用「帮助文档」自动回复、营销活动打卡或固定排除词样本）。如果直接进入热力图统计或下游提炼，会导致：

1. **首页热力图失真**：某时段因批量客服回复或常规咨询出现虚假高峰，掩盖真实的产品异常波动。
2. **人工复核成本高**：在查看具体时段的 VOC 明细时，高频噪声占据大量篇幅。
3. **误删不可逆风险**：若直接物理删除 `cases` 表记录，一旦去噪关键词配置过宽（误伤真实问题），原数据将无法恢复，且下次拉取还可能因去重记录缺失而重复入库。

因此，本方案采用**「非破坏性标记 + 规则与执行记录可追溯 + 级联同步恢复 + 主页显示模式可切换」**的设计：

- **去噪即标记**：按关键词或组合 Query 批量匹配 `cases` 表，写入去噪执行批次与标记关联表，并将命中记录的 `cases.noise` 置为 `1`，**绝不物理删除原记录**。
- **操作时间与样本可验证**：每次执行去噪均生成一条带时间戳（`executed_at`）的去噪记录；在前端点击关键词可展开历次去噪记录，点击某条去噪记录可分页（支持自定义每页 `10 / 20 / 50 / 100` 条）查看命中的 VOC 原文，并支持单条移除误标。
- **删除规则自动恢复原库标记**：当删除某个去噪关键词/Query 规则时，通过 SQLite 外键级联删除该规则下的执行记录与标记明细，并立即重算同步 `cases.noise` 字段——若某条 VOC 不再被任何其他生效去噪规则命中，其 `cases.noise` 自动恢复为 `0`。
- **主页去噪/原始模式切换**：在系统设置页提供 `home_denoise_mode`（`denoised` 去噪后显示 / `raw` 原始内容显示）切换开关，对首页热力图计数、汇总指标卡片及下方联动 VOC 列表实时生效。

---

## 2. SQLite 数据库表结构与迁移

所有表结构定义与自动迁移位于 [`pc_voc/store.py`](../pc_voc/store.py)。连接已有旧库时，`connect()` 会自动检测并补齐 `cases.noise` 列与新增表，无需手动重建数据库。

### 2.1 `cases` 表新增字段

```sql
ALTER TABLE cases ADD COLUMN noise INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS cases_noise ON cases(noise);
```

- `noise = 0`：正常 VOC 数据（默认）。
- `noise = 1`：已被至少一条去噪规则标记为噪声。

### 2.2 `workbench_denoise_rules`（去噪关键词/Query 标准表）

存储每一条去噪规则标准：

```sql
CREATE TABLE IF NOT EXISTS workbench_denoise_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query TEXT NOT NULL UNIQUE,           -- 去噪关键词或组合 Query（支持空格/AND 组合词、OR/| 多词）
  match_field TEXT NOT NULL DEFAULT 'all', -- 匹配范围：'all' | 'title_body' | 'tags' | 'channel'
  note TEXT NOT NULL DEFAULT '',        -- 规则备注说明（如排除原因）
  created_at INTEGER NOT NULL           -- 规则创建时间（Unix 秒）
);
```

**Query 语法约定（[`pc_voc/workbench.py`](../pc_voc/workbench.py) `case_matches_rule`）**：
- 使用 `|` 或 ` OR ` 分隔多个或条件分支（任一分支命中即视为匹配）。
- 单个分支内部使用空格、`,`、`+` 或 ` AND ` 分隔多个必须同时包含的子词（大小写不敏感）。
- 示例：
  - `账号咨询`：标题/正文/标签/渠道中包含「账号咨询」。
  - `发票 报销`：同时包含「发票」和「报销」。
  - `测试单|演练数据`：包含「测试单」或「演练数据」。

### 2.3 `workbench_denoise_runs`（去噪执行记录表）

每次新增去噪规则或点击「重新扫描」时写入一行，记录去噪操作发生的时间：

```sql
CREATE TABLE IF NOT EXISTS workbench_denoise_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL REFERENCES workbench_denoise_rules(id) ON DELETE CASCADE,
  executed_at INTEGER NOT NULL,         -- 去噪操作执行时间（Unix 秒）
  matched_count INTEGER NOT NULL DEFAULT 0 -- 本次执行命中的 VOC 条数
);
CREATE INDEX IF NOT EXISTS workbench_denoise_runs_rule ON workbench_denoise_runs(rule_id, executed_at DESC);
```

### 2.4 `workbench_noise_marks`（VOC 噪声标记明细表）

记录每次去噪执行具体命中了哪些 `case_id`：

```sql
CREATE TABLE IF NOT EXISTS workbench_noise_marks (
  run_id INTEGER NOT NULL REFERENCES workbench_denoise_runs(id) ON DELETE CASCADE,
  rule_id INTEGER NOT NULL REFERENCES workbench_denoise_rules(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  marked_at INTEGER NOT NULL,           -- 标记时间（Unix 秒）
  PRIMARY KEY (run_id, case_id)
);
CREATE INDEX IF NOT EXISTS workbench_noise_marks_case ON workbench_noise_marks(case_id);
CREATE INDEX IF NOT EXISTS workbench_noise_marks_rule ON workbench_noise_marks(rule_id);
```

### 2.5 `meta` 表设置项

- Key: `home_denoise_mode`
- Value:
  - `'denoised'`（默认）：主页热力图、时段汇总指标、下方联动 VOC 数据列表均过滤掉 `cases.noise = 1` 的记录。
  - `'raw'`：主页展示全部原始 VOC 数据（包含 `noise = 1` 的记录，并在列表中以「已标噪声」徽标高亮提示）。

---

## 3. 核心数据流与级联同步机制

相关实现在 [`pc_voc/workbench.py`](../pc_voc/workbench.py) 中：

1. **执行去噪（`execute_denoise_rule(db, rule_id)`）**：
   - 读取 `workbench_denoise_rules` 中的 `query` 与 `match_field`。
   - 扫描 `cases` 表，筛选出匹配的 `case_id` 列表。
   - 在 `workbench_denoise_runs` 插入一条执行记录（记录当前 `executed_at` 和 `matched_count`）。
   - 批量写入 `workbench_noise_marks(run_id, rule_id, case_id, marked_at)`。
   - 调用 `sync_noise_flags(db)` 将被标记的 `cases.noise` 同步为 `1`。

2. **删除规则并同步恢复原库标记（`mutate_denoise` -> `action="delete"`）**：
   - 执行 `DELETE FROM workbench_denoise_rules WHERE id = ?`。
   - 由于 `PRAGMA foreign_keys = ON`，SQLite 自动级联删除该规则关联的 `workbench_denoise_runs` 与 `workbench_noise_marks` 记录。
   - 随后立即执行 `sync_noise_flags(db)`：
     ```sql
     UPDATE cases SET noise = CASE
       WHEN id IN (SELECT DISTINCT case_id FROM workbench_noise_marks) THEN 1
       ELSE 0
     END
     WHERE noise != CASE
       WHEN id IN (SELECT DISTINCT case_id FROM workbench_noise_marks) THEN 1
       ELSE 0
     END;
     ```
   - 这样，仅被该已删除规则命中的 VOC 数据会立即恢复 `cases.noise = 0`；若某条 VOC 同时还被其他未删除规则命中，则仍保留 `noise = 1`。

3. **单条移除误标（`mutate_denoise` -> `action="unmark_case"`）**：
   - 在验证去噪记录关联的 VOC 列表时，若发现某条 VOC 属于误标，点击「移除噪声标记」会删除该 `case_id` 在对应规则下的 `workbench_noise_marks` 记录，更新 `matched_count`，并调用 `sync_noise_flags(db)` 恢复 `cases.noise`。

---

## 4. HTTP 与 CLI 接口契约

Node 服务（[`src/pc-bridge.mjs`](../src/pc-bridge.mjs)）与 Python CLI（[`pc_voc/__main__.py`](../pc_voc/__main__.py)）新增了以下接口：

### 4.1 去噪规则与记录查询
- **HTTP**: `GET /api/workbench/denoise`
- **CLI**: `python -m pc_voc workbench-denoise`
- **返回结构**:
  ```json
  {
    "homeDenoiseMode": "denoised",
    "stats": {
      "totalRules": 2,
      "totalRuns": 2,
      "totalCases": 26,
      "noiseCases": 2,
      "cleanCases": 24
    },
    "rules": [
      {
        "id": 1,
        "query": "账号咨询",
        "matchField": "all",
        "note": "常规账号与密码类非故障咨询",
        "createdAt": 1762048800,
        "activeNoiseCount": 1,
        "runsCount": 1,
        "latestExecutedAt": 1762048800,
        "runs": [
          {
            "id": 1,
            "ruleId": 1,
            "executedAt": 1762048800,
            "matchedCount": 1,
            "currentCount": 1
          }
        ]
      }
    ]
  }
  ```

### 4.2 分页查看某次去噪记录对应的 VOC 数据（用于验证）
- **HTTP**: `GET /api/workbench/denoise/cases?runId=<id>&page=<0..N-1>&pageSize=<10|20|50|100>&query=<筛选词>`
- **CLI**: `python -m pc_voc workbench-denoise-cases --run-id <id> --page 0 --page-size 20 --query ""`
- **返回结构**:
  ```json
  {
    "run": {
      "id": 1,
      "ruleId": 1,
      "ruleQuery": "账号咨询",
      "matchField": "all",
      "note": "常规账号与密码类非故障咨询",
      "executedAt": 1762048800,
      "matchedCount": 1
    },
    "query": "",
    "total": 1,
    "page": 0,
    "pageSize": 20,
    "rows": [
      {
        "id": "VOC-xxx",
        "start": 1762045200,
        "end": 1762046100,
        "title": "...",
        "text": "...",
        "channel": "桌面悬浮窗",
        "tags": ["账号咨询"],
        "labels": [],
        "noise": true,
        "markedAt": 1762048800
      }
    ]
  }
  ```

### 4.3 新增 / 重跑 / 删除去噪规则与移除单条标记
- **HTTP**: `POST /api/workbench/denoise`
- **请求体示例**:
  - 新增并立即执行去噪：`{ "action": "create", "query": "账号咨询", "matchField": "all", "note": "常规咨询" }`
  - 重新扫描某条规则：`{ "action": "rerun", "ruleId": 1 }`
  - 删除规则并恢复原库噪声标记：`{ "action": "delete", "ruleId": 1 }`
  - 单条移除噪声标记：`{ "action": "unmark_case", "caseId": "VOC-xxx", "ruleId": 1, "runId": 1 }`

### 4.4 系统设置读取与切换
- **HTTP**: `GET /api/workbench/settings` / `POST /api/workbench/settings`
- **POST 请求体**: `{ "homeDenoiseMode": "denoised" }` 或 `{ "homeDenoiseMode": "raw" }`

---

## 5. 端侧 Agent（PC 采集端与处理端）对接建议

如果端侧 Agent 需要对接或扩展去噪能力，请遵循以下约定：

1. **增量采集后自动执行去噪规则（推荐）**：
   - 当采集端通过 `pc_voc.service.ingest_window()` 或 `collect_once()` 导入新一批 `cases` 后，可调用 `pc_voc.workbench.execute_denoise_rule(db, rule_id)` 遍历当前 `workbench_denoise_rules` 表中的规则，自动对新入库数据打上噪声标记。
2. **模型处理端跳过已标噪声样本（按需启用）**：
   - 在 `pc_voc/service.py` 或端侧自定义处理脚本拉取待处理 `cases` 时，可通过 `WHERE c.noise = 0` 跳过已被标记为噪声的 VOC，避免向大模型发送无效请求、节省 Token 与推理耗时。
3. **外部脚本直接写库规范**：
   - 若端侧使用独立脚本执行去噪，**请勿直接只改 `cases.noise = 1`**，而应当写入 `workbench_denoise_rules`、`workbench_denoise_runs` 和 `workbench_noise_marks` 后调用 `sync_noise_flags(db)`，从而保证工作台前端能够展示去噪关键词、记录每次去噪时间、支持分页抽检验证以及在删除规则时准确回滚标记。
