# AGENTS.md — Agent 操作指南

> 本文件为 AI Agent 和开发者提供项目操作所需的关键信息。
> 版本控制追踪，所有协作者共享。

## 项目概述

MFTB 企业一体化管理平台软件（admin-portal）— 基于 React 18 + Vite 6 + Ant Design 5 的多系统企业管理平台。

> ⚠️ **权属声明**：本仓库为**自然人个人作品，专有许可，保留所有权利**（著作权人：笔名 `fengsong7889`，
> 与 GitHub 账号同名；无公司主体，见根目录 `LICENSE` 第十条）。源代码公开仅供
> 查阅/评审/能力展示，**未授予**使用、复制、修改、再分发或商业化许可。README 与 `LICENSE` 已把
> 这一口径写死；新增源文件必须携带版权头（**只写笔名，不写真实姓名**），模板与硬性要求见 `LICENSE-HEADER.txt`。

## 运行时版本

| 依赖 | 版本 |
|------|------|
| Node.js | 20（CI 固定版本） |
| npm | 随 Node 20 附带 |
| TypeScript | ^5.6.3 |
| Vite | ^6.0.1 |

## 常用命令

```bash
# 安装依赖（必须使用 --legacy-peer-deps）
npm ci --legacy-peer-deps

# 本地开发
npm run dev

# 类型检查（不产出文件）；体量已越过 Node 默认 2GB 堆，
# 如报 exit 134 / heap out of memory，加 NODE_OPTIONS=--max-old-space-size=6144 前缀
npm run typecheck

# 构建（含类型检查）
npm run build:strict

# 构建（跳过类型检查，仅打包）
npm run build

# Lint 检查
npm run lint

# Lint 自动修复
npm run lint:fix

# 运行测试（watch 模式）
npm run test

# 运行测试（单次）
npm run test:run

# 测试覆盖率
npm run test:coverage

# 影响域验证（日常主档位，只跑受影响的测试，见 .qoder/rules/edit-verification.md）
npm run check:affected          # 仅分析并打印推荐命令
npm run test:affected           # 分析并执行（lint + typecheck + 受影响前后端测试）
node scripts/affected-tests.mjs --run --files src/pages/Xxx/foo.ts   # 精确指定本次编辑

# 安全扫描（检测硬编码凭据）
npm run secret-scan

# UI 规范门禁（列表页统计卡片必须在搜索区下方，见 §E.8）
npm run check:stat-order

# 确认弹窗门禁（所有 Modal.confirm 必须带 custom-confirm-modal + 规范图标，见 §B.1/§B.3）
npm run check:confirm-modal

# 依赖边界门禁（公共层不得 import src/pages/**；src/contracts/** 必须是叶子）
npm run check:boundary

# 主题令牌门禁（裸色值棘轮只降不升 + theme.css 深浅令牌齐备 + 排除区未被污染）
npm run check:theme-tokens
node scripts/check-theme-tokens.mjs --report     # 看待人工判定与长尾色值分布
node scripts/check-theme-tokens.mjs --snapshot   # 清理完一批后下调棘轮基线

# 半对门禁（同一 style 块里“一侧令牌、一侧钉裸色”只降不升；裸色计数拦不住它，两侧都裸也是降）
npm run check:halfpair
node scripts/audit-theme-halfpair.mjs --report                     # 看现存半对按文件分布
node scripts/audit-theme-halfpair.mjs --snapshot                   # 已逐处定性后才下调基线
node scripts/audit-theme-halfpair.mjs --baseline /tmp/pre-<目录>   # 本批差分（改前树用 git archive 导出）

# CSS 侧半对门禁（TSX 那个只扫 .tsx；页面级 CSS 的「翻面令牌 + 钉住裸值」由这道守）
# 判据是翻面性（令牌 light !== dark），不是「一侧令牌一侧裸值」——后者会把品牌固定色渐变全误报
npm run check:halfpair-css
node scripts/audit-theme-halfpair-css.mjs --report                     # 按文件列现存半对
node scripts/audit-theme-halfpair-css.mjs --snapshot                   # 逐处定性后才下调基线
node scripts/audit-theme-halfpair-css.mjs --baseline /tmp/pre-<目录>   # 本批差分

# 多语言四道门禁（详见下方「多语言文案三处同步」与「免登界面的静态兜底」）
npm run check:i18n            # 引用完整性 + 插值 + 硬编码棘轮 + 翻译库收录率棘轮
npm run check:i18n-zhcn       # 静态 zh-CN.json 与 zh-TW.json 结构齐备
npm run check:i18n-mirror     # 后端 resources/i18n 镜像 == 前端真源
npm run check:i18n-preauth    # 免登界面（登录页）六语静态兜底齐备

# 新增/修改文案后的固定动作
npm run i18n:gen-zhcn         # 由繁中真源生成静态 zh-CN.json（需 JDK17 + ICU4J，产物入库）
npm run i18n:gen-preauth      # 从库里取既有译文，补全 ja/ko/ru 的免登界面静态文案
npm run i18n:sync-backend     # 把 locales/{zh-TW,en,zh-CN}.json 刷进后端 resources
npm run i18n:snapshot         # 从开发库导出 field_key 快照（check:i18n 的免检名单）

# 六语真实完成度（静态包 ∪ 后端语言包；验收只认这个口径，翻译统计页的分母不含未入库 key）
npm run i18n:report

# gitignore 遮蔽 / 本地凭据副本门禁
# 两件都不会让任何测试变红：① 已跟踪的入库模板被忽略规则挡出 git status 视野；
# ② 本地凭据备份（如 backend/.env.local.bak-<日期>）没被忽略，随时被 git add -A 扫进公开仓。
npm run check:ignore-shadow
node scripts/check-gitignore-shadow.mjs --json    # 机器可读输出
```

## 关键约束

1. **安装必须使用 `--legacy-peer-deps`**：项目存在 peer dependency 冲突，不加此参数安装会失败。
2. **类型检查**：`tsconfig.json` 启用 `strict: true`。CI 先以独立步骤执行全量 `npm run typecheck`（不产出），
   通过后再 `npm run build` 打包——同一次发布不再重复跑两遍 `tsc`。
   本地单命令仍可用 `npm run build:strict`（`tsc && vite build`）。
   ⚠ **仓库体量已越过 Node 默认 ~2GB 堆上限**：裸跑 `npm run typecheck` 会在**同一份代码**上
   间歇性 V8 OOM（退出码 **134**、日志末尾 `FATAL ERROR: ... near heap limit`，而不是 TS 错误行），
   2026-11-04 曾因此打断过 main 的生产部署。本地必要时加
   `NODE_OPTIONS=--max-old-space-size=6144`；CI 已按 runner 内存自动取步骤级上限。
   **堆不够只能上调堆，不得跳过类型检查或放宽 `tsconfig`**；取值/阈值/为何不能提到 job 级
   （会乘到 vitest 多个 fork 上造成「慢=超时」假红）见 `ENVIRONMENT-REFERENCE.md` §4.3.1。
