package com.mftb.admin.util;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RdmConstants;
import com.mftb.admin.constant.SystemAccessConstants;
import com.mftb.admin.entity.SysBizSeqRule;
import com.mftb.admin.mapper.BizSeqMapper;
import com.mftb.admin.mapper.SysBizSeqRuleMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 业务编号生成器（规则驱动）
 * <p>
 * 编号格式统一由 sys_biz_seq_rule 表配置（对应前端「规则配置 > 编号生成规则」界面）：
 * 前缀 + 日期段(YYYYMMDD/YYMM/无) + N位自增序号，如 DDWD202608120000、JT000001。
 * 序号行锁自增，同事务内并发不重号。
 */
@Component
@RequiredArgsConstructor
public class BizSeqService {

    /* ==================== 规则 key（与 sys_biz_seq_rule.rule_key / 前端 key 一致） ==================== */

    /** 集团ID */
    public static final String RULE_MERCHANT_GROUP = "merchant_group";
    /** 门店ID */
    public static final String RULE_STORE = "store";
    /** 瀑布流策略 */
    public static final String RULE_WATERFALL = "config_waterfall";
    /** 无敌星星订单 */
    public static final String RULE_AD_ORDER_STAR = "ad_order_star";
    /** 团购商品ID（TG + YYYYMMDD + 8位日流水；商品管理菜单新增时服务端发号，不可手填） */
    public static final String RULE_GROUPBUY_PRODUCT = "groupbuy_product";
    /** 新店广告订单 */
    public static final String RULE_AD_ORDER_NEW_STORE = "ad_order_new_store";
    /** 盘活复苏订单 */
    public static final String RULE_AD_ORDER_REVIVE = "ad_order_revive";
    /** 流量广告订单 */
    public static final String RULE_AD_ORDER_TRAFFIC = "ad_order_traffic";
    /** 人气商家订单 */
    public static final String RULE_AD_ORDER_POPULAR = "ad_order_popular";
    /** 金字招牌订单 */
    public static final String RULE_AD_ORDER_SIGNBOARD = "ad_order_signboard";
    /** 時段推薦廣告訂單 */
    public static final String RULE_AD_ORDER_TIMESLOT = "ad_order_timeslot";
    /** 无敌星星定价 */
    public static final String RULE_PRICING_STAR = "config_pricing_star";
    /** 人气商家定价 */
    public static final String RULE_PRICING_HOT = "config_pricing_hot";
    /** 盘活复苏定价 */
    public static final String RULE_PRICING_REVIVE = "config_pricing_revive";
    /** 金字招牌定价 */
    public static final String RULE_PRICING_SIGNBOARD = "config_pricing_signboard";
    /** 投流广告定价 */
    public static final String RULE_PRICING_TRAFFIC = "config_pricing_traffic";
    /** 新店广告赠送ID */
    public static final String RULE_GIFT_NEW_STORE = "gift_new_store";
    /** 人气商家赠送ID */
    public static final String RULE_GIFT_POPULAR = "gift_popular";
    /** 盘活复苏赠送ID */
    public static final String RULE_GIFT_REVIVE = "gift_revive";
    /** 金字招牌赠送ID */
    public static final String RULE_GIFT_SIGNBOARD = "gift_signboard";
    /** 投流广告赠送ID */
    public static final String RULE_GIFT_TRAFFIC = "gift_traffic";
    /** 充值批次 */
    public static final String RULE_BATCH_RECHARGE = "batch_recharge";
    /** 转账批次 */
    public static final String RULE_BATCH_TRANSFER = "batch_transfer";
    /** 合并批次 */
    public static final String RULE_BATCH_MERGE = "batch_merge";
    /** 交易明细编号 */
    public static final String RULE_DETAIL = "detail";
    /** 欠款单编号 */
    public static final String RULE_DEBT = "debt";
    /** 工号 */
    public static final String RULE_EMPLOYEE_NO = "employee_no";
    /** 部门编码 */
    public static final String RULE_DEPT_CODE = "dept_code";
    /** 职位ID */
    public static final String RULE_POSITION_ID = "position_id";
    /** 部门模型权控配置ID */
    public static final String RULE_AI_DEPT_MODEL_AUTH = "ai_dept_model_auth";
    /** 员工模型权控-按职位配置ID */
    public static final String RULE_AI_EMP_POS_MODEL_AUTH = "ai_emp_pos_model_auth";
    /** 员工模型权控-按角色配置ID */
    public static final String RULE_AI_EMP_ROLE_MODEL_AUTH = "ai_emp_role_model_auth";
    /** 部门额度配置ID */
    public static final String RULE_AI_DEPT_QUOTA = "ai_dept_quota";
    /** 员工额度-按职位配置ID */
    public static final String RULE_AI_EMP_POS_QUOTA = "ai_emp_pos_quota";
    /** 员工额度-按角色配置ID */
    public static final String RULE_AI_EMP_ROLE_QUOTA = "ai_emp_role_quota";
    /** 对话编号 */
    public static final String RULE_AI_CONVERSATION = "ai_conversation";
    /** OA流程编号 */
    public static final String RULE_OA_REQUEST = "oa_request";
    /** HR 入转调离单据编号（RS + YYYYMMDD + 4位, 同时用于关联 OA 审批流程编号） */
    public static final String RULE_HR_LIFECYCLE_REQUEST = "hr_lifecycle_request";
    /**
     * AI 使用申请流程编号规则 key。
     * <p>
     * 存量库曾用 ai_access 作 rule_key，而 sys_biz_seq_rule 的 prefix 是唯一键，
     * 新 key 的种子会撞上 AI 前缀被 INSERT IGNORE 静默丢弃（提交报「編號生成規則未配置」）。
     * 存量行由 BizSeqRuleInitializer 的 seq:init-v22 原地改名，前端规则目錄同步使用本 key。
     */
    public static final String RULE_AI_ACCESS_REQUEST = "ai_access_request";
    /**
     * 系统权限申请流程编号（XTSQ + YYYYMMDD + 2 位日流水，从 01 起，超 99 自然扩位）。
     * <p>企业门户「我要申請」未授权系统时发起，与通用 OA 号分开两套流水：
     * 前缀是对外可识别的业务事实（XTSQ 就是系统权限申请单），回落通用 OA 号会让
     * 「編號生成規則」页看到的前缀与实际发出的号对不上，也无法按日重排。
     * <p>规则行由 {@code SystemAccessSchemaInitializer} 种子，缺行时 requireRule fail-closed 拒提交。
     */
    public static final String RULE_SYSTEM_ACCESS_REQUEST = "system_access_request";
    /** EAM 采购申请 */
    public static final String RULE_EAM_PURCHASE_REQUEST = "eam_purchase_request";
    /** EAM 采购订单 */
    public static final String RULE_EAM_PURCHASE_ORDER = "eam_purchase_order";
    /** EAM 入库批次 */
    public static final String RULE_EAM_INBOUND_BATCH = "eam_inbound_batch";
    /** EAM 资产编号 */
    public static final String RULE_EAM_ASSET = "eam_asset";
    /** EAM 领用编号 */
    public static final String RULE_EAM_CLAIM = "eam_claim";
    /** EAM 归还编号 */
    public static final String RULE_EAM_RETURN = "eam_return";
    /** EAM 借用编号 */
    public static final String RULE_EAM_BORROW = "eam_borrow";
    /** EAM 赔付编号 */
    public static final String RULE_EAM_COMPENSATION = "eam_compensation";
    /** EAM 交接编号 */
    public static final String RULE_EAM_HANDOVER = "eam_handover";
    /** EAM 调拨编号 */
    public static final String RULE_EAM_TRANSFER = "eam_transfer";
    /** EAM 耗材编码 */
    public static final String RULE_EAM_CONSUMABLE_ITEM = "eam_consumable_item";
    /** EAM 耗材领用单号 */
    public static final String RULE_EAM_CONSUMABLE_CLAIM = "eam_consumable_claim";
    /** EAM 耗材入库单号 */
    public static final String RULE_EAM_CONSUMABLE_INBOUND = "eam_consumable_inbound";
    /** EAM 耗材退料单号 */
    public static final String RULE_EAM_CONSUMABLE_RETURN = "eam_consumable_return";
    /** EAM 耗材库存调整单号 */
    public static final String RULE_EAM_CONSUMABLE_ADJUST = "eam_consumable_adjust";
    /** EAM 耗材库存调拨单号 */
    public static final String RULE_EAM_CONSUMABLE_TRANSFER = "eam_consumable_transfer";
    /** EAM 盘点任务编号 */
    public static final String RULE_EAM_INVENTORY = "eam_inventory";
    /** EAM 遗失编号 */
    public static final String RULE_EAM_LOSS = "eam_loss";
    /** EAM 报废编号 */
    public static final String RULE_EAM_SCRAP = "eam_scrap";

