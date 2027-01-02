package com.mftb.admin.config.migration;

import org.springframework.stereotype.Component;

import java.util.List;

/**
 * legacy 剩余域的结构契约登记表（方案 P3 第 3 步后：本类实现 {@link SchemaContractProvider}，
 * 由 shared 模块的 {@code ContractRegistry} 统一聚合；RDM 域已迁到 RdmSchemaContracts）。
 * <p>
 * 契约保持克制：只登记事故相关/关键写入路径的表，避免对未知表误判 not-ready。
 */
@Component
public class LegacyCoreContracts implements SchemaContractProvider {

    @Override
    public List<ContractSpec> contracts() {
        return allContracts();
    }

    /**
     * 全部结构契约。除金字招牌/人气商家外，额外登记 V0 治理底座中
     * 写入路径相关的 5 张新表，保证启动时自动建表（不依赖 applyOnce）。
     */
    public List<ContractSpec> allContracts() {
        java.util.List<ContractSpec> combined = new java.util.ArrayList<>();
        combined.add(signboardPricingMain());
        combined.add(signboardPricingLabel());
        combined.addAll(hotDiscountContracts());
        combined.addAll(aiGovernanceContracts());
        // V0 §八 V0-6：启动自愈投递日志表（与 applyOnce 不互斥，无表时直接建）
        combined.add(deliveryLogContract());
        // 权限中心重构：授权审计是关键写入路径，登记契约保证启动自愈
        combined.add(permAuditLogContract());
        // 文檔中心：索引與留痕三表為 doc 域關鍵寫入路徑，啟動自愈防遷移漏執行
        combined.addAll(docCenterContracts());
        // 交互式相似推薦配置三表：綁定/版本是推薦執行與計費的配置真源，缺表會把場景綁定打成 500
        combined.addAll(similarRecommendationContracts());
        // 团购瀑布流服务端化：实体已带业务线/展示维度/内容来源列，缺列会让团购瀑布流读写与列表直接报错
        combined.addAll(groupBuyWaterfallContracts());
        // 星星定价推广对象快照：售卖链路免解析算法 params 区分门店/商品，缺列会让定价保存报 Unknown column
        combined.addAll(starPricingTargetContracts());
        // 团购商品星星订单：商品下单写入推广对象与商品快照列，缺列会让商品订单落库直接报错
        combined.addAll(starOrderProductContracts());
        // 团购投流定价推广对象快照（sql/410）：商品投流开放定价与售卖切片的前置结构，缺列会让保存/查询报 Unknown column
        combined.addAll(trafficPricingTargetContracts());
        // 团购投流展示配置推广对象切片（sql/410）：卡片级封面/介绍图/停售开关按门店/商品分片，缺列会让 assertSalesEnabled 目标裁决失效
        combined.addAll(displayConfigTargetContracts());
        // 团购商品目录：商品推广售卖资格与归属校验真源，缺表会把商品候选/下单打成 500，并让「目录接入前不得开售」例外无法关闭
        combined.addAll(groupbuyProductCatalogContracts());
        // 团购商品主数据扩列（商品管理菜单）+ 可售门店绑定表：缺列/缺表会把商品管理 CRUD 与推广归属反推打成 Unknown column
        combined.addAll(groupbuyProductMasterContracts());
        // 团购商品类目树：商品管理级联选择真源，缺表会把类目接口/子树过滤打成 500
        combined.addAll(groupbuyCategoryTreeContracts());
        // 多商品订单：明细行商品归属列与主表子行数，缺列会把 items 下单/按商品行退款打成 Unknown column
        combined.addAll(starItemProductColsContracts());
        // 订单成交定价快照：退款/取消/金额重算的唯一依据，缺列会把下单写入与退款裁决打成 Unknown column，
        // 更会让“读快照”退化成读不到列报错，因此列为关键写入路径、必须启动自愈
        combined.addAll(orderPricingSnapshotContracts());
        // 精确预约属于投流订单关键写入路径；每次启动自愈，不能仅依赖一次性迁移记账。
        combined.add(trafficStartAtContract());
        combined.add(com.mftb.admin.config.AdOrderPromoSchema.contract());
        // 商家权限配置与门店级数据授权（iam）：实体已带 active_app_token 字段，MyBatis-Plus 的显式列清单
        // 会 SELECT 它，缺列会把包括登录在内的全部用户查询打成 Unknown column；门店授权表缺失则会把
        // 数据授权读写打成 500。两者原本只走 applyOnce，一旦版本记账与 DDL 落地脱节就没人兜底，
        // 必须进契约层（每次启动自愈，不受 applyOnce 门控）。2026-12-16 生产已实错。
        combined.addAll(merchantPermDataAuthContracts());
        // 员工登录日志按通道分列：SysLoginLog 实体已带 login_channel 字段，缺列会把登录日志列表、超时巡检定时任务
        // 与登出记账一起打成 Unknown column；与 active_app_token 同一教训，不能只靠 applyOnce 记账。
        combined.add(loginLogChannelContract());
        combined.addAll(com.mftb.admin.config.DocNativeSchema.contracts());
        // 文檔中心 P0 知識庫地基：分類/標籤/資產/主體 ACL/密級/統一檢索
        combined.addAll(com.mftb.admin.config.DocKnowledgeSchema.contracts());
        // 文檔中心密級授權審計：全局主體屬性，不屬於單一空間
        combined.addAll(com.mftb.admin.config.DocClearanceSchema.contracts());
        // 文檔中心制度簽收：範圍 + 回執
        combined.addAll(com.mftb.admin.config.DocAckSchema.contracts());
        // 文檔中心：學習路徑兩表（新人入職包/培訓清單）同為關鍵寫入路徑
        combined.addAll(docLearningContracts());
        // 需求文档库原十表与阅读工具三表，批注/进度新增列合并到同表契约，避免重复登记。
        combined.addAll(com.mftb.admin.config.DocPrdReaderSchema.contracts());
        combined.addAll(com.mftb.admin.config.DocPrdRevisionSchema.contracts());
        // HR 入转调离：审批回调办理链路的关键写入表，启动自愈保证不因迁移漏执行而缺表
        combined.add(hrLifecycleRequestContract());
        // 自然流量評分規則：生產缺 multiplier_tiers/threshold_score/region_configs 導致規則列表查詢 500
        combined.add(organicScoreRuleContract());
        // 通知底座兩表：165 腳本長期未接入遷移框架，生產缺表直接把會議域啟動打成崩潰循環
        combined.addAll(notificationContracts());
        // 组织数据权限（数据范围）：SysRole 实体已带 dataScope 字段，缺列会让所有角色查询报错
        combined.addAll(orgScopeContracts());
        // HR 生效日引擎：在职/离职判定改成 code 驱动后，缺 operation_code 列会直接报错；
        // 待生效任务表缺失则让「批准后到期生效」静默退化为不执行
        combined.addAll(hrEffectiveEngineContracts());
        // 雇佣期间分层：HrEmploymentPeriod 实体已带新字段，缺表/缺列会让雇佣期间相关读写直接报错
        combined.addAll(hrEmploymentPeriodContracts());
        // 人事操作审计：审计写入与业务写入同事务，缺表会让任何一次人事保存直接失败
        combined.addAll(hrAuditContracts());
        // 离职联动：HrOffboardingTask 实体与离职回调都依赖该表；缺交接接收人列则联动永远停在等待态
        combined.addAll(hrOffboardingContracts());
        // 系統權限申請：门户「我要申請」的唯一落库表，缺表会让提交与审批兑现同时 500
        combined.add(systemAccessRequestContract());
        // 会议纪要三表（主表/发送批次/投递队列）：发送是关键写入路径，缺表会让纪要发不出去且无留痕；
        // DDL 从 classpath 脚本切片，不在这里重抄一份，避免两份真值漂移
        combined.addAll(com.mftb.admin.config.MeetingMinutesSchema.contracts());
        // 业务 AI 场景开关（试点）：会议 AI 执行前必读该表判启用，缺表会把预检与执行一起打成异常；
        // 自愈只保证表存在（不带 FK/CHECK，权威 DDL 由 319 脚本的 applyOnce 负责），避免与脚本双份真值。
        combined.add(aiSceneConfigContract());
        return combined;
    }

    public static ContractSpec trafficStartAtContract() {
        return new ContractSpec("ad-traffic-start-at", "biz_ad_order_item_traffic", null,
                List.of(new ContractSpec.ColumnSpec("start_at",
                        "ALTER TABLE biz_ad_order_item_traffic ADD COLUMN start_at DATETIME NULL"
                                + " COMMENT '精确起投时刻（澳门时间UTC+08，空则按起投日）'")));
    }

    /**
     * HR 生效日引擎契约（DDL 与 {@code HrEffectiveEngineInitializer} 同构）：
     * {@code emp_position_record.operation_code} 列 + {@code hr_effective_task} 表。
     * <p>
     * 只契约化列与表：{@code ck_position_op_code} 这个 CHECK 不参与启动自愈（在部分
     * MySQL 版本上 ENFORCED 为 NO，自愈无法证明安全），它由初始化器的后置校验卡住。
     */
    public static List<ContractSpec> hrEffectiveEngineContracts() {
        return List.of(
                new ContractSpec(
                        "hr-position-op-code-column",
                        "emp_position_record",
                        null,
                        List.of(new ContractSpec.ColumnSpec("operation_code",
                                "ALTER TABLE emp_position_record ADD COLUMN operation_code VARCHAR(24) DEFAULT NULL"
                                        + " COMMENT '异动动作 code: ONBOARD/REGULAR/PROMOTION/TRANSFER/DEMISSION/DIMISSION/REHIRE/OTHER'"
                                        + " AFTER operation"))),
                new ContractSpec(
                        "hr-effective-task-table",
                        "hr_effective_task",
                        "CREATE TABLE IF NOT EXISTS hr_effective_task ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                                + "request_id BIGINT NOT NULL COMMENT '关联 hr_lifecycle_request.id', "
                                + "req_no VARCHAR(32) DEFAULT NULL COMMENT '单据编号快照', "
                                + "request_type VARCHAR(16) DEFAULT NULL COMMENT '单据类型快照', "
                                + "user_id BIGINT DEFAULT NULL COMMENT '目标员工；入职单办理前可为空', "
                                + "effective_date DATE NOT NULL COMMENT '生效日，到这天才算到期', "
                                + "status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/DONE/FAILED/CANCELLED', "
                                + "attempts INT NOT NULL DEFAULT 0 COMMENT '已尝试次数', "
                                + "last_error VARCHAR(500) DEFAULT NULL COMMENT '最近一次失败原因', "
                                + "executed_at DATETIME DEFAULT NULL COMMENT '实际执行完成时间', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                                + "UNIQUE KEY uk_effective_request (request_id), "
                                + "KEY idx_effective_status_date (status, effective_date)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='HR 待生效任务（轻量 outbox）'",
                        List.of(new ContractSpec.ColumnSpec("request_id",
                                        "ALTER TABLE hr_effective_task ADD COLUMN request_id BIGINT NOT NULL COMMENT '关联 hr_lifecycle_request.id'"),
                                new ContractSpec.ColumnSpec("effective_date",
                                        "ALTER TABLE hr_effective_task ADD COLUMN effective_date DATE NULL COMMENT '生效日，到这天才算到期'"),
                                new ContractSpec.ColumnSpec("status",
                                        "ALTER TABLE hr_effective_task ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/DONE/FAILED/CANCELLED'"))));
    }

