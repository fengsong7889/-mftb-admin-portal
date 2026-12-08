#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# 后端服务增量重启脚本 (restart-service.sh)
# ─────────────────────────────────────────────────────────────────────────────
# 用途：根据变更类型选择最快的重启方式，避免每次全量编译
#
# 用法：
#   bash restart-service.sh              # 自动检测变更类型，选择最优重启方式
#   bash restart-service.sh --fast       # 仅跑已有 JAR，不编译（跳过编译阶段）
#   bash restart-service.sh --rebuild    # 重新编译 + 跑 JAR（代码变更后）
#   bash restart-service.sh --full       # 等同于 run-local.sh（mvn spring-boot:run）
#   bash restart-service.sh --stop       # 仅停止后端服务
#   bash restart-service.sh --status     # 查看后端运行状态
#
# 决策树：
#   纯 Java 业务逻辑变更（Service/Controller/DTO 等）→ --rebuild
#   pom.xml / 依赖 / 配置文件变更                     → --rebuild（必须重新编译）
#   未变更 / 仅重启调试运行中服务                      → --fast
#   首次启动 / target/ 不存在                          → 自动 --rebuild
#
# 就绪等待（冷启动不要误判为失败）：
#   阶段1 轮询 /api/health/live  → Tomcat 已起来
#   阶段2 轮询 /api/health/ready → 迁移与结构契约校验通过（DatabaseReadinessState）
#   实测冷启动到 ready=200 约 140s（应用启动 66s + 各初始化器串行跑到契约校验）；
#   2026-10-21 拉取新迁移后实测达 273s（初始化器随模块增多而变长），
#   故窗口上限设为 480s；ready 在初始化期间返回 503 属中间态，不是失败。
#   禁止改用根路径 / 或登录前接口作就绪判据：/ 需鉴权恒 401，
#   而 /api/auth/captcha 只要 Tomcat 起来就 200，无法证明数据库已就绪。
#
# 停机与失败归因（2026-12-08 连接配额事故驱动）：
#   停止阶段默认给 45s 优雅窗口（GRACEFUL_STOP_WAIT 可调），要覆盖住 Spring 的
#   graceful shutdown（timeout-per-shutdown-phase=30s）+ Hikari 关闭连接。旧值 10s 会在
#   钩子跑完之前就 SIGKILL：服务端侧连接没被 close，只能等数据库 wait_timeout
#   （SQLPub 开发版 28800s=8h）才回收，整账号 50 个连接额度就这么被占死的。
#   启动失败时额外输出「归因」，把 max_user_connections / Access denied /
#   Communications link failure 等签名直接翻译成处置动作，不用人肉翻 300 行栈。
#   本机调试可 SKIP_MAIN=1 source 本脚本：只加载函数不执行动作（用于测归因分支）。
#
# 详细说明：backend/SERVICE-RESTART-GUIDE.md
# ─────────────────────────────────────────────────────────────────────────────
set -e

# ── 颜色定义 ──
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'

# ── 路径配置 ──
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

# 下面已经 cd 过了，$0 若是相对路径就再也打不开（早期 --help 从仓库根用
# `bash backend/restart-service.sh --help` 调用时 awk 报错、help 输出为空）。
# 所有需要重读本文件的分支只用这个绝对路径。
SELF_PATH="$SCRIPT_DIR/$(basename "$0")"

JAR_PATH="bootstrap/target/mftb-admin.jar"
LOG_FILE="backend-service.log"
PID_FILE=".backend.pid"

# 优雅停止等待上限（秒）：必须 > spring.lifecycle.timeout-per-shutdown-phase（30s），
# 否则会在 Hikari 关连接之前强杀，把服务端侧的连接配额留占最长 8 小时
GRACEFUL_STOP_WAIT="${GRACEFUL_STOP_WAIT:-45}"

# Hikari 关闭连接的日志标记：pool-name 现已显式配为 mftb-pool，旧日志里是默认名 HikariPool-1，
# 两个都接，避免拿改动前的日志验证本逻辑时误判成「没关闭」
POOL_SHUTDOWN_MARK='(mftb-pool|HikariPool-[0-9]+) - Shutdown initiated'

# ── 本地环境变量文件（含凭据，已 gitignore，禁止提交）──
ENV_LOCAL="$SCRIPT_DIR/.env.local"