    /* ==================== 产研交付（RDM） ==================== */

    /**
     * 需求准入审批流程编号（XQSP + YYYYMMDD + 至少 2 位日流水，从 01 起，超 99 自然扩位）。
     * <p>只用于准入审批流程单本身，与「正式需求编号」(rdm_requirement) 分开两套流水：
     * 需求号在首次准入成功（审批全部通过或免审批）时才拉取，审批前不预占。
     * 重提新一轮需求会拉新的 XQSP 号，旧号作为历史轮次留在 rdm_intake_round。
     */
    public static final String RULE_RDM_INTAKE_APPROVAL = "rdm_intake_approval";
    /**
     * 需求编号（XQ + YYYYMMDD + 4 位日流水）。
     * <p>拆分后只在首次准入成功（审批全部通过或服务端确认免审批）时才拉号，
     * 审批前的草稿/待审批/审批驳回行不预占号码，也不消费流水。
     */
    public static final String RULE_RDM_REQUIREMENT = "rdm_requirement";
    /**
     * RDM 执行任务编号（RT + YYYYMMDD + 4 位日流水）。
     * <p>手工建任务与「受理需求自动生成的 PRD 任务」共用同一条规则，
     * 保证任务编号格式唯一，不另造一套前缀。
     */
    public static final String RULE_RDM_WORK_TASK = "rdm_work_task";
    /**
     * 迭代編碼－常規迭代（SP + YYYYMM + 3 位月流水，如 SP202610001）。
     * <p>迭代編碼一律系統發號、前端不再收手工輸入：編碼是需求/任務掛接的穩定鍵，
     * 手工填寫會同期撞號與格式漂移（歷史曾出現 SP2026-10A 與 SP2026-10B 並存兩種寫法）。
     */
    public static final String RULE_RDM_ITERATION_SPRINT = "rdm_iteration_sprint";
    /** 迭代編碼－版本專項（VER + YYYYMM + 3 位月流水，如 VER202610001） */
    public static final String RULE_RDM_ITERATION_VERSION = "rdm_iteration_version";
    /** 迭代編碼－緊急修復（HF + YYYYMMDD + 2 位日流水，如 HF2026101801；hotfix 講時效按日出號） */
    public static final String RULE_RDM_ITERATION_HOTFIX = "rdm_iteration_hotfix";