3. **环境变量**：前端 Mock 凭据通过 `.env.local`（已 gitignore）注入，参考 `.env.example`；
   后端运行时凭据（`DB_URL`/`DB_USERNAME`/`DB_PASSWORD`/`JWT_SECRET`）统一放 `backend/.env.local`（已 gitignore），
   参考 `backend/.env.local.example`。**任何受版本控制的文件禁止写入明文凭据**，由 `npm run secret-scan` 拦截。
   环境全貌（后端地址、数据库、工具链版本、换电脑清单）见 `ENVIRONMENT-REFERENCE.md`，
   环境信息变动时必须同步更新该文件（见「参考文档索引 · 环境与运维」）。
4. **路径别名**：`@/` 映射到 `src/`，在 `tsconfig.json` 和 `vite.config.ts` 中同步配置。
5. **员工选择统一用 `EmployeeSelect` 组件**：凡表单中需要选择员工/人员的字段，一律使用
   `src/components/EmployeeSelect.tsx`（`single` 模式单选），禁止使用普通 `<Input>` 文本框。
   （该组件原位于 `src/pages/MeetingManagement/`，已作为「公共层不得依赖业务页面」解环的一部分上移。）
   选项显示格式为 `姓名(工号)` 如 `张三(MF00001)`，数据源为在职员工远程搜索接口。
   **所有选员工的下拉框只显示「姓名 + 工号」，禁止拼部门**（含 `· 部门`、`（部门）` 等形式）：
   部门不能帮助消歧，还会把组织归属批量暴露给任何能打开该页的人。仅当用户明确要求带部门时
   才可展示，并必须在调用处注释说明理由（例：`src/api/employee.ts` 的资产使用人场景）。
   表单需同时存储 `*UserId`（sys_user.id）和 `*UserName`（姓名快照）两个字段，
   通过 `onChange` 写 userId、`onPick` 写 userName 实现双写。
   参考实现：`src/pages/Rdm/ProjectDetail.tsx`（项目基本信息负责人字段）。
6. **权属与版权头**：仓库根目录 `LICENSE` 为**自然人个人作品**的专有许可（保留所有权利，仅授予查阅权）。
   - 新增源文件（`.ts`/`.tsx`/`.java`/`.sql`/`.sh` 等）必须在文件头携带版权注释，
     模板、年份规则、豁免清单见 `LICENSE-HEADER.txt`；Java 版权头必须位于 `package` 声明之前。
   - 修改既有文件时**不得删除**已有版权注释；存量文件的批量补头按模块分批推进，不夹带在业务提交里。
   - 任何对外交付（演示、尽调、客户部署）必须走线下书面协议；**不得**为了方便把
     `backend/.env.local`、真实库结构 dump、密钥等运行资产提交进仓库来「方便对方跑起来」。
7. **Java 编辑器与 Maven 产物必须隔离**：后端是 Maven 多模块项目，JDT LS 与 Maven 默认共用各模块的
   `target/classes` / `target/test-classes`。曾出现 JDT 全量构建删除 Maven 刚生成的内部类，而 Maven 增量编译
   仍判定“无需编译”，最终导致 `bootstrap` 测试出现 7K+ 条 `cannot be resolved` 假错；同一份源码用 JDK 17
   执行 `mvn -B -DskipTests clean test-compile` 可正常编译。
   - 本机工作区 `.vscode/settings.json` 必须保持：
     ```json
     {
       "java.autobuild.enabled": false,
       "java.import.maven.disableTestClasspathFlag": true
     }
     ```
   - `java.autobuild.enabled=false` 防止 JDT 自动/全量构建覆盖 Maven 产物；
     `java.import.maven.disableTestClasspathFlag=true` 用于关闭 JDT 的 test classpath 隔离，避免多模块测试源码
     看不到 test-scoped 依赖和内部模块类。该文件被 `.gitignore` 忽略，换电脑或重建工作区后需手动补上。
   - 出现大规模 Java 解析错误时，先用 JDK 17 执行 `mvn -B -DskipTests clean test-compile` 区分真实编译错误与
     JDT classpath 缓存；Maven 通过后，再执行 `Java: Reload Projects` 或重启 Java Language Server。
     禁止通过删源码、改包名、加通配符 import 或关闭校验来“消除”这类错误。
   - 不要在 Maven `clean`/`compile` 尚未结束时执行 JDT 全量构建；需要编辑器重新解析时优先 Reload Projects，
     而不是 Force Java Compilation。

## 项目结构

> ⚠️ 共享层已拆为 workspace 包：`src/styles/`、`src/components/`、`src/hooks/`、`src/api/`、`src/contexts/`
> **均已不存在**。按旧路径找文件会改错地方（改了不生效，构建读的是 `frontend/packages/` 下那份）。

```
src/                  # 主站壳（legacy 应用）：路由装配 + 尚未拆分的业务页面
├── pages/            # 页面组件（按功能模块分目录）
│   ├── Home/         # 首页工作台
│   ├── Login/        # 登录页（品牌固定样式，不参与主题切换）
│   ├── Portal/       # 企业门户（插画 scene 色板为唯一真源）
│   ├── Recommend/    # 推荐管理
│   └── ...
├── App.tsx           # 根组件（路由配置）
├── app-routes.ts     # 路由组（构建期可被各子应用的 app-routes 替掉）
├── bootstrap.tsx     # ⭐ 唯一装配点：mountApp() 注入 ConfigProvider / 主题 / i18n
└── main.tsx          # 主站入口（只调 mountApp）

frontend/
├── apps/{eam,hr,rdm}/  # 子系统独立工程：各自 index.html + main.tsx（同样只调 mountApp）+ app-routes.ts + pages/
└── packages/           # 共享层（workspace 包），通过别名 @/* 消费
    ├── ui/               # @/components @/hooks @/styles @/assets
    │   └── src/styles/   # ⭐ theme.css（主题令牌层）/ global.css / components.css 真源在此
    ├── platform-client/  # @/api @/contexts @/utils
    ├── i18n/             # @/i18n：5 个语言包 + 全局偏好常量（如 LANGUAGE_STORAGE_KEY）
    └── contracts/        # @/constants @mftb/contracts：契约与常量（叶子包）
```

**入口唯一带来的约束**：四个 `main.tsx` 全部复用 `src/bootstrap.tsx` 的 `mountApp()`，
且 `scripts/build-apps.mjs` 复用同一份 `vite.config.ts`（靠 `VITE_APP_ROOT` 切入口）。
因此全局性改动（主题、Provider、全局样式、`transformIndexHtml` 插件）**只改一处**即对主站与三个子系统同时生效；
反之，禁止在子应用重复装配（会造成两套状态不同步）。

## CI/CD

- **平台**：GitHub Actions → GitHub Pages
- **触发**：push 到 main 分支
- **质量门禁**：lint + typecheck + menu-consistency + dependency-boundary + stat-card-order + confirm-modal + theme-tokens + half-pair-audit + css-half-pair-audit + i18n + ignore-shadow + secret-scan + test（任一失败中止部署）
  本地 `npm run verify` 与 CI 门禁步骤必须跑同一套命令；两边失配由 `scripts/lib/ci-gate-steps.test.mjs`
  双向判红（新增门禁只改一处会被拦下来，不用靠人记）
- **部署**：`actions/deploy-pages@v4`

