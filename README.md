# VOC 处理工作台

## 工作台

在本项目根目录运行 `npm start`，打开 <http://127.0.0.1:4173>。需要 Node.js 22+ 和 Python 3.9+。使用 `PC_VOC_DB` 指向已有的 PC VOC SQLite，使用 `PC_VOC_MODE=live` 启用实际采集和处理，或用 `PC_VOC_DEFINITIONS` 指定定义文件。

[轻量工作台](http://127.0.0.1:4173/lite) 提供热力图、时段明细和补拉入口。

- **账号登录与权限隔离**：进入工作台（`/`、`/lite`）需使用平台管理员录入的**工号 + 访问口令**登录（PBKDF2 加盐哈希 + HttpOnly Cookie 会话）。支持**平台管理员（`admin`）**与**普通成员（`user`）**两种角色：普通成员仅可访问数据总览、推送记录及自己可见的问题定义，管理员独享账号管理、问题定义分配、抓取补拉、全局去噪与系统设置。
- **首页（`#overview`）**：上方展示多日 × 时段（15 分钟窗口 / 整点聚合）VOC 分布热力图，点击任意热力图时段块可在正下方联动查看该时段的 VOC 数据明细、平台标签、模型识别结果与双引擎处理状态。普通成员可查看原始 VOC，但 AI 识别结果与统计严格按人隔离（仅展示通用标签与分配给本人的专属标签）。
- **抓取日志（`#captures`，管理员）**：按日期展示一天 96 个 15 分钟窗口读取 `windows` 和 `cases` 的抓取覆盖状态（按 UTC+8 切换日期，`windows.start` 为窗口起点，`coverage='covered'` 表示已抓完，新增条数为 `pulled - duplicates`），支持一键提交缺口补拉任务。
- **数据去噪（`#denoise`，管理员）**：管理去噪关键词或组合 Query 标准（写入 `workbench_denoise_rules`），对命中样本在数据库层标记 `cases.noise = 1` 并记录去噪操作时间（`workbench_denoise_runs`、`workbench_noise_marks`）。支持点击关键词展开历次去噪记录、点击记录分页（自定义每页 10/20/50/100 条）查看对应 VOC 原文验证，以及删除去噪关键词时自动级联恢复原数据库中的噪声标记。
- **推送记录（`#pushes`）**：读取 `workbench_push_log(id, kind, period_start, period_end, written_at, status)` 与定向接收映射表 `workbench_push_targets`。普通成员仅可见全员通用推送与发给本人的定向推送。
- **问题定义（`#definitions`）**：统一维护平台通用问题定义与个人专属问题定义。管理员可将个人诉求翻译为统一标准规则纳入处理池并勾选分配可见工号，支持 JSON 批量导入；普通成员仅可见通用定义与分配给自己的专属定义。
- **账号与权限（`#users`，管理员）**：维护收集好的工号、姓名、口令与角色，支持单个录入/编辑/改口令/启停以及 CSV/JSON 批量导入。
- **系统设置（`#settings`，管理员）**：切换主页内容的「去噪后显示（`denoised`）」与「原始内容显示（`raw`）」，持久化于 `meta(key='home_denoise_mode')`，对首页热力图计数与下方联动 VOC 列表实时生效。

> **端侧对接与架构文档索引**：
> - [VOC 账号登录（工号+口令）与问题定义隔离分发指南](docs/auth-and-isolation.md)：包含账号会话表结构、统一处理 + 按人隔离分发机制、环境变量、CLI 批量导入及定向推送对接规范。
> - [VOC 数据去噪与主页显示模式改造说明（端侧对接指南）](docs/denoise-architecture.md)：包含去噪表结构（`cases.noise`、`workbench_denoise_rules`、`workbench_denoise_runs`、`workbench_noise_marks`）、级联清除与状态同步机制、HTTP/CLI 接口契约及端侧 Agent 改造规范。

补拉与重新处理的按钮把任务写到 `workbench_requests`。执行端读取 `status='queued'` 的行并认领，按 `kind` 处理。`backfill` 的范围是 `[start, start + 900)`，`reprocess` 的记录 ID 是 `case_ids` 中的 JSON 数组。执行端写回 `windows`、`cases` 或 `workbench_processing` 后，将任务标记为 `done` 或 `failed`。任务与回执中的时间均使用 Unix 秒。页面读库和提交任务，实际抓取、分类及发送由执行端接入。

## 原版 PC 数据处理台

在 <http://127.0.0.1:4173/legacy> 可以打开原版 PC 数据处理台。该页面首次打开会创建演示数据库，并填入每窗约三千条的模拟数据。浏览器里的「Python API」和「Hermes 非交互」在 demo 模式下都使用模拟模型回执。

- **查来源与输入输出。** 首窗打开「会议发言有明显回声」，右侧可切换到「原始数据」「模型输入」「模型输出」。可以查看完整来源页、实际的小批请求、完整提示词和模型原始回执。打开「跨设备打开仍是旧标题」可查看第二层补出的同步标签。
- **续跑。** 选中第二个窗口，它预留了一个中断的小批。切换「Hermes 非交互」，点「仅处理此窗」。已完成的 Python API 调用和结果保留，待续的小批会增加新的 Hermes 尝试。
- **补拉。** 点击「扫描并补拉」，可补齐缺口，并从此前已保存的分页游标补完部分窗口。补拉独立于处理，窗口可以先落盘再进入处理队列。来源明确返回零条的窗口会显示为已覆盖。

第一层通过来源标签匹配当前问题定义，只复核候选标签。确认至少一个问题的记录结束处理。第二层从无候选或复核未确认的记录中，用定义里的文本线索筛选，再交给模型补提。界面的「无线索 · 未送模型」是筛选状态，这些样本也可以查看原文。可以调整 `PC_VOC_DEFINITIONS` 指向的 JSON 来改来源标签、定义与筛选线索。新进入队列的窗口读取该文件，已入队窗口持有原定义快照。

### 接到 PC 上运行

使用独立的采集进程和一个处理进程，均指向同一份 SQLite 文件。可以让 PC 的任务调度器在开机时分别启动这两条命令。以下是 PowerShell 示例，在每个需要读取数据库的终端或任务中设置相同的 `PC_VOC_MODE` 和 `PC_VOC_DB`，从项目根目录运行。

```powershell
$env:PC_VOC_MODE = "live"
$env:PC_VOC_DB = "C:\VOC\data\pc-voc.sqlite3"
# 仅在新库初始化时读取，默认从最近一个已经结束的窗口开始
$env:PC_VOC_START_AT = "2026-11-02T09:00:00+08:00"
```

**采集进程。** 设置 `PC_VOC_SOURCE_URL`，如有需要同时设置 `PC_VOC_SOURCE_TOKEN`，运行 `python -m pc_voc collect --loop`。采集适配器按 `GET ?start=<UTC ISO>&end=<UTC ISO>&cursor=<下一页游标>` 拉取已结束的窗口，时间范围左闭右开。来源需支持按时间补拉。若关机期间的历史数据源已过期，页面会保留相应缺口或报错。来源返回契约如下。

```json
{
  "items": [
    {
      "id": "VOC-123",
      "created_at": "2026-11-02T01:01:00Z",
      "channel": "客服工单",
      "title": "通话有回声",
      "body": "会议里听见回声",
      "tags": [{"name": "会议音频"}],
      "metadata": {"platform": "桌面端"}
    }
  ],
  "next_cursor": null,
  "total": 1
}
```

`next_cursor: null` 表示已到该窗口的最后一页。实际 VOC 字段如果不同，可在 [source.py](pc_voc/source.py) 调整来源适配，或保留原采集脚本，将每个完整或分页的窗口按上述结构通过 UTF-8 stdin 写入。

```powershell
python -m pc_voc ingest --window "2026-11-02T09:00:00+08:00" --input .\window.json
```

省略 `--input` 会从 UTF-8 stdin 读取。对后续页增加 `--cursor <上页返回的 next_cursor>`。来源记录全局按稳定 ID 去重，重复导入已提交页不会再次入队。适配前的额外字段可以随每条记录一并传入，原始数据页会保留这些字段。

**处理进程。** 每次选择一种处理器，待办与断点保持共用，可在下次运行切换。

- **Python API。** 设置 `PC_VOC_API_URL` 为完整的 OpenAI Chat Completions 兼容地址，设置 `PC_VOC_API_MODEL` 和需要的 `PC_VOC_API_KEY`。运行 `python -m pc_voc process --loop --engine api`。
- **Hermes。** 运行 `python -m pc_voc process --loop --engine hermes`。默认执行 PATH 下的 `hermes chat --query-file - --quiet`，通过 stdin 发送任务。可通过 `PC_VOC_HERMES_BIN` 指定可执行文件，或通过 `PC_VOC_HERMES_MODEL`、`PC_VOC_HERMES_PROVIDER`、`PC_VOC_HERMES_REASONING` 指定模型、提供方和推理档位。`PC_VOC_HERMES_PROMPT_FILE` 可添加自定义判定口径。命令参考见 [Hermes 官方文档](https://hermes-agent.nousresearch.com/docs/reference/cli-commands)。
- 每个小批默认 20 条，由 `PC_VOC_JOB_SIZE` 配置为 1–40 条。模型请求保存标题前 300 字符与正文前 1,400 字符，完整来源记录另存。调用失败保存错误和已有响应，并按退避重试。正常中断可直接重领；突然关机则在任务租约过期后重领。只有已成功校验并落盘的小批计为完成。

**查看页面。** 在带同样环境变量的终端运行 `npm start`。也能由页面手动启动一次「扫描并补拉」或「处理待办」。页面只监听本机。在 Windows 上用 `PC_VOC_PYTHON` 可以指定要使用的 Python 路径。

### 接本地 VOC 全量湖（PC_VOC_SOURCE=db）

采集可改为直接读本地按月分库 SQLite（`raw_YYYYMM.db`，由独立采集进程 `collect.py` 唯一写入），不重复打 VOC 接口。一个 15 分钟窗口整窗作为一页来源，来源标签取自 `view` 四级观点分类 + `scenarioTags`。

```powershell
$env:PC_VOC_MODE = "live"
$env:PC_VOC_DB = "C:\VOC\data\pc-voc.sqlite3"
$env:PC_VOC_SOURCE = "db"
$env:PC_VOC_LAKE_DIR = "C:\VOC\lake"
# 可选：只初始化时读取，默认从最近一个已结束窗口开始
$env:PC_VOC_START_AT = "2026-11-16T02:30:00Z"
```

- 仓库内置四个演示分类。可用 `PC_VOC_DEFINITIONS` 指向自己的 JSON。live 模式也会自动读取本地生成的 `pc_voc/definitions_live.json`。
- 如需从 elink 同步，先登录本机的 `elink-cli`。在 `pc_voc/definition_docs.json` 中填写文档列表，例如 `[{"group":"会议体验","slug":"meeting","doc":"你的文档标识"}]`。在 `pc_voc/def_clues.json` 中填写各组的预筛线索，例如 `{"会议体验":{"source_tags":["会议"],"clues_common":["通话"],"scenes":{"回声":["回声"]}}}`。运行 `python sync_defs.py` 生成本地规则快照。可用 `ELINK_CLI` 指定可执行文件。
- 判定口径（命中/排除/硬证据）随每条定义以 `common` 字段送进模型，模型严格按口径判定。

[采集适配](pc_voc/source.py) · [两种处理器](pc_voc/engines.py) · [SQLite 队列与断点](pc_voc/store.py) · [CLI](pc_voc/__main__.py) · [定义同步](sync_defs.py)

运行 PC 处理测试 `python -m unittest discover -s test -p "test_pc*.py"`。

## 先前的关键词规则演示

进入 [链路总览](http://127.0.0.1:4173/legacy#overview) 查看先前的本地规则、个人映射、周报和反馈回放。

旧版演示使用 Node.js 22 或更新版本，无需安装 npm 依赖。

```sh
npm start
```

打开 <http://127.0.0.1:4173/legacy#overview>。首次打开会自动处理第一批 mock 数据。点击「运行下一批」将模拟时钟推进 15 分钟，依次完成拉取、缓存去重、统一提炼、个人映射和模拟推送。周报按 UTC+8 的自然周汇总模拟推送。

## 跑一遍反馈闭环

1. 在第一批打开「会议发言有明显回声」。v1 未提炼该条数据，右侧能看到原文和每条定义的判定。点「反馈这条结果」，提交表单中的示例漏提反馈。草稿的「音频异常」会补入包含词「回声」。
2. 回到「数据处理」，打开「升级后已恢复正常」。v1 命中「闪退」，并给桌面端质量使用方生成了模拟推送。提交示例误提反馈，草稿将补入两个排除词「没有再闪退」和「没再闪退」。
3. 点「用缓存样本回放」。在首批 8 条样本上，两个改动合计让正确提取从 6 变为 7，误提和漏提各从 1 变为 0。回放逐条列出旧版和草稿的分类与个人映射。
4. 点「发布新版本」，再运行下一批。第二批的回声样本会被推给会议体验使用方，确认已修复的样本会被排除。到「推送与周报」检查新记录，或回到批次 01 查看当时的 v1 判定。
5. 可在「版本历史」打开发布时的回放，或把任一旧版载入草稿，用当前生效版重新比较。回放只是预览，不修改缓存或推送记录。

## 源码入口

- [src/pipeline.mjs](src/pipeline.mjs) 包含逐条判定、个人映射、对照回放和周报汇总。
- [src/mock.mjs](src/mock.mjs) 包含原始样本、独立的 Mock 标注、初始定义及订阅场景。
- [src/workspace.mjs](src/workspace.mjs) 管理批次、去重、版本快照、关联反馈及发布。
- [server.mjs](server.mjs) 提供本地 HTTP 接口和 JSON 持久化。

提炼使用可编辑的包含词和排除词，所有使用方共享一次提炼结果。Mock 标注只用于回放对照。数据、推送和周报都在本地生成，模拟时钟由按钮推进。服务默认只监听本机，状态保存在 `.demo/state.json`。

通过独立状态文件可开一份全新的演示，例如 `PORT=4174 VOC_DATA_FILE=.demo/second-run.json npm start`。

运行测试 `npm test`。
