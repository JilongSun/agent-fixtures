# Worker 控制台

[English](./worker-console.md) | 简体中文

Agent Fixtures 控制台（`@mock-mcp/console`）统一管理 MCP 和 Deep Agents 实例：
启动、停止、重启、移除、查看状态和日志。

```bash
pnpm console         # 必要时先构建 UI，然后**后台**运行在 :8790
pnpm console:status  # 是否还在运行 / 是否还在服务
pnpm console:stop    # 停止控制台 —— worker 继续运行
pnpm console:run     # 改为前台运行（Ctrl+C 停止控制台）
pnpm console:dev     # Vite 开发模式（热更新），UI 在 :5173，API 代理到 :8790
pnpm build:console   # 仅构建 UI
```

## MCP v2 场景

运行 `pnpm build:v2`（需要内置调试台时用 `pnpm build:v2:inspector`），在控制台选择「新增 worker → v2 → 场景」。
默认是**电商**，与旧记录的行为一致。选择**图书馆**可启动独立的 Riverside Public Library 夹具，
提供 20 个工具、3 个提示词及 4 个标准资源。控制台列表和详情显示场景；停止后再启动或重启时仍使用该场景，
但借阅、盘点和报告数据会重置。v1 仍运行原有电商夹具。

两个 v2 场景的工作流源文件统一放在 [skills/](../packages/v2/skills/) 下，按场景分目录。

| 工作流 | 可以这样试 |
|---|---|
| [借阅流通](../packages/v2/skills/library/library-circulation/SKILL.md) | 查看《The Quiet Atlas》在 Central Library 的可借状态；明确要求后为 `member-103` 办理借阅。 |
| [馆藏盘点](../packages/v2/skills/library/shelf-reconciliation/SKILL.md) | Central Library 的 `A1` 书架扫描到 `copy-101`、`copy-103`，先核对差异，不要保存。 |
| [运营周报](../packages/v2/skills/library/library-operations-reporting/SKILL.md) | 生成最近七天的分馆运营报告，将当期流通与当前积压分开。 |

支持 `io.modelcontextprotocol/skills` 的客户端可通过 `skills/list` 发现这三套工作流，再用 `skills/get` 获取文件清单。
不支持扩展的客户端仍可使用对应的标准 Prompt，或通过普通 Resource 读取 `SKILL.md`。
图书馆不提供 MCP Apps 或依赖客户端交互的工具。
调用控制台 API 创建图书馆 worker 时传 `{"runtime":"v2","scene":"library"}`，省略 `scene` 则使用运行时默认值。

## Deep Agents 实例

在仓库根目录运行 `make build`（或进入 [`packages/deepagents`](../packages/deepagents/) 运行
`uv sync --managed-python --locked`），然后在控制台新增 worker 时选择 **Deep Agents**。
创建时勾选「暴露 A2A」，才会开放原生的
Agent Card 和 JSON-RPC 端点。在详情中可复制 LangGraph API 地址，以及启用后的两个 A2A 地址。
它不会启动或依赖 MCP worker。参见 [夹具使用说明](../packages/deepagents/README.md)。

创建表单还提供可选的「真实模型（OpenAI 兼容）」：启用后填写 Base URL、Model 和 API Key，
即可调用任意 OpenAI 兼容端点（例如 DeepSeek、通义千问或本地网关）；不启用时使用固定回声模型。
模型配置会保存在 worker 记录中并在重启后复用；API Key 只写入本地 `.run/workers.json`
（权限 `0600`），API 不会回传。

## 后台运行

`pnpm console` 与 worker 的 `pnpm start:v1` 一样是 detached 的：关闭终端不会停止它。它把
PID/端口记录在 `.run/console.json`，日志写入 `.run/logs/console-<port>.log`，因此
`console:status` / `console:stop` 无需记住任何东西。

```bash
pnpm console -- --port 8791        # 在另一个端口再起一个控制台
pnpm console -- --host 0.0.0.0     # 局域网内可访问
pnpm console:stop -- --port 8791   # 只停那一个
```

