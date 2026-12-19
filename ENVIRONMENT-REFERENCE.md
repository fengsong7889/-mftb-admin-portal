# 本地开发环境参考手册

> 本文件记录项目本地运行所需的全部环境信息（Mock 降级、后端部署、数据库、工具链版本等）。
> 换电脑 / 重装环境 / 新人接手时，按本手册配置即可恢复本地开发，无需重新摸索。
> **维护约定**：环境信息有变动时，请同步更新本文件。

---

## 一、Mock 降级机制（仅限已登录会话期间的数据接口兜底）

项目实现了「后端不可用时部分业务数据接口自动降级到本地 Mock」的机制。

> ⚠️ **它不能让你跳过登录**。认证已全部收回后端（安全边界：禁止前端自授 admin 权限），
> 登录不存在任何 Mock 降级；后端未启动时前端会提示「無法連接後端服務」并停在登录页。
> 因此本节的实际用途是：**已登录会话期间后端短暂不可用/重启中时，页面不崩、不出现假成功**。
> 想在本地「完整跑通业务」必须自备后端 + 数据库（见第二、三节）。

### 1.1 降级触发条件

- 文件：`frontend/packages/platform-client/src/api/request.ts` 中的 `isBackendUnavailable(error)`
- 触发场景：网络异常（无响应）、HTTP 404、HTTP 5xx
- 不触发：后端返回的业务错误（如参数校验失败）会正常抛出

### 1.2 已接入 Mock 降级的接口（只给取真值的命令，不维护静态表）

静态表已腐化过一次（商户集团/门店的降级已收回真实接口，`merchantMock.ts` 现为无人引用的死文件）。
**要当前真值，跑这两条命令**：

```bash
# 哪些 api 文件带降级分支（这是「能降级」的权威口径）
grep -rl isBackendUnavailable frontend/packages/platform-client/src/api/*.ts | grep -v test

# 现存 mock 数据文件
ls frontend/packages/platform-client/src/api/mock/*.ts | grep -v '\.test\.'
```

两个集合**并不完全重合**（如 `eamCategory`/`eamSupplier` 有 mock 文件但调用方未接降级），
新增模块时以「api 文件里有 `isBackendUnavailable` 分支」为接入完成的判定。

> 登录 Mock 降级机制已彻底移除，当前实现以 `frontend/packages/platform-client/src/contexts/AuthContext.tsx`
> 为准（原 `src/contexts/AuthContext.tsx` 与 `VITE_ADMIN_PASSWORD` 环境变量机制已不存在）。
> 部分 api 路径已从 `src/` 迁至 `frontend/packages/platform-client/src/`，旧路径不存在。

### 1.3 新增模块接入 Mock 的标准步骤

1. 在 `frontend/packages/platform-client/src/api/mock/` 下新建 `xxxMock.ts`，实现与后端接口同名的 mock 函数（基于 localStorage + 种子数据）
2. 在 `frontend/packages/platform-client/src/api/xxx.ts` 中每个接口函数加 try/catch，用 `isBackendUnavailable(err)` 判断后降级
3. 所有请求带 `SILENT_HEADER` 静默头，避免降级时弹全局错误提示

### 1.4 Mock 数据存储位置

- 全部存于浏览器 `localStorage`，key 前缀 `mftb_mock_`
- 清除浏览器数据会重置为种子数据（首次访问自动初始化）
- 种子数据定义在各 mock 文件的 `SEED_*` 常量中

### 1.5 本地登录凭据

> ❌ **不存在「Mock 登录账号」**。历史上曾有 `MT0001`/`MT0002` 一对纯前端演示口令，
> 该机制已因安全边界问题删除（任何前端自授的 admin 会话都等于绕过鉴权）。
> 现在登录只能走后端，账号见第六节「后端登录（系统管理员）/（员工）」两行；
> 密码值**只写在本地 `backend/.env.local` 与交付记录里**，不得回显到本文件或任何入库文件。
>
> 未入库的 `quick-login-hack.js`（见 `.gitignore`）属同类风险，禁止在任何部署产物中携带。

---

## 二、后端服务部署信息

### 2.1 本地开发后端

| 项 | 值 |
|----|-----|
| 服务端口 | `8080` |
| 上下文路径 | `/`（根路径） |
| API 基础路径 | `/api`（前端 Vite proxy 代理） |
| 前端代理配置 | `vite.config.ts` → `server.proxy./api` → `http://localhost:8080` |
| 启动命令（本机） | `cd backend && bash run-local.sh`（自动设 JDK 17 + source `.env.local`） |
| 启动命令（新拉仓库） | `cd backend && mvn -pl bootstrap -am spring-boot:run`（需先自行 export 四个必填变量） |
| ⚠️ 脚本入库情况 | `backend/run-local.sh` 被 `backend/.gitignore` 忽略（历史上含凭据）；`restart-service.sh` / `restart-after-migration.sh` **已入库**且只从 `.env.local` 读变量，不带明文 |
| 启动类位置 | `backend/bootstrap/src/main/java/com/mftb/admin/MftbAdminApplication.java`；**在聚合根直接跑 `mvn spring-boot:run` 会因父 POM 无启动类而失败**，必须带 `-pl bootstrap -am` |
| Java 版本要求 | **JDK 17**（Lombok 与 Java 25 不兼容，必须用 17） |
| Maven 版本 | 3.9.x（推荐 3.9.6） |

标签策略 v2 使用 `AD_TAG_DECAY_V2_ENABLED`（默认 `false`）控制迁移及 `/api/ad/tag-decay-policy/v2` 接口。
升级顺序：先让全部后端实例具备 v1/v2 兼容读取能力，确认旧实例退出，再设为 `true` 重启；
启动迁移在命名锁中扩展版本 CHECK，并事务升级当前快照、递增 revision、追加历史，保留原八项参数和频道覆盖。
开发环境在 `backend/.env.local` 设置该非敏感变量；示例文件默认关闭，避免直接触发生产升级。
已升级后可关闭 v2 接口或让前端回用 v1 投影，但必须保留兼容后端，不能退回只认 v1 的旧代码；
v1 写入保留三项加分数据。配置恢复通过带 `expectedRevision` 的保存生成新版本，不删除历史、不回退 revision。
此开关只控制配置管理，不代表真实画像或推荐执行已接入。