## 测试

- **框架**：Vitest + @testing-library/react
- **环境**：jsdom
- **配置**：`vitest.config.ts`
- **测试文件**：`src/**/*.{test,spec}.{ts,tsx}`
- **Setup**：`src/test/setup.ts`（localStorage mock、matchMedia mock）

## Lint

- **框架**：ESLint 10（Flat Config；`eslint@10.7.0` + `@eslint/js@10.0.1` + `typescript-eslint@8.65.0`）
- **配置**：`eslint.config.js`
- **规则**：TypeScript ESLint recommended + React Hooks 核心规则 + 显式 `no-dupe-keys`
- **检查面**：`src frontend` 再加 4 个根配置文件（`vite.config.ts` / `vitest.config.ts` /
  `vite-build-meta.ts` / `eslint.config.js`）；`scripts/*.mjs` 仍未纳入，见下方已知偏差
- **已知警告**：现有代码库存在约 620 个 warning（unused vars、any 类型），渐进修复中

> ⚠️ **已知偏差**：typescript-eslint 的 recommended 会故意关掉 22 条它认为「tsc 能报」的核心规则
> （含 `no-dupe-keys`、`no-undef`、`no-unused-vars`）。这个委托前提对不在 `tsconfig.json` 的
> `include` 内的根配置文件不成立，需要按需显式接回。取证命令、完整名单、剩余批次见
> `docs/ESLINT_CONFIG_BLINDSPOT_2026-11.md`。

## MCP 工具使用指引

项目配置了以下 MCP 服务器，按需使用：

| MCP | 用途 | 使用场景 |
|-----|------|----------|
| **github** | GitHub API 操作 | 查看 PR、Issue、提交历史、代码搜索 |
| **Framelink MCP for Figma** | Figma 设计稿解析 | 用户贴出 Figma 链接时，提取设计数据 |
| **context7** | 库文档查询 | 查询第三方库最新 API 和用法 |

约束：不要在没有明确需求时主动调用 MCP；Figma 仅在设计相关任务中使用。

---

# 按需规则文件索引

> 以下强制规范已迁移到 `.qoder/rules/` 目录下的独立文件，按需加载。
> 触发条件匹配时会自动注入，无需每次会话都读取全部内容。

| 规则文件 | 触发条件 | 内容摘要 |
|---------|---------|---------|
| `backend-restart.md` | 启动/重启/停止后端服务 | 后端重启策略、命令选择、验证方法 |
| `edit-verification.md` | 编辑代码后 | 分级影响域验证：L0（变更文件 lint + 增量 typecheck）/ L1（只跑受影响测试）/ L2（提交推送前全量，共享层改动强制升档） |
| `frontend-coding-standards.md` | 编写前端代码 | 架构设计、TypeScript 规范、命名风格、组件库版本 |
| `backend-sql-migration.md` | 编写后端 SQL 或迁移代码 | MySQL 方言约束、迁移文件管理、Java 迁移代码规范、就绪门禁 |
| `frontend-ui-design-spec.md` | 涉及前端界面开发 | 设计令牌、交互样式、新增/编辑/详情/列表界面规范、**列表页统计卡片位置（§E.8）**、反馈提醒、i18n、注释、菜单图标、样式架构、UI 检查清单、禁止清单 |
| `form-page-style.md` | 新增/编辑/详情类表单页面 | 页面头部（橙色渐变动画条 + 返回按钮）、白色 div 模块卡片（禁用 antd Card 彩色标题头）、图标色块配色约定、表单布局（vertical Form、行内配置项标签右对齐）、底部 `.form-footer` 操作按钮 |
| `security-architecture-quality.md` | 前后端开发 | 安全元规则、总原则、开发工作流、前后端规范、数据库设计、API 契约、测试门禁、完成定义、禁止清单、检查清单 |
| `business-data-dictionary.md` | 涉及业务枚举值 | 系统级枚举常量（品牌、业务类型、状态等） |
| `efficient-dev-mode.md` | 涉及界面调整 | 高效开发模式（两阶段交付：先 UI 后 i18n/后端/数据库；**第一阶段仅改 UI 且不跑任何测试/typecheck/lint/门禁，待用户确认界面后第二阶段统一补验证**） |
| `portal-and-workbench.md` | **改企业门户 / 新增或下线业务系统 / 做工作台看板** | 新增系统的 7 件事、插画六条铁律、场景色板表、动效节拍、我的常用 F1~F7、门户验证口径 |

> **高效开发模式·验证时序（用户明确要求，优先级最高）**：凡**仅改前端界面**的调整任务，修改完成后**先不跑任何测试**（单测/typecheck/lint/各类门禁一律跳过），先把界面交用户确认；待用户确认界面无误后，再在第二阶段统一补做测试与验证。此约定优先于 `edit-verification.md` 的即时验证要求（仅针对第一阶段纯 UI 任务）；涉及后端/数据库/共享逻辑的改动仍按 `edit-verification.md` 执行。详见 `.qoder/rules/efficient-dev-mode.md`。

---

## 参考文档索引（非强制规则，按场景查阅）

> 本节只做导航：**强制规范仅指上方「按需规则文件索引」中的 10 份规则**，本节文档不构成门禁。

### 环境与运维

| 文档 | 内容 | 何时查阅 |
|------|------|---------|
| `ENVIRONMENT-REFERENCE.md` | 本地开发环境**唯一参考手册**：Mock 降级机制与已接入模块、后端本地/生产（Sealos）部署、生产 RDS 与 SQLPub 开发库、开发库初始化步骤、前端端口与 GitHub Pages 部署、工具链版本、换电脑必做清单、常见问题速查 | 换电脑 / 重装环境 / 本地起不来 / 改完部署地址、数据库连接或环境变量后需同步维护 |
| `backend/SERVICE-RESTART-GUIDE.md` | 后端重启详细指南（`backend-restart.md` 的下游引用） | 执行后端重启、排查重启未生效 |

> ⚠️ `ENVIRONMENT-REFERENCE.md` 已清理真实数据库凭据（2026-10-31），不再保留任何登录口令值
> （原 `MT0001`/`MT0002` 本地 Mock 演示口令随该登录机制删除而作废）。引用凭据时只写位置和类型，
> **禁止把口令值复制到任何受版本控制的文件、日志或提交信息**；真实环境凭据一律只走环境变量（见「关键约束 3」）。
>
> 🔓 **凭据泄露处置口径**：本仓库是**公开仓**，因此**不在入库文件里逐项记录“哪条凭据尚未作废”
> 或“哪个控制当前缺失”**——那相当于给攻击者一张带优先级的路线图。
> 入库文件只写两件事：**已完成的处置**（避免重复处理）与**流程要求**（必须先关闭内部台账才能扩大公开面/对外交付）。
> 实况台账：本地未入库文件 `.qoder/security-followups-2026-10.md`（被 `.gitignore` 忽略，请仓库外备份）。
> 流程依据：`docs/OFFLINE_DELIVERY_CHECKLIST_2026-10.md` 第七节。
> 处置顺序始终是先**轮换/作废凭据**，后考虑清洗历史；先清历史而密钥仍有效是最坏组合。
>
> 该文件第八节要求：环境信息变动时同步更新本文件。