`--host` 可选 `127.0.0.1`（默认）或 `0.0.0.0`；后者让控制台可从局域网访问，这正是该选项的用途。

如果该端口上已记录且仍存活的控制台，`start` 会直接报
`the console is already running on ... (PID n)`，而不会重复拉起。

## 生命周期：控制面，不是父进程

```
console (detached) ──spawn──▶ worker A (detached，控制台退出后继续运行)
                   ──spawn──▶ worker B (detached，控制台退出后继续运行)
```

- worker 以 `detached: true` + `unref()` 启动，控制台不保留任何 `ChildProcess` 句柄，注册表里
  只有数字 PID。
- 因此**停止控制台绝不会停止 worker**：`pnpm console:stop`、前台控制台按 `Ctrl+C`、甚至直接
  kill 掉控制台，worker 都会继续运行并监听端口。
- 停止 worker 请按运行时使用 `pnpm stop:v1`、`pnpm stop:v2` 或界面上的停止/移除按钮。
- 反过来同样成立：`pnpm start:v1` 启动的 worker，控制台一启动就能管理，因为二者读的是同一份
  `.run/workers.json`。

控制台退出时只会关闭自己的 HTTP 服务（以及 `--dev` 模式下的 Vite 子进程）。

---

## 它是管理者，不是 worker

控制台自身不运行夹具服务，它只负责拉起和通知**其他**进程，因此：

- 一个控制台可以管理任意数量的 worker，包括不同运行时的 worker；
- worker 以 detached 方式运行，控制台退出不会影响它们；
- 控制台与 CLI 共用同一份注册表，终端启动的 worker 会出现在 UI 中并可从 UI 停止（反之亦然）。

```
┌────────────┐   spawn/SIGTERM    ┌──────────────┐
│  控制台     │ ─────────────────▶ │ worker :8760 │  (mcp-use, detached)
│  :8790     │                    └──────────────┘
│            │   读写              ┌──────────────┐
│  HTTP API  │ ◀────────────────▶ │ .run/        │ ◀── pnpm start:v1 /
└────────────┘   注册表+日志        │ workers.json │     stop:v1 / status:v1 也用它
                                  └──────────────┘
```

端口：控制台默认 **8790**，刻意选在 worker 端口区间**之上**。因为 worker 从基础端口**向下**
递减（8760、8759、8758……），否则会与控制台端口冲突。

---

## 注册表

所有管理者状态都在仓库根目录的 `.run/`（已在 `.gitignore` 中）：

| 路径 | 用途 |
|------|------|
| `.run/workers.json` | worker 注册表 |
| `.run/console.json` | 后台控制台实例（PID/端口/日志） |
| `.run/logs/<worker-id>.log` | 每个 worker 一个日志文件 |
| `.run/logs/console-<port>.log` | 每个后台控制台一个日志文件 |
| `.run/deepagents/<端口>-<创建时间毫秒>/` | 每个 Deep Agents 实例的本地状态，重启保留 |

- 文件以原子方式写入（临时文件 + `rename`），读取方不会读到半截文件。
- 注册表可能包含凭据（MCP bearer token 与模型 API Key），因此文件权限固定为 `0600`。
- worker id 由端口派生（`w-8760`），因此重启会复用同一条记录与同一个日志文件。
- 一起启动的 worker 共享 `groupId`（`single-8760`、`multi-8760x3`），CLI 的输出即按它分组。
- 旧版 CLI 写下的 job 结构状态文件（`packages/v1/.run/processes.json`）会在首次读取时自动
  迁移，之后原文件不再改动。
- 设置 `MOCK_MCP_RUN_DIR` 可以把这些内容放到别处（测试用它，也方便做隔离运行）。

---

## 状态模型

状态由记录的 PID **以及**端口归属共同决定，绝不只看 PID —— 崩溃后端口被别的进程接管的 worker
不能被误判为健康。