标签策略 v3 使用 `AD_TAG_DECAY_V3_ENABLED`（默认 `false`）控制迁移及 `/api/ad/tag-decay-policy/v3` 接口。
与 v2 的区别是**存储结构去掉全局预设层**：`channelValues` / `channelScoring` 按业务频道 1/2/3 各存一套完整参数（八项衰变 + 三项加分 + 可空的 `userOrderTagCapLimit`），不再存在 `values` / `channelOverrides` / `scoringValues` / `channelScoringOverrides` 四组键。
升级顺序与 v2 相同：先部署兼容后端并确认旧实例退出，再置 `true` 重启；启动迁移在命名锁内把版本 CHECK 放宽到 1/2/3（可从 v1 或 v2 直接升级，不要求先跑 v2），再按 `effective` 逐频道展平写入、递增 revision 并追加历史，旧历史不改写。
存储升到 v3 后，依赖全局层的 `/v1` 与 `/v2` 读写接口一律 503 关闭；**回退必须同时从历史表取旧配置回写当前行并回滚后端**，只改环境变量会让页面不可用。
同样只控制配置管理：上限开关与上限值已落库，但真实标签画像重算与推荐执行端仍未接入。

### 2.2 生产环境后端

| 项 | 值 |
|----|-----|
| 部署平台 | Sealos |
| 公网地址 | `https://dacnhtyrpxhc.sealoshzh.site` |
| 镜像仓库 | GitHub Container Registry (`ghcr.io`) |
| 镜像名 | `ghcr.io/<owner>/mftb-admin-backend:latest` |
| 触发构建 | push 到 main 分支且 `backend/**` 有变更 |
| 工作流文件 | `.github/workflows/backend-docker.yml` |
| Docker 构建上下文 | `.`（仓库根目录，Dockerfile 路径 `backend/Dockerfile`） |
| 运行时额外依赖 | 镜像内安装 `git`（Alpine apk），并复制 `.git` 目录，供「版本管理 → 从 Git 同步」功能读取提交历史 |
| .dockerignore | 仓库根目录 `.dockerignore`（排除 node_modules/dist/target 等大目录，保留 `.git/`） |

### 2.3 后端关键配置（application.yml）

```yaml
# 数据库连接：无任何默认值，四项必须从环境变量注入（本地读 gitignore 的 backend/.env.local）
spring.datasource.url: ${DB_URL}&socketTimeout=15000&connectTimeout=10000
spring.datasource.username: ${DB_USERNAME}
spring.datasource.password: ${DB_PASSWORD}

# 生产环境由 Sealos 注入 DB_URL / DB_USERNAME / DB_PASSWORD 指向阿里云 RDS 生产库

# 连接池 spring.datasource.hikari.*：键名必须与 HikariConfig 的 setter 同名
# ⚠️ 历史坑（2026-12-08 发现）：此处曾写 `max-pool-size: 20` 与 `keepalive-timeout: 60000`。
# spring.datasource.hikari 是直接 @ConfigurationProperties 绑到 HikariConfig 上的，
# 而 HikariConfig 只有 setMaximumPoolSize / setKeepaliveTime，没有 setMaxPoolSize /
# setKeepaliveTimeout；宽松绑定不做缩写匹配，未知字段又被默认静默忽略——
# 既不报错也不生效，生产池因此一直跑在 Hikari 默认的 10（不是文件里写的 20），
# 空闲连接保活也从没开过。改这块后务必逐键比对 setter，别信「写上去就生效」。
# 本地开发库有连接配额时，在 backend/.env.local 调小 DB_POOL_MAX / DB_POOL_MIN_IDLE（见 Q8）。
spring.datasource.hikari.maximum-pool-size: ${DB_POOL_MAX:10}
spring.datasource.hikari.minimum-idle: ${DB_POOL_MIN_IDLE:5}
spring.datasource.hikari.connection-timeout: 30000
spring.datasource.hikari.idle-timeout: 600000
spring.datasource.hikari.keepalive-time: ${DB_POOL_KEEPALIVE_MS:60000}          # 空闲连接保活探测
spring.datasource.hikari.max-lifetime: 1800000                                   # 必须 < 数据库 wait_timeout（开发库 28800s）
spring.datasource.hikari.leak-detection-threshold: ${DB_POOL_LEAK_DETECTION_MS:60000}  # 借出超时打 WARN 堆栈
spring.datasource.hikari.initialization-fail-timeout: ${DB_POOL_INIT_FAIL_TIMEOUT_MS:60000}  # 引导期重试，仍失败则启动失败
spring.datasource.hikari.pool-name: mftb-pool

# JWT 密钥（无默认值，必须外部注入；HS256 要求至少 32 字节）
jwt.secret: ${JWT_SECRET}
jwt.expiration: 86400000  # 24 小时：单枚令牌寿命，不是会话寿命——有真实操作的会话在后半段寿命里经 POST /api/auth/renew 滑动续期（同一会话句柄，不改 active_token）；空闲退出仍按 sys_config.session_idle_timeout_ms

# AI 供应商 API Key 的静态加密密钥（无默认值；未注入时 ProviderKeyCipher 回退复用 ${jwt.secret}）
# 属性本身不在 application.yml 里声明，靠 Spring relaxed binding 读环境变量 AI_PROVIDER_CRYPTO_KEY
ai.provider.crypto-key: ${AI_PROVIDER_CRYPTO_KEY}

# 多语言机翻（application.yml 的 translation 块，均有可用默认值，不必强制配）
translation.mymemory.email: ${MYMEMORY_EMAIL:}                      # 匿名 5000 字符/天；配了提至 50000
translation.auto-mt.enabled: ${TRANSLATION_AUTO_MT_ENABLED:true}    # 启动期后台补齐空缺语言
translation.auto-mt.batch-limit: ${TRANSLATION_AUTO_MT_BATCH_LIMIT:2000}  # 单轮递交缺口上限

# 持續績效（cpm，2026-11 新增系统）——全部有安全默认值，不配也能启动：
cpm.notify.dry-run: ${CPM_NOTIFY_DRY_RUN:true}   # 投递只登记 skipped；验收口径默认开
cpm.ai-enabled: true                             # 环境级 AI 上限（场景开关另有 ai_scene_config 默认关）
cpm.asr.base-url/api-key/model: ${CPM_ASR_*:}    # 录音转写三件套；留空=录音入口置灰（fail-closed），粘贴不受影响
cpm.portal-base-url: ${CPM_PORTAL_BASE_URL:}     # 钉钉卡片站内链接前缀；生产必须配公网可达地址
cpm.enabled: ${CPM_ENABLED:true}                 # 系统级总开关（回滚通道）：false=5 个 cpm 菜单启动置隐 + /api/cpm/** 全量拒绝，只停本系统、不回滚代码
cpm.rdm-sync-enabled: ${CPM_RDM_SYNC_ENABLED:false}  # 阶段三 RDM 进度回写总闸：默认关（新功能上线即改别人的交付真值是不负责任的）。关掉时条目侧回写照常保存，徽标显示「系統未開啟回寫」并说明原因；打开后回写委派 RDM 的 updateTaskProgress（写 rdm_task_progress_log + 触发交付项阶段重算），受 RDM 全部护栏约束

# 文檔中心对象存储（doc.storage.*）：图片与文件只进对象存储，不入 MySQL
doc.storage.local-root: ${DOC_STORAGE_LOCAL_ROOT:./.local/doc-assets}   # 容器可写层，仅适用于本地开发
doc.storage.max-bytes / space-quota-bytes: ${DOC_STORAGE_MAX_BYTES:52428800} / ${DOC_STORAGE_SPACE_QUOTA_BYTES:2147483648}
doc.storage.s3.endpoint/bucket/access-key/secret-key: ${DOC_S3_ENDPOINT:} / ${DOC_S3_BUCKET:} / ${DOC_S3_ACCESS_KEY:} / ${DOC_S3_SECRET_KEY:}
doc.storage.s3.region/timeout-seconds: ${DOC_S3_REGION:us-east-1} / ${DOC_S3_TIMEOUT_SECONDS:60}
doc.storage.s3.path-style: ${DOC_S3_PATH_STYLE:true}
doc.storage.s3.signature-version: ${DOC_S3_SIGNATURE_VERSION:aws4}   # 阿里云 OSS 填 ossv1：实测其 AWS4 兼容层拒签（STS/V1 均 200 而 SigV4 恒 403）   # 阿里云 OSS 必须置 false：实测 path-style 被拒 SecondLevelDomainForbidden，只收 {bucket}.{endpoint}/{key}
```