### 设计与方案文档（`docs/`，全部已入库）

| 文档 | 内容 |
|------|------|
| `docs/design/` | 21 份功能设计方案（AI 助手与对话回收站、员工模块与 Core HR、统一门户分系统权限、RDM 深度测试与体验评估、资产盘点/调拨/异常处置、耗材管理、钉钉 Webhook、MCP 服务、企业级 Agent 路线、安全测试体系 R-24 等）。**新增或改造某模块前，先检索该目录是否已有定版方案，避免与既有决策冲突。** |
| `docs/system-portal/inventory.md` | 统一门户 · 分系统改造的**唯一归属真值**：`sys_menu.system_code` 种子、前端门户卡片、`PermissionAspect` 系统准入判定均以此为准；改归属必须同步本文件与 `SystemCode.java` |
| `docs/qa/rdm-2026-10/` | RDM 深度测试资产：用例 `cases.csv`、缺陷 `defects.csv`、执行记录 `execution.md` |
| `docs/RDM_Batch34_Handoff.md` | RDM 第三、四批改造的进度与交接说明（工作区状态、剩余待办、关键契约签名、安全约束） |
| `docs/ATTENDANCE_FOLLOWUP_2026-10.md` | 考勤假勤系统深度测试后续批次与跟进项 |
| `docs/OFFLINE_DELIVERY_CHECKLIST_2026-10.md` | **线下交付包清单与操作规程**：交付分级（L1 只读演示 / L2 本地可运行 / L3 私有化）、环境变量矩阵（由 `application.yml` 实测导出）、schema dump 与脱敏红线、交付前检查表、交付台账模板。⚠️ 只写流程与要求，**不写未关闭缺口的实况**（见第七节）。任何对外交付必须先走本规程 |
| `SECURITY.md` | 对外安全政策：授权测试边界（未授权不得碰生产实例）、漏洞报告渠道与响应预期、**已实施安全控制清单**、例外登记口径 |
| `docs/code-comment-audit_2026-10.md` | 代码注释覆盖度审计与例外登记 |
| `docs/ESLINT_CONFIG_BLINDSPOT_2026-11.md` | ESLint 与 tsc 对根配置文件的**委托空档**：重复别名键为何能长期存活、typescript-eslint 关掉的 22 条核心规则名单、一次错误结论与失效对照组的复盘、剩余批次路线。改 lint 面 / 排查「规则查出来不报」前先读本文件 |
| `docs/AUTHORSHIP_EVIDENCE_CHECKLIST_2026-10.md` | **权属锚定与软著登记操作清单**：笔名 `fengsong7889` 与自然人本人的证据链怎么建（提交身份修正、`.mailmap`、首次发表存证、登记材料与鉴别样本、历史重写前的 4 个影响面）。凡涉及权属/署名/登记的变更需同步本文件与 `LICENSE` 第十条 |
| `docs/HOME_REQUEST_STORM_2026-10.md` | 首页请求风暴与自动写库的**独立立项记录**：修复前后实测数据表、dev/prod 与 StrictMode 的**判读口径**、`agent/status` 合并接口等剩余待办。**复测首页或任何取数/限流类改动前先读本文件第二节**，否则会误把 StrictMode 双调用当成缺陷；对「不应该发生」型断言必须先做变异验证。 |
| `docs/I18N_MULTILANG_AUDIT_2026-11.md` | 多语言链路的**审计与修复事实记录**：简体中文大面积回退英文的根因（后端语言包镜像腐化 + zh-CN 无静态兜底 + 门禁不查收录率）、六语真实完成度、新增文案的固定同步动作与顺序、启动期全量同步的实测耗时与发布窗口影响、**剩余项（ja/ko/ru 机翻额度、登录页外语等）**。凡改动 i18n 链路、机翻、语言包镜像或重新评估多语言完成度，先读本文件。 |

### 本地工具文档（未入库，仅本机有效）

| 文档 | 说明 |
|------|------|
| `.qoder/REPOWIKI-GUIDE.md` | Repo Wiki 自动更新系统使用指南 |
| `.qoder/DEPLOYMENT-SUMMARY.md` | Repo Wiki 自动更新系统的部署总结 |

> `.qoder/` 下**只有 `rules/` 已纳入版本控制**，其余（`scripts/`、`temp/`、`logs/` 等）均为本机资产。任何 CI 门禁、`npm script`、GitHub Actions 步骤**都不得依赖 `.qoder/` 下未入库的文件**，否则会导致 CI 恒失败。

---

# 核心强制约束（每次任务必须可见）

## 0. AI 强制元规则

1. 每次开发前，必须先读取本文件 `AGENTS.md`。
2. 如果本文件不存在，必须先创建或要求用户创建，不得直接开始开发。
3. 每次会话开始，AI 必须回复："已读取 AGENTS.md，并遵守。"
4. 每次需求开发前，AI 必须先输出以下内容，未输出不得修改代码：
   - 变更影响：前端、后端、数据库、API 契约
   - 安全边界与校验点：前端 UX 校验、后端安全校验、数据库约束、权限矩阵、租户/资源归属
   - 测试计划：单元、集成、契约、安全、并发/幂等
   - 回滚方案：代码、数据库、配置
5. **涉及前端 UI/交互/样式/提醒时**，必须额外阅读并遵守 `.qoder/rules/frontend-ui-design-spec.md`；开发完成后必须对照 §L「前端 UI 检查清单」逐项自检。
6. AI 不得删除、弱化、绕过以下内容：
   - 输入校验、鉴权、权限检查、租户隔离、审计日志
   - 数据库约束、索引、事务、迁移、备份策略
   - 测试、安全扫描、CI 门禁、安全头、限流
   - **前端 UI/UX 强制规范**（设计令牌、按钮语义、Modal 二次确认、列配置、分页规范、i18n 同步、操作记录模块等）
7. 优先级：安全 > 正确性 > 可维护性 > 性能 > 代码风格。
8. 不确定时默认拒绝，先询问，不得猜测后放行。
9. 发现密钥、token、密码、连接串时，只报告位置和类型，不得回显完整值。
10. 任何例外必须记录：原因、风险、补偿措施、负责人、到期时间。
11. 本规范与用户即时指令冲突时，以安全优先，并明确说明冲突点。

---

## 通用禁止清单

AI 禁止：
- 把前端校验当安全边界。
- 信任前端传的 userId、role、tenantId、price、amount、status、stock、permissions。
- 硬编码密钥、token、密码、连接串。
- 拼接 SQL、命令、模板、动态表名/列名。
- 使用 eval、innerHTML、dangerouslySetInnerHTML、v-html 而不净化。
- 关闭 CORS 限制、CSRF、CSP、限流、审计。
- 明文密码、弱哈希、JWT none。
- 金额用 float。
- 无外键、无唯一、无检查约束。
- 直接手动改线上数据库。
- 删除或弱化测试、校验、权限检查。
- **仓库权属声明**：`LICENSE`、`README` 版权声明与源文件头版权注释（见「关键约束 6」与
  `LICENSE-HEADER.txt`）。以「反正代码是公开的」为由移除或改写权属声明，属违约而非整理。