| 状态 | 含义 |
|------|------|
| `running` | 端口由该 worker 持有；Deep Agents 还需通过原生 `/ok` 检查 |
| `starting` | 进程存活但尚未就绪，距最近一次启动不足 60 秒 |
| `unresponsive` | 进程存活，超过宽限期仍未就绪 |
| `stopping` | 已请求停止，进程尚未退出 |
| `stopped` | 主动停止；记录保留，便于再次启动 |
| `exited` | 未经停止请求而进程消失（崩溃） |

响应中同时给出 `listening` 与 `portTakenByOther`，UI 据此提示“端口被其他进程占用”。UI 每 2 秒
轮询一次 API（间隔由 `GET /api/meta` 的 `pollIntervalMs` 给出）。

### 轮询开销

状态轮询的开销几乎全部来自端口归属校验：`lsof` 要扫描机器上所有进程，而它原本是每个 worker、
每一轮都要付一次。两点让这个成本降下来，同时不削弱结论：

- 归属结论缓存 `OWNERSHIP_TTL_MS`（20 秒），并在每次 start/stop/restart/remove 时立即失效。
- “端口上有没有东西”始终用一次本地 TCP 连接**实时**探测，且缓存结论只有在与该实时信号一致时
  才会被复用。因此停止监听的 worker 会**立刻**被发现 —— 缓存绝不会把安静下来的端口说成占用，
  它只是省去重新推导“**是谁**在占用”。残留窗口仅限于“端口一直忙但中途换了持有者”，此时最多在
  TTL 内被报成我们的 worker。

有 N 个存活 worker 时，未命中缓存的路径每轮要付 N 次 `lsof`；命中缓存后，每个 TTL 窗口大约只需
N 次。已停止与已退出的 worker 零成本（先探活再查归属）。安全路径 —— 停止/重启时收回端口 ——
始终实时测量归属，绝不读缓存。

没有页面打开时完全不轮询：控制台服务端自身没有任何定时器，轮询只存在于浏览器，且标签隐藏时
会跳过请求。

---

## HTTP API

全部为 JSON，仅监听回环地址。错误格式为 `{ "error": { "code": "...", "message": "..." } }`。

| 方法 | 路径 | 说明 |
|--------|------|-------------|
| `GET` | `/api/meta` | 控制台版本、host/port、注册表路径、轮询间隔、注册表健康状况 |
| `GET` | `/api/runtimes` | 可启动的运行时、默认端口和支持的能力 |
| `GET` | `/api/workers` | 全部 worker 及实时状态，附汇总（数量、占用端口） |
| `POST` | `/api/workers` | 创建并启动 worker：`{ runtime, host?, port?, count?, name?, capabilities?, model? }` |
| `GET` | `/api/workers/:id` | 单个 worker |
| `POST` | `/api/workers/:id/start` | 启动处于 stopped/exited 的记录 |
| `POST` | `/api/workers/:id/stop` | 停止（SIGTERM → SIGKILL，随后释放端口） |
| `POST` | `/api/workers/:id/restart` | 按记录的配置停止并重新拉起 |
| `DELETE` | `/api/workers/:id` | 必要时先停止，然后删除记录 |
| `GET` | `/api/workers/:id/logs?lines=200` | 尾部日志（`lines` ≤ 2000，从文件末尾 256 KiB 内读取） |
| `GET` | `/api/workers/:id/inspector` | 该 worker 能否使用调试台，以及可嵌入的调试台 URL |
| `GET` | `/api/ports/next?runtime=v1&count=2` | 自动分配将会选用的端口 |

若请求的端口已在监听，创建 worker 会立即以 `PORT_BUSY` 失败：不会 spawn 进程、也不会给任何
进程发信号，因此无需等待 45 秒的就绪超时。

`port` 可传数字或 `"auto"`（默认）。自动分配从运行时默认端口向下查找，跳过已记录或已被占用的
端口；`count > 1` 时端口连续且递减，与 `pnpm start:v1 -- --workers N` 的规则一致。