> ⚠️ **连接串完全由环境变量决定，仓内不内置任何可用数据库**：
> 不配 `DB_URL`/`DB_USERNAME`/`DB_PASSWORD`/`JWT_SECRET` 四项，后端直接启动失败
> （`run-local.sh` 会先校验缺失项并报错退出）。这是有意设计：
> 拉代码不等于能跑，运行资产只走线下交付（见 README「代码 ≠ 可运行系统」）。
>
> ⚠️ **`JWT_SECRET` 与 `AI_PROVIDER_CRYPTO_KEY` 必须各自独立配置**：后者缺省时，
> AI 供应商 API Key 的 AES-256-GCM 加密会回退复用签名密钥，于是每次轮换 `JWT_SECRET`
> 都会让已入库的 `ai_provider.api_key` 全部解不开（2026-10-31 实测事故）。
> 启动日志出现「未独立配置…当前复用 JWT_SECRET」即为此状态，见 Q6。
>
> ⚠️ **`DOC_S3_*` 四项是生产必配项**（2026-11-30 事故驱动）：只配 `DOC_STORAGE_LOCAL_ROOT` 时，
> 对象存储落在镜像的 `/app/.local/doc-assets`——那是**容器可写层**，随镜像滚动重建整体丢失，
> 而 `doc_asset` / `doc_prd_asset` 两张表在外部 RDS 里全部存活，结果就是「库里有行、盘上无文件」的破图；
> 且 `storage.open` 抛的 `IllegalStateException` 会被全局处理器包成 HTTP 200 + JSON，
> 前端 `<img>` 只报 `net::ERR_*`，**连状态码都看不到**，极难反推。
> 装配逻辑在 `DocObjectStorageConfiguration`：`DOC_S3_ENDPOINT` 为空→用本地盘并在启动日志 WARN；
> 非空但缺 bucket/凭据→**启动即失败**（不静默退回本地盘）。启动时还会巡检存量资产，
> 发现「库里有行、盘上无文件」会 WARN 计数。凭据值只写 Sealos 环境变量，严禁入库。
>
> ⚠️ **`DB_URL` 格式硬约束**：必须已带查询参数（`?useUnicode=true&...`），
> 因为 yml 是 `${DB_URL}&socketTimeout=...` 字面拼接——末尾无 `?` 参数时会拼出非法连接串。
> 可直接参照 `backend/.env.local.example` 第 10 行的模板格式。
>
> ℹ️ 历史上确曾把 SQLPub 开发库写进 `application.yml` 默认值（已移除）；
> 网上/旧文档里「无需设置环境变量直接启动」的说法均已失效。

### 2.4 数据库迁移治理与发布验收（兼容式）

生产环境反复出现“迁移未执行导致保存报数据库异常”，已建立统一治理机制：