- 未评估新增依赖。
- 日志打印敏感信息。
- 错误返回堆栈、SQL、内部路径。
- **列表页把统计卡片放在搜索区上方**（见下方「列表页统计卡片位置」）。
- **用 `Tooltip` 承载多句/长文本的字段或规则说明**（白底无层次、移开即消失，阅读体验差）；此类说明必须改用 `HelpPopover`（见下方「问号/提示说明规范」）。
- **同一系统内多个菜单使用重复图标**（父子、兄弟之间都不行；见下方「菜单图标唯一性规范」）。

---

## 列表页统计卡片位置（前端 UI 强制规范）

> 详细规则：`.qoder/rules/frontend-ui-design-spec.md` §E.8；卡片视觉样式：§B.7。
> 背景：历史上部分菜单（如领用资产、用车台账、用车办理）把统计卡片放在搜索区上方，
> 导致用户先看到未过滤的全量数字、改条件后数字才变，容易误读。已统一修正。

**所有带搜索/筛选区的列表菜单，固定自上而下顺序：**

```tsx
<div className="content-area">
  {/* 加载失败 / 页面说明横幅 */}
  <div className="search-section">{/* 查询条件 */}</div>
  {/* 统计卡片 —— 必须在搜索区下方 */}
  <div className="action-section">{/* 导出 / 新增 / 列配置 */}</div>
  <Table ... />
</div>
```

**强制约束：**
1. 统计卡片必须在 `.search-section` **之后**、`.action-section` **之前**；禁止置于搜索区上方，也禁止插在操作区与表格之间。
2. 卡片口径必须跟随搜索条件：取数时传入当前 filters，禁止单独发一次不带条件的统计请求。
3. 条件变更时通过容器 `key`（口径快照）重新触发计数动画。
4. `<Alert type="error">`（加载失败）与 `<Alert type="info">`（页面说明）横幅仍留在搜索区上方，它们不属于统计卡片。
5. 参考实现：`src/pages/Consumable/Report/index.tsx`（消耗统计）。

自检：`npm run check:stat-order` 扫描列表页，统计卡片渲染在搜索区之前则报告并阻断。

---

## 列表页字段配置可自由排序（前端 UI 强制规范）

> 详细规则：`.qoder/rules/frontend-ui-design-spec.md` §E.3。
> 共享实现：`frontend/packages/ui/src/components/TableColumnConfig.tsx` + `frontend/packages/ui/src/hooks/useColumnConfig.tsx`。
> 背景：抽屉保留「頭部鎖定區域／非鎖定區域／尾部鎖定區域」三区外观，但旧实现里非锁定区只有字段行本身是 drop 目标，
> 容器空白处（以及本区无字段时）完全没有落点，导致锁定字段实际上拖不进自由区——用户感知为「排名/操作不能移动」。
> 已修复：保留三区外观，只补齐跨区拖拽能力。**不得为了放开排序而改掉三区外观或改成每行下拉选择器。**

**所有列表页的「表格字段設置」必须能让任意字段参与自由排序（含排名、ID、操作列）；锁定只能是可以解除的默认值，不能是硬限制。**

```tsx
// 页面只声明「默认布局」：locked 是默认固定端，用户可拖进非锁定区解除
const { configComponent, applyConfig } = useColumnConfig('page-key', columnMeta, [
  { key: 'rank', visible: true, locked: 'head' as const },
  { key: 'action', visible: true, locked: 'tail' as const },
])
```

**强制约束：**
1. 三区外观保留（頭部鎖定／非鎖定／尾部鎖定），但必须支持把锁定字段拖进非锁定区：落点命中即 `locked = null`。
2. **非锁定区容器本身必须是 drop 目标**：空白处（及本区无字段时）可放置，拖到末尾即追加到自由区最后；
   拖拽经过时要给容器级反馈（`.tcc-zone-drop-end`），让用户看出空白处也是落点。
3. 每个锁定字段行保留 ×「解除鎖定」按钮，作为拖拽之外的第二个出口；`locked` 仅表示默认贴哪一侧。
4. 子项与区域容器的事件必须 `stopPropagation`，否则同一次 drop 会被处理两次，落点被子项或容器互相覆盖。
5. 页面不得自行实现列配置或另造组件；`defaultConfig` 只用来给定默认顺序与默认固定端。
6. 兜底不得删：可见列少于 2 列时 `useColumnConfig` 仍回退默认配置；存量本地配置（含旧 `locked` 值）必须继续生效，
   不得因改动丢用户的排序与显隐。
7. 参考实现：`src/pages/TrafficSandbox/MerchantScoreInsight.tsx`（商家權重分）。

自检：`frontend/packages/ui/src/components/TableColumnConfig.test.tsx`（三区外观仍在、锁定字段可拖入非锁定区并解除锁定、
空白处落点可拖到末尾、× 解除锁定、事件不双处理）+ `frontend/packages/ui/src/hooks/useColumnConfig.test.tsx`（存量配置合并口径）。

---

## 列表内可点元素色彩统一（前端 UI 强制规范）

> 详细规则：`.qoder/rules/frontend-ui-design-spec.md` §B.1.1。
> 背景：商家权重分「綁定瀑布流」的 `+N` 展开入口被做成描边胶囊，与同一行右边的「詳情」不是同一套颜色，
> 用户无法从颜色判断哪些东西能点。已统一为操作列同一套色彩语言。

**表格单元格内一切可点元素（操作列按钮、展开入口如 `+N`、行内链接文字、可点击图标）必须与操作列同色：
静态品牌橙 `#E8720C`，鼠标移入变 `#F59432` + 浅橙底 + `scale(1.05)`。**

**强制约束：**
1. 实现只能用 `<Button type="link" size="small">`，让全局 `.ant-table .ant-btn-link` 规则生效。
2. 页面自有 CSS 只允许补**形态与布局属性**（`border` / `border-radius` / `padding` / `flex-shrink` / `font-weight`），
   **不得**重写其 `color`、`background`、`box-shadow` 或 hover 文字色；需要描边时选择器叠到
   `.ant-table .ant-btn-link.<自己的类>` 一级，才能覆盖全局的 `padding`/`border-radius`。
3. 描边只能取**同一主色的透明度阶**（如 `rgba(232,114,12,0.35)`，hover `rgba(245,148,50,0.65)`）；
   禁止用实心块、渐变底或新色相来“突出可点”；要提示可点，用描边/尖角（如 `+N ▾`）+ 上述 hover 变色。
4. 同一行/单元格内不得出现两种橙色的可点元素；危险操作仍用 `danger`（`#FF4D4F` / hover `#FF7875`）。
5. 参考实现：`src/pages/TrafficSandbox/MerchantScoreInsight.tsx` 的 `.organic__wf-more`（只加描边与布局，文字色全继承）。

自检：`src/pages/TrafficSandbox/OrganicScorePages.test.tsx` 断言展开入口 `className` 同时含 `ant-btn-link` 与页面自有类，
且只校内容（`+N ▾`），不校颜色。

---

## 配置参数单位置于输入框后方（前端 UI 强制规范）