    /* ==================== 用车管理（EAM 车辆域） ==================== */

    /** 车辆编号：VH + 6 位全局自增（车辆稳定身份，车牌可换） */
    public static final String RULE_VEHICLE = "vehicle";
    /**
     * 用车单号：YC + YYYYMMDD + 4 位。审批用车 / 直接登记 / 事后补录**共用这一条规则**。
     *
     * <p>不按来源拆前缀是刻意的：多条规则各自计数时，只要前缀相同就会在同一天各自
     * 从 0001 开起而撞单号唯一键；来源区分由 biz_vehicle_use.source 与界面「來源」列承担。
     */
    public static final String RULE_VEHICLE_USE = "vehicle_use";

    /* ==================== 考勤假勤系统 ==================== */

    /**
     * 考勤组编号：AG + YYYYMM + 4 位。
     * <p>取 YYYYMM 而不是 YYYYMMDD：考勤组是长期主数据，按天出号会在一个月内
     * 散成几十个无意义序列，规则菜单里也看不出规律。
     */
    public static final String RULE_ATTENDANCE_GROUP = "attendance_group";
    /** 月度考勤汇总批次号：AT + YYYYMM + 4 位，冻结时生成，薪酬侧按此对账 */
    public static final String RULE_ATTENDANCE_MONTHLY_BATCH = "attendance_monthly_batch";