| 机制 | 说明 |
|------|------|
| 迁移登记表 | `backend/src/main/resources/db/migrations/catalog.json`，登记所有启动期自动迁移；CI 校验唯一键/依赖/资源已打包 |
| 后置校验执行 | `SchemaVersionTracker.applyOnce(key, task, verify)`：任务 + 校验都成功才记成功版本，失败写审计 `sys_schema_migration_log` 并下次重试 |
| 每次启动契约自愈 | `SchemaContractValidator` 不受版本门控，关键表缺表/缺列在迁移命名锁内自愈并复核 |
| 就绪探针 | `GET /api/health/ready`（匿名）：迁移 + 契约通过返回 200，否则 503 |
| 存活探针 | `GET /api/health/live`（匿名）：进程存活即 200 |
| 只读预检 | `java -jar app.jar --schema.check-only=true`，退出码 0=就绪 / 2=漂移 |

**生产环境变量（Sealos 注入）**：

```text
SCHEMA_STRICT=true      # 存在无法自愈的结构漂移时中止启动（配合 maxUnavailable:0，旧实例继续服务）
APP_BUILD_TAG=<git-sha> # 迁移审计表记录本次部署版本，便于追溯
```

**会议 AI 整理纪要（试点）——环境级上限开关**：`MEETING_MINUTES_AI_ENABLED`（映射 `meeting.minutes.ai-enabled`，默认 `true`）。它只是环境级上限：显式 `false` 会整体禁用会议 AI（优先级高于管理台开关，用于联调/灰度/紧急降级）；`true` 既不代表场景已启用、也不代表员工已授权。日常启停在「AI 操作授权 · 业务 AI 场景」页管理（`ai_scene_config` 表，默认停用），员工权限在「授权中心」按 `meeting-my/booking/record` 的 `edit` + `ai_minutes` 成对授予。改此环境变量需重启后端生效。

**发布验收**（凭据通过环境变量注入，脚本不落盘任何密钥）：

```bash
BASE_URL=https://dacnhtyrpxhc.sealoshzh.site \
VERIFY_USER=<最小权限账号> VERIFY_PASS=<密码> \
bash scripts/verify-deploy.sh   # 先校验 ready 探针，再断言关键接口业务码，任一失败非零退出
```

**无凭据快速探测**（改完环境变量但不想动账号口令时，先跑这个）：

```bash
bash scripts/verify-sealos-env.sh   # 只发匿名请求，5 项全过退出 0；任一项失败退出 1
```

它与 `verify-deploy.sh` 的分工：

| 脚本 | 需要凭据 | 验证内容 |
|------|:---:|---------|
| `verify-sealos-env.sh` | 否 | live/ready 探针、前端来源 CORS 预检放行且精确回显 `access-control-allow-origin`、**非白名单来源必须 403**（防 CORS 退化成 `*`）、未认证请求必须 401 |
| `verify-deploy.sh` | 是 | 在探针结果之上再断言关键接口的**业务码** |

> 目标地址不写默认值：未指定 `BASE_URL` 时自动取 `.env.production` 的 `VITE_API_BASE_URL`，
> 未指定 `EXPECT_CORS_ORIGIN` 时由 `package.json` 的 `homepage` 推导 origin（避免仓内出现第二份环境副本）。
>
> ⚠️ 两个脚本都无法证明的事：**轮换 `JWT_SECRET` 后旧 token 真的失效了**。那需要人工拿一个
> 轮换前的旧 token 请求受保护接口并确认返回 401。`ready=200` 不等于旧密钥已作废。

---


## 三、数据库部署信息

### 3.0 当前数据库架构（2026-09-09 更新）

> 生产库已迁移至阿里云 RDS MySQL，开发库使用 SQLPub 开发版（付费），两库隔离：
> - **生产库 `fengsong`**（阿里云 RDS）：Sealos 应用 `mftb-admin-backend` 环境变量指向此库；修改入口：Sealos 控制台 → 应用管理 → mftb-admin-backend → 变更 → 环境变量。
> - **开发库 `fengsong`**（SQLPub 开发版付费库，`mysql3.sqlpub.com:3308`）：本地 `backend/run-local.sh` 指向此库。

| 项 | 生产库（阿里云 RDS） | 开发库（SQLPub 开发版） |
|----|--------|--------|
| Host:Port | 阿里云 RDS（Sealos DB_URL 注入） | `mysql3.sqlpub.com:3308` |
| Database | `fengsong` | `fengsong` |
| Username | Sealos 环境变量注入 | `fengsong_mftb` |
| Password | Sealos 环境变量注入 | 唯一存放处：`backend/.env.local` 的 `DB_PASSWORD`（gitignore） |
| 套餐 | 阿里云 RDS（付费） | 开发版 ¥9.9/年（1GB/50连接/自动备份） |
| MySQL 版本 | 8.x | 8.4.3 |
| 使用方 | Sealos 生产后端 | 本地 `backend/run-local.sh` |

> 注意：SQLPub 网站登录密码（邮箱账号）≠ 数据库连接密码，二者独立。
>
> ⚠️ **开发库是配额制共享实例**：整账号 `max_user_connections=50`、`wait_timeout=28800`（均 2026-12-08 实测）。
> 实例被强杀或断网/合盖休眠后，服务端侧会话会一直占着这 50 个额度最长 8 小时，
> 把本地启动直接挡死（报 1226）。现象、处置与内置防护见 **Q8**，连接池参数见 2.3。
> 执行 SQL 的正式入口：开发库用任意 MySQL 客户端（`mysql -h mysql3.sqlpub.com -P 3308 -u <用户> -p`）或 SQLPub 网页控制台；
> 生产库（阿里云 RDS）的整库结构导入用 `scripts/import_schema_to_rds.py`（需 export `RDS_HOST`/`RDS_USER`，密码作为第一个参数传入，凭据不得写入仓库；脚本内 `SQL_FILE` 为硬编码的 `fengsong_schema.sql` 路径，执行前按本机位置调整）。

### 3.1 本地 MySQL（新环境必备）

> ⚠️ **修正**：`application.yml` 已不再内置任何库地址，所以下面两种情形必须自备 MySQL 8：
> ① 本机未拿到 SQLPub 开发库口令；② 协作者/外部人员从公开仓库拉代码后想跑起来。