`host` 可传 `127.0.0.1`（默认）或 `0.0.0.0`。响应里每个 worker 都带 `host` 与 `urls` 数组 ——
通配符绑定时局域网地址排在最前，并带 `scope: "lan"` 与所属网卡名，UI 据此提供一键复制。
`GET /api/meta` 对控制台自身给出同样的信息，另含 `lanAddresses` 与允许的 host 取值。
Deep Agents 的 `runtimeKind` 为 `"agent"`，每个地址带有 `kind`：`langgraph`、
`a2a-card` 或 `a2a-rpc`，后两种只在启用 `capabilities: ["a2a"]` 时返回。

Agent 运行时接受 `model: { provider?: "openai", baseUrl, model, apiKey }`；只要提供 `model`，
三个连接字段都必须填写。响应只返回 `provider`、`baseUrl`、`model` 和 `hasApiKey`，不会包含 API Key。

```bash
# 在两个空闲端口上启动 worker
curl -s -X POST http://127.0.0.1:8790/api/workers \
  -H 'content-type: application/json' \
  -d '{"runtime":"v1","port":"auto","count":2,"name":"demo"}'

# 查看状态并读取其中一个的日志
curl -s http://127.0.0.1:8790/api/workers
curl -s "http://127.0.0.1:8790/api/workers/w-8760/logs?lines=50"
```

常见错误码：`WORKER_EXISTS`（该端口已有记录，请改用该 worker 的 start/restart/remove）、
`UNKNOWN_RUNTIME`、`ALREADY_RUNNING`、`PORT_BUSY`（端口被非本 worker 的进程占用，重启只会得到
一个无法绑定的 worker）、`INVALID_MODEL`（模型配置缺失或格式错误，或给非 Agent 运行时配置模型）、
`NOT_FOUND`。

---

## 终端与控制台并用

两个入口都走 `@mock-mcp/supervisor`，因此行为是共享的而不是各写一份：

| 终端 | 控制台 |
|----------|---------|
| `pnpm start:v1 -- --workers 3` | “新增 Worker”，数量填 3 |
| `pnpm status:v1` | worker 表格 + 汇总卡片 |
| `pnpm stop:v1` | 停止 / 移除 |
| `pnpm run:v1`（前台、附着终端） | 不纳入管理 —— 前台实例归它的终端所有 |

前台 `run` 命令保持原样：控制台只管理后台（detached）worker。v2 也提供相同的 CLI
命令；状态和停止命令只作用于所选运行时，控制台则展示两者。

---

## 调试台集成

每个 MCP worker 行可以打开内嵌调试台。调试台不由控制台运行：v1 使用
`/inspector?autoConnect=<worker>/mcp`，v2 使用 `/mcp/inspector?server=<worker>/mcp`；
控制台整屏嵌入对应地址。

```bash
pnpm build:v1:inspector   # 用它代替 pnpm build:v1
pnpm build:v2:inspector   # 用它代替 pnpm build:v2
# 然后在控制台重启该 worker（或 pnpm stop:v1 && pnpm start:v1）
```

- **刻意做成可选。** 普通构建默认不启用生产调试台。
- **按构建而非按 worker。** v1 在 `dist/mcp-use.json` 中记录 `includeInspector`；
  v2 写入 `.mcp-use/build/inspector.json`，由 supervisor 在启动时传入 `--with-inspector`。
  普通构建会移除标记；更换构建后需重启 worker。
- **不可用时直接置灰。** 调试台按钮在无法工作时就是禁用状态，并在 tooltip 里说明原因：worker
  没有在监听，或该运行时的构建不含调试台（读取构建清单，缓存约 10 秒）。面板自身的错误提示保留
  作为兜底，用于"轮询之后、点击之前"状态刚好变化的情况。
- **探测而不是假设。** `GET /api/workers/:id/inspector` 在 UI 打开 iframe 之前也会探测
  对应运行时的调试台路径；未启用时返回 `reason: "not-built"`。