    /**
     * 公司品牌 ID → 资产编号编码（静态兜底，优先使用 SysCompanyBrandService.getCodeById）
     * 已迁移至 sys_company_brand 表动态查询，此方法仅作 fallback。
     */
    public static String companyBrandCode(Integer brand) {
        if (brand == null) return "XX";
        return switch (brand) {
            case 1 -> "TB";
            case 2 -> "MF";
            default -> "XX";
        };
    }
    /** EAM 供应商编码（CGSJ + 6位全局自增） */
    public static final String RULE_EAM_SUPPLIER_CODE = "eam_supplier_code";
    /** 流程配置ID */
    public static final String RULE_WORKFLOW_CONFIG = "workflow_config";

    /** 无日期维度规则在序号表中的固定 dateKey */
    private static final String FIXED_DATE_KEY = "00000000";

    private static final DateTimeFormatter FMT_DAY = DateTimeFormatter.ofPattern("yyyyMMdd");
    private static final DateTimeFormatter FMT_MONTH = DateTimeFormatter.ofPattern("yyMM");
    private static final DateTimeFormatter FMT_MONTH_FULL = DateTimeFormatter.ofPattern("yyyyMM");

    private final BizSeqMapper bizSeqMapper;
    private final SysBizSeqRuleMapper ruleMapper;

    /** 规则缓存（规则表数据量小且极少变更，首次使用时加载） */
    private volatile Map<String, SysBizSeqRule> ruleCache;

    /**
     * 按规则 key 生成业务编号（需在调用方事务内执行，自增语句行锁保证并发不重号）
     *
     * @param ruleKey sys_biz_seq_rule.rule_key，如 ad_order_star
     * @return 如 DDWD202608120000
     */
    public String next(String ruleKey) {
        return next(ruleKey, LocalDate.now());
    }

    /**
     * 按规则 key + 指定日期生成业务编号（存量数据回填时按创建日期补号使用）
     *
     * @param ruleKey sys_biz_seq_rule.rule_key，如 ad_order_star
     * @param date    编号日期段基准日
     * @return 如 DDWD202608120000
     */
    public String next(String ruleKey, LocalDate date) {
        SysBizSeqRule rule = requireRule(ruleKey);
        String datePart = formatDate(rule.getDateFormat(), date);
        String seqDateKey = datePart.isEmpty() ? FIXED_DATE_KEY : datePart;

        bizSeqMapper.initSeq(rule.getPrefix(), seqDateKey);
        bizSeqMapper.increaseSeq(rule.getPrefix(), seqDateKey);
        Integer current = bizSeqMapper.selectCurrentValue(rule.getPrefix(), seqDateKey);
        if (current == null) {
            throw new BusinessException("業務編號生成失敗: " + ruleKey);
        }
        // seq_start=0 时表内从 1 计数、编号从 0000 起；seq_start=1 时编号直接用表内值（如 JT000001）
        int seq = current - (rule.getSeqStart() == null || rule.getSeqStart() == 0 ? 1 : 0);
        int length = rule.getSeqLength() == null ? 4 : rule.getSeqLength();
        return rule.getPrefix() + datePart + String.format("%0" + length + "d", seq);
    }

    /** 生成门店编号（规则 store，无日期维度全局自增，如 MD000007） */
    public String nextStoreCode() {
        return next(RULE_STORE);
    }

    /** 读取规则配置（供集团ID等按「表内最大序号+1」生成的场景取前缀与位数） */
    public SysBizSeqRule getRule(String ruleKey) {
        return requireRule(ruleKey);
    }

    /** 查询全部启用中的规则（按 ID 升序），供前端规则配置页展示 */
    public List<SysBizSeqRule> listActiveRules() {
        return ruleMapper.selectList(
                new LambdaQueryWrapper<SysBizSeqRule>()
                        .eq(SysBizSeqRule::getStatus, 1)
                        .orderByAsc(SysBizSeqRule::getId));
    }