| 项 | 值 | 说明 |
|----|-----|------|
| 推荐方式 | `docker run` 一个 MySQL 8.4 容器 | 10 分钟内可交付一个空库，与生产隔离 |
| 必需版本 | MySQL 8.0+ | 依赖 8.x 语法与字符集（utf8mb4） |
| 建库 | 自行命名（如 `mftb_admin`） | 由 `DB_URL` 连接串指定，脚本不建库 |
| 历史方式 | `localhost:3306/mftb_admin` / `root:root` | 旧默认值，**现已不再生效**，仅作历史参考 |

### 3.2 开发库初始化步骤（换电脑后）

> 开发库 `fengsong`（SQLPub 开发版）已在 SQLPub 上维护，通常无需重新初始化。
> 如需重建，用任意 MySQL 客户端（或 SQLPub 网页控制台）连接 SQLPub 开发库后按顺序执行 `backend/sql/*.sql`；
> 增量表结构/种子数据无需手工执行，由后端启动期迁移机制自愈（见 §2.4）。

### 3.3 数据库表清单（核心业务表）

| 表名 | 用途 |
|------|------|
| `sys_user` | 系统用户（员工） |
| `sys_role` | 角色 |
| `sys_department` | 部门 |
| `sys_position` | 职位 |
| `sys_menu` | 菜单 |
| `biz_merchant_group` | 商户集团（ID 自增规则：`JT000001`） |
| `biz_store` | 门店（ID 自增规则：`MD00001`） |
| `biz_gift_record` | 赠送记录（gift_id 格式：`2401-001`） |
| `biz_gift_consume` | 赠送消费流水 |
| `sys_login_log` | 员工登录日志（登录/登出/在线时长/退出原因） |
| `sys_config` | 系统配置表（通用 key-value 存储，如 `session_idle_timeout_ms` 空闲超时） |

---

## 四、前端环境信息

### 4.1 本地开发

| 项 | 值 |
|----|-----|
| 启动命令 | `npm run dev` |
| 端口 | `3000` |
| 本地地址 | `http://localhost:3000` |
| Node 版本 | `20`（CI 固定版本） |
| 安装依赖 | `npm ci --legacy-peer-deps`（**必须加 --legacy-peer-deps**） |

### 4.2 生产部署

| 项 | 值 |
|----|-----|
| 部署平台 | GitHub Pages |
| 访问地址 | `https://fengsong7889.github.io/-mftb-admin-portal/` |
| base 路径 | `/-mftb-admin-portal/`（生产环境自动加前缀） |
| 后端 API 地址 | `https://dacnhtyrpxhc.sealoshzh.site`（来自 `.env.production` 的 `VITE_API_BASE_URL`） |
| 深浅色主题切换 | `VITE_THEME_SWITCH_ENABLED=true`（`.env.production`，2026-11-10 生产放量）。回滚只需删这一行重推 main；只有字面 `true` 算开启，本地开发用 `.env.local` 覆盖，详见方案 §卅五 |
| 触发部署 | push 到 main 分支 |
| 工作流文件 | `.github/workflows/deploy.yml` |

### 4.3 质量门禁（CI 必过）

```bash
npm run lint          # ESLint 检查
npm run typecheck     # TypeScript 类型检查
npm run test:run      # Vitest 单元测试
npm run secret-scan   # 硬编码敏感信息扫描
```

#### 4.3.1 typecheck 的 Node 堆上限（必读）

仓库体量已越过 Node 默认 ~2GB 老生代上限，**裸跑 `npm run typecheck` 会在同一份代码上
间歇性 V8 OOM**：退出码 **134**，日志末尾是
`FATAL ERROR: Ineffective mark-compacts near heap limit`，而不是任何 TS 错误行。
2026-11-04 曾因此把 main 的生产部署打断一次（同一 commit 在 PR 事件绿、在 push 事件崩，
后续步骤全 skipped、产物不上传）。

本地实测阈值（同一棵树、每次先删 `tsconfig.tsbuildinfo` 保证等效）：

| `--max-old-space-size` | 结果 |
|---|---|
| 2048（默认量级） | **必崩**，exit 134 |
| 3072 | 通过 |
| 4096 / 8192 | 通过 |

因此：

- **CI**：`deploy.yml` 里有一个 `Resolve type-check heap` 步骤，按 runner 实际内存取
  `min(max(内存×3/4, 3072), 8192)` MB，并**仅对 Type Check 步骤**注入 `NODE_OPTIONS`。
- **本地**：低内存机器或并行跑着别的东西时，用
  `NODE_OPTIONS=--max-old-space-size=6144 npm run typecheck`。
- ⚠ **不要把 `NODE_OPTIONS` 提到 job 级 env**：下一步 `test:run` 的 vitest 会按
  `min(CPU-1, 内存GB/2)` 开多个 fork 并继承同一份 `NODE_OPTIONS`，几份大堆叠起来
  正好会复现「慢 = 超时」的集体假红（见 `vitest.config.ts` 顶部注释）。
  别的 Node 步骤出现同样的 134 特征时，照 Type Check 那样加**步骤级** env。
- 🚫 正确的修法只有「上调堆上限」。**不得**跳过类型检查、换成更宽松的调用、
  或放宽 `tsconfig`（步骤失败时会把这条写进日志）。

#### 4.3.2 多语言三道门禁（新增文案后必读）

一种 UI 文案同时住在三个地方，其中两个靠手工维护就会腐化（完整口径见 `AGENTS.md`「多语言文案三处同步」）：