    /**
     * 雇佣期间分层契约（DDL 与 {@code HrEmploymentPeriodInitializer} 同构）：
     * {@code hr_employment_period} 表 + {@code emp_position_record} 的 7 个稳定 ID 列。
     * <p>
     * 三个 CHECK 不进启动自愈（部分 MySQL 上 ENFORCED 为 NO，自愈无法证明安全），
     * 由初始化器的后置校验卡住；契约只保结构存在，保证实体映射不报 Unknown column。
     */
    public static List<ContractSpec> hrEmploymentPeriodContracts() {
        return List.of(
                new ContractSpec(
                        "hr-employment-period-table",
                        "hr_employment_period",
                        "CREATE TABLE IF NOT EXISTS hr_employment_period ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                                + "user_id BIGINT NOT NULL COMMENT '员工身份锚点(sys_user.id)，允许一人为多段雇佣', "
                                + "period_seq INT NOT NULL COMMENT '第几次雇佣，从1递增；重新入职开新段', "
                                + "employer_company VARCHAR(128) DEFAULT NULL COMMENT '雇主法人名称快照', "
                                + "employer_company_id BIGINT DEFAULT NULL COMMENT '雇主法人字典ID(sys_hr_dict EMPLOYER_COMPANY)', "
                                + "work_location VARCHAR(128) DEFAULT NULL COMMENT '工作地点名称快照', "
                                + "work_location_id BIGINT DEFAULT NULL COMMENT '工作地点字典ID(sys_hr_dict WORK_LOCATION)', "
                                + "employee_category VARCHAR(64) DEFAULT NULL COMMENT '人员类别(正式/实习/派遣/外包)', "
                                + "start_date DATE DEFAULT NULL COMMENT '真实入职日；来源必须看 start_date_source', "
                                + "start_date_source VARCHAR(24) NOT NULL DEFAULT 'POSITION_RECORD'"
                                + " COMMENT '入职日来源: POSITION_RECORD任职事实 / MANUAL人工确认 / UNVERIFIED未核实', "
                                + "probation_end_date DATE DEFAULT NULL COMMENT '试用期结束日', "
                                + "regular_date DATE DEFAULT NULL COMMENT '转正日期', "
                                + "end_date DATE DEFAULT NULL COMMENT '雇佣结束日(离职生效日)', "
                                + "end_reason VARCHAR(255) DEFAULT NULL COMMENT '雇佣结束原因快照', "
                                + "status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE' COMMENT 'ACTIVE在职段 / ENDED已结束段', "
                                + "source_req_no VARCHAR(32) DEFAULT NULL COMMENT '产生本段的单据号', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                                + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除', "
                                + "active_scope VARCHAR(40) GENERATED ALWAYS AS ("
                                + "CASE WHEN deleted = 0 THEN CONCAT(user_id, '-', period_seq) ELSE NULL END) STORED, "
                                + "UNIQUE KEY uk_period_active_scope (active_scope), "
                                + "KEY idx_period_user_status (user_id, status)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='雇佣期间(一人多段，重入职新开段)'",
                        List.of(new ContractSpec.ColumnSpec("user_id",
                                        "ALTER TABLE hr_employment_period ADD COLUMN user_id BIGINT NOT NULL COMMENT '员工身份锚点(sys_user.id)'"),
                                new ContractSpec.ColumnSpec("period_seq",
                                        "ALTER TABLE hr_employment_period ADD COLUMN period_seq INT NOT NULL COMMENT '第几次雇佣，从1递增'"),
                                new ContractSpec.ColumnSpec("start_date_source",
                                        "ALTER TABLE hr_employment_period ADD COLUMN start_date_source VARCHAR(24) NOT NULL DEFAULT 'POSITION_RECORD'"
                                                + " COMMENT '入职日来源: POSITION_RECORD/MANUAL/UNVERIFIED'"),
                                new ContractSpec.ColumnSpec("status",
                                        "ALTER TABLE hr_employment_period ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE'"
                                                + " COMMENT 'ACTIVE在职段 / ENDED已结束段'"))),
                new ContractSpec(
                        "hr-position-stable-ids",
                        "emp_position_record",
                        null,
                        List.of(new ContractSpec.ColumnSpec("employment_period_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN employment_period_id BIGINT DEFAULT NULL"
                                                + " COMMENT '所属雇佣期间ID(hr_employment_period.id)'"),
                                new ContractSpec.ColumnSpec("dept_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN dept_id BIGINT DEFAULT NULL"
                                                + " COMMENT '服务部门ID(sys_department.id)，名称快照留在 service_dept'"),
                                new ContractSpec.ColumnSpec("position_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN position_id BIGINT DEFAULT NULL"
                                                + " COMMENT '职位ID(sys_position.id)，名称快照留在 position_name'"),
                                new ContractSpec.ColumnSpec("employer_company_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN employer_company_id BIGINT DEFAULT NULL"
                                                + " COMMENT '雇主法人字典ID(sys_hr_dict EMPLOYER_COMPANY)'"),
                                new ContractSpec.ColumnSpec("work_location_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN work_location_id BIGINT DEFAULT NULL"
                                                + " COMMENT '工作地点字典ID(sys_hr_dict WORK_LOCATION)'"),
                                new ContractSpec.ColumnSpec("manager_user_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN manager_user_id BIGINT DEFAULT NULL"
                                                + " COMMENT '直属上级员工ID(sys_user.id)'"),
                                new ContractSpec.ColumnSpec("mentor_user_id",
                                        "ALTER TABLE emp_position_record ADD COLUMN mentor_user_id BIGINT DEFAULT NULL"
                                                + " COMMENT '导师员工ID(sys_user.id)'"))));
    }

    /**
     * 人事操作审计契约（DDL 与 {@code HrAuditSchemaInitializer} 同构）：{@code hr_operation_audit} 表。
     * <p>{@code ck_hr_audit_action} 不进自愈（低版 MySQL 上 CHECK 可能 ENFORCED=NO），
     * 由初始化器后置校验卡住；自愈只保证表与关键列存在。
     */
    public static List<ContractSpec> hrAuditContracts() {
        return List.of(new ContractSpec(
                "hr-operation-audit-table",
                "hr_operation_audit",
                "CREATE TABLE IF NOT EXISTS hr_operation_audit ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "user_id BIGINT NOT NULL COMMENT '被操作员工ID(sys_user.id)', "
                        + "emp_no VARCHAR(32) DEFAULT NULL COMMENT '员工工号快照', "
                        + "action VARCHAR(32) NOT NULL COMMENT '动作', "
                        + "field_name VARCHAR(64) DEFAULT NULL COMMENT '变更字段名', "
                        + "before_value VARCHAR(500) DEFAULT NULL COMMENT '变更前值（已脱敏）', "
                        + "after_value VARCHAR(500) DEFAULT NULL COMMENT '变更后值（已脱敏）', "
                        + "detail VARCHAR(500) DEFAULT NULL COMMENT '动作补充说明', "
                        + "reason VARCHAR(255) DEFAULT NULL COMMENT '原因', "
                        + "source_req_no VARCHAR(32) DEFAULT NULL COMMENT '来源单据号', "
                        + "effective_date DATE DEFAULT NULL COMMENT '业务生效日', "
                        + "`sensitive` TINYINT NOT NULL DEFAULT 0 COMMENT '是否涉及敏感面', "
                        + "operator VARCHAR(64) DEFAULT NULL COMMENT '操作人快照', "
                        + "occurred_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '发生时间', "
                        + "KEY idx_hr_audit_user (user_id, occurred_at), "
                        + "KEY idx_hr_audit_action (action, occurred_at), "
                        + "KEY idx_hr_audit_operator (operator, occurred_at)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='人事操作审计'",
                List.of(new ContractSpec.ColumnSpec("user_id",
                                "ALTER TABLE hr_operation_audit ADD COLUMN user_id BIGINT NOT NULL COMMENT '被操作员工ID'"),
                        new ContractSpec.ColumnSpec("action",
                                "ALTER TABLE hr_operation_audit ADD COLUMN action VARCHAR(32) NOT NULL COMMENT '动作码'"),
                        new ContractSpec.ColumnSpec("operator",
                                "ALTER TABLE hr_operation_audit ADD COLUMN operator VARCHAR(64) DEFAULT NULL COMMENT '操作人快照'"))));
    }

    /**
     * 离职联动契约（DDL 与 {@code HrOffboardingSchemaInitializer} 同构）：
     * {@code hr_offboarding_task} 表 + {@code hr_lifecycle_request} 的交接接收人列。
     * <p>两个 CHECK 不进启动自愈（低版 MySQL 上 ENFORCED 可能为 NO），由初始化器后置校验卡住。
     * hr_lifecycle_request 是存量表，createTableIfMissing 留空：不能让自愈凭空建出一份缺主表定义的列。
     */
    public static List<ContractSpec> hrOffboardingContracts() {
        return List.of(
                new ContractSpec(
                        "hr-offboarding-task-table",
                        "hr_offboarding_task",
                        "CREATE TABLE IF NOT EXISTS hr_offboarding_task ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                                + "request_id BIGINT NOT NULL COMMENT '关联离职单据 hr_lifecycle_request.id', "
                                + "req_no VARCHAR(32) DEFAULT NULL COMMENT '单据编号快照', "
                                + "user_id BIGINT DEFAULT NULL COMMENT '离职员工ID(sys_user.id)', "
                                + "emp_no VARCHAR(32) DEFAULT NULL COMMENT '离职工号快照', "
                                + "task_type VARCHAR(32) NOT NULL COMMENT 'EAM_ASSET_HANDOVER / OA_TODO_TRANSFER', "
                                + "status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT 'PENDING/RUNNING/DONE/SKIPPED/FAILED', "
                                + "attempts INT NOT NULL DEFAULT 0 COMMENT '已尝试次数', "
                                + "last_error VARCHAR(500) DEFAULT NULL COMMENT '最近一次失败原因', "
                                + "result_summary VARCHAR(500) DEFAULT NULL COMMENT '执行结果摘要', "
                                + "target_ref VARCHAR(64) DEFAULT NULL COMMENT '跨模块产物引用', "
                                + "effective_date DATE DEFAULT NULL COMMENT '计划执行日', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                                + "UNIQUE KEY uk_offboarding_request_type (request_id, task_type), "
                                + "KEY idx_offboarding_status_date (status, effective_date), "
                                + "KEY idx_offboarding_user (user_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='离职联动任务（轻量 outbox）'",
                        List.of(new ContractSpec.ColumnSpec("request_id",
                                        "ALTER TABLE hr_offboarding_task ADD COLUMN request_id BIGINT NOT NULL COMMENT '关联离职单据 id'"),
                                new ContractSpec.ColumnSpec("task_type",
                                        "ALTER TABLE hr_offboarding_task ADD COLUMN task_type VARCHAR(32) NOT NULL COMMENT '任务类型'"),
                                new ContractSpec.ColumnSpec("status",
                                        "ALTER TABLE hr_offboarding_task ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'PENDING' COMMENT '执行状态'"))),
                new ContractSpec(
                        "hr-lifecycle-handover-receiver",
                        "hr_lifecycle_request",
                        null,
                        List.of(new ContractSpec.ColumnSpec("handover_to_user_id",
                                        "ALTER TABLE hr_lifecycle_request ADD COLUMN handover_to_user_id BIGINT DEFAULT NULL"
                                                + " COMMENT '交接接收人ID(sys_user.id)'"),
                                new ContractSpec.ColumnSpec("handover_to_name",
                                        "ALTER TABLE hr_lifecycle_request ADD COLUMN handover_to_name VARCHAR(128) DEFAULT NULL"
                                                + " COMMENT '交接接收人姓名快照'"))));
    }

    /**
     * 组织数据权限契约（与 {@code OrgScopeSchemaInitializer} 逐字同构）：
     * sys_role.data_scope 列 + sys_role_dept 表。
     * <p>
     * sys_role 是核心存量表，{@code createTableIfMissing} 故意留空：宁可作为不可自愈的漂移置
     * not-ready，也不能由启动自愈建出一份缺主表的列定义、把真正的表缺失伪装成“已修复”。
     * 校验器只补不存在的列、不 MODIFY 已存在列，因此不会把已调优的默认值/可空性送回旧版。
     */
    public static List<ContractSpec> orgScopeContracts() {
        return List.of(
                new ContractSpec(
                        "org-scope-role-column",
                        "sys_role",
                        null,
                        List.of(new ContractSpec.ColumnSpec("data_scope",
                                "ALTER TABLE sys_role ADD COLUMN data_scope TINYINT NOT NULL DEFAULT 1"
                                        + " COMMENT '数据范围: 1仅本人 2本部门 3本部门及以下 4自定部门 5全部' AFTER permissions"))),
                new ContractSpec(
                        "org-scope-role-dept-table",
                        "sys_role_dept",
                        "CREATE TABLE IF NOT EXISTS sys_role_dept ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                                + "role_id BIGINT NOT NULL COMMENT '角色ID(sys_role.id)', "
                                + "dept_id BIGINT NOT NULL COMMENT '部门ID(sys_department.id)', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '记录时间', "
                                + "UNIQUE KEY uk_role_dept (role_id, dept_id), "
                                + "KEY idx_role_dept_role (role_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='角色-自定部门数据范围关联表'",
                        List.of(new ContractSpec.ColumnSpec("role_id",
                                        "ALTER TABLE sys_role_dept ADD COLUMN role_id BIGINT NOT NULL COMMENT '角色ID(sys_role.id)'"),
                                new ContractSpec.ColumnSpec("dept_id",
                                        "ALTER TABLE sys_role_dept ADD COLUMN dept_id BIGINT NOT NULL COMMENT '部门ID(sys_department.id)'"))));
    }