    /** 规则表变更后刷新缓存 */
    public void refreshRules() {
        ruleCache = null;
    }

    /* ==================== 业务类型 → 规则 key 映射 ==================== */

    /**
     * 按 OA 流程编码取审批流程编号规则 key（需求提交/需求管理拆分 · 批次1 抽出可测）。
     * <p>为什么不能把这段映射留在 {@code OaRequestServiceImpl} 的 switch 里：流程号前缀是对外
     * 可识别的业务事实（XQSP 就是需求审批单），写死在实现类里就没法在没有数据库的情况下
     * 断言它，只能靠人工看。抽成静态映射后，「哪个流程走哪条编号规则」是一个纯函数事实。
     * <p>未登记的流程一律回落通用 OA 规则；需求准入<strong>不得</strong>回落，
     * 否则「编号生成规则」页看到的 OA 前缀与实际发出的 XQSP 对不上。
     *
     * @param processCode {@code biz_oa_process.process_code}
     * @return sys_biz_seq_rule.rule_key，永不为 null
     */
    public static String ruleKeyForProcess(String processCode) {
        if (processCode == null) {
            return RULE_OA_REQUEST;
        }
        return switch (processCode) {
            case "oa_purchase" -> RULE_EAM_PURCHASE_REQUEST;
            case "ai_access" -> RULE_AI_ACCESS_REQUEST;
            case "hr_onboard", "hr_regular", "hr_transfer", "hr_dimission", "hr_renew" -> RULE_HR_LIFECYCLE_REQUEST;
            case RdmConstants.INTAKE_PROCESS_CODE -> RULE_RDM_INTAKE_APPROVAL;
            // 系统权限申请同样不得回落通用 OA 号（XTSQ 已登记在「編號生成規則」页）
            case SystemAccessConstants.PROCESS_CODE -> RULE_SYSTEM_ACCESS_REQUEST;
            default -> RULE_OA_REQUEST;
        };
    }

    /**
     * 按迭代類型取迭代編碼規則 key（sprint/version/hotfix 三種格式各走獨立流水）。
     * <p>未知類型 fail-closed 拋異常，不回落任何規則： silently 回落會讓不同格式的號
     * 混進同一條迭代流水，規則頁看到的前綴與實際發出的號對不上。
     *
     * @param iterationType {@code rdm_iteration.iteration_type}
     * @return sys_biz_seq_rule.rule_key
     */
    public static String ruleKeyForIterationType(String iterationType) {
        return switch (iterationType == null ? "" : iterationType) {
            case "sprint" -> RULE_RDM_ITERATION_SPRINT;
            case "version" -> RULE_RDM_ITERATION_VERSION;
            case "hotfix" -> RULE_RDM_ITERATION_HOTFIX;
            default -> throw new BusinessException("未知的迭代類型: " + iterationType);
        };
    }

    /** 按审批类型取流程编号规则 key */
    public static String flowRuleKey(String approvalType) {
        return switch (approvalType) {
            case "recharge" -> "recharge";
            case "deduct" -> "deduct";
            case "transfer" -> "transfer";
            case "merge" -> "merge";
            case "gift" -> "gift_approval";
            case "ai_access" -> "ai_access";
            default -> null;
        };
    }

    /** 按批次类型取批次编号规则 key */
    public static String batchRuleKey(String batchType) {
        return switch (batchType) {
            case "recharge" -> RULE_BATCH_RECHARGE;
            case "transfer" -> RULE_BATCH_TRANSFER;
            case "merge" -> RULE_BATCH_MERGE;
            default -> null;
        };
    }

    /** 按算法类型取算法ID规则 key（前端 AlgorithmType 枚举值） */
    public static String algoRuleKey(Integer algoType) {
        if (algoType == null) {
            return null;
        }
        return switch (algoType) {
            case 1 -> "algo_star";
            case 2 -> "algo_new_store";
            case 3 -> "algo_revive";
            case 15 -> "algo_traffic";
            case 5 -> "algo_popular";
            case 4 -> "algo_exclusive";
            case 6 -> "algo_guess";
            case 7 -> "algo_organic";
            case 17 -> "algo_similar";
            case 11 -> "algo_brand";
            case 12 -> "algo_gold";
            case 13 -> "algo_signboard";
            case 14 -> "algo_promo";
            default -> null;
        };
    }