| 命令 | 守住什么 | 漏做的后果 |
|---|---|---|
| `npm run i18n:gen-zhcn` + `npm run check:i18n-zhcn` | 静态 `locales/zh-CN.json` 与繁中真源结构齐备 | 简体中文登录页与未入库 key 全回退英文 |
| `npm run i18n:sync-backend` + `npm run check:i18n-mirror` | 后端 `resources/i18n/` 镜像 == 前端真源（逐字节） | `sys_translation` 停在旧 key 集合，外语无人可译 |
| `npm run check:i18n` | 引用完整性 + 插值 + 硬编码棘轮 + **翻译库收录率棘轮** `_dbGapKeys` | 新 key 进了静态包但没入库，门禁不报 |
| `npm run i18n:snapshot` | 刷新 `scripts/i18n-db-keys.json`（后端供数 key 的免检名单） | 快照过期会把后端 key 误报成缺失 |
| `npm run i18n:report` | 六语**真实**完成度（静态包 ∪ 库） | 看翻译统计页会把未入库 key 排除在分母外，假绿 |
| `npm run i18n:gen-preauth` + `npm run check:i18n-preauth` | 免登界面（登录页）的六语静态兜底 | 日语/韩语/俄语登录页整页回退英文（`/translations/bundle` 需要登录，登录前拿不到） |

依赖说明：`i18n:gen-zhcn` 需要 JDK 17 + ICU4J（从本地 Maven 仓库取，可用 `ICU4J_JAR` 指定）；
`i18n:snapshot` / `i18n:report` / `i18n:gen-preauth` 需要 `backend/.env.local` 指向的开发库
（CI 连不到库，所以只读快照；三个 `check:*` 都不连库）。

完成率口径（2026-11-06 修正）：后端 `/api/translations/coverage` 的分母是
「语言包镜像 key ∪ 库里字段」，不再是库里记录数；前端「翻译统计」/「语言管理」都消耗这一个接口
（口径集中在 `frontend/packages/platform-client/src/utils/coverageRows.ts`，页面不再自算分母）。
库里没数据时不得退回旧的自算口径静默渲染——`estimated: true` 会把「此读数偏高」直接写在页面上。

> ⚠️ **首次带本改造上线的后端实例会在启动期做一次全量同步**（实测开发库：新增 8040 条 + 修正 6756 条，
> 约 9 分钟，期间 `/api/health/ready` 保持 503）。生产 RDS 延迟更低但仍按分钟计：
> `maxUnavailable: 0` + 就绪探针会保住旧实例接流量，不会断流，但要**预留发布窗口**。
> 第二次启动就是幂等的（新增 0 / 修正 0，< 1 秒）。详见 `docs/I18N_MULTILANG_AUDIT_2026-11.md` 第四节。

---

## 五、工具链版本速查

| 工具 | 版本 | 安装/配置说明 |
|------|------|--------------|
| Node.js | 20.x | 推荐用 nvm 管理 |
| npm | 随 Node 20 | |
| Java | **17**（**不要用 25+**） | 已装 Temurin 17.0.20：`~/Library/Java/JavaVirtualMachines/temurin-17.jdk`（`/usr/libexec/java_home -v 17`） |
| Maven | 3.9.x | 已装 3.9.9：`~/Library/apache-maven-3.9.9`（需手动加 PATH，run-local.sh 已处理） |
| MySQL | 8.0+ | 本机未装，当前用 SQLPub 外网库（见 3.0） |
| TypeScript | ^5.6.3 | 项目依赖 |
| Vite | ^6.0.1 | 项目依赖 |

### 5.1 换电脑必做清单

- [ ] 安装 Node 20（`nvm install 20`）
- [ ] 安装 JDK 17（**不要装 25+，Lombok 不兼容**）
- [ ] 安装 Maven 3.9.x
- [ ] 准备 MySQL 8：本机跑 docker 容器，或线下获取 SQLPub 开发库口令（见 3.0）
- [ ] 后端：`cp backend/.env.local.example backend/.env.local`，填 `DB_URL`/`DB_USERNAME`/`DB_PASSWORD`/`JWT_SECRET`（四项缺一不可，`JWT_SECRET` ≥ 32 字节）
- [ ] 后端：同一份 `.env.local` 再补 `AI_PROVIDER_CRYPTO_KEY`（≥ 32 字节随机值，与 `JWT_SECRET` 不同）——
      不配也能启动，但供应商 API Key 会跟着 `JWT_SECRET` 一起作废（见 2.3 与 Q6）
- [ ] 前端：**本地开发无需 `.env.local`**（Vite proxy 已把 `/api` 转发到 `localhost:8080`）；如需指向远程后端才 `cp .env.example .env.local` 并填 `VITE_API_BASE_URL`
- [ ] 后端：`cd backend && bash run-local.sh`（本机已有此脚本）；
      新拉仓库无此脚本时用 `cd backend && mvn -pl bootstrap -am spring-boot:run`（先 export 四个变量）
- [ ] 前端：`npm ci --legacy-peer-deps`（**必须带此参数**）
- [ ] 前端：`npm run dev`（访问 `http://localhost:3000`）

---

## 六、关键账号与凭据

> ⚠️ 以下凭据仅用于本地开发 / 演示环境，**生产环境务必更换**。

| 用途 | 账号/值 | 密码/密钥 |
|------|---------|----------|
| 后端登录（系统管理员） | `admin`（`BuiltinAccounts.ADMIN_USERNAME`） | 值不入库。全新库首次启动时按优先级取引导口令：`ADMIN_BOOTSTRAP_PASSWORD` 环境变量 &gt; `.local/admin-bootstrap-password.txt` &gt; 随机生成并落盘（权限 600，已 gitignore），并置 `must_change_password=1`，**首登必须改密**；存量库则继承原超管哈希，不强制重置 |
| 后端登录（员工） | 工号 `MF*****` | 历史上 `MF00001` 曾是超管，现已降级为普通员工账号（不能再当管理员入口用） |
| SQLPub 开发库 | `fengsong_mftb` | 唯一存放处：`backend/.env.local` 的 `DB_PASSWORD`（gitignore，禁止复制到本文件；**已于 2026-10-31 轮换**，旧值随 git 历史永久作废） |
| JWT 密钥 | — | 无默认值。必须在 `backend/.env.local` 设 `JWT_SECRET`（≥ 32 字 节）；开发/生产各自独立，禁止复用示例值 |
| AI 供应商加密密钥 | — | 无默认值。`backend/.env.local` 的 `AI_PROVIDER_CRYPTO_KEY`（≥ 32 字节）；缺省时回退复用 `JWT_SECRET`（不建议）。只用于 `ai_provider.api_key` 的 AES-256-GCM，**长期不变**，改动等于让存量密文全部作废 |
| 生产后端地址 | — | `https://dacnhtyrpxhc.sealoshzh.site`（属公开信息，已随仓库暴露，需当作真实攻击面加固） |
| 生产前端地址 | — | `https://fengsong7889.github.io/-mftb-admin-portal/` |
| GitHub 仓库 | `fengsong7889/-mftb-admin-portal` | — |