> 背景：相似推荐引擎与全局标签衰变页曾把单位写进字段标签（「同商家統計窗口（小時）」「停留時長門檻（秒）」），
> 行内布局的固定标签列宽会把括号裁掉半个，且标签长短不一导致跳行对不齐。投流广告已采用单位后置，现升级为全局约定。

**所有带单位的配置参数，单位一律置于输入框后方，禁止写进字段标签（label）。**

```tsx
// ✅ 单位在控件右侧：标签短而齐整，括号不会被列宽裁切
<Form.Item name="merchantFreqHours" label="同商家統計窗口" layout="horizontal">
  <InputNumber min={0.5} max={24} precision={1} suffix={<span className="traffic-config__unit">小時</span>} />
</Form.Item>

// ❌ 单位进标签：被固定列宽裁切，且破坏跳行对齐
<Form.Item name="merchantFreqHours" label="同商家統計窗口（小時）" ... />
```

**强制约束：**
1. 字段 schema（`NUMBER_FIELDS` / `TRAFFIC_FIELDS` / `TAG_DECAY_FIELDS` / `OverrideField` 等）把单位独立成 `unit` 字段，
   `label` 只写参数名；渲染处统一用 `suffix` 输出，校验文案用 `${min}–${max} ${unit}` 拼接。
2. 首选 `suffix`（单位贴输入框内侧右方，与投流广告一致）；`addonAfter`（灰底外挂）只允许出现在必须保留
   `addonBefore` 前缀文案的控件上，新建页面不得用它当默认。
3. 单位文字取弱化令牌（`--text-3`）+ 12px，不引入裸色；单位不算入参数名的一部分（i18n 抽取时归入 unit 字段）。
4. 行内（horizontal）字段组的标签列必须与控件**垂直居中**：`.ant-form-item-row { align-items: center; }`，
   不得让标签置顶（antd 默认 `label { height: 32px }` 被覆写为 `auto` 时就会置顶错位）。
5. 参考实现：`src/pages/Recommend/TrafficAlgorithmConfig/sections.tsx`（`Fields` 的 suffix 渲染与行内居中）、
   `src/pages/Recommend/SimilarRecommendationConfig/prototype.ts`（`NUMBER_FIELDS` 的 `label/unit` 拆分）。

自检：`grep -rn "label=\"[^\"]*（[次天秒小時分钟%）\"]" src/pages` 与元组式 `['xxx（单位）', min, max]` 均应为空；
广告配置界面里单位一旦出现在标签中即为违规。

---

## 问号/提示说明规范（前端 UI 强制规范）

> 背景：历史上大量「字段释义 / 算法口径 / 规则说明」直接用 antd `Tooltip` 承载多句长文本，
> 呈现为白底无层次的一大段字，且鼠标一移开就消失、无法停留滚动，阅读体验很差
> （典型如进店领券「力度计分档位」问号）。已统一改为结构化弹出说明。

**凡是「问号 / 信息图标」承载的解释性说明，一律使用共享组件 `HelpPopover`（`src/components/HelpPopover.tsx`），禁止再手写 `<Tooltip><QuestionCircleOutlined/></Tooltip>` 塞长文本。**

`HelpPopover` 统一为「点击图标 → 结构化 Popover」：有标题、有语义分区、可停留滚动。三种用法：

```tsx
import HelpPopover from '@/components/HelpPopover'   // 或相对路径

// 1) 简单释义：给一个标题 + 一段文字（\n 可分行）
<HelpPopover title="API 兼容" ariaLabel="API兼容说明"
  content={'决定调用协议：openai / anthropic / gemini。\n管理后台据此转发到对应 SDK。'} />

// 2) 结构化说明：content 传 HelpSection[]，按 tone 渲染带色分区卡（neutral/info/warn/danger/success）
<HelpPopover title="力度口径说明" ariaLabel="力度口徑說明" placement="bottomRight" width={400}
  content={[
    { tone: 'warn', body: '計價基數 = max(B, T)。' },
    { tone: 'info', label: '門檻 ≤ 客單價', body: '力度 = D ÷ B' },
    { tone: 'danger', label: '只用 D ÷ B', body: '空轉券會拿滿力度分' },
  ]} />

// 3) 自定义触发节点（如把一个 Tag 变成说明入口）：传 children
<HelpPopover title="策略匹配順序說明" ariaLabel="匹配顺序说明" content="…">
  <Tag>匹配順序…</Tag>
</HelpPopover>
```

**强制约束：**
1. 说明文字**超过一句**或含「定义 + 原因/后果」结构的，必须用 `HelpPopover`，禁止 `Tooltip`。
2. 分区 `tone` 只能取 `neutral/info/warn/danger/success`，其底色/描边/强调色已在组件内映射到 §A.1 设计令牌，禁止在调用处再写新色值。
3. `ariaLabel` 必填（供读屏与测试定位）；文案遵循繁中规范。
4. **保留 `Tooltip` 的正当场景**：表格单元格截断悬浮、按钮的单一动作提示（affordance hint）等短提示仍可用 `Tooltip`；本规范只约束「解释性长文本」。
5. 参考实现：`src/pages/Recommend/CouponScorePanel.tsx`（力度口径，结构化分区）、`src/pages/AiModelList/AiModelEdit.tsx`（字段释义，标题+正文）。

自检：`python3 scripts/scan-help-tooltips.py src` 扫描「长说明型 `Tooltip`」候选，命中数应持续下降；新增解释性问号必须走 `HelpPopover`。

---

## 广告购买与推广金币种规范（强制）

1. 广告与推广金新交易使用服务端已授权交易地区的真实币种：CN→CNY、MO→MOP、US→USD；语言不决定币种。现有历史账本和定价仍为 MOP/MO，不兑换、不复制旧价格改标本币；未完成全链路与约束验收前保持 legacy_mop，非 MOP 新交易不得开放。
2. 购买报价使用真实交易币种；订单、退款、审批、批次和流水使用原单据币种快照，不由当前顶栏地区重标。金额保留分位，后台账户及购买余额显示币种；APP 商家端推广金余额、账户卡片及收支流水仅显示数字，此例外不扩展到广告售价、订单应付/实付或退款。
3. 广告购买页订单结算中的推广金余额统一命名为 **虚拟推广金总额(含赠送)**（繁体：**虛擬推廣金總額(含贈送)**），读取 `virtualBalance`，不以实收余额替代；未取到余额显示 `--`，不伪造余额。
4. 新增广告复用 `frontend/packages/contracts/src/money.ts`、共享 MoneyAmount/MoneyAmountInput 与统一 BillingCurrencyProvider；新调用显式绑定币种，`adCurrency.ts` 仅作为命名明确的历史 MOP 兼容层。账户按集团+品牌+币种隔离，汇总分币种，库存仍共享原物理资源；未知币种或缺失快照显示 `--` 并拒绝新交易。文案使用 `adSales.promoBalance`，回归覆盖购买、支付、订单和账户，禁止只修某一种广告。
5. 购买页业务频道必须受入口业务线约束：外卖到家只显示美食外卖/超市百货，团购到店只显示团购到店；候选频道与定价方案都要过滤。前端过滤不替代后端权限、门店/集团归属与频道校验。

---

## 商家端 APP 跨页面设计一致性规范（前端 UI 强制规范）