    /**
     * 按算法类型取廣告訂單編號規則 key（前端 AlgorithmType 枚举值 = biz_ad_order.algo_type 快照）。
     * <p>
     * 类型集合必须覆盖各销售服务下单时实际使用的 RULE_AD_ORDER_* 常量，否则存量订单号
     * 回填（BizSeqRuleInitializer seq:init-v20）会漏类型、留下旧前缀的号。
     *
     * @param algoType 算法类型快照
     * @return 规则 key，无对应订单规则时返回 null
     */
    public static String adOrderRuleKey(Integer algoType) {
        if (algoType == null) {
            return null;
        }
        return switch (algoType) {
            case 1 -> RULE_AD_ORDER_STAR;
            case 2 -> RULE_AD_ORDER_NEW_STORE;
            case 3 -> RULE_AD_ORDER_REVIVE;
            case 5 -> RULE_AD_ORDER_POPULAR;
            case 13 -> RULE_AD_ORDER_SIGNBOARD;
            case 15 -> RULE_AD_ORDER_TRAFFIC;
            case 16 -> RULE_AD_ORDER_TIMESLOT;
            default -> null;
        };
    }

    /**
     * 按广告类型取赠送ID规则 key。
     * <p>
     * 这里的类型集合必须等于「新增赠送」界面可选的广告类型集合（前端 shared.tsx
     * createGiftAdTypeOptions），也必须覆盖各广告销售模块的 GIFT_AD_TYPE 常量，
     * 否则该类型的赠送无法生成赠送ID、赠送天数抵扣也永远为 0。
     * 人气商家前端统一用 popular_merchant，ka 为历史代码兼容别名。
     */
    public static String giftRuleKey(String adType) {
        if (adType == null) {
            return null;
        }
        return switch (adType) {
            case "new_store" -> RULE_GIFT_NEW_STORE;
            case "revival" -> RULE_GIFT_REVIVE;
            case "popular_merchant", "ka" -> RULE_GIFT_POPULAR;
            case "golden_signboard" -> RULE_GIFT_SIGNBOARD;
            case "traffic_ad" -> RULE_GIFT_TRAFFIC;
            default -> null;
        };
    }

    /* ==================== 内部方法 ==================== */

    private SysBizSeqRule requireRule(String ruleKey) {
        SysBizSeqRule rule = loadRules().get(ruleKey);
        if (rule == null || rule.getStatus() == null || rule.getStatus() != 1) {
            throw new BusinessException("編號生成規則未配置或已停用: " + ruleKey);
        }
        return rule;
    }

    private Map<String, SysBizSeqRule> loadRules() {
        Map<String, SysBizSeqRule> cache = ruleCache;
        if (cache == null) {
            synchronized (this) {
                cache = ruleCache;
                if (cache == null) {
                    List<SysBizSeqRule> rules = ruleMapper.selectList(
                            new LambdaQueryWrapper<SysBizSeqRule>().eq(SysBizSeqRule::getStatus, 1));
                    cache = new HashMap<>();
                    for (SysBizSeqRule rule : rules) {
                        cache.put(rule.getRuleKey(), rule);
                    }
                    ruleCache = cache;
                }
            }
        }
        return cache;
    }

    /** 规则日期格式 → 指定日期的日期段（空串表示无日期维度） */
    private String formatDate(String dateFormat, LocalDate date) {
        if (dateFormat == null || dateFormat.isEmpty()) {
            return "";
        }
        return switch (dateFormat) {
            case "YYYYMMDD" -> date.format(FMT_DAY);
            case "YYYYMM" -> date.format(FMT_MONTH_FULL);
            case "YYMM" -> date.format(FMT_MONTH);
            default -> throw new BusinessException("不支持的編號日期格式: " + dateFormat);
        };
    }
}