> 🔎 **内置管理员的口令来源**（已去硬编码）：仅当密码列不是合法 BCrypt（即全新库）时写入，
> 优先级：环境变量 `ADMIN_BOOTSTRAP_PASSWORD` &gt; 已存在的 `.local/admin-bootstrap-password.txt`
> &gt; 随机生成 20 位并落盘（权限 600）。三条路径都不输出口令明文；写入时同步置
> `must_change_password=1`，因此**首登必须改密**；存量库继承原有合法哈希，不重置不强制。
> 对外交付前必须确认对方已完成首登改密并删除临时落盘文件；生产请显式设环境变量，
> 因为落盘文件会随容器重建丢失。

---

## 七、常见问题速查

### Q1：本地启动后端报 Lombok 找不到 getter/setter？
**A**：Java 版本不对，必须用 JDK 17。检查 `java -version`，若为 25+ 需切换。

### Q2：本地前端打开后提「無法連接後端服務」、登不进去？
**A**：这是预期行为，**不是缺陷**。登录不存在 Mock 降级，后端未启动就是进不了系统。
正确做法：启动后端 + 数据库（第二/三节），或只改纯 UI 时对着登录页以外的静态样式调。
若已登录会话中某个页面白屏/报错，才需检查对应 API 是否已接入 Mock 降级（见第一节命令重新取真值）。

### Q3：Mock 数据被改乱了，如何重置？
**A**：浏览器 DevTools → Application → Local Storage → 删除所有 `mftb_mock_*` 键，刷新页面即可恢复种子数据。

### Q4：换电脑后如何恢复完整环境？
**A**：按第五节「换电脑必做清单」逐项执行即可。

### Q5：别人从公开仓库拉了代码，能跑起来吗？
**A**：**不能**，这是有意设计的边界。仓内不含 `backend/.env.local`（凭据）、
不含 `run-local.sh`，`application.yml` 也没有任何可用默认值，
缺四项环境变量后端直接启动失败；且即使自己装了 MySQL，仓内也没有真实业务库。
运行资产只走线下书面交付（见根目录 `LICENSE` 第五条与 `README.md`）。
如需进一步卡住「拿到全部源码也自建成可运行系统」，可评估引入后端 License 激活门
（方案与优先级记在本地未入库台账，对外交付前必须走 `docs/OFFLINE_DELIVERY_CHECKLIST_2026-10.md`）。

### Q6：「模型供应商」里明明填过 API Key，列表又显示「未配置 / 密鑰已失效」？

**A**：先确认库里有没有值，别怀疑保存链路。`ai_provider.api_key` 是密文入库
（`enc:v1:<keyId>:<base64>`），列表页的 `apiKeyMasked` 由后端现场解密得出：

```sql
SELECT provider_key,
       CASE WHEN api_key IS NULL THEN 'NULL'
            WHEN LEFT(api_key,7)='enc:v1:' THEN 'ENC_V1'
            WHEN LEFT(api_key,4)='enc:'    THEN 'ENC_LEGACY'
            ELSE 'PLAIN' END AS kind,
       CHAR_LENGTH(COALESCE(api_key,'')) AS len, updated_at
  FROM ai_provider ORDER BY id;
```

- 有密文但 `updated_at` 就是你保存的时间 → 数据在，**是解不开**，不是没存。
  后端日志会伴随 `API Key 解密失败…Tag mismatch!` 或「密文由另一把加密密钥写入」。
- 根因几乎总是加密密钥变了：`AI_PROVIDER_CRYPTO_KEY` 未独立配置时，加密密钥等于
  `JWT_SECRET`，轮换签名密钥就顺带销毁供应商密文。
- 处置：① 先按 2.3 配好独立的 `AI_PROVIDER_CRYPTO_KEY` 并重启（启动日志不应再有
  「当前复用 JWT_SECRET」告警）；② 到「模型供应商」逐个编辑，重新粘贴 API Key 并保存
  （旧密文不可逆，没有任何自动恢复手段）；③ 以后轮换 `JWT_SECRET` 不再影响供应商 Key。
- 三态口径：`apiKeyStatus` 0=未配置、1=已配置、2=密钥已失效（需重填）。**2 不等于没配过**，
  看到「密鑰已失效」直接去重填，不要再去查保存接口。

### Q7：切换某种语言后，很多字段名变成英文 / 「翻译统计」显示 100% 但界面仍是英文？

**A**：先跑 `npm run i18n:report` 拿真值，别信翻译统计页的完成率——它的分母只是
`sys_translation` 里已有的记录，**前端静态包里没同步进库的 key 根不在分母里**。

```bash
npm run i18n:report        # 六语真实完成度（静态包 ∪ 库）
npm run check:i18n-mirror  # 后端镜像是否落后于前端真源
npm run check:i18n-zhcn    # 静态简中包结构是否齐备
```

- 报告显示某种语言解析率低、而 `check:i18n-mirror` 报漂移 → 就是镜像腐化（历史事故）：
  跑 `npm run i18n:sync-backend` 后重启后端，再 `npm run i18n:snapshot`。
- 只有 ja/ko/ru 低：属正常未翻完，看机翻额度。启动期会自动按缺口补空（每轮上限 2000 条），
  要快就配 `MYMEMORY_EMAIL` 或在「机翻引擎」里给 `openai` 填可用 Key（见 2.3 与 4.3.2）。