    /**
     * 系統權限申請單契約（DDL 引用 {@code SystemAccessSchemaInitializer.CREATE_TABLE_SQL} 唯一副本）。
     * <p>
     * 建表由 {@code SystemAccessSchemaInitializer}（{@code oa:system-access:v1.0}，@Order 32）负责；
     * 本契約是第二道閘：表被人为删除或列漂移时启动自愈，自愈不了就把实例置为 not-ready，
     * 而不是等员工在门户点「我要申請」才 500。
     * <p>
     * 身份列（flow_no / system_code / user_id / applicant_name / reason）刻意不给补列 DDL：
     * 它们缺失说明这张表根本不是本业务的表，补成可空列只会让「看似就绪实则写不进」更难查，
     * 判漂移 + not-ready 才是正确响应。其余列（含 2026-10 补的诉求 5 列）均可空，给出可安全执行的补列 DDL。
     * <p>
     * {@code requested_menus} 是历史列（2026-10 后新单不再写入）：仍给自愈 DDL，因为旧单据的
     * 申请事实存在这一列，表被重建后不补列会让旧单回看直接报错。
     */
    public static ContractSpec systemAccessRequestContract() {
        return new ContractSpec(
                "system-access-request",
                "biz_system_access_request",
                com.mftb.admin.config.SystemAccessSchemaInitializer.CREATE_TABLE_SQL,
                List.of(
                        new ContractSpec.ColumnSpec("flow_no", null),
                        new ContractSpec.ColumnSpec("system_code", null),
                        new ContractSpec.ColumnSpec("user_id", null),
                        new ContractSpec.ColumnSpec("applicant_name", null),
                        new ContractSpec.ColumnSpec("reason", null),
                        new ContractSpec.ColumnSpec("requested_menus",
                                "ALTER TABLE biz_system_access_request ADD COLUMN requested_menus MEDIUMTEXT "
                                        + "COMMENT '【历史列】勾选菜单JSON,2026-10后新单不再写入'"),
                        new ContractSpec.ColumnSpec("scenarios",
                                "ALTER TABLE biz_system_access_request ADD COLUMN scenarios VARCHAR(255) DEFAULT NULL "
                                        + "COMMENT '使用场景code,逗号分隔'"),
                        new ContractSpec.ColumnSpec("duration_type",
                                "ALTER TABLE biz_system_access_request ADD COLUMN duration_type VARCHAR(16) DEFAULT NULL "
                                        + "COMMENT '使用期限类型: permanent/until'"),
                        new ContractSpec.ColumnSpec("duration_until",
                                "ALTER TABLE biz_system_access_request ADD COLUMN duration_until DATE DEFAULT NULL "
                                        + "COMMENT '期限截止日(到期次日起自动回收,permanent为NULL)'"),
                        new ContractSpec.ColumnSpec("preferred_role_id",
                                "ALTER TABLE biz_system_access_request ADD COLUMN preferred_role_id BIGINT DEFAULT NULL "
                                        + "COMMENT '申请人建议的参考角色 sys_role.id'"),
                        new ContractSpec.ColumnSpec("preferred_role_name",
                                "ALTER TABLE biz_system_access_request ADD COLUMN preferred_role_name VARCHAR(64) DEFAULT NULL "
                                        + "COMMENT '参考角色名称快照'"),
                        new ContractSpec.ColumnSpec("attachments",
                                "ALTER TABLE biz_system_access_request ADD COLUMN attachments MEDIUMTEXT "
                                        + "COMMENT '相关凭证JSON [{name,type,size,contentType,dataUrl}]'"),
                        new ContractSpec.ColumnSpec("status",
                                "ALTER TABLE biz_system_access_request ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'pending' "
                                        + "COMMENT '状态: pending/approved/rejected/cancelled'"),
                        new ContractSpec.ColumnSpec("grant_target_type",
                                "ALTER TABLE biz_system_access_request ADD COLUMN grant_target_type VARCHAR(16) DEFAULT NULL "
                                        + "COMMENT '授权对象类型: role'"),
                        new ContractSpec.ColumnSpec("grant_target_id",
                                "ALTER TABLE biz_system_access_request ADD COLUMN grant_target_id BIGINT DEFAULT NULL "
                                        + "COMMENT '授权角色 sys_role.id'"),
                        new ContractSpec.ColumnSpec("grant_target_name",
                                "ALTER TABLE biz_system_access_request ADD COLUMN grant_target_name VARCHAR(64) DEFAULT NULL "
                                        + "COMMENT '授权角色名称快照'"),
                        new ContractSpec.ColumnSpec("grant_status",
                                "ALTER TABLE biz_system_access_request ADD COLUMN grant_status VARCHAR(16) NOT NULL DEFAULT 'none' "
                                        + "COMMENT '授权兑现状态: none/granted'"),
                        // 到期回收四列（v1.2）：默认值与迁移一致，grant_newly_bound 默认 0 是 fail-safe，
                        // 自愈补列时不能把它当普通可空列处理（存量单据一旦被默认成 1 就可被误回收）
                        new ContractSpec.ColumnSpec("grant_newly_bound",
                                "ALTER TABLE biz_system_access_request ADD COLUMN grant_newly_bound TINYINT NOT NULL DEFAULT 0 "
                                        + "COMMENT '本次兌现是否真的新绑角色:1=本单绑上(仅此有到期回收资格),0=此前已持有/存量'"),
                        new ContractSpec.ColumnSpec("revoke_status",
                                "ALTER TABLE biz_system_access_request ADD COLUMN revoke_status VARCHAR(16) NOT NULL DEFAULT 'none' "
                                        + "COMMENT '到期回收状态: none/revoked/kept'"),
                        new ContractSpec.ColumnSpec("revoked_at",
                                "ALTER TABLE biz_system_access_request ADD COLUMN revoked_at DATETIME DEFAULT NULL "
                                        + "COMMENT '回收时间'"),
                        new ContractSpec.ColumnSpec("revoked_by",
                                "ALTER TABLE biz_system_access_request ADD COLUMN revoked_by VARCHAR(64) DEFAULT NULL "
                                        + "COMMENT '回收执行者(system-expiry)'"),
                        new ContractSpec.ColumnSpec("granted_at",
                                "ALTER TABLE biz_system_access_request ADD COLUMN granted_at DATETIME DEFAULT NULL "
                                        + "COMMENT '授权兑现时间'"),
                        new ContractSpec.ColumnSpec("granted_by",
                                "ALTER TABLE biz_system_access_request ADD COLUMN granted_by VARCHAR(64) DEFAULT NULL "
                                        + "COMMENT '兑现时的审批人签名'"),
                        new ContractSpec.ColumnSpec("reject_reason",
                                "ALTER TABLE biz_system_access_request ADD COLUMN reject_reason VARCHAR(500) DEFAULT NULL "
                                        + "COMMENT '驳回理由'"),
                        new ContractSpec.ColumnSpec("apply_time",
                                "ALTER TABLE biz_system_access_request ADD COLUMN apply_time DATETIME DEFAULT NULL "
                                        + "COMMENT '申请时间'"),
                        new ContractSpec.ColumnSpec("complete_time",
                                "ALTER TABLE biz_system_access_request ADD COLUMN complete_time DATETIME DEFAULT NULL "
                                        + "COMMENT '审结时间'")));
    }

    /**
     * 通知底座兩表契約（DDL 與 165 腳本逐字一致）：sys_notification_app / sys_notification_scenario。
     * <p>
     * 事故背景（2026-10-14 生產發布失敗）：{@code backend/sql/165_notification_apps_and_scenarios.sql}
     * 只是手工參考腳本，開發庫跑過、生產 RDS 從未建過。{@code 230_meeting_core_tables.sql} 第 7 段
     * 向 {@code sys_notification_scenario} 登記會議通知場景時抛「Table doesn't exist」，
     * applyOnce 向上抛出使 Spring 上下文啟動失敗，Pod 崩潰循環導致入口網關 503。
     * <p>
     * 建表已由 {@code NotificationSchemaMigrationInitializer}（{@code notify:schema:v1.0}，@Order 14）
     * 在業務域之前執行；本契約是第二道閘：任何環境被人為刪表或列漂移時，啟動自愈並在校驗不過時
     * 把實例置為 not-ready，而不是等到用戶點開「通知配置」才 500。
     * <p>
     * 場景表的外鍵指向應用表，故必須先登記 app 再登記 scenario（校驗器按列表順序自癒）。
     */
    public static List<ContractSpec> notificationContracts() {
        return List.of(
                new ContractSpec("sys-notification-app", "sys_notification_app",
                        "CREATE TABLE IF NOT EXISTS sys_notification_app ("
                                + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                                + "name VARCHAR(100) NOT NULL COMMENT '应用名称', "
                                + "platform VARCHAR(20) NOT NULL DEFAULT 'dingtalk', "
                                + "app_key VARCHAR(100) NOT NULL, "
                                + "app_secret VARCHAR(256) NOT NULL DEFAULT '', "
                                + "agent_id VARCHAR(32) NOT NULL DEFAULT '', "
                                + "base_url VARCHAR(500) NOT NULL DEFAULT '', "
                                + "enabled TINYINT NOT NULL DEFAULT 1, "
                                + "remark VARCHAR(500) NOT NULL DEFAULT '', "
                                + "legacy_key VARCHAR(50) DEFAULT NULL COMMENT '旧配置迁移标记', "
                                + "updated_by VARCHAR(100) NOT NULL DEFAULT '', "
                                + "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                                + "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                                + "UNIQUE KEY uk_notification_app_key (app_key), "
                                + "UNIQUE KEY uk_notification_app_legacy (legacy_key)"
                                + ") COMMENT='企业内部应用（凭据每应用保存一次）'",
                        List.of(
                                new ContractSpec.ColumnSpec("name",
                                        "ADD COLUMN name VARCHAR(100) NOT NULL DEFAULT '' COMMENT '应用名称'"),
                                new ContractSpec.ColumnSpec("platform",
                                        "ADD COLUMN platform VARCHAR(20) NOT NULL DEFAULT 'dingtalk'"),
                                new ContractSpec.ColumnSpec("app_key",
                                        "ADD COLUMN app_key VARCHAR(100) NOT NULL DEFAULT ''"),
                                new ContractSpec.ColumnSpec("app_secret",
                                        "ADD COLUMN app_secret VARCHAR(256) NOT NULL DEFAULT ''"),
                                new ContractSpec.ColumnSpec("agent_id",
                                        "ADD COLUMN agent_id VARCHAR(32) NOT NULL DEFAULT ''"),
                                new ContractSpec.ColumnSpec("base_url",
                                        "ADD COLUMN base_url VARCHAR(500) NOT NULL DEFAULT ''"),
                                new ContractSpec.ColumnSpec("enabled",
                                        "ADD COLUMN enabled TINYINT NOT NULL DEFAULT 1"),
                                new ContractSpec.ColumnSpec("legacy_key",
                                        "ADD COLUMN legacy_key VARCHAR(50) DEFAULT NULL COMMENT '旧配置迁移标记'"))),
                new ContractSpec("sys-notification-scenario", "sys_notification_scenario",
                        "CREATE TABLE IF NOT EXISTS sys_notification_scenario ("
                                + "scenario_key VARCHAR(64) PRIMARY KEY, "
                                + "app_id BIGINT DEFAULT NULL, "
                                + "enabled TINYINT NOT NULL DEFAULT 0, "
                                + "updated_by VARCHAR(100) NOT NULL DEFAULT '', "
                                + "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                                + "CONSTRAINT fk_notification_scenario_app FOREIGN KEY (app_id) REFERENCES sys_notification_app(id)"
                                + ") COMMENT='业务通知场景路由，场景定义与接收人规则由业务代码声明'",
                        List.of(
                                new ContractSpec.ColumnSpec("app_id",
                                        "ADD COLUMN app_id BIGINT DEFAULT NULL"),
                                new ContractSpec.ColumnSpec("enabled",
                                        "ADD COLUMN enabled TINYINT NOT NULL DEFAULT 0"),
                                new ContractSpec.ColumnSpec("updated_by",
                                        "ADD COLUMN updated_by VARCHAR(100) NOT NULL DEFAULT ''"),
                                new ContractSpec.ColumnSpec("updated_at",
                                        "ADD COLUMN updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"))));
    }