> 商家端 APP 是一个统一产品，用户不会区分「这是投流页」或「那是时段推荐页」。相同设计语义在不同页面出现时，必须是同一套组件、同一种视觉和交互，禁止各页自行复制后微调。

**强制约束：**
1. 新增标签、徽标、日期选择、日历、Toast、底部面板、结算栏等通用设计前，先检索 `src/pages/AppPreview/` 是否已有可复用实现；已有实现必须直接复用。
2. 同一组件跨页面使用时，字号、字重、颜色、图标尺寸、间距、圆角、选中态和交互反馈必须完全一致。禁止在调用页用局部 CSS 覆盖共享组件样式。
3. 确实需要不同形态时，只在共享组件中增加语义化 `variant` / `size` 参数，并补充对应样式与测试；禁止复制一份组件或 className 后单独改样。
4. 限时折扣统一使用「时钟图标 + 限時 + 折数」徽标并置于卡片右上角；具体日期必须带日历图标和「優惠期」语义标签，禁止展示无说明的裸日期。
5. 折扣徽标、优惠期标签等共享实现由 `MerchantDiscount` 统一提供；日期区间由 `MerchantDateRangeSheet` 统一提供；壳内提示由 `useAppToast` 统一提供。业务页面只负责传参，不另写一套。
6. 每次 APP UI 改动必须至少对照两个不同业务页面自查：相同标签、日期、提示、按钮和卡片是否同组件、同字号、同间距、同交互；发现不一致优先收敛共享实现，不做单页补丁。

自检：前端 UI 检查清单增加「跨页面同设计一致性」一项；共享组件改动按共享层影响域执行 L2 验证。

### 广告购买闭环一致性（全部广告类型强制）

1. 无敌星星、盘活复苏、新店广告、时段推荐、投流广告、人氣商家、金字招牌及后续新增广告，购买成功统一进入 `nav.ts` 的 `success` 屏幕，由 `MerchantAdResult` 渲染。禁止业务页复制成功模板或自由添加成功操作。
2. 文案唯一真源为 `adCatalog.ts` 的 `MERCHANT_PURCHASE_TEXT`：选购页及进入确认层的按钮固定「確認訂單」，确认页最终按钮固定「確認購買」，成功标题固定「購買成功」；准备／提交状态为「準備中…／提交中…」。不得各页改为抢购、预览订单、确认并购买、确认并下单等变体。
3. 成功摘要固定顺序：订单编号、推广门店、推广方案、结算结果。实付及赠送抵扣取服务端成交 `AdOrder`，不得拿前端试算金额充当实付；缺值显示 `--`，不伪造零。新店只显示抵扣天数，不显示金额、业务频道或统一赠送有效期。
4. 抵扣单位遵循真实业务：新店／盘活按天，时段推荐按日期时段数量，投流不得把曝光数量写成天数；没有服务端确证数量时不得推算。编号保留真实前两字母＋数字末四位，中间无省略号。
5. 成功卡片只留等宽「查看訂單」（橙色主按钮）和「繼續購買」（灰色描边），不得加「完成」。查看本笔订单，继续同类型选购；只清理本次日期、格子和抵扣输入，保留门店、品牌及仍有效方案，重新执行既有库存／余额读取。
6. 成功导航移除已成交确认／购物车节点，保留推广目录作为返回入口；从订单详情返回不得落到能重新提交旧订单的确认页。不得因此删除原有前置校验、库存锁定、鉴权、赠送扣减或防重逻辑。
7. 成功页下方其他推广方式只消费首页本次会话已加载的真实目录，按门店、品牌、业务入口、团购推广对象隔离且不落盘。最多 4 种、每种一卡、排除刚购类型；无匹配快照／无候选／加载失败则隐藏，不影响成功卡片。不得伪造价格、库存、赠送额度或冒称个性化推荐。
8. 首页与推荐区共用 `MerchantAdCard` 的 normal／compact 形态，页面不得覆盖共享样式。新增广告类型必须纳入成功页、按钮文案、成交真值、推荐隔离与返回防重的参数化回归；按两阶段时序，界面确认后统一补 i18n 与 L2 验证。

### 广告购买确认订单界面一致性（全部广告类型强制）

1. **结算字段术语统一**：所有广告确认订单的结算金额统一命名 **應付金額**，禁止出现「預估應付」「預估金額」「實付總額」等同义变体。
2. **梯度折扣格式统一**：已达标时固定为 `梯度折扣（已享 X 折）` + 右侧 `- MOP 优惠金额` 同行展示；未达标时右侧显示 `再買 X 天可享 X 折優惠`；未配置时统一显示 `無`。
3. **多维度优惠逐行展示**：时段优惠、标签优惠、梯度折扣等不同优惠维度必须分别列出各自减免金额；同一维度存在多组且折扣率不同时按组分行，禁止用一个统一折扣率概括。
4. **赠送类型白名单**：仅新店广告（`new_store`）、盘活复苏（`revival`）、人气商家（`popular_merchant`）、金字招牌（`golden_signboard`）、投流广告（`traffic_ad`）支持赠送。其余广告不得渲染赠送抵扣模块，也不得向下单请求传递 `giftDays`。
5. **禁止支付方式切换**：确认订单不得出现「支付方式」Tab 或切换按钮。支持赠送的广告直接展示赠送抵扣卡片／输入框，商家同时有推广金与赠送时由推广金自动补足差额。
6. **空状态与余额层级统一**：赠送可用数为 0 时不显示「0」和不可操作输入框，统一显示 `無`；「我的賬戶餘額」必须与本次应付结算分区展示，不得把账户余额混入应付金额段落。
7. **新增广告强制参照**：新增广告购买页必须复用 `AdOrderDiscountRow`、`AdPromotionBalanceNote` 等共享实现，不得自行发明新样式、新术语或新空态；涉及确认订单的改动至少对照两个不同广告页面自查，并补充对应回归用例。不一致即视为 bug。

---

## 菜单图标唯一性规范（前端 UI 强制规范）

> 背景：人工智能系统曾出现「總覽（一级分组）/ 平台總覽 / 助手總覽」三处同用 `DashboardOutlined`，
> 侧边栏三个相同图标叠在一起，用户无法靠图标区分层级与入口。已统一收敛为全系统不重复。

**同一业务系统内，所有菜单图标（一级分组、二级目录、叶子页面）必须互不重复**，含父子之间；不同系统之间允许复用。

**强制约束：**
1. 新增或调整菜单时，先核对该系统已用图标，再选图标；禁止复用本系统任何层级已用的图标名。
2. 图标名必须是 `frontend/packages/ui/src/components/MenuIcon.tsx` 注册表内已登记的组件；
   需要新图标时同步在注册表补登记（import + `ICON_COMPONENTS` 两处），否则侧边栏图标渲染为空。
3. 图标语义要贴切菜单职责（如「助手總覽」用 `RobotOutlined`、「費用預算」用 `DollarOutlined`），禁止随机填充。
4. 菜单图标真值写在启动期种子/布局初始化器（如 AI 系统的 `AiMenuLayout`），由启动幂等 upsert 校正存量库，
   不得只靠手工改库或新增一次性迁移脚本。