- **回环安全。** 返回的 URL 使用浏览器访问控制台时的主机名，因此远端浏览器不会去连自己的回环；
  从其他机器访问控制台、而 worker 只绑定 `127.0.0.1` 时，返回 `remote-loopback`。

## 有意的设计取舍

- **不自动重启。** 控制台只上报异常 worker，重启需要手动点击。自动重启会掩盖崩溃，让有问题的
  构建看起来是健康的（见 [ADR 002](./adr/002-worker-console-and-supervisor.md)）。
- **端口释放兜底。** 记录的 PID 是 `mcp-use` 包装进程，真正绑定端口的是它的子进程。若包装进程
  被 `SIGKILL`，子进程会被重新挂到 init 上并继续占用端口 —— 因此 `stop` 还会检查谁在监听该端口
  并对其发信号，但仅限能确认属于我们的进程（命令行或工作目录指向该 worker 的包目录）。落在同一
  端口上的外部服务只会上报，绝不会被杀死。
- **默认按"PID 可能被复用"处理。** 崩溃后操作系统可能把记录的 PID 分配给无关进程，因此 PID
  数字本身从不作为身份凭证：
  - 发信号前先校验命令行；**无法确认时不杀**（fail-safe —— 报告为 skipped，而不是误杀陌生人）。
    健康检查同样要求监听者看起来像该 worker，所以被复用的 PID 会显示为 `exited` 而非 `running`。
  - `start` 只有在存活 PID 仍然像该 worker 时才回 `ALREADY_RUNNING`；若号码被别的进程继承，
    启动会继续（或在对方同时占用端口时明确报 `PORT_BUSY`），而不是永久卡住。
- **注册表损坏是可见的。** 若 `.run/workers.json` 无法解析，`GET /api/meta` 返回
  `registry: { ok: false, fault }`，UI 显示警示条。文件本身不会被修改，修好（或删除）后下一次
  轮询即可恢复。
- **默认回环，按需开局域网。** `--host` 只接受 `127.0.0.1` 或 `0.0.0.0`，其他取值直接拒绝。
  鉴权是可选的 `auth` 能力（默认关闭），见下一条。
- **per-worker capability 已可用。** 运行时声明自己支持的能力组；新增 worker 表单以勾选框展示，
  选择结果记录在 worker 记录中，并在每次启动/重启时生效。`v2` 提供 `legacy`（MCP v1 兼容，
  默认开启）与 `auth`（`/mcp` 要求 bearer token，默认关闭）。声明了 `secretEnv` 的能力会让
  supervisor 生成一次 token、以 `authToken` 记录在 worker 上，并在每次启动时注入；详情面板展示
  并支持复制。CLI 对应 `-c/--capabilities <ids>`、`--no-legacy`，并在 `start`/`status` 打印 token。
- **鉴权只有静态 token。** 没有 OAuth provider，`/mcp` 返回 `401` + `WWW-Authenticate: Bearer`，
  token 必须另行提供。调试台与视图静态资源保持开放；用调试台时需在新建连接里通过
  **Custom Headers** 添加 token。
- **per-worker 协议覆盖仍为预留。** `protocol: null` 表示“由运行时决定”，详情面板只读展示。

---

## 开发

```bash
pnpm console:dev     # Vite 热更新在 :5173，API 代理到 :8790
```

| 关注点 | 位置 |
|---------|----------|
| HTTP API | `packages/console/src/api.ts` |
| 静态资源服务 | `packages/console/src/static.ts` |
| 服务入口与参数 | `packages/console/server.ts` |
| UI | `packages/console/ui/`（React + Tailwind，中英切换） |
| worker 生命周期 | `packages/supervisor/src/lifecycle.ts` |

`tsx cli.ts start --port 8791` 可在另一个端口后台再起一个控制台；
`tsx cli.ts run --dev` 则是前台 + Vite。