- 繁体界面正常、只有简体中文不对：先查 `locales/zh-CN.json` 还在不在、有没有跟 `zh-TW.json` 对齐，
  简中**没有静态兜底就必然掉英文**（`fallbackLng='en'`）。
- 只有登录页不对（其他页正常）：登录页拿不到数据库语言包（bundle 需登录），只能靠静态包。
  跑 `npm run i18n:gen-preauth` 从库里取既有译文补齐，再 `npm run check:i18n-preauth` 确认。
- 完整根因、修复口径与剩余项见 `docs/I18N_MULTILANG_AUDIT_2026-11.md`。

### Q8：后端启动报 `User 'xxx' has exceeded the 'max_user_connections' resource (current value: 50)`？

**A**：不是代码缺陷，是开发库账号的连接配额被占满——SQLPub 开发版整账号限 50 连接，
且 `wait_timeout=28800`（8 小时）：实例被 SIGKILL，或合盖休眠/断网让 TCP 半开，
服务端侧的会话都不会立即释放，会一直计入这 50 个额度最长 8 小时。
占满期间**任何**新连接都会被拒（连手工诊断客户端也一样报 1226）。

排查顺序（都是只读）：

```bash
cd backend && bash restart-service.sh --status   # 先看是不是起了多个实例
lsof -nP -iTCP:3308 -sTCP:ESTABLISHED           # 本机实际持有的连接
```

- 本机有残留实例：`bash restart-service.sh --stop` 优雅停掉再 `--fast` 重启。
- 本机零连接仍被拒：就是服务端侧残留会话。三条路——① 等回收（`restart-service.sh`
  现在会在池引导期重试 60s，短时占用能自愈）；② 到 SQLPub 网页控制台 kill 本账号空闲会话；
  ③ 上调套餐连接数，或给本地另建一个数据库账号（配额按账号计）。
- 在 MySQL 侧 `SHOW FULL PROCESSLIST` **看不到那 50 个会话属正常**：SQLPub 经本机网关代理，
  会话以 `127.0.0.1` 呈现且只列自己可见的，配额也可能在网关层统计——
  别把「看不到」当成「没占」（2026-12-08 实测）。

已内置的防复发（2026-12-08）：

| 措施 | 位置 |
|------|------|
| 优雅停止等待 10s → 45s（覆盖 Spring 30s + Hikari 关连接），强杀前会明确告警 | `backend/restart-service.sh` |
| 启动失败自动归因（1226 / Access denied / Communications link failure / 库名不存在 / 端口占用） | `backend/restart-service.sh` |
| 本地池调小 `DB_POOL_MAX=8` / `DB_POOL_MIN_IDLE=1`（值只写在 gitignore 的本地文件） | `backend/.env.local` |
| 键名修正 `keepalive-time` / `maximum-pool-size`（此前两者均静默失效，见 2.3） | `application.yml` |
| 池引导期重试 60s，不再为瞬时配额打满直接崩掉启动 | `application.yml` 的 `initialization-fail-timeout` |

---

## 八、维护约定（重要）

> ⚠️ **本文件是换电脑 / 重装环境的唯一参考，务必保持最新。**
> ⚠️ **凭据红线**：本文件受版本控制，禁止写入任何真实数据库口令/JWT 密钥等凭据值，只允许写「位置和类型」（如「见 backend/.env.local 的 DB_PASSWORD」）。
> 原先允许的「本地 Mock 演示口令（MT0001/MT0002）」例外已作废——该登录机制已删除，相应口令不再存在。
>
> 🔓 **凭据泄露处置**：历史旧值不可回收，只能作废旧凭据。
> - [x] SQLPub 开发库口令已于 2026-10-31 轮换（历史里的旧值已失效）
> - 其余待处置项（包括其他凭据的作废进度、历史清洗时机）**不列在本公开文件里**——
>   在公开仓库里逐项标注“哪条密钥现在仍然有效”，本身就是额外的暴露。
>   实况台账存于本地未入库文件 `.qoder/security-followups-2026-10.md`（被 `.gitignore` 忽略，请仓库外备份），
>   流程性要求见 `docs/OFFLINE_DELIVERY_CHECKLIST_2026-10.md` 第七节。

以下场景**必须**同步更新本文件，否则换电脑后前功尽弃：

| 场景 | 需更新的章节 |
|------|------------|
| 修改后端部署地址（本地/生产） | 二、后端服务部署信息 |
| 修改数据库连接（host/库名/账号密码） | 三、数据库部署信息 |
| 修改环境变量（`.env*` 或 `application.yml`） | 二 / 三 / 四 对应章节 |
| 修改登录账号密码 | 六、关键账号与凭据 |
| 更换工具链版本要求（Node/Java/Maven/MySQL） | 五、工具链版本速查 |
| 新增业务模块接入 Mock 降级 | 一、Mock 降级机制（改为命令取真值，不再维护静态表） |
| 更换部署平台或 CI/CD 流程 | 二 / 四 部署信息 |
| 换电脑后验证出的新配置项 | 对应章节 |
| **轮换任何凭据** | 六、关键账号与凭据（只写位置与类型）+ 本节处置台账 |

**自检清单**（每次环境变更后勾选）：

- [ ] 本地后端地址是否最新？
- [ ] 生产后端地址是否最新？
- [ ] 本地数据库连接是否最新？
- [ ] 生产前端地址是否最新？
- [ ] 登录账号密码是否最新？
- [ ] 工具链版本要求是否最新？
- [ ] Mock 降级模块清单是否最新？

**AI 协作约定**：凡是涉及上述变更的任务，AI 在任务结束前会主动询问是否同步更新本文件。

---

Copyright (c) 2026 fengsong7889. All Rights Reserved.
本文档属作者个人所有的专有软件组成部分，未经著作权人书面许可不得使用、复制或再分发。许可条款见仓库根目录 `LICENSE`。