自检：`AiMenuLayoutTest.全系统菜单图标不得重复`（AI 系统启动期静态断言）+ `npm run check:menu-consistency`（图标注册表门禁）；
其它系统新增菜单时按本规则人工核对，后续可纳入统一门禁脚本。

---

## 多语言文案三处同步（前后端强制规范）

> 背景：一次新增文案会同时落在三个位置，其中两个靠手工维护就会漂移。
> 2026-11-05 实测：后端 `resources/i18n/zh-TW.json` 镜像只有前端真源的一半（8007/16044），
> 导致切换简体中文后约一半字段直接回退英文；而「翻译统计」页的分母只算库里已有的记录，
> 六语全部显示 100%，`npm run check:i18n` 也全绿——没有任何环节报警。

**一种文案三个家，改动后必须同步到齐：**

| # | 位置 | 怎么同步 | 不同步的后果 |
|---|------|---------|-------------|
| 1 | `frontend/packages/i18n/src/i18n/locales/zh-TW.json`（**真源**）+ `en.json` | 手写 | 繁中/英文界面直接缺文案 |
| 2 | 同目录 `zh-CN.json` | `npm run i18n:gen-zhcn`（ICU4J 繁→简，与后端同算法） | 简体中文登录页与未入库 key 全回退英文 |
| 3 | `backend/modules/legacy/src/main/resources/i18n/{zh-TW,en,zh-CN}.json` | `npm run i18n:sync-backend` | `sys_translation` 永久缺这批 key，ja/ko/ru 无从译起 |

**强制约束：**
1. 后端镜像是**只读副本**，禁止直接编辑；它由 `npm run i18n:sync-backend` 生成，
   `npm run check:i18n-mirror` 要逐字节一致，CI 拦住。后端启动同步器只读它、不读前端目录。
2. `zh-CN.json` 是入库产物，禁止手改；重新生成需要 JDK 17 + ICU4J（取本地 Maven 仓库，
   可用 `ICU4J_JAR` 指定）。算法必须与后端 `TranslationServiceImpl#convertToSimplifiedChinese` 一致，
   否则会出现「库里一个样、界面上另一个样」。
3. 静态包优先级高于数据库语言包（注入时 `overwrite=false`）：繁中/简中/英文 UI 文案以
   **前端真源为准**，`sys_translation` 只负责菜单名/业务字段等静态包里没的 key。
   因此在翻译工作台改 zh-TW/en/zh-CN 对已入静态包的 key 不会生效，要改文案请改前端。
4. 启动同步器对 `source='sync'` 且非 `menu.*` 的字段按镜像回填；`manual` 字段、`menu.*` 字段
   （真源是 `sys_menu`）、以及**工作台里人工修订过的字段**只补空坑、不盖现有值。不得为了「同步干净」去掉这层保护。
5. 新增语言必须同时：在后端「多语言配置」注册（写入 `sys_language`）+ 补机翻引擎/额度；
   只在前端 `SUPPORTED_LANGUAGES` 加代码而不入库，等于新增一个只会显示英文的语言。
   反过来，要让**登录页**也能选这门新语言，还得同时具备：进 `SUPPORTED_LANGUAGES`
   + 有对应静态兜底包（或至少 `login.*` 有译文）。登录页下拉只列 `SUPPORTED_LANGUAGES`，
   因为 `/translations/languages` 需要登录、登录前拿不到真值；铺全量候选会造出
   「选中了、也存了、但界面不切换」的死选项（`applyLoginLanguage` 只会对 SUPPORTED_LANGUAGES
   里的代码真正切语言）。「语言管理」与「翻译工作台」里的 60 种候选不受此限制——那是给
   管理员注册新语言用的，本来就该给全量。

自检：`frontend/packages/i18n/src/i18n/index.test.ts`（zh-CN 静态包齐备与优先级口径）
+ `backend` `TranslationMirrorSyncTest`（镜像同步的插/改/跳过判定）
+ `npm run check:i18n-zhcn` + `npm run check:i18n-mirror` + `check:i18n` 的「翻译库收录」棘轮。

---

## 免登界面的静态兜底（前后端强制规范）

> 背景：`/translations/bundle` **需要登录**才能访问（不在 `SecurityConfig.WHITE_LIST`），
> 所以登录页的文案**只能来自前端静态包**。ja/ko/ru 的静态包当初只覆盖门户文案，
> 一条 `login.*` 都没有——日语界面下打开登录页，工号/密码/登录按钮整片英文。
> 库里其实早有译文，只是没进静态包（这一步不耗机翻额度）。

**规则：未登录能被渲染的界面，它引用的每个 key 必须在六份静态包里都有非空值。**

1. 免登界面清单写在 `scripts/i18n-preauth-locale.py` 的 `PREAUTH_SURFACES`。
   **新增免登页（登录、签署页、看板开放页等）必须同步登记**，否则该页又会回到
   「静态包没覆盖 + 拿不到语言包 = 整页英文」的老路。清单里的路径不存在时脚本直接报错，
   不会静默少扫。
2. `npm run check:i18n-preauth`（CI 必跑）：不连数据库，只校六份静态包。缺哪个、
   是哪种语言，会逐条列出。
3. `npm run i18n:gen-preauth`：以开发库 `sys_translation` 为上游写 `locales/{ja,ko,ru}.json`。
   所有权划分：**库里非空 → 以库为准（静态跟库修正）；库里为空而静态有值 → 保留手写值**
   （门户那批手写文案不会被库里空值洗掉）；两边都空才用 `MANUAL_TEXTS` 兜底。
   反过来说：在「翻译工作台」改完这批 key 的 ja/ko/ru 后，**必须重跑本命令**才能在登录页生效
   （静态包优先级高于数据库语言包）。库里也没有的，归入「仍缺」清单。
4. 库里没有、又属于**无歧义安全提示/品牌读屏标签**的极少数条目，可以进脚本的
   `MANUAL_TEXTS` 手写兜底；必须标注待业务复核，且**不回写数据库**——覆盖率因此不会虚高。
   业务类文案一律不允许走这条路（不能编造）。
5. 登录页语言下拉只列 `SUPPORTED_LANGUAGES`，不铺全量 `LANG_INFO`：
   未进去的语言选了也不会生效（`applyLoginLanguage` 有守卫），属于死选项。

自检：`npm run check:i18n-preauth` + `scripts/i18n-preauth-locale.py --keys`（看免登 key 清单）。

---

## 增量审计规则

- 后续审计只做增量审计 + 门禁抽查，不再每次全面修复。
- 新增代码必须符合本规范。
- 历史问题按修复路线图分批处理。
- 每次 PR 必须自检本规范。
- 每次前端 PR 必须自检 `.qoder/rules/frontend-ui-design-spec.md` 的 §L「前端 UI 检查清单」。
- CI 必须拦截高危问题。
- 每次线上事故必须反补规则、测试和门禁。
- 每次 UI 规范例外必须记录并设定到期时间。

---

Copyright (c) 2026 fengsong7889. All Rights Reserved.
本文件与仓内全部自有代码属作者个人所有的专有软件，仅按根目录 `LICENSE` 授予查阅权。