# source .env.local：set -a 使其中的变量自动 export，供 java 子进程继承
load_env_file() {
    if [ -f "$ENV_LOCAL" ]; then
        set -a
        # shellcheck source=/dev/null
        . "$ENV_LOCAL"
        set +a
    fi
}

# 运行时必需变量校验：缺失即 fail-fast，本脚本不得内置任何凭据默认值
require_runtime_env() {
    local missing=()
    if [ -z "${DB_URL:-}" ]; then missing+=("DB_URL"); fi
    if [ -z "${DB_USERNAME:-}" ]; then missing+=("DB_USERNAME"); fi
    if [ -z "${DB_PASSWORD:-}" ]; then missing+=("DB_PASSWORD"); fi
    if [ -z "${JWT_SECRET:-}" ]; then missing+=("JWT_SECRET"); fi

    if [ ${#missing[@]} -gt 0 ]; then
        echo -e "${RED}❌ 缺少必需环境变量：${missing[*]}${NC}"
        echo -e "${YELLOW}   本脚本不再内置凭据默认值，请配置本地环境变量文件：${NC}"
        echo -e "     cp \"$SCRIPT_DIR/.env.local.example\" \"$ENV_LOCAL\""
        echo -e "     编辑 $ENV_LOCAL 填入实际值（该文件已被 gitignore，禁止提交）"
        echo -e "   或先在 shell 中 export 上述变量后重试。"
        exit 1
    fi

    # HS256 密钥不足 32 字节会导致登录接口 500，启动前拦截
    if [ ${#JWT_SECRET} -lt 32 ]; then
        echo -e "${RED}❌ JWT_SECRET 长度不足 32 字节（当前 ${#JWT_SECRET}），不足以支撑 HS256 签名${NC}"
        echo -e "${YELLOW}   请在 $ENV_LOCAL 中替换为更长的随机值${NC}"
        exit 1
    fi

    # 非敏感项保留安全默认值
    export LOG_LEVEL="${LOG_LEVEL:-info}"
}

# ── 环境变量（JDK/Maven 探测 + 从 .env.local 加载凭据）──
setup_env() {
    # 优先使用已设置的 JAVA_HOME，其次尝试系统查找，最后回退到项目本地 JDK
    if [ -z "$JAVA_HOME" ]; then
        export JAVA_HOME=$(/usr/libexec/java_home -v 17 2>/dev/null) || true
    fi
    if [ -z "$JAVA_HOME" ]; then
        # 回退：检查项目本地 JDK
        local local_jdk="$SCRIPT_DIR/../.local/jdk-17.0.2.jdk/Contents/Home"
        if [ -d "$local_jdk" ]; then
            export JAVA_HOME="$local_jdk"
        fi
    fi
    if [ -z "$JAVA_HOME" ]; then
        echo -e "${RED}❌ 未找到 JDK 17，请确认已安装${NC}"
        exit 1
    fi
    # Maven 路径：优先系统 PATH，其次项目本地
    local local_mvn="$SCRIPT_DIR/../.local/apache-maven-3.9.6/bin"
    if [ -d "$local_mvn" ]; then
        export PATH="$local_mvn:$JAVA_HOME/bin:$PATH"
    else
        export PATH="$HOME/apache-maven-3.9.6/bin:$JAVA_HOME/bin:$PATH"
    fi

    load_env_file
    require_runtime_env
}

# ── 停止现有服务 ──
stop_service() {
    local stopped=false

    # 方式1：通过 PID 文件优雅停止
    if [ -f "$PID_FILE" ]; then
        local pid
        pid=$(cat "$PID_FILE")
        if kill -0 "$pid" 2>/dev/null; then
            echo -e "${YELLOW}⏹  停止后端服务 (PID: $pid)${NC}"
            # 被 SIGSTOP 挂起的进程收不到 SIGTERM（会白等满整个窗口），直接走强杀
            local state
            state=$(ps -o state= -p "$pid" 2>/dev/null | tr -d '[:space:]' || true)
            if [ -n "$state" ] && [ "${state#T}" != "$state" ]; then
                echo -e "${YELLOW}⏹  进程处于挂起状态 (state=$state)，SIGTERM 无效，直接强制终止${NC}"
                kill -9 "$pid" 2>/dev/null || true
                sleep 1
                stopped=true
            else
                kill "$pid" 2>/dev/null || true
                # 等待进程退出（默认 45s，见 GRACEFUL_STOP_WAIT）
                local i
                for ((i = 1; i <= GRACEFUL_STOP_WAIT; i++)); do
                    if ! kill -0 "$pid" 2>/dev/null; then
                        stopped=true
                        break
                    fi
                    sleep 1
                done
                # 仍未退出则强制终止
                if [ "$stopped" = false ]; then
                    # 强杀前先看一眼日志：连接池到底关没关。没关就要把后果说清——
                    # 服务端侧会话会计入账号配额直到 wait_timeout，下一次启动很可能直接被拒
                    if grep -qE "$POOL_SHUTDOWN_MARK" "$LOG_FILE" 2>/dev/null; then
                        echo -e "${YELLOW}⏹  连接池已关闭但进程未退出，强制终止${NC}"
                    else
                        echo -e "${YELLOW}⏹  ${GRACEFUL_STOP_WAIT}s 内未退出，强制终止（日志里未见连接池关闭标记）${NC}"
                        echo -e "${RED}   ⚠  本次为强制终止：服务端侧连接会一直计入账号配额直到 wait_timeout${NC}"
                        echo -e "${RED}      （开发库 SQLPub 为 28800s=8h）。若紧接着启动报 max_user_connections，${NC}"
                        echo -e "${RED}      只能等回收，或到数据库控制台 kill 掉本账号的空闲会话。${NC}"
                    fi
                    kill -9 "$pid" 2>/dev/null || true
                    sleep 1
                fi
            fi
        fi
        rm -f "$PID_FILE"
    fi

    # 方式2：兜底 - 通过端口查找并停止
    # 注意：必须限定本机 LISTEN 状态的 socket，否则 lsof -i:8080 会误匹配
    # 其它进程「连到远程 :8080」的出站连接（如微信），导致误杀无关进程
    local port_pid
    port_pid=$(lsof -nP -iTCP:8080 -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ' | xargs 2>/dev/null || true)
    if [ -n "$port_pid" ]; then
        echo -e "${YELLOW}⏹  停止端口 8080 上的监听进程 (PID: $port_pid)${NC}"
        kill -9 $port_pid 2>/dev/null || true
        sleep 1
        stopped=true
    fi

    if [ "$stopped" = true ]; then
        echo -e "${GREEN}✅ 后端服务已停止${NC}"
    else
        echo -e "${BLUE}ℹ️  后端服务未在运行${NC}"
    fi
}

# ── 查看状态 ──
show_status() {
    # 仅统计本机 8080 的 LISTEN 进程，避免误匹配连到远程 :8080 的无关进程
    local port_pid
    port_pid=$(lsof -nP -iTCP:8080 -sTCP:LISTEN -t 2>/dev/null | tr '\n' ' ' | xargs 2>/dev/null || true)
    if [ -n "$port_pid" ]; then
        echo -e "${GREEN}✅ 后端服务运行中 (PID: $port_pid, 端口: 8080)${NC}"
        # 用专用探针表征状态：根路径 / 需鉴权会返回 401，容易被误读成服务异常
        local live_code ready_code
        live_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://127.0.0.1:8080/api/health/live 2>/dev/null || true)
        live_code="${live_code:-000}"
        ready_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 5 http://127.0.0.1:8080/api/health/ready 2>/dev/null || true)
        ready_code="${ready_code:-000}"
        if [ "$live_code" = "000" ]; then
            echo -e "${YELLOW}   进程在但 HTTP 未响应（可能正在启动中）${NC}"
        else
            echo -e "${GREEN}   live=${live_code}${NC}"
            if [ "$ready_code" = "200" ]; then
                echo -e "${GREEN}   ready=${ready_code} (迁移与结构契约校验已就绪)${NC}"
            else
                echo -e "${YELLOW}   ready=${ready_code} (迁移/结构契约校验尚未通过，可稍后重探)${NC}"
            fi
        fi
    else
        echo -e "${RED}❌ 后端服务未运行${NC}"
    fi

    # JAR 信息
    if [ -f "$JAR_PATH" ]; then
        local jar_size jar_time
        jar_size=$(du -h "$JAR_PATH" | cut -f1)
        jar_time=$(stat -f "%Sm" -t "%Y-%m-%d %H:%M:%S" "$JAR_PATH")
        echo -e "${BLUE}   JAR: $JAR_PATH ($jar_size, 编译于 $jar_time)${NC}"
    else
        echo -e "${YELLOW}   JAR 不存在，需要先编译：bash restart-service.sh --rebuild${NC}"
    fi
}

# ── 检测变更类型 ──
detect_change_type() {
    CHANGE_POM=false
    CHANGE_CONFIG=false
    CHANGE_JAVA=false
    CHANGE_RESOURCE=false

    # 检查 git 变更（工作区 + 暂存区），包含未跟踪的新文件
    if command -v git &>/dev/null && git rev-parse --is-inside-work-tree &>/dev/null; then
        local changed
        changed="$(git diff --name-only HEAD 2>/dev/null; git ls-files --others --exclude-standard 2>/dev/null)"
        if printf '%s\n' "$changed" | grep -qE '(^|/)pom\.xml$'; then
            CHANGE_POM=true
        fi
        if printf '%s\n' "$changed" | grep -qE 'application(-.*)?\.(yml|yaml|properties)$'; then
            CHANGE_CONFIG=true
        fi
        if printf '%s\n' "$changed" | grep -qE '\.java$'; then
            CHANGE_JAVA=true
        fi
        # 迁移资源变更（classpath SQL / db/migrations / backend/sql）也必须重新编译打包
        if printf '%s\n' "$changed" | grep -qE '(src/main/resources/.*\.sql$|db/migrations/|backend/sql/)'; then
            CHANGE_RESOURCE=true
        fi
    fi
}

# ── 编译 JAR ──
build_jar() {
    echo -e "${CYAN}🔨 编译后端 JAR（跳过测试）...${NC}"
    local start_time end_time elapsed
    start_time=$(date +%s)

    # 编译失败必须立即中止：先删除旧 JAR，避免“编译失败但复用旧 JAR”造成假象
    rm -f "$JAR_PATH"
    if ! mvn -q -DskipTests package; then
        echo -e "${RED}❌ 编译失败，已中止重启（不会复用旧 JAR）${NC}"
        echo -e "${YELLOW}   查看完整错误: mvn package -DskipTests${NC}"
        exit 1
    fi

    end_time=$(date +%s)
    elapsed=$((end_time - start_time))

    if [ ! -f "$JAR_PATH" ]; then
        echo -e "${RED}❌ 编译退出码为 0 但 JAR 未生成（耗时 ${elapsed}s）${NC}"
        echo -e "${YELLOW}   可运行完整输出查看错误: mvn package -DskipTests${NC}"
        exit 1
    fi

    echo -e "${GREEN}✅ 编译完成 (${elapsed}s)${NC}"
}

# ── 启动失败归因 ──
# 为什么不能只 tail 日志：连接配额打满这类故障的栈有 300 多行，真正能行动的只有最底部
# 那句 Caused by，而脚本默认只打末尾 20 行恰好把它包住了，但依旧需要人工读。
# 这里把已知签名直接翻译成处置动作。
diagnose_startup_failure() {
    local log="${1:-$LOG_FILE}"
    [ -f "$log" ] || return 0

    if grep -qE "max_user_connections|has exceeded the 'max" "$log"; then
        echo -e "${RED}🔎 归因：数据库账号的连接数已达上限（MySQL 1226），不是代码问题${NC}"
        echo -e "${YELLOW}   开发库 SQLPub 开发版整账号限 50 连接、wait_timeout=28800s：${NC}"
        echo -e "${YELLOW}   上一个实例被强杀或断网后，残留会话会占满配额最长 8 小时。${NC}"
        echo -e "${CYAN}   处置：① 先 bash restart-service.sh --stop 确认没有多余实例在跑，稍后重试${NC}"
        echo -e "${CYAN}         ② 或在数据库控制台 kill 本账号空闲会话 / 上调连接配额${NC}"
        echo -e "${CYAN}         ③ 或在 backend/.env.local 调小 DB_POOL_MAX / DB_POOL_MIN_IDLE（已为本地默认调小）${NC}"
        echo -e "${CYAN}   确认是否恢复：用任意 MySQL 客户端连上后执行 SHOW FULL PROCESSLIST 看本账号会话数${NC}"
    elif grep -qE "Access denied for user" "$log"; then
        echo -e "${RED}🔎 归因：数据库账号或口令不对（Access denied），核对 backend/.env.local${NC}"
    elif grep -qE "Communications link failure|Could not create connection to database server|connect timed out|UnknownHostException" "$log"; then
        echo -e "${RED}🔎 归因：连不上数据库主机（网络/代理/DNS），先确认 DB_URL 与外网连通性${NC}"
        echo -e "${YELLOW}   刚合盖休眠再唤醒的几分钟内容易命中：socket 处于半死状态，等网络稳定后重试${NC}"
    elif grep -qE "Unknown database" "$log"; then
        echo -e "${RED}🔎 归因：DB_URL 里的库名不存在，核对 backend/.env.local 的 DB_URL${NC}"
    elif grep -qE "Web server failed to start|Port 8080 was already in use|8080 failed" "$log"; then
        echo -e "${RED}🔎 归因：8080 端口被占用（脚本会先自动释放，仍然失败则是其他用户启的进程）${NC}"
    elif grep -qE "APPLICATION FAILED TO START|Application run failed" "$log"; then
        echo -e "${YELLOW}🔎 未匹配到已知数据库故障签名，以上面的栈顶为准定位${NC}"
        echo -e "${YELLOW}   怀疑是编译/资源问题时改用: bash restart-service.sh --full 看完整 Maven 输出${NC}"
    fi
}

# ── 启动 JAR ──
start_jar() {
    if [ ! -f "$JAR_PATH" ]; then
        echo -e "${RED}❌ JAR 不存在: $JAR_PATH${NC}"
        echo -e "${YELLOW}   请先运行: bash restart-service.sh --rebuild${NC}"
        exit 1
    fi

    echo -e "${CYAN}🚀 启动后端服务 (JAR 模式, 懒初始化)...${NC}"
    echo -e "${BLUE}   日志: tail -f $LOG_FILE${NC}"
    echo ""

    # 启动（后台运行）
    nohup java \
        -Xmx2g -Xms512m \
        -XX:+UseG1GC \
        -jar "$JAR_PATH" \
        > "$LOG_FILE" 2>&1 &

    local pid=$!
    echo "$pid" > "$PID_FILE"

    # 等待启动确认
    # 窗口需覆盖「应用启动 + 全部初始化器跑到结构契约校验通过」的总时长：
    # 实测 140s（轻载）~273s（拉取新迁移后初始化器全跑），480s 留足余量；
    # 窗口过小会在契约校验完成前到期并误报「迁移未就绪」
    echo -e "${CYAN}⏳ 等待服务启动...${NC}"
    local max_wait=480
    local waited=0
    local live_ok=false

    while [ $waited -lt $max_wait ]; do
        # 检查进程是否还活着
        if ! kill -0 "$pid" 2>/dev/null; then
            echo ""
            echo -e "${RED}❌ 服务启动失败（进程已退出），请检查日志: $LOG_FILE${NC}"
            echo -e "${YELLOW}─────────── 日志末尾 20 行 ───────────${NC}"
            tail -20 "$LOG_FILE"
            diagnose_startup_failure "$LOG_FILE"
            exit 1
        fi

        # 阶段1：确认 Tomcat 起来（存活探针 200）
        if [ "$live_ok" = false ]; then
            local live_code
            live_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:8080/api/health/live 2>/dev/null || true)
            if [ "${live_code:-000}" = "200" ]; then
                live_ok=true
                echo -e "${GREEN}   ✔ 进程存活（live 200），继续等待数据库迁移就绪...${NC}"
            fi
        else
            # 阶段2：确认迁移与结构契约校验通过（就绪探针 200）
            local ready_code
            ready_code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:8080/api/health/ready 2>/dev/null || true)
            if [ "${ready_code:-000}" = "200" ]; then
                echo ""
                echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
                echo -e "${GREEN}✅ 后端服务启动成功且数据库就绪！(${waited}s)${NC}"
                echo -e "${GREEN}   端口: 8080 | PID: $pid | ready=200${NC}"
                echo -e "${GREEN}   日志: tail -f $LOG_FILE${NC}"
                echo -e "${GREEN}   停止: bash restart-service.sh --stop${NC}"
                echo -e "${GREEN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
                return 0
            fi
        fi

        printf "."
        sleep 2
        waited=$((waited + 2))
    done

    # 超时即失败（不再打印“可能仍在初始化”后返回成功）
    echo ""
    echo -e "${RED}❌ 启动超时 (${max_wait}s)：数据库迁移/结构契约校验未在时限内就绪${NC}"
    if [ "$live_ok" = false ]; then
        echo -e "${YELLOW}   进程未通过存活探针（Tomcat 可能未起来），查看日志: tail -f $LOG_FILE${NC}"
    else
        echo -e "${YELLOW}   已存活但未就绪（ready≠200），可能仍在跑初始化器或存在无法自愈的结构漂移${NC}"
        echo -e "${YELLOW}   可稍后用 bash restart-service.sh --status 重探；日志: tail -f $LOG_FILE${NC}"
    fi
    echo -e "${YELLOW}─────────── 日志末尾 20 行 ───────────${NC}"
    tail -20 "$LOG_FILE"
    diagnose_startup_failure "$LOG_FILE"
    exit 1
}

# ── 全量启动（mvn spring-boot:run，兼容旧方式）──
start_full() {
    echo -e "${CYAN}🚀 全量启动后端服务 (mvn spring-boot:run)...${NC}"
    echo -e "${BLUE}   此模式每次启动都会重新编译并直接运行源码，适合需要完整生命周期的场景${NC}"
    echo ""
    exec ./run-local.sh
}

# ── 自动检测并选择重启方式 ──
auto_restart() {
    echo -e "${CYAN}🔍 检测变更类型...${NC}"
    detect_change_type

    # JAR 不存在时必须重新编译
    if [ ! -f "$JAR_PATH" ]; then
        echo -e "${YELLOW}   JAR 不存在，执行首次编译${NC}"
        stop_service
        build_jar
        start_jar
        return
    fi

    if [ "$CHANGE_POM" = true ]; then
        echo -e "${YELLOW}   ⚡ 检测到 pom.xml 变更 → 重新编译${NC}"
        stop_service
        build_jar
        start_jar
    elif [ "$CHANGE_CONFIG" = true ]; then
        echo -e "${YELLOW}   ⚡ 检测到配置文件变更 → 重新编译${NC}"
        stop_service
        build_jar
        start_jar
    elif [ "$CHANGE_JAVA" = true ]; then
        echo -e "${YELLOW}   ⚡ 检测到 Java 源码变更 → 重新编译${NC}"
        stop_service
        build_jar
        start_jar
    elif [ "$CHANGE_RESOURCE" = true ]; then
        echo -e "${YELLOW}   ⚡ 检测到迁移资源/SQL 变更 → 重新编译打包${NC}"
        stop_service
        build_jar
        start_jar
    else
        echo -e "${GREEN}   ⚡ 未检测到代码变更 → 快速重启（跳过编译）${NC}"
        stop_service
        start_jar
    fi
}

# ── 主入口 ──
# SKIP_MAIN=1：只加载函数定义不执行任何动作，供本机做测试式验证归因分支
# （bash -c 'SKIP_MAIN=1 source backend/restart-service.sh; diagnose_startup_failure /tmp/x.log'）。
# 不得用它绕过参数校验，也不得被任何 CI 门禁依赖。
if [ "${SKIP_MAIN:-0}" != "1" ]; then
case "${1:-}" in
    --fast)
        setup_env
        stop_service
        start_jar
        ;;
    --rebuild)
        setup_env
        stop_service
        build_jar
        start_jar
        ;;
    --full)
        start_full
        ;;
    --stop)
        stop_service
        ;;
    --status)
        show_status
        ;;
    --help|-h)
        # 自动输出文件头注释块（跳过 shebang，遇到首个非注释行即停止），
        # 不再用硬编码行号范围，避免新增说明被截断
        awk 'NR==1 {next} /^#/ {print; next} {exit}' "$SELF_PATH" | sed 's/^# \{0,1\}//'
        ;;
    "")
        setup_env
        auto_restart
        ;;
    *)
        echo -e "${RED}未知参数: $1${NC}"
        echo "用法: bash restart-service.sh [--fast|--rebuild|--full|--stop|--status]"
        exit 1
        ;;
esac
fi