    /**
     * 自然流量評分規則表結構契約。
     * <p>
     * 事故背景：{@code backend/sql/135_136_organic_com01_full.sql} / {@code 137_organic_plt03_region_configs.sql}
     * 僅是參考文檔未接入自動執行，而 {@code OrganicScoreDataInitializer} 的補列步驟被
     * {@code organic:columns-v1} 版本門控（生產早已記為成功不再重跑），導致生產庫長期缺
     * {@code multiplier_tiers} / {@code threshold_score} / {@code region_configs} 三列，
     * MyBatis-Plus 按實體全字段 SELECT 直接拋 BadSqlGrammarException（Unknown column in 'field list'）。
     * 故登記為每次啟動自癒的關鍵結構；建表 DDL 與 {@code resources/23_organic_score.sql} 保持同構並補齊三列。
     */
    public static ContractSpec organicScoreRuleContract() {
        return new ContractSpec(
                "organic-score-rule",
                "biz_organic_score_rule",
                "CREATE TABLE IF NOT EXISTS biz_organic_score_rule ("
                        + "id BIGINT NOT NULL AUTO_INCREMENT COMMENT '主鍵', "
                        + "rule_code VARCHAR(50) NOT NULL COMMENT '規則編碼', "
                        + "dimension INT NOT NULL COMMENT '所屬維度: 1=商業 2=店鋪 4=平台', "
                        + "name VARCHAR(100) NOT NULL COMMENT '規則名稱', "
                        + "description VARCHAR(500) DEFAULT '' COMMENT '計分說明', "
                        + "mode INT NOT NULL COMMENT '計分方式', "
                        + "score INT NOT NULL DEFAULT 0 COMMENT '分值', "
                        + "prerequisites VARCHAR(500) DEFAULT NULL COMMENT '前提條件', "
                        + "stat_days INT DEFAULT NULL COMMENT '統計天數', "
                        + "stat_days_total INT DEFAULT NULL COMMENT '歷史基線天數', "
                        + "stat_days_recent INT DEFAULT NULL COMMENT '近期對比天數', "
                        + "range_scores JSON DEFAULT NULL COMMENT '配送範圍分層分數 JSON', "
                        + "time_range_scores JSON DEFAULT NULL COMMENT '分時段配送範圍分數 JSON', "
                        + "tiers JSON DEFAULT NULL COMMENT '梯度檔位 JSON', "
                        + "condition_items JSON DEFAULT NULL COMMENT '條件計分項 JSON', "
                        + "calc_cycle VARCHAR(20) DEFAULT NULL COMMENT '計算周期', "
                        + "calc_interval_hours DECIMAL(5,2) DEFAULT NULL COMMENT '定時監控間隔小時數', "
                        + "peak_time_ranges JSON DEFAULT NULL COMMENT '高峰時段定義 JSON', "
                        + "deduction_per_order INT DEFAULT NULL COMMENT '每單固定扣分', "
                        + "decay_coefficient DECIMAL(10,4) DEFAULT NULL COMMENT '衰減係數', "
                        + "blocked_merchants JSON DEFAULT NULL COMMENT '屏蔽商家列表 JSON', "
                        + "activity_items JSON DEFAULT NULL COMMENT '活動加分配置 JSON', "
                        + "multiplier_tiers TEXT DEFAULT NULL COMMENT '倍數梯度計分配置 JSON', "
                        + "threshold_score INT DEFAULT NULL COMMENT '門檻≤客單價時固定加分', "
                        + "region_configs TEXT DEFAULT NULL COMMENT '區域配置 JSON', "
                        + "free_shipping_config TEXT DEFAULT NULL COMMENT '減免運費計分配置 JSON（僅 COM_02）', "
                        + "member_bonus_config TEXT DEFAULT NULL COMMENT '平台會員紅包計分配置 JSON（僅 COM_06）', "
                        + "traffic_balance_config TEXT DEFAULT NULL COMMENT '流量均衡合併配置 JSON（僅 PLT_03）', "
                        + "store_label_config TEXT DEFAULT NULL COMMENT '門店標籤計分配置 JSON（僅 STB_04）', "
                        + "time_period_config TEXT DEFAULT NULL COMMENT '主營時段分時段計分配置 JSON（僅 STB_01）', "
                        + "decay_period_config TEXT DEFAULT NULL COMMENT '距離衰減分時段滿分配置 JSON（僅 PLT_01）', "
                        + "price_level_config TEXT DEFAULT NULL COMMENT '全澳格價分價格檔位計分配置 JSON（僅 PLT_PRICE）', "
                        + "popular_skin_config TEXT DEFAULT NULL COMMENT '人氣商家皮膚計分配置 JSON（僅 COM_POPULAR）', "
                        + "meal_time_quick_band TEXT DEFAULT NULL COMMENT '出餐時長快速出餐固定加分第二檔 JSON（僅 STB_07）', "
                        + "status INT NOT NULL DEFAULT 1 COMMENT '服務狀態: 1=啟用 2=停用', "
                        + "builtin TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否系統內置', "
                        + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序號', "
                        + "updated_by VARCHAR(50) DEFAULT NULL COMMENT '最後更新人', "
                        + "deleted INT NOT NULL DEFAULT 0 COMMENT '邏輯刪除', "
                        + "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                        + "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                        + "PRIMARY KEY (id), "
                        + "UNIQUE KEY uk_rule_code (rule_code), "
                        + "KEY idx_dimension (dimension), "
                        + "KEY idx_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='自然流量評分規則配置'",
                List.of(
                        new ContractSpec.ColumnSpec("multiplier_tiers",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN multiplier_tiers TEXT DEFAULT NULL COMMENT '倍數梯度計分配置 JSON（僅 COM_01）'"),
                        new ContractSpec.ColumnSpec("threshold_score",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN threshold_score INT DEFAULT NULL COMMENT '門檻≤客單價時固定加分（僅 COM_01）'"),
                        new ContractSpec.ColumnSpec("region_configs",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN region_configs TEXT DEFAULT NULL COMMENT '區域配置 JSON（PLT_03/PLT_04 共用）'"),
                        new ContractSpec.ColumnSpec("free_shipping_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN free_shipping_config TEXT DEFAULT NULL COMMENT '減免運費計分配置 JSON（門檻檔位 + 報名分護欄，僅 COM_02）'"),
                        new ContractSpec.ColumnSpec("member_bonus_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN member_bonus_config TEXT DEFAULT NULL COMMENT '平台會員紅包計分配置 JSON（報名分 + 商家加碼梯度，僅 COM_06）'"),
                        new ContractSpec.ColumnSpec("traffic_balance_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN traffic_balance_config TEXT DEFAULT NULL COMMENT '流量均衡合併配置 JSON（統計口徑 + 區域梯度，僅 PLT_03）'"),
                        // 门店标签（STB_04，原语义编码 STB_LABEL）的「标签 → 分值」清单沿用 free_shipping_config / member_bonus_config
                        // 先例单独建列：不复用 condition_items，避免消费方把固定加分项误读成条件计分子项
                        new ContractSpec.ColumnSpec("store_label_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN store_label_config TEXT DEFAULT NULL COMMENT '門店標籤計分配置 JSON（[{labelValue,labelName,score}]，僅 STB_04）'"),
                        // 主營時段（STB_01）改为五餐段独立配分，沿用 store_label_config / traffic_balance_config 先例单独建列：
                        // 不复用 condition_items / time_range_scores，避免消费方把「当前时段命中一檔」误读成条件计分或旧配送分层结构
                        new ContractSpec.ColumnSpec("time_period_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN time_period_config TEXT DEFAULT NULL COMMENT '主營時段分時段計分配置 JSON（[{periodValue,periodName,score}]，僅 STB_01）'"),
                        // 距離衰減（PLT_01）满分改为五餐段独立配置，沿用 time_period_config 先例单独建列：
                        // score 语义为该时段「满分」（不是加分），衰减系数仍全局单一住 decay_coefficient
                        new ContractSpec.ColumnSpec("decay_period_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN decay_period_config TEXT DEFAULT NULL COMMENT '距離衰減分時段滿分配置 JSON（[{periodValue,periodName,score}]，僅 PLT_01）'"),
                        // 全澳格價（PLT_PRICE，平台維度）的「價格檔位 → 分值」清单沿用 time_period_config / decay_period_config
                        // 先例单独建列：不复用 condition_items，避免消费方把「当前價格檔位命中一檔」误读成条件计分
                        new ContractSpec.ColumnSpec("price_level_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN price_level_config TEXT DEFAULT NULL COMMENT '全澳格價分價格檔位計分配置 JSON（[{levelValue,levelName,score}]，僅 PLT_PRICE）'"),
                        // 人氣商家（COM_POPULAR）的「展示模式 × 皮膚等級 → 分值」格子清單沿用 price_level_config 先例單獨建列：
                        // 不复用 condition_items，避免消費方把「命中取最高一檔、不累加」誤讀成條件計分
                        new ContractSpec.ColumnSpec("popular_skin_config",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN popular_skin_config TEXT DEFAULT NULL COMMENT '人氣商家皮膚計分配置 JSON（[{displayMode,tier,score}]，僅 COM_POPULAR）'"),
                        // 出餐時長（STB_07）的「快速出餐固定加分」第二檔沿用 price_level_config / popular_skin_config 先例单独建列：
                        // 不复用 condition_items / prerequisites，避免消费方把「主檔 + 快速档」两轨叠加误读成同一套条件阶梯。
                        new ContractSpec.ColumnSpec("meal_time_quick_band",
                                "ALTER TABLE biz_organic_score_rule ADD COLUMN meal_time_quick_band TEXT DEFAULT NULL COMMENT '出餐時長快速出餐固定加分第二檔 JSON（{maxMinutes,score}，僅 STB_07）'")
                ));
    }

    /** HR 入转调离单据表结构契约（与 {@code HrLifecycleSchemaInitializer} 同构，建表即可，无列级自愈）。 */
    public static ContractSpec hrLifecycleRequestContract() {
        return new ContractSpec(
                "hr-lifecycle-request",
                "hr_lifecycle_request",
                "CREATE TABLE IF NOT EXISTS hr_lifecycle_request ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                        + "req_no VARCHAR(32) NOT NULL COMMENT '单据编号(RS+YYYYMMDD+4位序号)', "
                        + "type VARCHAR(16) NOT NULL COMMENT '单据类型: onboard/regular/transfer/dimission', "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'draft' COMMENT '单据状态: draft/pending/approved/rejected/completed', "
                        + "flow_no VARCHAR(64) DEFAULT NULL COMMENT '关联OA流程编号', "
                        + "user_id BIGINT DEFAULT NULL COMMENT '关联 sys_user.id(入职完成后回填)', "
                        + "emp_name VARCHAR(64) NOT NULL COMMENT '姓名/候选人姓名', "
                        + "emp_no VARCHAR(32) DEFAULT NULL COMMENT '员工工号(入职完成后回填)', "
                        + "dept_id BIGINT DEFAULT NULL COMMENT '目标部门ID', "
                        + "dept_name VARCHAR(128) DEFAULT NULL COMMENT '部门名称快照', "
                        + "position_id BIGINT DEFAULT NULL COMMENT '职位ID', "
                        + "position_name VARCHAR(128) DEFAULT NULL COMMENT '职位名称快照', "
                        + "effective_date DATE DEFAULT NULL COMMENT '生效日期', "
                        + "reason VARCHAR(512) DEFAULT NULL COMMENT '申请事由', "
                        + "offer_date DATE DEFAULT NULL COMMENT 'Offer发放日期', "
                        + "probation_months INT DEFAULT NULL COMMENT '试用期月数', "
                        + "expected_regular_date DATE DEFAULT NULL COMMENT '预计转正日期', "
                        + "id_card_no VARCHAR(64) DEFAULT NULL COMMENT '证件号码', "
                        + "mobile VARCHAR(32) DEFAULT NULL COMMENT '手机号', "
                        + "email VARCHAR(128) DEFAULT NULL COMMENT '邮箱', "
                        + "candidate_info JSON DEFAULT NULL COMMENT '入职资料JSON', "
                        + "old_dept_name VARCHAR(128) DEFAULT NULL COMMENT '调动前部门快照', "
                        + "old_position_name VARCHAR(128) DEFAULT NULL COMMENT '调动前职位快照', "
                        + "new_dept_id BIGINT DEFAULT NULL COMMENT '调入部门ID', "
                        + "new_dept_name VARCHAR(128) DEFAULT NULL COMMENT '调入部门名称快照', "
                        + "new_position_id BIGINT DEFAULT NULL COMMENT '调入职位ID', "
                        + "new_position_name VARCHAR(128) DEFAULT NULL COMMENT '调入职位名称快照', "
                        + "new_company VARCHAR(128) DEFAULT NULL COMMENT '调动后任职公司', "
                        + "new_superior VARCHAR(64) DEFAULT NULL COMMENT '调动后直属上级', "
                        + "dimission_type VARCHAR(32) DEFAULT NULL COMMENT '离职类型: voluntary/involuntary/expired', "
                        + "last_work_date DATE DEFAULT NULL COMMENT '最后工作日', "
                        + "settlement_info JSON DEFAULT NULL COMMENT '离职结算JSON', "
                        + "remark VARCHAR(512) DEFAULT NULL COMMENT '备注/办理结果说明', "
                        + "contract_id BIGINT DEFAULT NULL COMMENT '被续签的原合同ID(emp_contract.id)', "
                        + "contract_no VARCHAR(64) DEFAULT NULL COMMENT '原合同编号快照', "
                        + "new_contract_no VARCHAR(64) DEFAULT NULL COMMENT '新合同编号', "
                        + "new_contract_type VARCHAR(32) DEFAULT NULL COMMENT '新合同类型(HR字典 CONTRACT_TYPE)', "
                        + "new_contract_company VARCHAR(128) DEFAULT NULL COMMENT '新合同签约主体(HR字典 EMPLOYER_COMPANY)', "
                        + "new_contract_start_date DATE DEFAULT NULL COMMENT '新合同开始日期', "
                        + "new_contract_end_date DATE DEFAULT NULL COMMENT '新合同结束日期', "
                        + "created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除', "
                        + "UNIQUE KEY uk_hlr_req_no (req_no), "
                        + "KEY idx_hlr_type_status (type, status), "
                        + "KEY idx_hlr_user (user_id), "
                        + "KEY idx_hlr_flow_no (flow_no), "
                        + "KEY idx_hlr_emp_no (emp_no)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='HR入转调离生命周期单据'",
                java.util.List.of(
                        // P0 合同续签：列契约自愈（存量库缺列时启动即补，不依赖 applyOnce）
                        new ContractSpec.ColumnSpec("contract_id",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN contract_id BIGINT DEFAULT NULL COMMENT '被续签的原合同ID(emp_contract.id)'"),
                        new ContractSpec.ColumnSpec("contract_no",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN contract_no VARCHAR(64) DEFAULT NULL COMMENT '原合同编号快照'"),
                        new ContractSpec.ColumnSpec("new_contract_no",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN new_contract_no VARCHAR(64) DEFAULT NULL COMMENT '新合同编号'"),
                        new ContractSpec.ColumnSpec("new_contract_type",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN new_contract_type VARCHAR(32) DEFAULT NULL COMMENT '新合同类型(HR字典 CONTRACT_TYPE)'"),
                        new ContractSpec.ColumnSpec("new_contract_company",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN new_contract_company VARCHAR(128) DEFAULT NULL COMMENT '新合同签约主体(HR字典 EMPLOYER_COMPANY)'"),
                        new ContractSpec.ColumnSpec("new_contract_start_date",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN new_contract_start_date DATE DEFAULT NULL COMMENT '新合同开始日期'"),
                        new ContractSpec.ColumnSpec("new_contract_end_date",
                                "ALTER TABLE hr_lifecycle_request ADD COLUMN new_contract_end_date DATE DEFAULT NULL COMMENT '新合同结束日期'")
                ));
    }

    /** 授权变更审计日志表结构契约（与 {@code PermissionAuditSchemaInitializer} 同构，建表即可，无列级自愈）。 */
    public static ContractSpec permAuditLogContract() {
        return new ContractSpec(
                "perm-audit-log",
                "sys_permission_audit_log",
                "CREATE TABLE IF NOT EXISTS sys_permission_audit_log ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "target_type VARCHAR(20) NOT NULL COMMENT '授权对象类型: role/department', "
                        + "target_id BIGINT NOT NULL COMMENT '角色ID 或 部门ID', "
                        + "target_name VARCHAR(128) DEFAULT NULL COMMENT '目标名称快照', "
                        + "system_code VARCHAR(64) DEFAULT NULL COMMENT '业务系统编码, 跨系统操作为 NULL', "
                        + "change_type VARCHAR(20) NOT NULL COMMENT '变更类型: GRANT/REVOKE/UPDATE/DELETE/COPY/BIND/STATUS', "
                        + "before_snapshot TEXT DEFAULT NULL COMMENT '变更前快照 JSON', "
                        + "after_snapshot TEXT DEFAULT NULL COMMENT '变更后快照 JSON', "
                        + "operator VARCHAR(64) DEFAULT NULL COMMENT '操作人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '记录时间', "
                        + "KEY idx_perm_audit_target (target_type, target_id, created_at), "
                        + "KEY idx_perm_audit_operator (operator, created_at), "
                        + "KEY idx_perm_audit_time (created_at)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='授权变更审计日志表'",
                java.util.List.of());
    }

    /** V0 §八 V0-6：ai_delivery_log 结构契约（无列级自愈，建表即可）。 */
    public static ContractSpec deliveryLogContract() {
        return new ContractSpec(
                "ai-delivery-log",
                "ai_delivery_log",
                "CREATE TABLE IF NOT EXISTS ai_delivery_log ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键', "
                        + "tool_key VARCHAR(64) NOT NULL, channel VARCHAR(32) NOT NULL, caller VARCHAR(64), "
                        + "conversation_pk BIGINT, conversation_id VARCHAR(64), "
                        + "recipient_summary VARCHAR(255), subject_preview VARCHAR(255), "
                        + "status VARCHAR(16) NOT NULL, external_errcode VARCHAR(32), error_message VARCHAR(512), "
                        + "attempts INT NOT NULL DEFAULT 1, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "KEY idx_delivery_tool_time (tool_key, created_at), "
                        + "KEY idx_delivery_status (status, created_at), "
                        + "KEY idx_delivery_conv (conversation_pk)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 通知外部投递日志'",
                java.util.List.of());
    }

    /**
     * 业务 AI 场景开关表启动自愈契约：只保证表与关键列存在（不带 FK/CHECK），
     * 权威 DDL（含 CHECK 与外键、默认登记的 meeting_minutes 行）由 319 脚本的 applyOnce 负责。
     */
    private static ContractSpec aiSceneConfigContract() {
        return new ContractSpec(
                "ai-scene-config",
                "ai_scene_config",
                "CREATE TABLE IF NOT EXISTS ai_scene_config ("
                        + "scene_key VARCHAR(64) NOT NULL COMMENT '场景标识', "
                        + "enabled TINYINT NOT NULL DEFAULT 0 COMMENT '1=启用 0=停用', "
                        + "version BIGINT NOT NULL DEFAULT 0 COMMENT '乐观锁版本', "
                        + "reason VARCHAR(255) DEFAULT NULL COMMENT '最近变更原因', "
                        + "created_by BIGINT DEFAULT NULL COMMENT '创建人(sys_user.id)', "
                        + "updated_by BIGINT DEFAULT NULL COMMENT '最后更新人(sys_user.id)', "
                        + "created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "PRIMARY KEY (scene_key)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='业务 AI 场景开关'",
                java.util.List.of());
    }

    /** 预留：当前本契约直接包含在 allContracts 中，本方法存在只为向后兼容旧initializer 写法。 */
    public static void registerDeliveryLog() {
        // no-op：契约已在 allContracts 里，无需可变的注册列表。
    }

    /**
     * 文檔中心三表契約（DDL 與 233 腳本逐字一致）：doc_space / doc_node / doc_view_log。
     * <p>登記理由：文檔庫列表/詳情/留痕全部按實體字段拼 SELECT，任何環境缺表缺列
     * 都會把整個模塊打成 500；applyOnce 漏跑時由本契約每次啟動自愈。
     */
    public static List<ContractSpec> docCenterContracts() {
        return List.of(
                new ContractSpec("doc-space", "doc_space",
                        "CREATE TABLE IF NOT EXISTS doc_space ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵ID', "
                                + "name VARCHAR(64) NOT NULL COMMENT '空間名稱', "
                                + "icon VARCHAR(16) DEFAULT NULL COMMENT '空間圖標（emoji）', "
                                + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序（小在前）', "
                                + "description VARCHAR(255) DEFAULT NULL COMMENT '空間說明', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最後更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                                + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '邏輯刪除', "
                                + "KEY idx_doc_space_sort (sort_order)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DOC-文檔空間'",
                        List.of(
                                new ContractSpec.ColumnSpec("name", "ADD COLUMN name VARCHAR(64) NOT NULL COMMENT '空間名稱'"),
                                new ContractSpec.ColumnSpec("icon", "ADD COLUMN icon VARCHAR(16) DEFAULT NULL COMMENT '空間圖標（emoji）'"),
                                new ContractSpec.ColumnSpec("sort_order", "ADD COLUMN sort_order INT NOT NULL DEFAULT 0 COMMENT '排序（小在前）'"))),
                new ContractSpec("doc-node", "doc_node",
                        "CREATE TABLE IF NOT EXISTS doc_node ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵ID', "
                                + "space_id BIGINT NOT NULL COMMENT '所屬空間ID', "
                                + "category VARCHAR(64) NOT NULL DEFAULT '未分類' COMMENT '文檔分類', "
                                + "title VARCHAR(200) NOT NULL COMMENT '文檔標題', "
                                + "doc_type TINYINT NOT NULL DEFAULT 1 COMMENT '類型: 1=在線文檔 2=表格 3=幻燈片 4=PDF 5=外部鏈接', "
                                + "status TINYINT NOT NULL DEFAULT 1 COMMENT '狀態: 1=草稿 2=評審中 3=已發布 4=已歸檔', "
                                + "tags VARCHAR(255) DEFAULT NULL COMMENT '標籤（逗號分隔）', "
                                + "owner_user_id BIGINT DEFAULT NULL COMMENT '負責人用戶ID', "
                                + "owner_name VARCHAR(64) DEFAULT NULL COMMENT '負責人姓名', "
                                + "tencent_file_id VARCHAR(64) DEFAULT NULL COMMENT '騰訊文檔fileID', "
                                + "tencent_url VARCHAR(500) NOT NULL COMMENT '騰訊文檔鏈接', "
                                + "biz_type VARCHAR(16) DEFAULT NULL COMMENT '業務掛接類型: REQ', "
                                + "biz_id BIGINT DEFAULT NULL COMMENT '業務掛接ID', "
                                + "summary VARCHAR(1000) DEFAULT NULL COMMENT '文檔摘要', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最後更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                                + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '邏輯刪除', "
                                + "KEY idx_doc_node_space (space_id, deleted), "
                                + "KEY idx_doc_node_biz (biz_type, biz_id), "
                                + "KEY idx_doc_node_file (tencent_file_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DOC-文檔元數據索引'",
                        List.of(
                                new ContractSpec.ColumnSpec("tencent_file_id", "ADD COLUMN tencent_file_id VARCHAR(64) DEFAULT NULL COMMENT '騰訊文檔fileID'"),
                                new ContractSpec.ColumnSpec("tencent_url", "ADD COLUMN tencent_url VARCHAR(500) NOT NULL COMMENT '騰訊文檔鏈接'"),
                                new ContractSpec.ColumnSpec("biz_type", "ADD COLUMN biz_type VARCHAR(16) DEFAULT NULL COMMENT '業務掛接類型: REQ'"),
                                new ContractSpec.ColumnSpec("biz_id", "ADD COLUMN biz_id BIGINT DEFAULT NULL COMMENT '業務掛接ID'"),
                                new ContractSpec.ColumnSpec("summary", "ADD COLUMN summary VARCHAR(1000) DEFAULT NULL COMMENT '文檔摘要'"))),
                new ContractSpec("doc-view-log", "doc_view_log",
                        "CREATE TABLE IF NOT EXISTS doc_view_log ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵ID', "
                                + "node_id BIGINT NOT NULL COMMENT '文檔ID', "
                                + "user_id BIGINT DEFAULT NULL COMMENT '查閱人用戶ID', "
                                + "user_name VARCHAR(64) DEFAULT NULL COMMENT '查閱人姓名', "
                                + "department VARCHAR(128) DEFAULT NULL COMMENT '部門（快照）', "
                                + "viewed_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '查閱時間', "
                                + "duration_sec INT DEFAULT NULL COMMENT '停留時長秒', "
                                + "KEY idx_doc_view_log_node (node_id, viewed_at), "
                                + "KEY idx_doc_view_log_user (user_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DOC-查閱審計留痕'",
                        List.of(
                                new ContractSpec.ColumnSpec("node_id", "ADD COLUMN node_id BIGINT NOT NULL COMMENT '文檔ID'"),
                                new ContractSpec.ColumnSpec("duration_sec", "ADD COLUMN duration_sec INT DEFAULT NULL COMMENT '停留時長秒'"))));
    }

    /**
     * 文檔中心學習路徑兩表契約（DDL 與 234 腳本逐字一致）：doc_learning_path / doc_learning_path_item。
     * <p>登記理由：路徑列表/詳情按實體字段拼 SELECT，缺表缺列會把新人入職包入口打成 500；
     * applyOnce 漏跑時由本契約每次啟動自愈。
     */
    public static List<ContractSpec> docLearningContracts() {
        return List.of(
                new ContractSpec("doc-learning-path", "doc_learning_path",
                        "CREATE TABLE IF NOT EXISTS doc_learning_path ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵ID', "
                                + "name VARCHAR(64) NOT NULL COMMENT '路徑名稱', "
                                + "description VARCHAR(255) DEFAULT NULL COMMENT '路徑說明', "
                                + "status TINYINT NOT NULL DEFAULT 1 COMMENT '1=啟用 0=停用', "
                                + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序（小在前）', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最後更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                                + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '邏輯刪除', "
                                + "KEY idx_doc_learning_path_sort (sort_order)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DOC-學習路徑'",
                        List.of(
                                new ContractSpec.ColumnSpec("name", "ADD COLUMN name VARCHAR(64) NOT NULL COMMENT '路徑名稱'"),
                                new ContractSpec.ColumnSpec("status", "ADD COLUMN status TINYINT NOT NULL DEFAULT 1 COMMENT '1=啟用 0=停用'"),
                                new ContractSpec.ColumnSpec("sort_order", "ADD COLUMN sort_order INT NOT NULL DEFAULT 0 COMMENT '排序（小在前）'"))),
                new ContractSpec("doc-learning-item", "doc_learning_path_item",
                        "CREATE TABLE IF NOT EXISTS doc_learning_path_item ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵ID', "
                                + "path_id BIGINT NOT NULL COMMENT '所屬路徑ID', "
                                + "node_id BIGINT NOT NULL COMMENT '文檔ID', "
                                + "sort_order INT NOT NULL DEFAULT 0 COMMENT '路徑內順序', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                                + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最後更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                                + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '邏輯刪除', "
                                + "KEY idx_doc_learning_item_path (path_id, sort_order), "
                                + "KEY idx_doc_learning_item_node (node_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='DOC-學習路徑條目'",
                        List.of(
                                new ContractSpec.ColumnSpec("path_id", "ADD COLUMN path_id BIGINT NOT NULL COMMENT '所屬路徑ID'"),
                                new ContractSpec.ColumnSpec("node_id", "ADD COLUMN node_id BIGINT NOT NULL COMMENT '文檔ID'"),
                                new ContractSpec.ColumnSpec("sort_order", "ADD COLUMN sort_order INT NOT NULL DEFAULT 0 COMMENT '路徑內順序'"))));
    }

    /** 交互式相似推薦配置三表契約（DDL 與 339 腳本逐字一致）。 */
    public static List<ContractSpec> similarRecommendationContracts() {
        return List.of(
                new ContractSpec("similar-recommendation-revision", "biz_ad_algorithm_revision",
                        "CREATE TABLE IF NOT EXISTS biz_ad_algorithm_revision ("
                                + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                                + "algorithm_id BIGINT NOT NULL COMMENT '算法主键(biz_ad_algorithm.id)', "
                                + "revision INT NOT NULL COMMENT '算法内版本序号，从1递增', "
                                + "schema_version INT NOT NULL DEFAULT 1 COMMENT '参数协议版本', "
                                + "params_snapshot JSON NOT NULL COMMENT '不可变参数快照(已通过schema校验)', "
                                + "content_hash CHAR(64) NOT NULL COMMENT '规范化快照摘要(SHA-256)', "
                                + "created_by VARCHAR(64) COMMENT '发布人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '发布时间', "
                                + "UNIQUE KEY uk_algo_revision (algorithm_id, revision), "
                                + "UNIQUE KEY uk_algo_revision_ref (algorithm_id, id), "
                                + "KEY idx_revision_algorithm (algorithm_id), "
                                + "CONSTRAINT fk_revision_algorithm FOREIGN KEY (algorithm_id) REFERENCES biz_ad_algorithm (id) ON DELETE RESTRICT, "
                                + "CONSTRAINT ck_revision_no CHECK (revision > 0), "
                                + "CONSTRAINT ck_revision_schema CHECK (schema_version > 0)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='算法不可变版本表(交互式相似推荐)'",
                        List.of()),
                new ContractSpec("similar-recommendation-binding", "biz_ad_waterfall_recommendation",
                        "CREATE TABLE IF NOT EXISTS biz_ad_waterfall_recommendation ("
                                + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                                + "waterfall_id BIGINT NOT NULL COMMENT '瀑布流策略主键(biz_ad_waterfall.id)', "
                                + "scene_code TINYINT NOT NULL DEFAULT 1 COMMENT '场景: 1=详情返回瀑布流 2/3=预留首期不可启用', "
                                + "algorithm_id BIGINT NOT NULL COMMENT '相似推荐算法主键(type17)', "
                                + "algorithm_revision_id BIGINT NOT NULL COMMENT '引用的不可变版本主键', "
                                + "enabled TINYINT NOT NULL DEFAULT 0 COMMENT '启用: 0=关闭 1=启用', "
                                + "candidate_scope TINYINT NOT NULL DEFAULT 1 COMMENT '候选范围: 1=全部合格商家 2=仅有效投流商家', "
                                + "business_type TINYINT NOT NULL COMMENT '业务类型: 1=外卖到家 2=团购到店(服务端校验)', "
                                + "biz_channel TINYINT NOT NULL COMMENT '业务频道: 1=美食外卖 2=超市百货 3=团购到店(服务端校验)', "
                                + "version BIGINT NOT NULL DEFAULT 0 COMMENT '乐观锁版本', "
                                + "updated_by VARCHAR(64) COMMENT '最后更新人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                                + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                                + "UNIQUE KEY uk_waterfall_scene (waterfall_id, scene_code), "
                                + "KEY idx_rec_revision (algorithm_revision_id), "
                                + "KEY idx_rec_algorithm (algorithm_id, enabled), "
                                + "CONSTRAINT fk_rec_waterfall FOREIGN KEY (waterfall_id) REFERENCES biz_ad_waterfall (id) ON DELETE RESTRICT, "
                                + "CONSTRAINT fk_rec_revision FOREIGN KEY (algorithm_revision_id, algorithm_id) REFERENCES biz_ad_algorithm_revision (algorithm_id, id) ON DELETE RESTRICT, "
                                + "CONSTRAINT ck_rec_scene CHECK (scene_code IN (1, 2, 3)), "
                                + "CONSTRAINT ck_rec_enabled CHECK (enabled IN (0, 1)), "
                                + "CONSTRAINT ck_rec_scope CHECK (candidate_scope IN (1, 2))"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='瀑布流相似推荐场景绑定表'",
                        List.of()),
                new ContractSpec("similar-recommendation-traffic", "biz_ad_waterfall_recommendation_traffic",
                        "CREATE TABLE IF NOT EXISTS biz_ad_waterfall_recommendation_traffic ("
                                + "binding_id BIGINT NOT NULL COMMENT '场景绑定主键', "
                                + "traffic_algorithm_id BIGINT NOT NULL COMMENT '允许的投流算法主键(type15)', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                                + "PRIMARY KEY (binding_id, traffic_algorithm_id), "
                                + "KEY idx_rec_traffic_algo (traffic_algorithm_id), "
                                + "CONSTRAINT fk_rec_traffic_binding FOREIGN KEY (binding_id) REFERENCES biz_ad_waterfall_recommendation (id) ON DELETE CASCADE, "
                                + "CONSTRAINT fk_rec_traffic_algo FOREIGN KEY (traffic_algorithm_id) REFERENCES biz_ad_algorithm (id) ON DELETE RESTRICT"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='相似推荐允许投流算法集合表'",
                        List.of()));
    }

    /**
     * 团购瀑布流维度列契约（DDL 与 sql/341_group_buy_waterfall.sql 逐字一致）：
     * biz_ad_waterfall 自 13 脚本起全环境存在，因此只声明补列自愈（createTableIfMissing=null）；
     * AdWaterfall 实体已带这些字段，缺列会让团购瀑布流保存/列表直接 Unknown column 报错。
     */
    public static List<ContractSpec> groupBuyWaterfallContracts() {
        return List.of(new ContractSpec(
                "groupbuy-waterfall-dimension-cols",
                "biz_ad_waterfall",
                null,
                List.of(
                        new ContractSpec.ColumnSpec("business_type",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN business_type TINYINT NOT NULL DEFAULT 1"
                                        + " COMMENT '业务线: 1=外卖到家 2=团购到店'"),
                        new ContractSpec.ColumnSpec("content_type",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN content_type TINYINT NOT NULL DEFAULT 1"
                                        + " COMMENT '展示维度: 1=门店 2=商品（仅团购到店可为2）'"),
                        new ContractSpec.ColumnSpec("display_category_mode",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN display_category_mode VARCHAR(16) DEFAULT NULL"
                                        + " COMMENT '展示类目数据来源: algorithm=算法提供 category=类目 custom=自定义'"),
                        new ContractSpec.ColumnSpec("layout_columns",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN layout_columns TINYINT NOT NULL DEFAULT 1"
                                        + " COMMENT '展示布局: 1=单列 2=双列'"),
                        new ContractSpec.ColumnSpec("biz_channel",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN biz_channel VARCHAR(16) DEFAULT NULL"
                                        + " COMMENT '外卖业务频道: food/supermarket；团购固定 groupBuy'"),
                        new ContractSpec.ColumnSpec("sort_mode",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN sort_mode VARCHAR(16) DEFAULT NULL"
                                        + " COMMENT '类目候选排序: score/sales/distance/random'"),
                        new ContractSpec.ColumnSpec("fallback_category_ids",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN fallback_category_ids JSON DEFAULT NULL"
                                        + " COMMENT '类目兜底ID数组(商品/门店类目模式；商品维度算法模式的兜底)'"),
                        new ContractSpec.ColumnSpec("fixed_slots",
                                "ALTER TABLE biz_ad_waterfall ADD COLUMN fixed_slots JSON DEFAULT NULL"
                                        + " COMMENT '固定展示内容坑位数组(custom模式: position/itemId/itemName/stock/status)'"))));
    }

    /**
     * 商家权限配置、商家自助改密与门店级数据授权的关键结构。
     * <p>DDL 与 DataInitializer / BizDataInitializer 的 core:app-token-v1 /
     * biz:merchant-account-token-version-v1 / iam:data-auth-store-v1 迁移逐字一致
     * （由脚本从迁移源码抽取生成，避免两侧手写漂移），谁先执行都不会同列两形、同表两形。
     */
    public static List<ContractSpec> merchantPermDataAuthContracts() {
        return List.of(
                new ContractSpec("sys-user-active-app-token", "sys_user", null,
                        List.of(new ContractSpec.ColumnSpec("active_app_token",
                                "ALTER TABLE sys_user ADD COLUMN active_app_token VARCHAR(512) NULL COMMENT "
                                + "'当前活跃的商家端APP令牌（平台员工登录商家端APP用，与active_token分列）' AFTER active_token"))),
                new ContractSpec("biz-merchant-account-token-version", "biz_merchant_account", null,
                        List.of(new ContractSpec.ColumnSpec("token_version",
                                "ALTER TABLE biz_merchant_account ADD COLUMN token_version INT NOT NULL DEFAULT 0 COMMENT '令牌版本号：改密即 +1，签发时写入 tv 声明，不匹配立刻失效' AFTER status"))),
                new ContractSpec("sys-data-authorization-store", "sys_data_authorization_store",
                        "CREATE TABLE IF NOT EXISTS sys_data_authorization_store (id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                                + "target_type VARCHAR(20) NOT NULL COMMENT '授权对象类型: role / department', target_id BIGINT NOT NULL "
                                + "COMMENT '角色ID 或 部门ID', store_code VARCHAR(32) NOT NULL COMMENT '授权门店编码 (biz_store.store_code)', "
                                + "status TINYINT DEFAULT 1 COMMENT '1=启用 0=停用', created_by VARCHAR(64) NULL COMMENT '创建人', "
                                + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON "
                                + "UPDATE CURRENT_TIMESTAMP, UNIQUE KEY uk_target_store (target_type, target_id, store_code)) "
                                + "COMMENT='数据授权表：角色/部门 → 可见门店范围'",
                        List.of()));
    }

    /**
     * 员工登录日志通道列（web=后台网页 / app=商家端 APP）。
     * <p>建表与补列 DDL 直接引用 {@code LoginLogSchemaInitializer} 的常量，迁移与契约只有一份真值，
     * 谁先执行都不会同列两形。检查约束不在契约自愈范围内，由 core:login-log-channel-v1.0 的后置校验守住。
     */
    public static ContractSpec loginLogChannelContract() {
        return new ContractSpec("sys-login-log-channel", com.mftb.admin.config.LoginLogSchemaInitializer.TABLE,
                com.mftb.admin.config.LoginLogSchemaInitializer.CREATE_TABLE_DDL,
                List.of(new ContractSpec.ColumnSpec("login_channel",
                        com.mftb.admin.config.LoginLogSchemaInitializer.ADD_CHANNEL_COLUMN_DDL)));
    }

    /**
     * 星星定价推广对象快照列契约（DDL 与 sql/342_star_product_pricing.sql 逐字一致）：
     * 表自早期脚本全环境存在，只声明补列自愈；存量记录默认 1=门店与历史语义一致。
     */

    public static List<ContractSpec> starPricingTargetContracts() {
        return List.of(new ContractSpec(
                "star-pricing-target-type",
                "biz_ad_pricing_star",
                null,
                List.of(new ContractSpec.ColumnSpec("target_type",
                        "ALTER TABLE biz_ad_pricing_star ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1"
                                + " COMMENT '推广对象快照: 1=门店 2=商品（保存时从星星算法协议推导）'"))));
    }

    /**
     * 团购商品星星订单列契约（DDL 与 sql/343_star_product_order.sql 逐字一致）：
     * biz_ad_order 自初始 schema 全环境存在，只声明补列自愈；存量订单默认 1=门店、商品列为空。
     * 商品编码索引不阻断业务，不入必需列契约，由迁移任务幂等补建。
     */
    public static List<ContractSpec> starOrderProductContracts() {
        return List.of(new ContractSpec(
                "star-order-product-cols",
                "biz_ad_order",
                null,
                List.of(
                        new ContractSpec.ColumnSpec("target_type",
                                "ALTER TABLE biz_ad_order ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1"
                                        + " COMMENT '推广对象快照: 1=门店 2=商品（下单时从星星算法协议推导）'"),
                        new ContractSpec.ColumnSpec("product_id",
                                "ALTER TABLE biz_ad_order ADD COLUMN product_id VARCHAR(64) DEFAULT NULL"
                                        + " COMMENT '团购商品编码快照（仅商品订单；真实目录接入后为外部系统ID）'"),
                        new ContractSpec.ColumnSpec("product_name",
                                "ALTER TABLE biz_ad_order ADD COLUMN product_name VARCHAR(128) DEFAULT NULL"
                                        + " COMMENT '团购商品名称快照（仅商品订单）'") )));
    }

    /**
     * 团购投流定价推广对象快照列契约（DDL 与 sql/410_groupbuy_traffic_target_type.sql 逐字一致）：
     * biz_ad_pricing_traffic 自 70 脚本起全环境存在，只声明补列自愈；存量记录默认 1=门店与历史语义一致，
     * 商品投流的 target_type=2 记录由后续批次按算法协议推导写入，本期不动现有读写路径。
     */
    public static List<ContractSpec> trafficPricingTargetContracts() {
        return List.of(new ContractSpec(
                "traffic-pricing-target-type",
                "biz_ad_pricing_traffic",
                null,
                List.of(new ContractSpec.ColumnSpec("target_type",
                        "ALTER TABLE biz_ad_pricing_traffic ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1"
                                + " COMMENT '推广对象快照: 1=门店 2=商品（保存时从投流算法协议推导）'"))));
    }

    /**
     * 团购投流展示配置推广对象切片列契约（DDL 与 sql/410_groupbuy_traffic_target_type.sql 逐字一致）：
     * biz_ad_display_config 自 393 脚本起全环境存在，只声明补列自愈；存量记录默认 1=门店保持原「广告×频道」口径，
     * 商品投流的展示配置（封面/介绍图/停售开关）由后续批次按 target_type=2 分片落库。
     */
    public static List<ContractSpec> displayConfigTargetContracts() {
        return List.of(new ContractSpec(
                "display-config-target-type",
                "biz_ad_display_config",
                null,
                List.of(new ContractSpec.ColumnSpec("target_type",
                        "ALTER TABLE biz_ad_display_config ADD COLUMN target_type TINYINT NOT NULL DEFAULT 1"
                                + " COMMENT '推广对象维度: 1=门店 2=商品（卡片级展示配置的第三种切片）'"))));
    }

    /**
     * 团购商品目录表契约（DDL 与 sql/351_groupbuy_product_catalog.sql 逐字一致）：
     * 商品推广售卖资格与归属校验真源；建表自愈不含种子，种子由迁移任务在表空时写入一次。
     */
    public static List<ContractSpec> groupbuyProductCatalogContracts() {
        return List.of(new ContractSpec(
                "groupbuy-product-catalog",
                "biz_groupbuy_product",
                "CREATE TABLE IF NOT EXISTS biz_groupbuy_product ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键', "
                        + "product_code VARCHAR(64) NOT NULL COMMENT '团购商品编码（外部目录ID，下单快照锚点）', "
                        + "product_name VARCHAR(128) NOT NULL COMMENT '商品名称（下单快照真源，服务端覆盖前端传值）', "
                        + "brand VARCHAR(32) NOT NULL COMMENT '品牌: flashBee/mFood', "
                        + "group_code VARCHAR(64) NOT NULL COMMENT '归属集团编码（关联推广金账户与屏蔽主体）', "
                        + "group_name VARCHAR(128) NOT NULL COMMENT '归属集团名称快照', "
                        + "category_code VARCHAR(32) NOT NULL COMMENT '商品分类编码（pc_set 等目录分类）', "
                        + "category_name VARCHAR(64) DEFAULT NULL COMMENT '商品分类名称快照', "
                        + "channel VARCHAR(16) NOT NULL DEFAULT 'groupBuy' COMMENT '目录频道: groupBuy=团购到店', "
                        + "price DECIMAL(10,2) NOT NULL COMMENT '团购价(MOP)，金额禁用 float', "
                        + "origin_price DECIMAL(10,2) DEFAULT NULL COMMENT '原价快照', "
                        + "monthly_sales INT DEFAULT NULL COMMENT '月销量（展示辅助）', "
                        + "stock INT DEFAULT NULL COMMENT '商品剩余库存（NULL=不限；非广告格子配额）', "
                        + "image VARCHAR(16) DEFAULT NULL COMMENT '缩略图标（emoji）', "
                        + "enabled TINYINT NOT NULL DEFAULT 1 COMMENT '1=在售 0=已下架，CHECK 约束兜底', "
                        + "remark VARCHAR(255) DEFAULT NULL COMMENT '备注', "
                        + "created_by VARCHAR(64) DEFAULT NULL COMMENT '创建人', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_groupbuy_product_code (product_code), "
                        + "KEY idx_groupbuy_product_group (group_code, brand, channel), "
                        + "CONSTRAINT ck_groupbuy_product_enabled CHECK (enabled IN (0, 1))"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='团购商品目录（商品推广售卖资格与归属校验真源）'",
                List.of()));
    }

    /**
     * 团购商品主数据扩列契约（DDL 与 sql/355_groupbuy_product_master.sql 逐字一致）：
     * 商品管理菜单把目录表升为一品一条的商品主数据，新增类型/销售时间/规格/四类库存/成本价/积分/佣金/可售状态/销售状态列；
     * 枚举类列附 CHECK 兜底，库存类非负。可售门店绑定表另建。
     */
    public static List<ContractSpec> groupbuyProductMasterContracts() {
        return List.of(
                new ContractSpec(
                        "groupbuy-product-master-cols",
                        "biz_groupbuy_product",
                        null,
                        List.of(
                                new ContractSpec.ColumnSpec("product_type",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN product_type VARCHAR(20) DEFAULT NULL"
                                                + " CHECK (product_type IS NULL OR product_type IN ('meal', 'physical', 'times_card', 'voucher', 'reservation'))"
                                                + " COMMENT '商品類型: meal=團餐商品 physical=實物商品 times_card=次數卡 voucher=團購代金券 reservation=預約商品'"),
                                new ContractSpec.ColumnSpec("sale_start_date",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN sale_start_date DATE DEFAULT NULL COMMENT '銷售開始日期'"),
                                new ContractSpec.ColumnSpec("sale_end_date",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN sale_end_date DATE DEFAULT NULL COMMENT '銷售結束日期（NULL=長期有效）'"),
                                new ContractSpec.ColumnSpec("spec_count",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN spec_count INT NOT NULL DEFAULT 1"
                                                + " CHECK (spec_count >= 1) COMMENT '規格數量（1=單規格）'"),
                                new ContractSpec.ColumnSpec("total_stock",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN total_stock INT DEFAULT NULL"
                                                + " CHECK (total_stock IS NULL OR total_stock >= 0) COMMENT '總庫存（NULL=不限）'"),
                                new ContractSpec.ColumnSpec("daily_stock",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN daily_stock INT DEFAULT NULL"
                                                + " CHECK (daily_stock IS NULL OR daily_stock >= 0) COMMENT '每日庫存（NULL=不限）'"),
                                new ContractSpec.ColumnSpec("remaining_daily_stock",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN remaining_daily_stock INT DEFAULT NULL"
                                                + " CHECK (remaining_daily_stock IS NULL OR remaining_daily_stock >= 0) COMMENT '剩餘每日庫存（NULL=不限）'"),
                                new ContractSpec.ColumnSpec("cost_price",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN cost_price DECIMAL(10,2) DEFAULT NULL"
                                                + " CHECK (cost_price IS NULL OR cost_price >= 0) COMMENT '供貨成本價(MOP)，金額禁用 float'"),
                                new ContractSpec.ColumnSpec("points_config",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN points_config VARCHAR(255) DEFAULT NULL COMMENT '積分抵扣配置'"),
                                new ContractSpec.ColumnSpec("commission_config",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN commission_config VARCHAR(255) DEFAULT NULL COMMENT '商品傭金配置'"),
                                new ContractSpec.ColumnSpec("user_sellable",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN user_sellable TINYINT NOT NULL DEFAULT 1"
                                                + " CHECK (user_sellable IN (0, 1)) COMMENT '用戶側可賣狀態: 1=可購買 0=不可購買'"),
                                new ContractSpec.ColumnSpec("sale_status",
                                        "ALTER TABLE biz_groupbuy_product ADD COLUMN sale_status VARCHAR(20) NOT NULL DEFAULT 'on'"
                                                + " CHECK (sale_status IN ('not_started', 'on', 'off')) COMMENT '銷售狀態: not_started=未開售 on=銷售中 off=已停售'"))),
                new ContractSpec(
                        "groupbuy-product-store",
                        "biz_groupbuy_product_store",
                        "CREATE TABLE IF NOT EXISTS biz_groupbuy_product_store ("
                                + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵', "
                                + "product_id BIGINT NOT NULL COMMENT '商品主鍵（biz_groupbuy_product.id）', "
                                + "store_id BIGINT NOT NULL COMMENT '門店主鍵（biz_store.id）', "
                                + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                                + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '創建時間', "
                                + "UNIQUE KEY uk_groupbuy_product_store (product_id, store_id), "
                                + "KEY idx_groupbuy_product_store_store (store_id)"
                                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購商品可售門店綁定'",
                        List.of()));
    }

    /**
     * 团购商品类目树契约（DDL 与 sql/359_groupbuy_category_tree.sql 逐字一致）：
     * 商品管理级联选择真源，最多三级；种子由迁移任务从现存商品类目编码派生，不在此重播。
     */
    public static List<ContractSpec> groupbuyCategoryTreeContracts() {
        return List.of(new ContractSpec(
                "groupbuy-category-tree",
                "biz_groupbuy_category",
                "CREATE TABLE IF NOT EXISTS biz_groupbuy_category ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主鍵', "
                        + "category_code VARCHAR(64) NOT NULL COMMENT '類目編碼（商品 category_code 参照本碼）', "
                        + "category_name VARCHAR(128) NOT NULL COMMENT '類目名稱', "
                        + "parent_id BIGINT NOT NULL DEFAULT 0 COMMENT '父類目ID（0=頂層）', "
                        + "level TINYINT NOT NULL DEFAULT 1 COMMENT '層級，最多三級' "
                        + "CHECK (level IN (1, 2, 3)), "
                        + "sort_order INT NOT NULL DEFAULT 1 COMMENT '同層排序', "
                        + "status TINYINT NOT NULL DEFAULT 1 COMMENT '1=啟用 0=停用' CHECK (status IN (0, 1)), "
                        + "remark VARCHAR(255) DEFAULT NULL COMMENT '備註', "
                        + "created_by VARCHAR(64) DEFAULT NULL COMMENT '創建人', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT NOT NULL DEFAULT 0, "
                        + "UNIQUE KEY uk_groupbuy_category_code (category_code), "
                        + "KEY idx_groupbuy_category_parent (parent_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='團購商品類目樹（最多三級，商品管理級聯真源）'",
                List.of()));
    }

    /**
     * 多商品订单结构契约（DDL 与 sql/352_star_order_multi_product.sql 逐字一致）：
     * 明细行商品归属列 + 主表商品子行数；存量行保持 NULL，读取时回退主表商品列。
     * 索引不阻断业务，不入必需列契约，由迁移任务幂等补建。
     */
    public static List<ContractSpec> starItemProductColsContracts() {
        return List.of(
                new ContractSpec(
                        "star-item-product-cols",
                        "biz_ad_order_item_star",
                        null,
                        List.of(
                                new ContractSpec.ColumnSpec("product_id",
                                        "ALTER TABLE biz_ad_order_item_star ADD COLUMN product_id VARCHAR(64) DEFAULT NULL"
                                                + " COMMENT '团购商品编码快照（多商品订单按行归属；存量单商品订单为空，读取回退主表）'"),
                                new ContractSpec.ColumnSpec("product_name",
                                        "ALTER TABLE biz_ad_order_item_star ADD COLUMN product_name VARCHAR(128) DEFAULT NULL"
                                                + " COMMENT '团购商品名称快照（服务端从目录表覆盖，不信任前端）'"))),
                new ContractSpec(
                        "star-order-product-count-col",
                        "biz_ad_order",
                        null,
                        List.of(new ContractSpec.ColumnSpec("product_count",
                                "ALTER TABLE biz_ad_order ADD COLUMN product_count SMALLINT DEFAULT NULL"
                                        + " COMMENT '商品子行数量（多商品订单≥2；单商品/门店订单为 NULL，读取按 1 处理）'"))));
    }

    /**
     * 订单成交定价快照结构契约（DDL 与 sql/361_ad_order_pricing_snapshot.sql 逐字一致）：
     * 定价引用列 + 不可变快照 JSON 列 + 来源标记。
     * <p>快照列缺失等于没有成交依据：退款会退回到“读当前定价”的旧行为，
     * 管理员改一次扣费梯度就能连带改写历史订单金额，所以本契约与索引均登记为必需。
     */
    public static List<ContractSpec> orderPricingSnapshotContracts() {
        return List.of(new ContractSpec(
                "ad-order-pricing-snapshot",
                "biz_ad_order",
                null,
                List.of(
                        new ContractSpec.ColumnSpec("pricing_type",
                                "ALTER TABLE biz_ad_order ADD COLUMN pricing_type TINYINT DEFAULT NULL"
                                        + " COMMENT '成交定价类型（算法类型）'"),
                        new ContractSpec.ColumnSpec("pricing_id",
                                "ALTER TABLE biz_ad_order ADD COLUMN pricing_id BIGINT DEFAULT NULL"
                                        + " COMMENT '成交定价主键（biz_ad_pricing_*.id；无独立定价的广告为空）'"),
                        new ContractSpec.ColumnSpec("pricing_no",
                                "ALTER TABLE biz_ad_order ADD COLUMN pricing_no VARCHAR(32) DEFAULT NULL"
                                        + " COMMENT '成交定价编号快照（对账追溯用）'"),
                        new ContractSpec.ColumnSpec("ad_name",
                                "ALTER TABLE biz_ad_order ADD COLUMN ad_name VARCHAR(128) DEFAULT NULL"
                                        + " COMMENT '成交定价的广告名称快照（改名不改历史；存量订单为空）'"),
                        new ContractSpec.ColumnSpec("algorithm_ref_id",
                                "ALTER TABLE biz_ad_order ADD COLUMN algorithm_ref_id BIGINT DEFAULT NULL"
                                        + " COMMENT '成交算法主键（独立定价/无算法的广告为空，与 algo_id 多义语义分离）'"),
                        new ContractSpec.ColumnSpec("pricing_snapshot",
                                "ALTER TABLE biz_ad_order ADD COLUMN pricing_snapshot TEXT DEFAULT NULL"
                                        + " COMMENT '成交定价快照 JSON（退款/取消/金额重算唯一依据）'"),
                        new ContractSpec.ColumnSpec("snapshot_source",
                                "ALTER TABLE biz_ad_order ADD COLUMN snapshot_source TINYINT DEFAULT NULL"
                                        + " COMMENT '快照来源: 1=成交快照 2=历史回填 3=待核验'")),
                List.of(new ContractSpec.IndexSpec("idx_ad_order_pricing",
                        "ALTER TABLE biz_ad_order ADD KEY idx_ad_order_pricing (pricing_type, pricing_id)"))));
    }

    /** V0 AI 治理底座契约（与 {@code AiGovernanceSchemaInitializer} 同构，确保启动自愈）。 */
    public static List<ContractSpec> aiGovernanceContracts() {
        return List.of(
                buildAiToolPolicy(),
                buildAiToolExecLog(),
                buildAiBudgetLedger(),
                buildAiGrantLog(),
                buildAiConversationEvent());
    }

    private static ContractSpec buildAiToolPolicy() {
        return new ContractSpec(
                "ai-tool-policy",
                "ai_tool_policy",
                "CREATE TABLE IF NOT EXISTS ai_tool_policy ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键', "
                        + "tool_key VARCHAR(64) NOT NULL COMMENT '工具唯一标识', "
                        + "enabled TINYINT NOT NULL DEFAULT 0 COMMENT '1=允许执行', "
                        + "risk_level VARCHAR(8) NOT NULL DEFAULT 'low' COMMENT 'low/medium/high', "
                        + "require_approval TINYINT NOT NULL DEFAULT 0 COMMENT '1=需审批凭证', "
                        + "data_scope_json TEXT DEFAULT NULL COMMENT '数据范围白名单', "
                        + "remark VARCHAR(255) DEFAULT NULL COMMENT '备注', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "deleted TINYINT DEFAULT 0, "
                        + "UNIQUE KEY uk_ai_tool_policy_key (tool_key)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 工具执行授权策略'",
                List.of());
    }

    private static ContractSpec buildAiToolExecLog() {
        return new ContractSpec(
                "ai-tool-exec-log",
                "ai_tool_exec_log",
                "CREATE TABLE IF NOT EXISTS ai_tool_exec_log ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "tool_key VARCHAR(64) NOT NULL, "
                        + "caller VARCHAR(64), conversation_id VARCHAR(64), args_digest VARCHAR(255), "
                        + "decision VARCHAR(16) NOT NULL, reject_reason VARCHAR(255), "
                        + "elapsed_ms BIGINT, success TINYINT, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "KEY idx_tool_exec_key_time (tool_key, created_at), "
                        + "KEY idx_tool_exec_caller (caller)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 工具执行审计'",
                List.of());
    }

    private static ContractSpec buildAiBudgetLedger() {
        return new ContractSpec(
                "ai-budget-ledger",
                "ai_budget_ledger",
                "CREATE TABLE IF NOT EXISTS ai_budget_ledger ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "username VARCHAR(64) NOT NULL, model_key VARCHAR(64), request_id VARCHAR(64) NOT NULL, "
                        + "reservation_tokens INT NOT NULL DEFAULT 0, reserved_cost DECIMAL(14,6) NOT NULL DEFAULT 0, "
                        + "actual_tokens INT, actual_cost DECIMAL(14,6), currency VARCHAR(8), "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'RESERVED', "
                        + "verification_status VARCHAR(16) NOT NULL DEFAULT 'ESTIMATED', "
                        + "error_message VARCHAR(255), "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                        + "UNIQUE KEY uk_budget_request (request_id), "
                        + "KEY idx_budget_user_time (username, created_at)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 预算流水'",
                List.of());
    }

    private static ContractSpec buildAiGrantLog() {
        return new ContractSpec(
                "ai-grant-log",
                "ai_grant_log",
                "CREATE TABLE IF NOT EXISTS ai_grant_log ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "flow_no VARCHAR(64) NOT NULL, request_id BIGINT, "
                        + "user_id BIGINT NOT NULL, username VARCHAR(64) NOT NULL, "
                        + "grant_type VARCHAR(32) NOT NULL, payload_json TEXT NOT NULL, "
                        + "status VARCHAR(16) NOT NULL DEFAULT 'GRANTED', "
                        + "error_message VARCHAR(255), operator VARCHAR(64), "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "UNIQUE KEY uk_grant_flow (flow_no), "
                        + "KEY idx_grant_user (user_id, created_at)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 发放幂等日志'",
                List.of());
    }

    private static ContractSpec buildAiConversationEvent() {
        return new ContractSpec(
                "ai-conversation-event",
                "ai_conversation_event",
                "CREATE TABLE IF NOT EXISTS ai_conversation_event ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY, "
                        + "conversation_pk BIGINT NOT NULL, conversation_no VARCHAR(64), "
                        + "event_type VARCHAR(32) NOT NULL, actor VARCHAR(64), payload_json MEDIUMTEXT, "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                        + "KEY idx_conv_event_pk (conversation_pk, created_at), "
                        + "KEY idx_conv_event_type (event_type)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='AI 会话执行事件'",
                List.of());
    }

    /** 基础表由人气商家基础迁移创建，此处统一提供新增列的幂等自愈定义。 */
    public static List<ContractSpec> hotDiscountContracts() {
        return List.of(
                new ContractSpec("hot-skin-discount-main", "biz_ad_pricing_hot", null, List.of(
                        new ContractSpec.ColumnSpec("discount_enabled", "ALTER TABLE biz_ad_pricing_hot ADD COLUMN discount_enabled TINYINT DEFAULT NULL COMMENT '折扣总开关，空值兼容旧规则'"),
                        new ContractSpec.ColumnSpec("discount_mode", "ALTER TABLE biz_ad_pricing_hot ADD COLUMN discount_mode VARCHAR(16) NOT NULL DEFAULT 'shared' COMMENT 'shared/independent'"),
                        new ContractSpec.ColumnSpec("small_discount_tiers", "ALTER TABLE biz_ad_pricing_hot ADD COLUMN small_discount_tiers JSON DEFAULT NULL COMMENT '小图折扣百分比梯度'"),
                        new ContractSpec.ColumnSpec("large_discount_tiers", "ALTER TABLE biz_ad_pricing_hot ADD COLUMN large_discount_tiers JSON DEFAULT NULL COMMENT '大图折扣百分比梯度'"))),
                new ContractSpec("hot-skin-discount-skin", "biz_ad_pricing_hot_skin", null, List.of(
                        new ContractSpec.ColumnSpec("display_mode", "ALTER TABLE biz_ad_pricing_hot_skin ADD COLUMN display_mode VARCHAR(16) DEFAULT NULL COMMENT 'small/large，旧皮肤待确认'"),
                        new ContractSpec.ColumnSpec("template_key", "ALTER TABLE biz_ad_pricing_hot_skin ADD COLUMN template_key VARCHAR(64) DEFAULT NULL COMMENT '固定皮肤模板键'")))
        );
    }

    private ContractSpec signboardPricingMain() {
        return new ContractSpec(
                "signboard-pricing-main",
                "biz_ad_pricing_signboard",
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_signboard ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "pricing_no VARCHAR(32) NOT NULL COMMENT '定价编号', "
                        + "algo_id BIGINT NOT NULL COMMENT '关联算法ID', "
                        + "algo_name VARCHAR(128) DEFAULT NULL COMMENT '算法名称快照', "
                        + "brand VARCHAR(32) DEFAULT NULL COMMENT '所属品牌', "
                        + "channel INT DEFAULT NULL COMMENT '业务频道', "
                        + "presale_days INT NOT NULL DEFAULT 7 COMMENT '预售天数', "
                        + "refund_enabled INT NOT NULL DEFAULT 1 COMMENT '退款开关', "
                        + "cancel_fee_tiers TEXT DEFAULT NULL COMMENT '取消扣费梯度JSON', "
                        + "discount_mode VARCHAR(10) NOT NULL DEFAULT 'local' COMMENT '折扣模式', "
                        + "global_discount_tiers TEXT DEFAULT NULL COMMENT '全局折扣梯度JSON', "
                        + "status INT NOT NULL DEFAULT 1 COMMENT '服务状态', "
                        + "remark VARCHAR(255) DEFAULT NULL COMMENT '备注', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_pricing_signboard_no (pricing_no), "
                        + "KEY idx_pricing_signboard_algo (algo_id), "
                        + "KEY idx_pricing_signboard_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌计价主表'",
                List.of(
                        new ContractSpec.ColumnSpec("discount_mode",
                                "ALTER TABLE biz_ad_pricing_signboard ADD COLUMN discount_mode VARCHAR(10) NOT NULL DEFAULT 'local' COMMENT '折扣模式: global/local' AFTER cancel_fee_tiers"),
                        new ContractSpec.ColumnSpec("global_discount_tiers",
                                "ALTER TABLE biz_ad_pricing_signboard ADD COLUMN global_discount_tiers TEXT DEFAULT NULL COMMENT '全局折扣梯度JSON' AFTER discount_mode")
                ));
    }

    private ContractSpec signboardPricingLabel() {
        return new ContractSpec(
                "signboard-pricing-label",
                "biz_ad_pricing_signboard_label",
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_signboard_label ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "pricing_id BIGINT NOT NULL COMMENT '计价主表ID', "
                        + "label_type VARCHAR(32) NOT NULL COMMENT '标签类型', "
                        + "scenario VARCHAR(32) DEFAULT NULL COMMENT '场景', "
                        + "enabled TINYINT NOT NULL DEFAULT 1 COMMENT '是否启用', "
                        + "price DECIMAL(12,2) NOT NULL DEFAULT 0.00 COMMENT '标签日单价', "
                        + "discount_tiers TEXT DEFAULT NULL COMMENT '梯度折扣JSON', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "KEY idx_signboard_label_pricing (pricing_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌标签计价明细表'",
                List.of(
                        new ContractSpec.ColumnSpec("scenario",
                                "ALTER TABLE biz_ad_pricing_signboard_label ADD COLUMN scenario VARCHAR(32) DEFAULT NULL COMMENT '场景（all_macau/all_macau_category/district/district_category/NULL）' AFTER label_type")
                ));
    }

}
