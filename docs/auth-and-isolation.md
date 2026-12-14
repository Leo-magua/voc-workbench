# VOC 账号登录（工号+口令）与问题定义隔离分发指南

本文档说明工作台新增的**工号 + 口令账号登录机制**、**角色权限控制（RBAC）**以及**「统一标准处理 + 按工号隔离分发」**的数据架构、SQLite 表结构、HTTP/CLI 接口和端侧对接规范。

---

## 1. 核心架构：统一处理，按人隔离分发

为解决「多业务方各自维护独立问题定义且互不共享，同时避免对同一份全量 VOC 重复调用大模型」的诉求，系统将**处理层**与**分发层**解耦：

1. **平台侧翻译入池（统一处理）**
   - 基础配置文件（`pc_voc/definitions.json` / `definitions_live.json`）与数据库 `workbench_definitions` 表中所有**启用中**的「平台通用定义（`scope='common'`）」和「个人专属定义（`scope='custom'`）」通过 `pc_voc.auth.load_effective_definitions(db)` 合并为一份统一标准定义池。
   - 采集与大模型处理链路（`advance_plans` → `plan_verification` / `plan_discovery` → `claim`）仅对每个 15 分钟窗口执行**一次统一分类**，同时产出通用标签与各业务方专属标签的识别结果。

2. **按登录工号严格隔离（结果分发）**
   - 每个登录用户通过 `HttpOnly` Cookie 会话标识身份，后端以 `workbench_users` 表的工号和角色为唯一权威来源，绝不信任前端传入的筛选参数。
   - **普通成员（`role='user'`）**：
     - 可查看原始 VOC 反馈与平台标签。
     - **问题定义页（`#definitions`）**：仅返回 `scope='common'` 及在 `workbench_definition_access` 中授权给该工号的 `scope='custom'` 规则。
     - **数据总览热力图 & VOC 明细（`#overview`）**：AI 识别结果、快捷标签列表、已识别统计数、状态筛选均动态过滤掉他人专属标签；即便直接传 `?tag=他人专属标签` 也无法探测到任何命中记录。
     - **推送记录（`#pushes`）**：仅展示未绑定接收人的全员通用推送，以及 `workbench_push_targets` 中包含本人 `employee_id` 的定向推送。
   - **平台管理员（`role='admin'`）**：
     - 拥有全量视图，并在工作台独享「账号与权限（`#users`）」「问题定义编辑与分配（`#definitions`）」「抓取日志（`#captures`）」「数据去噪（`#denoise`）」「系统设置（`#settings`）」及旧版处理台（`/legacy`）。

---

## 2. SQLite 表结构（自动迁移）

所有新表在 [`pc_voc/store.py`](../pc_voc/store.py) 中通过 `CREATE TABLE IF NOT EXISTS` 自动初始化，兼容已有旧库，不影响现有 `cases` 与 `workbench_push_log` 列结构：

- **`workbench_users`**：存储工号（`employee_id`）、姓名（`name`）、角色（`admin` / `user`）、PBKDF2-HMAC-SHA256 口令哈希与随机盐（`passcode_hash` / `passcode_salt`）、启停状态（`active`）及备注。
- **`workbench_sessions`**：存储会话 Token 的 SHA-256 哈希（`token_hash`）、关联 `employee_id` 与过期时间（默认 7 天）。重置口令或停用账号时自动删除该工号的所有活跃会话。
- **`workbench_definitions`**：存储平台录入或导入的标准化问题定义（`id`, `label`, `description`, `scope`, `owner`, `group_name`, `source_tags`, `clues`, `common_json`, `enabled`, `origin`）。
- **`workbench_definition_access`**：多对多映射 `(rule_id, employee_id)`，控制 `scope='custom'` 的问题定义对哪些工号可见（支持单人独享或指定多人小范围共享）。
- **`workbench_push_targets`**：多对多映射 `(push_id, employee_id)`。某条 `workbench_push_log` 记录若在此表无记录则视为「全员通用推送」；若有记录则仅对应工号和管理员可见。

---

## 3. 环境变量与默认账号

| 环境变量 | 说明 | 默认值 |
| --- | --- | --- |
| `PC_VOC_ADMIN_ID` | 首次初始化空库时创建的默认管理员工号 | `admin` |
| `PC_VOC_ADMIN_PASSCODE` | 首次初始化空库时创建的默认管理员口令 | `voc-admin-2026` |
| `PC_VOC_USERS_FILE` | 可选，启动初始化时自动批量导入的账号 JSON 文件路径 | 无 |

- **演示模式（`PC_VOC_MODE=demo`，默认）**：额外内置两名普通成员 `E1001`（张三，口令 `1001`，绑定专属规则 `custom_large_file`「大文件加载异常」）与 `E1002`（李四，口令 `1002`，绑定专属规则 `custom_attachment_crash`「附件打开异常」），登录页提供一键填入体验隔离效果。
- **生产模式（`PC_VOC_MODE=live`）**：仅初始化管理员账号（及 `PC_VOC_USERS_FILE` 指定账号），登录页不展示任何演示账号提示。

---

## 4. CLI 批量维护命令

除在工作台前端「账号与权限（`#users`）」和「问题定义（`#definitions`）」页面操作外，也支持通过 CLI 批量维护：

```bash
# 1. 查看已录入的所有账号
python3 -m pc_voc users list

# 2. 新增或更新单个工号与口令
python3 -m pc_voc users upsert --employee-id E1003 --name "王五" --passcode "my-secret-1003" --role user --note "会议专项"

# 3. 从 JSON 批量导入收集好的工号与口令
python3 -m pc_voc users import --input ./users.json

# 4. 批量导入标准化问题定义（含 scope 与 visibleTo）
python3 -m pc_voc definitions import --input ./custom_defs.json

# 5. 导出当前合并后的全量生效定义（供外部脚本或端侧处理器直接消费）
python3 -m pc_voc definitions export
```

`users.json` 示例：
```json
[
  {"employeeId": "E1003", "name": "王五", "passcode": "pass1003", "role": "user", "note": "会议音频专项"},
  {"employeeId": "E1004", "name": "赵六", "passcode": "pass1004", "role": "user", "note": "文档协作"}
]
```

`custom_defs.json` 示例：
```json
[
  {
    "id": "custom_whiteboard_lag",
    "label": "白板延迟",
    "scope": "custom",
    "visibleTo": ["E1003"],
    "owner": "王五",
    "group": "会议协作",
    "description": "多人白板书写或拖拽图元出现明显卡顿与延迟。",
    "source_tags": ["会议协作", "性能卡顿"],
    "clues": ["白板卡", "白板延迟", "画笔跟手慢"],
    "common": {
      "命中": "明确描述白板书写、缩放或同步延迟。",
      "排除": "仅咨询白板功能入口。"
    }
  }
]
```

---

## 5. 端侧推送与处理对接规范

1. **端侧统一处理**：如果外部处理脚本直接调用 `pc_voc` 处理进程（`python -m pc_voc process`），无需任何额外改造，`advance_plans()` 会自动加载合并后的通用 + 专属规则。若使用自研处理脚本，可直接运行 `python -m pc_voc definitions export` 获取最新全量规则快照。
2. **定向推送写库**：当执行端把某个专属问题定义的结果推送给特定业务方后，先按原格式写入 `workbench_push_log`，再向 `workbench_push_targets(push_id, employee_id)` 插入对应接收人的工号，工作台「推送记录」页面即可自动实现按人隔离展示。
