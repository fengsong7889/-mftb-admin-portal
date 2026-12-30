package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.constant.MerchantGroupCodes;
import com.mftb.admin.dto.StoreDataConfigDTO;
import com.mftb.admin.service.StoreDataConfigService;
import com.mftb.admin.util.BizSeqService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 业务数据初始化器: 启动时自动创建商户集团/门店/赠送管理相关表并写入种子数据
 * <p>
 * 与 {@link DataInitializer} 同模式: 幂等可重复执行, 免手动跑 SQL 脚本
 * (对应脚本 backend/sql/05_merchant_group_store.sql)
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class BizDataInitializer implements CommandLineRunner {

    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;
    private final MigrationLock migrationLock;
    private final BizSeqService bizSeqService;

    /** 建表版本: 新增建表步骤时递增 minor 版本号 (格式: v{major}.{minor}) */
    private static final String V_TABLES = "biz:tables-v1";
    /** 存量迁移版本: 编号/频道等一次性存量迁移, 新增迁移时递增 minor 版本号 */
    private static final String V_LEGACY = "biz:legacy-migrate-v1";
    /** 种子数据版本: 新增/调整种子数据时递增 minor 版本号 */
    private static final String V_SEED = "biz:seed-v3";
    /** AI 申请数据修复版本：修复 flow_no / current_node_name / current_approver */
    private static final String V_FIX_AI = "biz:fix-ai-access-v6";
    /** 门店品类列（金字招牌「{品類}」文案数据源） */
    private static final String V_STORE_CATEGORY = "biz:store-category-v1.0";
    /** 门店主营／辅营时段列（投流「辅营层」的数据前置） */
    private static final String V_STORE_PERIOD = "biz:store-period-v1.0";
    /** 存量违规业务频道（同时含 1 与 2）收敛为美食外卖 */
    private static final String V_STORE_CHANNEL_NORMALIZE = "biz:store-biz-channel-normalize-v1.0";

    /** 商家中台批次1 扩展列：门店分组/币种/老闆電話/經緯度/证照編號 + 集团來源渠道 */
    private static final String V_MERCHANT_EXT_FIELDS = "biz:merchant-ext-fields-v1.0";

    /** 商家中台批次1 品牌库与合同台账建表 */
    private static final String V_MERCHANT_BRAND_CONTRACT = "biz:merchant-brand-contract-v1.0";

    /** 商家中台批次1 门店入驻字段（商家入駐 / 未入駐商家 两个视图的数据源） */
    private static final String V_MERCHANT_SETTLE_FIELDS = "biz:merchant-settle-fields-v1.0";

    /** 商家中台批次1 商家意见建表（商家端反馈台账，后台只读 + 标记处理） */
    private static final String V_MERCHANT_FEEDBACK_TABLE = "biz:merchant-feedback-table-v1.0";

    /** 商家中台批次2 外卖到家商品域建表（分类树 / 标签 / 参数 / 商品）+ 门店运营状态列 */
    private static final String V_DELIVERY_CATALOG = "biz:delivery-catalog-v2.0";

    /** 商家中台批次2 外卖到家订单域建表（订单/退款单台账 + 退款理由配置） */
    private static final String V_DELIVERY_ORDER = "biz:delivery-order-v2.0";

    /**
     * 合同台账演示种子。合同管理页尚未接后端，不先给几条真实合同，
     * 外賣門店列表的「合同編號 / 合同期 / 簽約狀態」三列会永远空着，看起来像缺陷而不是缺功能。
     */
    private static final String V_CONTRACT_DEMO_SEED = "biz:merchant-contract-demo-seed-v1.0";

    /** 商家中台批次3 團購到店「門店管理域」建表（門店分類/自定義商圈/服務設施/退款原因 + 门店扩展列） */
    private static final String V_GROUPBUY_STORE = "biz:groupbuy-store-domain-v2.0";

    /** 商家中台批次3 團購到店「商品管理域」建表与扩列（商品標籤 / 積分抵扣模板） */
    private static final String V_GROUPBUY_PRODUCT = "biz:groupbuy-product-domain-v2.0";

    /** 商家中台批次3 團購到店「订单中心」建表（订单/核销码/预约单/评价 台账 + 高频词配置） */
    private static final String V_GROUPBUY_ORDER = "biz:groupbuy-order-domain-v2.0";
    
        /**
         * 團購核銷碼台账補門店歸屬列（store_id / store_name）。
         * <p>核銷是門店動作，業務系統回傳時必須帶門店；此前台账無門店列，門店級核銷量無法歸屬，
         * 而「無門店歸屬的核銷不計入、也不能當作真實 0 份」是核銷梯度計分的前置口徑。
         * 參考腳本 backend/sql/400_groupbuy_verification_store.sql。
         */
        private static final String V_GROUPBUY_VERIFICATION_STORE = "biz:groupbuy-verification-store-v1";
    private static final String V_MERCHANT_ACCOUNT = "biz:merchant-account-v1.0";

    /**
     * 商家帐号令牌版本列（自助改密后旧令牌必须立刻失效）。
     * <p>参考脚本 backend/sql/397_merchant_account_token_version.sql。
     */
    private static final String V_MERCHANT_ACCOUNT_TOKEN_VERSION = "biz:merchant-account-token-version-v1";

    /** 门店等级口径重置：Lv.1~5 → 7 档（大KA／充值大户／A~E），列改可空 + 存量作废 */
    private static final String V_STORE_LEVEL_RESET = "biz:store-level-reset-v1.0";

    /** 批次4：超市百貨频道演示数据（复用 biz_delivery_* 表，不建第二套商品/订单真值） */
    private static final String V_SUPERMARKET_DEMO = "biz:supermarket-demo-seed-v1";

    /** 待分配集團占位（商家端 APP 免登入驻申请的集团挂靠点） */
    private static final String V_PENDING_ASSIGN_GROUP = "biz:merchant-pending-group-v1.0";

    /** 存量贈送審批流程的 group_code 歸一（數字主鍵 → 集團業務編碼） */
    private static final String V_GIFT_APPROVAL_GROUP_CODE = "biz:gift-approval-group-code-v1";

    /**
     * 赠送记录与消费流水補業務分類列（business_type）。
     * <p>赠送天数与投流曝光次数改为按业务分别入账后，商家端「到家商户通」只能取外卖额度、
     * 「到店商户通」只能取团购额度；没有这一列就无法区分存量批次归属。
     * 参考脚本 backend/sql/409_gift_business_type.sql。
     */
    private static final String V_GIFT_BUSINESS_TYPE = "biz:gift-business-type-v1";

    /** 财务明细业务频道字典化：粗标签「外賣/團購」→ biz_channel 字典标签，订单关联行按订单频道回填 */
    private static final String V_FIN_CHANNEL_DICTIONARY = "fin:detail-channel-dictionary-v1";

    /** 商家 PC 推广明细查询索引；只加索引，不改业务数据。 */
    private static final String V_MERCHANT_PROMOTION_INDEXES = "biz:merchant-promotion-indexes-v1";

    /** 演示数据时间字面量格式 */
    private static final DateTimeFormatter DEMO_TIMESTAMP = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    /**
     * 执行 classpath 参考脚本里的 CREATE TABLE 语句（脚本内 DDL 只存一份，避免 Java 与 SQL 双份漂移）。
     * <p>只跑 CREATE TABLE（自带 IF NOT EXISTS），ALTER 类语句交给调用方走
     * {@code addStoreColumnIfAbsent} 守卫——MySQL 不支持 ADD COLUMN IF NOT EXISTS，
     * 重跑时直接执行会报错并把迁移卡在未就绪状态。
     */
    private int executeCreateTablesFromClasspath(String script) {
        ClassPathResource resource = new ClassPathResource(script);
        if (!resource.exists()) {
            throw new IllegalStateException("找不到建表脚本 " + script + "，本批表无法创建");
        }
        String raw;
        try (InputStream is = resource.getInputStream()) {
            raw = StreamUtils.copyToString(is, StandardCharsets.UTF_8);
        } catch (IOException e) {
            // 不吞异常：读不到脚本等于迁移没做，交给 applyOnce 不记版本、下次启动重试
            throw new IllegalStateException("读取建表脚本失败 " + script + ": " + e.getMessage(), e);
        }
        int executed = 0;
        for (String stmt : raw.replaceAll("(?m)^\\s*--.*$", "").split(";")) {
            String trimmed = stmt.trim();
            if (trimmed.isEmpty() || !trimmed.toUpperCase().startsWith("CREATE TABLE")) {
                continue;
            }
            java.util.regex.Matcher matcher = TABLE_NAME_PATTERN.matcher(trimmed);
            if (matcher.find() && tableExists(matcher.group(1))) {
                continue;
            }
            jdbcTemplate.execute(trimmed);
            executed++;
        }
        return executed;
    }

    /** 从 CREATE TABLE 语句里取表名（兼容反引号与 IF NOT EXISTS 两种写法） */
    private static final java.util.regex.Pattern TABLE_NAME_PATTERN = java.util.regex.Pattern
            .compile("CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?[\\`]?(\\w+)", java.util.regex.Pattern.CASE_INSENSITIVE);

    @Override
    public void run(String... args) {
        // 一次性步骤按版本执行, 重启时已执行的直接跳过 (启动提速)
        versionTracker.applyOnce(V_TABLES, () -> {
            createMerchantGroupTableIfAbsent();
            createStoreTableIfAbsent();
            createStoreBdTableIfAbsent();
            createStoreDataConfigTableIfAbsent();
            createFlashSaleTablesIfAbsent();
            createGiftRecordTableIfAbsent();
            createGiftConsumeTableIfAbsent();
            createWordLibraryTableIfAbsent();
            createWorkflowConfigTableIfAbsent();
            createOaProcessTableIfAbsent();
            createOaRequestTableIfAbsent();
            createOaApprovalTaskTableIfAbsent();
        });
        // 门店品类列：结构类迁移，需持迁移锁 + 后置校验，未就绪则不记版本、下次启动重试
        String schema = jdbcTemplate.queryForObject("SELECT DATABASE()", String.class);
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_STORE_CATEGORY, this::addStoreCategoryColumn, this::verifyStoreCategoryColumn));
        // 门店主／辅营时段列：同为结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_STORE_PERIOD, this::addStorePeriodColumns, this::verifyStorePeriodColumns));
        // 存量违规业务频道收敛（同时含 1 与 2 → 保留 1），数据类一次性迁移 + 后置校验。
        versionTracker.applyOnce(V_STORE_CHANNEL_NORMALIZE, this::normalizeStoreBizChannels, this::verifyStoreBizChannels);
        // 商家中台批次1 扩展列：结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_EXT_FIELDS, this::addMerchantExtColumns, this::verifyMerchantExtColumns));
        // 商家中台批次1 品牌库/合同台账建表：结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_BRAND_CONTRACT, this::createMerchantBrandContractTables,
                        this::verifyMerchantBrandContractTables));
        // 商家中台批次1 门店入驻字段：结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_SETTLE_FIELDS, this::addMerchantSettleColumns,
                        this::verifyMerchantSettleColumns));
        // 商家中台批次1 商家意见建表：结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_FEEDBACK_TABLE, this::createMerchantFeedbackTable,
                        this::verifyMerchantFeedbackTable));
        // 商家中台批次2 外卖到家商品域：结构类迁移，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_DELIVERY_CATALOG, this::createDeliveryCatalogTables,
                        this::verifyDeliveryCatalogTables));
        // 商家中台批次2 外卖到家订单域：同上。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_DELIVERY_ORDER, this::createDeliveryOrderTables,
                        this::verifyDeliveryOrderTables));
        // 合同台账演示种子：同上（数据种子，不改结构）。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_CONTRACT_DEMO_SEED, this::seedMerchantContractDemo,
                        this::verifyMerchantContractDemo));
        // 商家中台批次3 團購到店门店域：同上。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_GROUPBUY_STORE, this::createGroupbuyStoreTables,
                        this::verifyGroupbuyStoreTables));
        // 商家中台批次3 團購到店商品域：同上。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_GROUPBUY_PRODUCT, this::createGroupbuyProductTables,
                        this::verifyGroupbuyProductTables));
        // 商家中台批次3 團購到店订单中心：同上。
        // 批次6 第二步 S3a：商家員工帳號（建表与業務表種子同屬 BizDataInitializer）
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_ACCOUNT, this::createMerchantAccountTables,
                        this::verifyMerchantAccountTables));
        // 商家令牌版本列：结构类迁移，持迁移锁 + 后置校验（实体已带 tokenVersion，缺列会把商家登录打成 Unknown column）。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_ACCOUNT_TOKEN_VERSION, this::addMerchantAccountTokenVersion,
                        this::verifyMerchantAccountTokenVersion));
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_GROUPBUY_ORDER, this::createGroupbuyOrderTables,
                        this::verifyGroupbuyOrderTables));
        // 核銷碼台账補門店歸屬列：結構類遷移，持遷移鎖 + 後置校驗（實體已帶 storeId/storeName，缺列會把核銷列表打成 Unknown column）。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_GROUPBUY_VERIFICATION_STORE, this::addGroupbuyVerificationStoreColumns,
                        this::verifyGroupbuyVerificationStoreColumns));
        // 贈送记录/流水補業務分類列：實體已帶 businessType，缺列會讓下單抵扣與贈送列表直接 Unknown column；
        // 兩條路徑收斂到同一狀態：新庫由 createGift*TableIfAbsent 的 DDL 寫入，存量庫由本遷移補列。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_GIFT_BUSINESS_TYPE, this::addGiftBusinessTypeColumns,
                        this::verifyGiftBusinessTypeColumns));
        // 财务明细频道字典化：数据类一次性迁移 + 后置校验（不改结构）；依赖财务表与订单表已建。
        versionTracker.applyOnce(V_FIN_CHANNEL_DICTIONARY, this::normalizeFinDetailChannels,
                this::verifyFinDetailChannels);
        // 商家 PC 钱包与赠送账本索引：依赖本初始化器先建好赠送表，财务表由 @Order(5) 的 DataInitializer 先建。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_MERCHANT_PROMOTION_INDEXES, this::addMerchantPromotionIndexes,
                        this::verifyMerchantPromotionIndexes));
        // 商家中台批次4 超市百貨：依赖批次2 的到家表已建好，只补 channel=2 的演示行。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_SUPERMARKET_DEMO, this::seedSupermarketDemo,
                        this::verifySupermarketDemo));
        // 门店等级口径重置：结构（列改可空）+ 数据（存量 Lv.1~5 作废）一起做，持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_STORE_LEVEL_RESET, this::resetStoreLevel, this::verifyStoreLevelReset));
        // 待分配集團占位：数据种子（不改结构），持迁移锁 + 后置校验。
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce(V_PENDING_ASSIGN_GROUP, this::seedPendingAssignGroup,
                        this::verifyPendingAssignGroup));
        // 存量贈送流程 group_code 歸一：數據類一次性遷移 + 後置校驗（不改結構，不持鎖）。
        versionTracker.applyOnce(V_GIFT_APPROVAL_GROUP_CODE, this::normalizeGiftApprovalGroupCodes,
                this::verifyGiftApprovalGroupCodes);
        versionTracker.applyOnce(V_LEGACY, () -> {
            migrateLegacyGroupCodes();
            migrateLegacyStoreCodes();
            migrateLegacyBizChannels();
            cleanupDuplicateSeedStores();
        });
        versionTracker.applyOnce(V_SEED, () -> {
            seedMerchantGroups();
            seedStores();
            seedFlashSalePeriods();
            migrateStoreAddress();
            seedWordLibrary();
            seedWorkflowConfig();
            seedOaProcesses();
            seedOaWorkflowConfig();
            seedOaSeqRule();
        });
        // 修复 AI 申请记录的节点名称和审批人（需在种子数据写入后执行）
        versionTracker.applyOnce(V_FIX_AI, this::fixAiAccessOaData);
        // "活"逻辑: 新增门店需自动补齐金字招牌数据配置, 每次启动执行 (无缺失时仅 1 条查询)
        seedStoreDataConfigs();
        // 门店编码序号兜底同步, 每次启动执行 (成本极低)
        syncStoreCodeSequence();
        // 合同到期自愈, 每次启动执行：到期是随时间变化的事实，不是一次性迁移
        sweepExpiredContracts();
    }

    /**
     * 合同到期自愈：把已过期但仍挂「生效中」的合同改判为已過期。
     * <p>为什么放在版本门控之外每次启动跑：合同台账的 status 是**存储列**，统计卡与門店
     * 「簽約狀態」都直接按 status 取数；写成 applyOnce 只会在部署当天生效一次，
     * 之后新到期的合同又会长期显示「生效中」，等于把缺陷推到下一个版本。
     * <p>三条红线：只允许 1→2 单向收敛（不做 2→1 反向，那会掩盖人工改判）；
     * 不碰 3=已終止（终止是人的决定，不能被日期覆盖）；必须带 period_end IS NOT NULL
     * （无止期＝长期有效，不等于已过期）。操作人写 system 而不是留空：行确实被改了，
     * 隐藏这条比标注它更糟。
     */
    private void sweepExpiredContracts() {
        if (!tableExists("biz_merchant_contract")) {
            return;
        }
        int flipped = jdbcTemplate.update("UPDATE biz_merchant_contract SET status = 2, updated_by = 'system', updated_at = NOW() "
                + "WHERE deleted = 0 AND status = 1 AND period_end IS NOT NULL AND period_end < CURDATE()");
        if (flipped > 0) {
            log.info("已将 {} 份到期合同改判為已過期", flipped);
        }
    }

    /** 清理重复种子门店: 同名门店保留 id 最小的一条，删除其余重复记录 (幂等: 无重复时不执行) */
    private void cleanupDuplicateSeedStores() {
        String[] seedNames = {"澳門總店", "氹仔分店", "新馬路店", "黑沙環店", "官也街老店", "珠海旗艦店"};
        int totalDeleted = 0;
        for (String name : seedNames) {
            // 找出该名称下 id 最小的记录
            List<Long> ids = jdbcTemplate.queryForList(
                    "SELECT id FROM biz_store WHERE store_name = ? AND deleted = 0 ORDER BY id",
                    Long.class, name);
            if (ids.size() <= 1) continue;
            // 保留第一条，删除其余
            List<Long> toDelete = ids.subList(1, ids.size());
            int deleted = jdbcTemplate.update(
                    "UPDATE biz_store SET deleted = 1 WHERE id IN (" +
                            String.join(",", toDelete.stream().map(String::valueOf).toList()) + ")");
            totalDeleted += deleted;
        }
        if (totalDeleted > 0) {
            log.info("已清理 {} 条重复种子门店数据", totalDeleted);
        }
    }

    /** 存量集团ID迁移: 非 JT+6位数字 格式的编号按 id 顺序重编为 JT 序列 */
    private void migrateLegacyGroupCodes() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM biz_merchant_group WHERE group_code NOT REGEXP '^JT[0-9]{6}$' ORDER BY id",
                Long.class);
        if (ids.isEmpty()) {
            return;
        }
        int seq = maxCodeSeq("biz_merchant_group", "group_code", "JT");
        for (Long id : ids) {
            jdbcTemplate.update("UPDATE biz_merchant_group SET group_code = ? WHERE id = ?",
                    String.format("JT%06d", ++seq), id);
        }
        log.info("已将 {} 条存量集团ID迁移为 JT 自增序列", ids.size());
    }

    /**
     * 同步门店编码序号: 保证 sys_biz_seq 中 MD 前缀的 current_value
     * 严格大于 biz_store 表中已有的最大门店序号，避免新增门店时唯一键冲突。
     * <p>
     * 种子数据/迁移脚本直接写入 store_code 但不更新 sys_biz_seq，
     * 此方法在每次启动时兜底同步，幂等执行。
     */
    private void syncStoreCodeSequence() {
        if (!tableExists("sys_biz_seq") || !tableExists("biz_store")) {
            return;
        }
        int maxExisting = maxCodeSeq("biz_store", "store_code", "MD");
        if (maxExisting <= 0) {
            return;
        }
        // sys_biz_seq.current_value 需设为 max + 1，
        // 因为 BizSeqService.next() 在 seq_start=1 时: code = (current_value) - 1
        int targetValue = maxExisting + 1;
        // 先播种（行不存在时插入），再更新到目标值
        jdbcTemplate.update(
                "INSERT IGNORE INTO sys_biz_seq (prefix, date_key, current_value) VALUES ('MD', '00000000', 0)");
        int updated = jdbcTemplate.update(
                "UPDATE sys_biz_seq SET current_value = ? WHERE prefix = 'MD' AND date_key = '00000000' AND current_value < ?",
                targetValue, targetValue);
        if (updated > 0) {
            log.info("已同步门店编码序号至 MD{}（max+1={})", String.format("%06d", maxExisting), targetValue);
        }
    }

    /** 存量门店ID迁移: 非 MD+6位数字 格式的编号按 id 顺序重编为 MD 序列 */
    private void migrateLegacyStoreCodes() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM biz_store WHERE store_code NOT REGEXP '^MD[0-9]{6}$' ORDER BY id",
                Long.class);
        if (ids.isEmpty()) {
            return;
        }
        int seq = maxCodeSeq("biz_store", "store_code", "MD");
        for (Long id : ids) {
            jdbcTemplate.update("UPDATE biz_store SET store_code = ? WHERE id = ?",
                    String.format("MD%06d", ++seq), id);
        }
        log.info("已将 {} 条存量门店ID迁移为 MD 自增序列", ids.size());
    }

    /** 存量门店地址迁移: 若 biz_store 缺少 address 列则自动添加，并为存量门店填充澳门真实地址 */
    private void migrateStoreAddress() {
        if (!tableExists("biz_store")) return;
        if (!columnExists("biz_store", "address")) {
            jdbcTemplate.execute("ALTER TABLE biz_store ADD COLUMN address VARCHAR(256) NULL COMMENT '门店地址' AFTER region");
            log.info("已为 biz_store 添加 address 列");
        }
        // 为存量门店填充澳门真实地址（按 store_code 精确匹配，仅填充 address 为 NULL 的记录）
        String[][] addrSeed = {
                {"MD000009", "澳門新馬路128號"},
                {"MD000010", "澳門氹仔官也街56號"},
                {"MD000011", "澳門新馬路168號"},
                {"MD000012", "澳門黑沙環馬路88號"},
                {"MD000013", "澳門氹仔官也街美食廣場2樓"},
                {"MD000014", "澳門議事亭前地18號"},
        };
        int updated = 0;
        for (String[] s : addrSeed) {
            updated += jdbcTemplate.update(
                    "UPDATE biz_store SET address = ? WHERE store_code = ? AND address IS NULL AND deleted = 0",
                    s[1], s[0]);
        }
        if (updated > 0) {
            log.info("已为 {} 条存量门店填充地址数据", updated);
        }
    }

    /** 存量业务频道迁移: 中文文本值改为全局统一枚举码 (1=美食外卖 2=超市百货 3=团购到店) */
    private void migrateLegacyBizChannels() {
        int updated = 0;
        updated += jdbcTemplate.update(
                "UPDATE biz_store SET biz_channel = REPLACE(biz_channel, '美食外賣', '1') "
                        + "WHERE biz_channel LIKE '%美食外賣%'");
        updated += jdbcTemplate.update(
                "UPDATE biz_store SET biz_channel = REPLACE(biz_channel, '超市百貨', '2') "
                        + "WHERE biz_channel LIKE '%超市百貨%'");
        updated += jdbcTemplate.update(
                "UPDATE biz_store SET biz_channel = REPLACE(biz_channel, '團購到店', '3') "
                        + "WHERE biz_channel LIKE '%團購到店%'");
        if (updated > 0) {
            log.info("已将 {} 条存量门店业务频道迁移为统一枚举码", updated);
        }
    }

    /** 取指定前缀编号的当前最大序号 (前缀固定 2 位) */
    private int maxCodeSeq(String table, String column, String prefix) {
        Integer max = jdbcTemplate.queryForObject(
                "SELECT IFNULL(MAX(CAST(SUBSTRING(" + column + ", 3) AS UNSIGNED)), 0) FROM " + table
                        + " WHERE " + column + " REGEXP '^" + prefix + "[0-9]+$'",
                Integer.class);
        return max == null ? 0 : max;
    }

    /** 商户集团表 */
    private void createMerchantGroupTableIfAbsent() {
        if (tableExists("biz_merchant_group")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_merchant_group ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "group_code VARCHAR(32) NOT NULL COMMENT '集团ID（系统自增，如 JT000001）', "
                        + "group_name VARCHAR(128) NOT NULL COMMENT '集团名称', "
                        + "login_account VARCHAR(64) NULL COMMENT '登录主账号', "
                        + "source_channel VARCHAR(32) NULL COMMENT '來源渠道：platform=平台入駐 / bd=BD拓展 / invite=邀請入駐', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除: 0=未删除 1=已删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_group_code (group_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商户集团表'");
        log.info("已自动创建商户集团表 biz_merchant_group");
    }

    /** 门店表 */
    private void createStoreTableIfAbsent() {
        if (tableExists("biz_store")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_store ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "group_id BIGINT NOT NULL COMMENT '所属集团ID (关联 biz_merchant_group.id)', "
                        + "store_code VARCHAR(32) NOT NULL COMMENT '门店ID（系统自增，如 MD00001）', "
                        + "store_name VARCHAR(128) NOT NULL COMMENT '门店名称', "
                        + "brand VARCHAR(64) NULL COMMENT '所属品牌: flashBee / mFood / flashBee,mFood', "
                        + "biz_channel VARCHAR(128) NULL COMMENT '业务频道（可多选逗号分隔）', "
                        + "login_account VARCHAR(64) NULL COMMENT '登录主账号', "
                        + "region INT NULL COMMENT '所在区域/商圈', "
                        + "category VARCHAR(32) NULL COMMENT '门店品类编码（字典见 StoreCategory，如 hotpot=火鍋）', "
                        + "address VARCHAR(256) NULL COMMENT '门店地址', "
                        + "main_period INT NULL COMMENT '主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜；仅美食外卖门店有值', "
                        + "secondary_periods VARCHAR(16) NULL COMMENT '辅营时段码值，逗号分隔（1~2 个，不可与主营重复）；仅美食外卖门店有值', "
                        + "store_group VARCHAR(8) NULL COMMENT '门店分组 A~F', "
                        + "currency VARCHAR(8) NULL COMMENT '门店币种：MOP=澳門幣 / HKD=港幣 / CNY=人民幣', "
                        + "boss_phone VARCHAR(32) NULL COMMENT '老闆聯繫電話', "
                        + "longitude DECIMAL(10,6) NULL COMMENT '經度（-180~180）', "
                        + "latitude DECIMAL(10,6) NULL COMMENT '緯度（-90~90）', "
                        + "hygiene_no VARCHAR(64) NULL COMMENT '衞生署編號', "
                        + "reg_cert_no VARCHAR(64) NULL COMMENT '登記證編號', "
                        + "taxpayer_no VARCHAR(64) NULL COMMENT '納税人編號', "
                        + "settle_status TINYINT NOT NULL DEFAULT 1 COMMENT '入驻状态：1=已入驻 2=未入驻', "
                        + "settle_contact VARCHAR(64) NULL COMMENT '入驻联系人', "
                        + "settle_remark VARCHAR(255) NULL COMMENT '入驻备注/跟进记录', "
                        + "settle_operator VARCHAR(64) NULL COMMENT '入驻/跟进操作人', "
                        + "settle_at DATETIME NULL COMMENT '入驻/最近跟进时间', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "KEY idx_store_group (group_id), "
                        + "UNIQUE KEY uk_store_code (store_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='门店表'");
        log.info("已自动创建门店表 biz_store");
    }

    /** 门店金字招牌数据配置表 (对应脚本 backend/sql/61_store_data_config.sql) */
    private void createStoreDataConfigTableIfAbsent() {
        if (tableExists("biz_store_data_config")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_store_data_config ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "store_id BIGINT NOT NULL COMMENT '门店主键 (关联 biz_store.id)', "
                        + "monthly_orders INT NOT NULL DEFAULT 0 COMMENT '月订单数', "
                        + "monthly_repurchase_orders INT NOT NULL DEFAULT 0 COMMENT '月复购订单数据', "
                        + "monthly_positive_orders INT NOT NULL DEFAULT 0 COMMENT '月好评订单数据', "
                        + "monthly_visits INT NOT NULL DEFAULT 0 COMMENT '月访问量', "
                        + "store_favorites INT NOT NULL DEFAULT 0 COMMENT '门店收藏数', "
                        + "monthly_customers INT NOT NULL DEFAULT 0 COMMENT '顾客数', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_store_id (store_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='门店金字招牌数据配置表'");
        log.info("已自动创建门店数据配置表 biz_store_data_config");
    }

    /** 秒杀模块建表: 期数/登记/阶梯/统计/汇总 + 黑榜阈值配置 + 种子期数（幂等，对应 62_flash_sale_module.sql） */
    private void createFlashSaleTablesIfAbsent() {
        if (!tableExists("biz_flash_sale_period")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_flash_sale_period ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "period_no INT NOT NULL COMMENT '期数', "
                            + "start_date DATE NULL COMMENT '开始日期', "
                            + "end_date DATE NULL COMMENT '结束日期', "
                            + "status TINYINT NOT NULL DEFAULT 2 COMMENT '状态: 1=进行中, 2=已结束', "
                            + "remark VARCHAR(255) NULL COMMENT '备注', "
                            + "deleted TINYINT NOT NULL DEFAULT 0, "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_period_no (period_no)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀期数表'");
            log.info("已自动创建秒杀期数表 biz_flash_sale_period");
        }
        if (!tableExists("biz_flash_sale_register")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_flash_sale_register ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "period_id BIGINT NOT NULL COMMENT '期数ID', "
                            + "seq_no INT NULL COMMENT '序号', "
                            + "subsidy_type VARCHAR(20) NOT NULL COMMENT '补贴类型', "
                            + "store_codes VARCHAR(512) NULL COMMENT '门店编码', "
                            + "store_names VARCHAR(1024) NULL COMMENT '门店名称', "
                            + "bd_names VARCHAR(255) NULL COMMENT 'BD姓名', "
                            + "product_id VARCHAR(32) NOT NULL COMMENT '商品ID', "
                            + "product_name VARCHAR(255) NULL COMMENT '商品名称', "
                            + "product_type VARCHAR(20) NULL COMMENT '商品类型', "
                            + "max_purchase VARCHAR(50) NULL COMMENT '每人最多购买', "
                            + "price_type VARCHAR(10) NOT NULL DEFAULT 'single' COMMENT '价格类型', "
                            + "original_price DECIMAL(10,2) NULL COMMENT '原价', "
                            + "group_price DECIMAL(10,2) NULL COMMENT '团购价', "
                            + "flash_sale_price DECIMAL(10,2) NULL COMMENT '秒杀价', "
                            + "flash_sale_stock INT NULL COMMENT '秒杀库存(单一价格)', "
                            + "current_sales INT NOT NULL DEFAULT 0 COMMENT '本期秒杀销量', "
                            + "deleted TINYINT NOT NULL DEFAULT 0, "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_period_product (period_id, product_id), "
                            + "KEY idx_period (period_id)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀商品登记表'");
            log.info("已自动创建秒杀商品登记表 biz_flash_sale_register");
        }
        if (!tableExists("biz_flash_sale_price_tier")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_flash_sale_price_tier ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "owner_type VARCHAR(10) NOT NULL COMMENT '归属: register/stats', "
                            + "owner_id BIGINT NOT NULL COMMENT '归属记录ID', "
                            + "tier_no INT NOT NULL COMMENT '阶梯序号', "
                            + "tier_price DECIMAL(10,2) NOT NULL COMMENT '阶梯价', "
                            + "tier_stock INT NOT NULL DEFAULT 0 COMMENT '阶梯库存', "
                            + "tier_subsidy DECIMAL(10,2) NULL COMMENT '阶梯补贴', "
                            + "KEY idx_owner (owner_type, owner_id)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀价阶梯表'");
            log.info("已自动创建秒杀价阶梯表 biz_flash_sale_price_tier");
        }
        if (!tableExists("biz_flash_sale_stats")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_flash_sale_stats ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "period_id BIGINT NOT NULL COMMENT '期数ID', "
                            + "product_id VARCHAR(32) NOT NULL COMMENT '商品ID', "
                            + "product_name VARCHAR(255) NULL COMMENT '商品名称', "
                            + "store_names TEXT NULL COMMENT '商品门店', "
                            + "price_type VARCHAR(10) NOT NULL DEFAULT 'single' COMMENT '价格类型', "
                            + "flash_sale_price DECIMAL(10,2) NULL COMMENT '秒杀价(单一价格)', "
                            + "order_users INT NULL COMMENT '下单用户', "
                            + "total_price DECIMAL(12,2) NULL COMMENT '总价', "
                            + "total_orders INT NULL COMMENT '订单总数', "
                            + "total_sales INT NULL COMMENT '商品总销量', "
                            + "actual_amount DECIMAL(12,2) NULL COMMENT '实付金额', "
                            + "order_users_change DECIMAL(10,4) NULL COMMENT '下单用户环比', "
                            + "total_price_change DECIMAL(10,4) NULL COMMENT '总价环比', "
                            + "total_orders_change DECIMAL(10,4) NULL COMMENT '订单总数环比', "
                            + "total_sales_change DECIMAL(10,4) NULL COMMENT '商品总销量环比', "
                            + "actual_amount_change DECIMAL(10,4) NULL COMMENT '实付金额环比', "
                            + "subsidy_type VARCHAR(20) NULL COMMENT '是否补贴品', "
                            + "discount_rate DECIMAL(10,6) NULL COMMENT '折扣率', "
                            + "last_period_subsidy VARCHAR(20) NULL COMMENT '上期有无补贴', "
                            + "bd_name VARCHAR(50) NULL COMMENT '所属BD', "
                            + "deleted TINYINT NOT NULL DEFAULT 0, "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_period_product (period_id, product_id), "
                            + "KEY idx_period (period_id)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀商品统计表'");
            log.info("已自动创建秒杀商品统计表 biz_flash_sale_stats");
        }
        if (!tableExists("biz_flash_sale_summary")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_flash_sale_summary ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT, "
                            + "period_id BIGINT NOT NULL COMMENT '期数ID', "
                            + "stat_date DATE NULL COMMENT '统计日期（NULL=整期合计行）', "
                            + "total_payable DECIMAL(12,2) NULL COMMENT '总应付金额', "
                            + "total_actual DECIMAL(12,2) NULL COMMENT '总实付金额', "
                            + "total_orders INT NULL COMMENT '订单总数', "
                            + "total_sales INT NULL COMMENT '商品总销量', "
                            + "total_products INT NULL COMMENT '总商品数', "
                            + "sold_products INT NULL COMMENT '动销商品数', "
                            + "buyers INT NULL COMMENT '购买人数(已去重)', "
                            + "repurchase_buyers INT NULL COMMENT '复购人数', "
                            + "repurchase_rate DECIMAL(10,6) NULL COMMENT '复购率', "
                            + "avg_order_value DECIMAL(10,2) NULL COMMENT '人均客单价', "
                            + "deleted TINYINT NOT NULL DEFAULT 0, "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP, "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, "
                            + "UNIQUE KEY uk_period_date (period_id, stat_date)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='秒杀每日汇总表'");
            log.info("已自动创建秒杀每日汇总表 biz_flash_sale_summary");
        }
        // 黑榜阈值配置
        if (tableExists("sys_config")) {
            jdbcTemplate.update(
                    "INSERT INTO sys_config (config_key, config_value, description) "
                            + "SELECT 'flash_sale_blacklist_threshold', '10', '秒杀近3期销量黑榜阈值' "
                            + "WHERE NOT EXISTS (SELECT 1 FROM sys_config WHERE config_key = 'flash_sale_blacklist_threshold')");
        }
    }

    /** 种子期数: 第84/85期（幂等） */
    private void seedFlashSalePeriods() {
        if (!tableExists("biz_flash_sale_period")) {
            return;
        }
        jdbcTemplate.update(
                "INSERT INTO biz_flash_sale_period (period_no, start_date, end_date, status, remark) "
                        + "SELECT 84, '2026-08-06', '2026-08-08', 2, '第84期秒杀' "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_flash_sale_period WHERE period_no = 84)");
        jdbcTemplate.update(
                "INSERT INTO biz_flash_sale_period (period_no, start_date, end_date, status, remark) "
                        + "SELECT 85, '2026-08-13', '2026-08-15', 2, '第85期秒杀' "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_flash_sale_period WHERE period_no = 85)");
    }

    /** 为所有存量门店预生成金字招牌数据配置 (幂等: 仅补缺失门店, 按 storeId 种子确定性随机) */
    private void seedStoreDataConfigs() {
        if (!tableExists("biz_store_data_config") || !tableExists("biz_store")) {
            return;
        }
        List<Long> storeIds = jdbcTemplate.queryForList(
                "SELECT s.id FROM biz_store s LEFT JOIN biz_store_data_config c ON c.store_id = s.id "
                        + "WHERE s.deleted = 0 AND c.id IS NULL ORDER BY s.id",
                Long.class);
        for (Long storeId : storeIds) {
            StoreDataConfigDTO dto = StoreDataConfigService.generate(storeId);
            jdbcTemplate.update(
                    "INSERT IGNORE INTO biz_store_data_config "
                            + "(store_id, monthly_orders, monthly_repurchase_orders, monthly_positive_orders, "
                            + "monthly_visits, store_favorites, monthly_customers, updated_by) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    storeId, dto.getMonthlyOrders(), dto.getMonthlyRepurchaseOrders(),
                    dto.getMonthlyPositiveOrders(), dto.getMonthlyVisits(), dto.getStoreFavorites(),
                    dto.getMonthlyCustomers(), "系統預生成");
        }
        if (!storeIds.isEmpty()) {
            log.info("已为 {} 家门店预生成金字招牌数据配置", storeIds.size());
        }
    }

    /** 门店绑定BD关系表（一家门店可绑定多个BD） */
    private void createStoreBdTableIfAbsent() {
        if (tableExists("biz_store_bd")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_store_bd ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键', "
                        + "store_id BIGINT NOT NULL COMMENT '门店主键 (关联 biz_store.id)', "
                        + "bd_emp_id VARCHAR(32) NOT NULL COMMENT 'BD员工工号 (关联 sys_user.emp_id)', "
                        + "bd_name VARCHAR(64) NULL COMMENT 'BD员工姓名快照', "
                        + "created_by VARCHAR(64) NULL COMMENT '绑定人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '绑定时间', "
                        + "UNIQUE KEY uk_store_bd (store_id, bd_emp_id), "
                        + "KEY idx_bd_emp (bd_emp_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='门店绑定BD关系表'");
        log.info("已自动创建门店绑定BD关系表 biz_store_bd");
    }

    /** 赠送记录表 */
    private void createGiftRecordTableIfAbsent() {
        if (tableExists("biz_gift_record")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_gift_record ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "gift_id VARCHAR(32) NOT NULL COMMENT '赠送ID（业务生成，如 2401-001）', "
                        + "group_id BIGINT NOT NULL COMMENT '集团ID', "
                        + "group_name VARCHAR(128) NULL COMMENT '集团名称快照', "
                        + "store_id BIGINT NOT NULL COMMENT '门店ID', "
                        + "store_name VARCHAR(128) NULL COMMENT '门店名称快照', "
                        + "brand VARCHAR(32) NULL COMMENT '品牌', "
                        + "ad_type VARCHAR(32) NOT NULL COMMENT '广告类型: new_store/revival/exclusive/gold/ka', "
                        + "business_type TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类: 1=外卖到家 2=团购到店', "
                        + "total_days INT NOT NULL COMMENT '赠送总天数', "
                        + "valid_days INT NOT NULL COMMENT '有效天数', "
                        + "used_days INT DEFAULT 0 COMMENT '已使用天数', "
                        + "remaining_days INT NOT NULL COMMENT '剩余天数', "
                        + "gift_date DATE NULL COMMENT '赠送日期', "
                        + "expire_date DATE NULL COMMENT '到期日期', "
                        + "status TINYINT DEFAULT 1 COMMENT '状态: 1=可用 2=已用完 3=已过期', "
                        + "reason VARCHAR(500) NULL COMMENT '赠送原因', "
                        + "credentials TEXT NULL COMMENT '凭证URL JSON数组', "
                        + "approval_no VARCHAR(64) NULL COMMENT '审批流程编号', "
                        + "applicant VARCHAR(64) NULL COMMENT '申请人', "
                        + "apply_time DATETIME NULL COMMENT '申请时间', "
                        + "approval_status TINYINT DEFAULT 1 COMMENT '审批状态: 1=未审批 2=已审批 3=驳回', "
                        + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                        + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_gift_id (gift_id), "
                        + "KEY idx_gift_group (group_id), "
                        + "KEY idx_gift_store (store_id), "
                        + "KEY idx_gift_status (status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='赠送记录表'");
        log.info("已自动创建赠送记录表 biz_gift_record");
    }

    /** 赠送消费流水表 */
    private void createGiftConsumeTableIfAbsent() {
        if (tableExists("biz_gift_consume")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_gift_consume ("
                        + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                        + "gift_record_id BIGINT NOT NULL COMMENT '关联赠送记录ID', "
                        + "gift_id VARCHAR(32) NULL COMMENT '关联赠送ID（冗余方便查询）', "
                        + "group_id BIGINT NULL COMMENT '集团ID', "
                        + "group_name VARCHAR(128) NULL COMMENT '集团名称快照', "
                        + "store_id BIGINT NULL COMMENT '门店ID', "
                        + "store_name VARCHAR(128) NULL COMMENT '门店名称快照', "
                        + "brand VARCHAR(32) NULL COMMENT '品牌', "
                        + "ad_type VARCHAR(32) NULL COMMENT '广告类型', "
                        + "business_type TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类快照: 1=外卖到家 2=团购到店', "
                        + "trade_type VARCHAR(32) NOT NULL COMMENT '交易类型: ad_purchase/ad_refund/manual_deduct/auto_expire', "
                        + "balance_change INT NOT NULL COMMENT '余额变动（正=增加，负=减少）', "
                        + "change_date DATE NULL COMMENT '变动日期', "
                        + "algorithm_id VARCHAR(32) NULL COMMENT '广告算法ID', "
                        + "algorithm_name VARCHAR(128) NULL COMMENT '广告算法名称', "
                        + "order_no VARCHAR(64) NULL COMMENT '关联订单号', "
                        + "remaining_days INT NULL COMMENT '变动后剩余天数', "
                        + "remark VARCHAR(500) NULL COMMENT '备注', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "KEY idx_consume_gift_record (gift_record_id), "
                        + "KEY idx_consume_gift_id (gift_id), "
                        + "KEY idx_consume_group (group_id), "
                        + "KEY idx_consume_store (store_id)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='赠送消费流水表'");
        log.info("已自动创建赠送消费流水表 biz_gift_consume");
    }

    /** 集团种子数据 (按 group_code 幂等) */
    private void seedMerchantGroups() {
        String[][] groups = {
                {"JT000001", "美味餐廳集團", "group_g001"},
                {"JT000002", "生鮮超市集團", "group_g002"},
                {"JT000003", "時尚百貨集團", "group_g003"},
                {"JT000004", "速遞物流集團", "group_g004"},
                {"JT000005", "甜品屋集團", "group_g005"},
                {"JT000006", "火鍋城集團", "group_g006"},
        };
        int inserted = 0;
        for (String[] g : groups) {
            inserted += jdbcTemplate.update(
                    "INSERT INTO biz_merchant_group (group_code, group_name, login_account) "
                            + "SELECT ?, ?, ? FROM DUAL "
                            + "WHERE NOT EXISTS (SELECT 1 FROM biz_merchant_group WHERE group_code = ?)",
                    g[0], g[1], g[2], g[0]);
        }
        if (inserted > 0) {
            log.info("已写入 {} 条商户集团种子数据", inserted);
        }
    }

    /** 门店种子数据 (按 store_code 幂等; 编码必须为 MD+6位数字, 避免被 migrateLegacyStoreCodes 误迁移) */
    private void seedStores() {
        String[][] stores = {
                {"JT000001", "MD000001", "澳門總店", "mFood", "1,2", "store_s1001"},
                {"JT000002", "MD000002", "氹仔分店", "flashBee", "1", "store_s1002"},
                {"JT000003", "MD000003", "新馬路店", "mFood", "2", "store_s1003"},
                {"JT000004", "MD000004", "黑沙環店", "flashBee", "1", "store_s1004"},
                {"JT000005", "MD000005", "官也街老店", "mFood", "1,2", "store_s1005"},
                {"JT000006", "MD000006", "珠海旗艦店", "flashBee,mFood", "1,2,3", "store_s1006"},
        };
        int inserted = 0;
        for (String[] s : stores) {
            inserted += jdbcTemplate.update(
                    "INSERT INTO biz_store (group_id, store_code, store_name, brand, biz_channel, login_account) "
                            + "SELECT g.id, ?, ?, ?, ?, ? FROM biz_merchant_group g "
                            + "WHERE g.group_code = ? "
                            + "AND NOT EXISTS (SELECT 1 FROM biz_store WHERE store_code = ?)",
                    s[1], s[2], s[3], s[4], s[5], s[0], s[1]);
        }
        if (inserted > 0) {
            log.info("已写入 {} 条门店种子数据", inserted);
        }
    }

    /** 推广词库表 */
    private void createWordLibraryTableIfAbsent() {
        if (!tableExists("prom_word_library")) {
            jdbcTemplate.execute(
                    "CREATE TABLE prom_word_library ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "word VARCHAR(128) NOT NULL COMMENT '词条', "
                            + "channel VARCHAR(32) NOT NULL COMMENT '所属频道: takeaway/supermarket/groupBuy', "
                            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态: 1=啟用 2=停用', "
                            + "match_count INT NOT NULL DEFAULT 0 COMMENT '匹配次数', "
                            + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                            + "updated_time DATETIME NULL COMMENT '最后更新时间', "
                            + "remark VARCHAR(500) NULL COMMENT '备注', "
                            + "deleted TINYINT DEFAULT 0 COMMENT '逻辑删除: 0=未删除 1=已删除', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                            + "UNIQUE KEY uk_word_channel (word, channel), "
                            + "KEY idx_word_channel (channel), "
                            + "KEY idx_word_status (status), "
                            + "KEY idx_word_updated_by (updated_by)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='推广词库表'");
            log.info("已自动创建推广词库表 prom_word_library");
        }
        migrateWordLibraryUniqueIndex();
    }

    /** 为存量推广词库表补充唯一索引: 先清理重复数据(保留id最小), 再建立唯一索引 */
    private void migrateWordLibraryUniqueIndex() {
        Integer indexCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'prom_word_library' AND INDEX_NAME = 'uk_word_channel'",
                Integer.class);
        if (indexCount != null && indexCount > 0) {
            return;
        }
        int removed = jdbcTemplate.update(
                "DELETE w1 FROM prom_word_library w1 "
                        + "JOIN prom_word_library w2 ON w1.word = w2.word AND w1.channel = w2.channel AND w1.id > w2.id "
                        + "WHERE w1.deleted = 0 AND w2.deleted = 0");
        if (removed > 0) {
            log.info("已清理 {} 条重复推广词库数据", removed);
        }
        jdbcTemplate.execute(
                "ALTER TABLE prom_word_library ADD UNIQUE KEY uk_word_channel (word, channel)");
        log.info("已为推广词库表建立唯一索引 uk_word_channel");
    }

    /** 推广词库种子数据 (按 word+channel 幂等) */
    private void seedWordLibrary() {
        String[][] words = {
                {"牛肉面", "takeaway", "1", "核心品類詞"},
                {"奶茶", "supermarket", "1", "飲品品類"},
                {"火鍋", "takeaway", "1", ""},
                {"火爆牛肉面套餐", "takeaway", "1", "商家上傳菜品提取"},
                {"珍珠奶茶", "takeaway", "1", ""},
                {"麻辣火鍋", "takeaway", "1", "辣味火鍋"},
                {"牛肉", "supermarket", "1", "高頻食材"},
                {"珍珠", "takeaway", "1", "奶茶配料"},
                {"豆腐", "supermarket", "1", "批量導入"},
                {"麻辣", "takeaway", "1", "高頻口味"},
                {"燒烤", "takeaway", "1", ""},
                {"紅燒", "takeaway", "2", "使用頻率低，已停用"},
                {"KFC", "takeaway", "1", "品牌簡稱"},
                {"麥當勞", "takeaway", "1", ""},
                {"買一送一", "groupBuy", "1", "常見營銷詞"},
                {"限時優惠", "supermarket", "1", ""},
                {"早餐", "takeaway", "1", "時段場景詞"},
                {"夜宵", "takeaway", "1", ""},
                {"下午茶", "groupBuy", "2", "使用頻率低"},
        };
        int inserted = 0;
        for (String[] w : words) {
            inserted += jdbcTemplate.update(
                    "INSERT INTO prom_word_library (word, channel, status, match_count, updated_by, updated_time, remark) "
                            + "SELECT ?, ?, ?, FLOOR(1000 + RAND() * 20000), '系統初始化', NOW(), ? FROM DUAL "
                            + "WHERE NOT EXISTS (SELECT 1 FROM prom_word_library WHERE word = ? AND channel = ? AND deleted = 0)",
                    w[0], w[1], Integer.parseInt(w[2]), w[3], w[0], w[1]);
        }
        if (inserted > 0) {
            log.info("已写入 {} 条推广词库种子数据", inserted);
        }
    }

    /** 赠送记录/消费流水不再写入种子数据: 业务上尚未发生任何赠送, 数据均由真实赠送操作产生 */

    /** 流程配置表 */
    private void createWorkflowConfigTableIfAbsent() {
        if (tableExists("biz_workflow_config")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_workflow_config ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                        + "flow_type VARCHAR(32) NOT NULL UNIQUE COMMENT '流程类型标识: recharge/deduct/transfer/merge/gift', "
                        + "flow_name VARCHAR(64) NOT NULL COMMENT '流程展示名称', "
                        + "approval_enabled TINYINT NOT NULL DEFAULT 1 COMMENT '审批开关: 1=启用审批, 0=停用(直接执行)', "
                        + "description VARCHAR(200) DEFAULT NULL COMMENT '流程说明', "
                        + "updated_by VARCHAR(64) DEFAULT NULL COMMENT '最后更新人', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_workflow_flow_type (flow_type)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='流程配置表'");
        log.info("已自动创建流程配置表 biz_workflow_config");
    }

    /** 流程配置种子数据：5种流程默认启用审批 */
    private void seedWorkflowConfig() {
        String[][] configs = {
                {"recharge", "推廣金充值", "1", "推廣金充值操作，啟用後需經過三級審批（業務主管->運營主管->財務主管）"},
                {"deduct", "推廣金扣款", "1", "推廣金扣款操作，啟用後需經過三級審批"},
                {"transfer", "推廣金轉賬", "1", "推廣金轉賬操作，啟用後需經過三級審批"},
                {"merge", "推廣金合併", "1", "集團合併操作，啟用後需經過三級審批"},
                {"gift", "贈送廣告天數", "1", "推廣贈送廣告天數操作，啟用後需經過三級審批"},
                {"ai_access", "AI申請審批", "1", "員工AI助手使用權限與額度申請審批流程"},
        };
        int inserted = 0;
        for (String[] c : configs) {
            inserted += jdbcTemplate.update(
                    "INSERT IGNORE INTO biz_workflow_config (flow_type, flow_name, approval_enabled, description) "
                            + "VALUES (?, ?, ?, ?)",
                    c[0], c[1], Integer.parseInt(c[2]), c[3]);
        }
        if (inserted > 0) {
            log.info("已写入 {} 条流程配置种子数据", inserted);
        }
    }

    /** OA流程定义表 */
    private void createOaProcessTableIfAbsent() {
        if (tableExists("biz_oa_process")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_oa_process ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                        + "process_code VARCHAR(32) NOT NULL COMMENT '流程编码', "
                        + "process_name VARCHAR(64) NOT NULL COMMENT '流程名称', "
                        + "category VARCHAR(32) NOT NULL DEFAULT 'general' COMMENT '分类: office/finance/hr/general', "
                        + "icon VARCHAR(64) DEFAULT NULL COMMENT '图标标识', "
                        + "description VARCHAR(200) DEFAULT NULL COMMENT '流程说明', "
                        + "workflow_type VARCHAR(32) DEFAULT NULL COMMENT '关联 biz_workflow_config.flow_type', "
                        + "form_schema TEXT DEFAULT NULL COMMENT '表单字段定义JSON', "
                        + "sort_order INT NOT NULL DEFAULT 0 COMMENT '排序', "
                        + "status TINYINT NOT NULL DEFAULT 1 COMMENT '1=启用 0=停用', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_oa_process_code (process_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA流程定义表'");
        log.info("已自动创建OA流程定义表 biz_oa_process");
    }

    /** OA流程实例表 */
    private void createOaRequestTableIfAbsent() {
        if (tableExists("biz_oa_request")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_oa_request ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                        + "flow_no VARCHAR(32) NOT NULL COMMENT '流程编号', "
                        + "process_code VARCHAR(32) NOT NULL COMMENT '关联流程定义编码', "
                        + "title VARCHAR(200) NOT NULL COMMENT '流程标题', "
                        + "form_data TEXT DEFAULT NULL COMMENT '表单数据JSON', "
                        + "applicant VARCHAR(64) NOT NULL COMMENT '申请人', "
                        + "flow_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected/cancelled', "
                        + "current_node_name VARCHAR(64) DEFAULT NULL COMMENT '当前待审节点名称', "
                        + "reject_reason VARCHAR(500) DEFAULT NULL COMMENT '驳回理由', "
                        + "apply_time DATETIME DEFAULT NULL COMMENT '申请时间', "
                        + "complete_time DATETIME DEFAULT NULL COMMENT '完成时间', "
                        + "cancel_time DATETIME DEFAULT NULL COMMENT '撤销时间', "
                        + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "UNIQUE KEY uk_oa_request_flow_no (flow_no), "
                        + "KEY idx_oa_request_applicant (applicant), "
                        + "KEY idx_oa_request_status (flow_status), "
                        + "KEY idx_oa_request_process (process_code)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA流程实例表'");
        log.info("已自动创建OA流程实例表 biz_oa_request");
    }

    /** OA审批任务表 */
    private void createOaApprovalTaskTableIfAbsent() {
        if (tableExists("biz_oa_approval_task")) {
            return;
        }
        jdbcTemplate.execute(
                "CREATE TABLE biz_oa_approval_task ("
                        + "id BIGINT AUTO_INCREMENT PRIMARY KEY COMMENT '主键ID', "
                        + "request_id BIGINT NOT NULL COMMENT '关联流程实例ID', "
                        + "node_name VARCHAR(64) NOT NULL COMMENT '审批节点名称', "
                        + "sort_order INT NOT NULL DEFAULT 0 COMMENT '节点顺序', "
                        + "approval_rule VARCHAR(16) NOT NULL DEFAULT 'any' COMMENT 'any=或签 / all=会签', "
                        + "approver VARCHAR(64) DEFAULT NULL COMMENT '审批人', "
                        + "task_status VARCHAR(16) NOT NULL DEFAULT 'pending' COMMENT 'pending/approved/rejected', "
                        + "approve_time DATETIME DEFAULT NULL COMMENT '审批时间', "
                        + "comment VARCHAR(500) DEFAULT NULL COMMENT '审批意见', "
                        + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                        + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                        + "KEY idx_oa_task_request (request_id), "
                        + "KEY idx_oa_task_approver (approver), "
                        + "KEY idx_oa_task_status (task_status)"
                        + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='OA审批任务表'");
        log.info("已自动创建OA审批任务表 biz_oa_approval_task");
    }

    /** OA流程定义种子数据 */
    private void seedOaProcesses() {
        String[][] processes = {
                {"oa_leave",     "請假申請",   "hr",      "CalendarOutlined",     "員工請假申請流程",           "oa_general", "1"},
                {"oa_reimburse", "報銷申請",   "finance", "DollarOutlined",       "費用報銷申請流程",           "oa_general", "2"},
                {"oa_purchase",  "採購申請",   "finance", "ShoppingCartOutlined",  "辦公物資採購申請流程",       "oa_general", "3"},
                {"oa_seal",      "用章申請",   "office",  "AuditOutlined",        "公章使用申請流程",           "oa_general", "4"},
                {"oa_general",   "通用審批",   "general", "FormOutlined",         "通用審批流程，適用於一般事項", "oa_general", "5"},
        };
        int inserted = 0;
        for (String[] p : processes) {
            inserted += jdbcTemplate.update(
                    "INSERT IGNORE INTO biz_oa_process (process_code, process_name, category, icon, description, workflow_type, sort_order, status) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, 1)",
                    p[0], p[1], p[2], p[3], p[4], p[5], Integer.parseInt(p[6]));
        }
        if (inserted > 0) {
            log.info("已写入 {} 条OA流程定义种子数据", inserted);
        }
    }

    /** OA通用审批流程配置种子数据 */
    private void seedOaWorkflowConfig() {
        int inserted = jdbcTemplate.update(
                "INSERT IGNORE INTO biz_workflow_config (flow_type, flow_name, approval_enabled, description) "
                        + "VALUES ('oa_general', 'OA通用審批', 1, 'OA中心通用審批流程，默認一級審批')");
        if (inserted > 0) {
            log.info("已写入OA通用审批流程配置");
        }
    }

    /** OA/AI流程编号规则种子数据 */
    private void seedOaSeqRule() {
        int inserted = jdbcTemplate.update(
                "INSERT IGNORE INTO sys_biz_seq_rule (rule_key, rule_name, biz_menu, prefix, date_format, seq_length, seq_start, status, remark) "
                        + "VALUES ('oa_request', 'OA流程編號', '審批中心', 'OA', 'YYYYMMDD', 4, 1, 1, 'OA流程編號')");
        // AI 申请编号规则（key 必须与 BizSeqService.RULE_AI_ACCESS_REQUEST 一致：AI 前缀是唯一键，
        // 两边写不同 key 时后写入的种子会被 INSERT IGNORE 静默丢弃）
        int aiInserted = jdbcTemplate.update(
                "INSERT IGNORE INTO sys_biz_seq_rule (rule_key, rule_name, biz_menu, prefix, date_format, seq_length, seq_start, status, remark) "
                        + "VALUES (?, 'AI申請流程編號', '審批中心', 'AI', 'YYYYMMDD', 4, 1, 1, 'AI申請流程編號')",
                BizSeqService.RULE_AI_ACCESS_REQUEST);
        if (inserted > 0 || aiInserted > 0) {
            log.info("已写入OA/AI流程编号规则");
        }
    }

    /** 存量库兼容：biz_store 补品类列（新库已包含在 CREATE TABLE 中）；失败直接抛出，不吞异常 */
    private void addStoreCategoryColumn() {
        if (columnExists("biz_store", "category")) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE biz_store ADD COLUMN category VARCHAR(32) NULL"
                + " COMMENT '门店品类编码（字典见 StoreCategory，如 hotpot=火鍋）' AFTER region");
        log.info("已为 biz_store 添加 category 列");
    }

    /** 后置校验：列确实就绪才允许记录迁移版本 */
    private void verifyStoreCategoryColumn() {
        if (!columnExists("biz_store", "category")) {
            throw new IllegalStateException("biz_store.category 列未就绪");
        }
    }

    /** 存量库兼容：biz_store 补主营／辅营时段列（新库已包含在 CREATE TABLE 中）；失败直接抛出，不吞异常 */
    private void addStorePeriodColumns() {
        if (!columnExists("biz_store", "main_period")) {
            jdbcTemplate.execute("ALTER TABLE biz_store ADD COLUMN main_period INT NULL"
                    + " COMMENT '主营时段码值：1=早餐 2=午餐 3=下午茶 4=晚餐 5=宵夜；仅美食外卖门店有值' AFTER address");
            log.info("已为 biz_store 添加 main_period 列");
        }
        if (!columnExists("biz_store", "secondary_periods")) {
            jdbcTemplate.execute("ALTER TABLE biz_store ADD COLUMN secondary_periods VARCHAR(16) NULL"
                    + " COMMENT '辅营时段码值，逗号分隔（1~2 个，不可与主营重复）；仅美食外卖门店有值' AFTER main_period");
            log.info("已为 biz_store 添加 secondary_periods 列");
        }
    }

    /** 后置校验：两列都就绪才允许记录迁移版本 */
    private void verifyStorePeriodColumns() {
        if (!columnExists("biz_store", "main_period") || !columnExists("biz_store", "secondary_periods")) {
            throw new IllegalStateException("biz_store 主/辅营时段列未就绪");
        }
    }

    /**
     * 存量库兼容：商家中台批次1 扩展列（新库已包含在 CREATE TABLE 中）；失败直接抛出，不吞异常。
     * <p>全为可空加列，不改存量数据；生产禁止 DROP，仅 ADD。
     */
    private void addMerchantExtColumns() {
        addStoreColumnIfAbsent("store_group", "VARCHAR(8) NULL COMMENT '门店分组 A~F' AFTER secondary_periods");
        addStoreColumnIfAbsent("currency", "VARCHAR(8) NULL COMMENT '门店币种：MOP=澳門幣 / HKD=港幣 / CNY=人民幣' AFTER store_group");
        addStoreColumnIfAbsent("boss_phone", "VARCHAR(32) NULL COMMENT '老闆聯繫電話' AFTER currency");
        addStoreColumnIfAbsent("longitude", "DECIMAL(10,6) NULL COMMENT '經度（-180~180）' AFTER boss_phone");
        addStoreColumnIfAbsent("latitude", "DECIMAL(10,6) NULL COMMENT '緯度（-90~90）' AFTER longitude");
        addStoreColumnIfAbsent("hygiene_no", "VARCHAR(64) NULL COMMENT '衞生署編號' AFTER latitude");
        addStoreColumnIfAbsent("reg_cert_no", "VARCHAR(64) NULL COMMENT '登記證編號' AFTER hygiene_no");
        addStoreColumnIfAbsent("taxpayer_no", "VARCHAR(64) NULL COMMENT '納税人編號' AFTER reg_cert_no");
        if (!columnExists("biz_merchant_group", "source_channel")) {
            jdbcTemplate.execute("ALTER TABLE biz_merchant_group ADD COLUMN source_channel VARCHAR(32) NULL"
                    + " COMMENT '來源渠道：platform=平台入駐 / bd=BD拓展 / invite=邀請入駐' AFTER login_account");
            log.info("已为 biz_merchant_group 添加 source_channel 列");
        }
    }

    /** 门店表加列小工具：已存在则跳过（幂等），不存在则 ADD COLUMN。 */
    private void addStoreColumnIfAbsent(String column, String definition) {
        addColumnIfAbsent("biz_store", column, definition);
    }

    /**
     * 通用加列守卫：已存在则跳过，不存在则 ADD COLUMN。
     * <p>MySQL 不支持 {@code ADD COLUMN IF NOT EXISTS}，无守卫重跑会直接报错卡住启动。
     */
    private void addColumnIfAbsent(String table, String column, String definition) {
        if (columnExists(table, column)) {
            return;
        }
        if (!tableExists(table)) {
            // 不吞异常：依赖的表由另一个初始化器建，抢跑时必须失败而不记版本，下次启动重试
            throw new IllegalStateException("表 " + table + " 尚未就绪，无法加列 " + column);
        }
        jdbcTemplate.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
        log.info("已为 {} 添加 {} 列", table, column);
    }

    /** 后置校验：9 列全部就绪才允许记录迁移版本 */
    private void verifyMerchantExtColumns() {
        for (String column : List.of("store_group", "currency", "boss_phone", "longitude", "latitude",
                "hygiene_no", "reg_cert_no", "taxpayer_no")) {
            if (!columnExists("biz_store", column)) {
                throw new IllegalStateException("biz_store." + column + " 列未就绪");
            }
        }
        if (!columnExists("biz_merchant_group", "source_channel")) {
            throw new IllegalStateException("biz_merchant_group.source_channel 列未就绪");
        }
    }

    /**
     * 商家中台批次1：品牌库 + 合同台账（主表/历史活动/审核记录）建表与品牌种子。
     * <p>全部为新建表，不动存量数据；失败直接抛出，不吞异常。
     */
    private void createMerchantBrandContractTables() {
        if (!tableExists("biz_brand")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_brand ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "brand_code VARCHAR(32) NOT NULL COMMENT '品牌码值（与 biz_store.brand 一致）', "
                            + "brand_name VARCHAR(64) NOT NULL COMMENT '品牌名称', "
                            + "brand_name_en VARCHAR(64) NULL COMMENT '品牌英文名称', "
                            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=启用 2=停用', "
                            + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                            + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                            + "UNIQUE KEY uk_brand_code (brand_code)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='集团门店品牌库'");
            log.info("已创建品牌库表 biz_brand");
        }
        if (!tableExists("biz_merchant_contract")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_merchant_contract ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "contract_no VARCHAR(32) NOT NULL COMMENT '合同编号（HT+yyyyMM+4位序号）', "
                            + "group_id BIGINT NOT NULL COMMENT '集团主键（关联 biz_merchant_group.id）', "
                            + "store_id BIGINT NULL COMMENT '门店主键（关联 biz_store.id；集团级合同可空）', "
                            + "brand VARCHAR(64) NULL COMMENT '所属品牌', "
                            + "biz_type VARCHAR(128) NULL COMMENT '业务类型（多值逗号分隔）', "
                            + "settlement VARCHAR(32) NULL COMMENT '结算方式', "
                            + "currency VARCHAR(8) NULL COMMENT '货币：MOP/HKD/CNY', "
                            + "reconcile_cycle VARCHAR(32) NULL COMMENT '对账周期', "
                            + "commission_plan VARCHAR(128) NULL COMMENT '佣金方案名称', "
                            + "use_template TINYINT NOT NULL DEFAULT 0 COMMENT '是否使用模板参数：1=是 0=否', "
                            + "audit_node VARCHAR(64) NULL COMMENT '审核节点', "
                            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '合同状态：1=生效中 2=已过期 3=已终止', "
                            + "period_start DATE NULL COMMENT '合同期开始', "
                            + "period_end DATE NULL COMMENT '合同期结束', "
                            + "updated_by VARCHAR(64) NULL COMMENT '最后更新人', "
                            + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                            + "UNIQUE KEY uk_contract_no (contract_no), "
                            + "KEY idx_contract_group (group_id), "
                            + "KEY idx_contract_store (store_id), "
                            + "KEY idx_contract_status (status)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家合同台账'");
            log.info("已创建合同台账表 biz_merchant_contract");
        }
        if (!tableExists("biz_merchant_contract_activity")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_merchant_contract_activity ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "contract_id BIGINT NOT NULL COMMENT '合同主键', "
                            + "actor VARCHAR(64) NULL COMMENT '操作人', "
                            + "action VARCHAR(64) NOT NULL COMMENT '动作（創建合同/終止合同 等）', "
                            + "note VARCHAR(255) NULL COMMENT '备注', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "KEY idx_activity_contract (contract_id)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同历史活动'");
            log.info("已创建合同历史活动表 biz_merchant_contract_activity");
        }
        if (!tableExists("biz_merchant_contract_audit")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_merchant_contract_audit ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "contract_id BIGINT NOT NULL COMMENT '合同主键', "
                            + "node VARCHAR(64) NOT NULL COMMENT '审核节点', "
                            + "auditor VARCHAR(64) NULL COMMENT '审核人', "
                            + "result VARCHAR(32) NULL COMMENT '审核结果', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "KEY idx_audit_contract (contract_id)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同审核记录'");
            log.info("已创建合同审核记录表 biz_merchant_contract_audit");
        }
        // 品牌种子：与现有门店 brand 字段码值对齐（mFood / flashBee）
        insertBrandIfAbsent("mFood", "mFood", "mFood");
        insertBrandIfAbsent("flashBee", "閃蜂", "FlashBee");
    }

    private void insertBrandIfAbsent(String code, String name, String nameEn) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_brand WHERE brand_code = ?", Integer.class, code);
        if (count != null && count > 0) {
            return;
        }
        jdbcTemplate.update(
                "INSERT INTO biz_brand (brand_code, brand_name, brand_name_en, status, updated_by, deleted) "
                        + "VALUES (?, ?, ?, 1, 'system', 0)",
                code, name, nameEn);
        log.info("已种子化品牌 {}", code);
    }

    /** 后置校验：4 张表全部就绪才允许记录迁移版本 */
    private void verifyMerchantBrandContractTables() {
        for (String table : List.of("biz_brand", "biz_merchant_contract",
                "biz_merchant_contract_activity", "biz_merchant_contract_audit")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
    }

    /**
     * 存量库兼容：商家入駐 / 未入駐商家 两个视图所需的门店入驻字段（新库已包含在 CREATE TABLE 中）。
     * <p>「入驻由门店派生」：不建独立表，同一門店ID 按 settle_status 分流到两个菜单视图。
     * 存量门店按「已入駐」处理（都是运营中的门店）；联系电话复用已有的 boss_phone，不另设重复列。
     */
    private void addMerchantSettleColumns() {
        addStoreColumnIfAbsent("settle_status", "TINYINT NOT NULL DEFAULT 1 COMMENT '入驻状态：1=已入驻 2=未入驻' AFTER taxpayer_no");
        addStoreColumnIfAbsent("settle_contact", "VARCHAR(64) NULL COMMENT '入驻联系人' AFTER settle_status");
        addStoreColumnIfAbsent("settle_remark", "VARCHAR(255) NULL COMMENT '入驻备注/跟进记录' AFTER settle_contact");
        addStoreColumnIfAbsent("settle_operator", "VARCHAR(64) NULL COMMENT '入驻/跟进操作人' AFTER settle_remark");
        addStoreColumnIfAbsent("settle_at", "DATETIME NULL COMMENT '入驻/最近跟进时间' AFTER settle_operator");
    }

    /** 后置校验：5 列全部就绪才允许记录迁移版本 */
    private void verifyMerchantSettleColumns() {
        for (String column : List.of("settle_status", "settle_contact", "settle_remark", "settle_operator", "settle_at")) {
            if (!columnExists("biz_store", column)) {
                throw new IllegalStateException("biz_store." + column + " 列未就绪");
            }
        }
    }

    /**
     * 待分配集團占位：商家端 APP 免登入驻申请的集团挂靠点。
     * <p>biz_store.group_id 为 NOT NULL，而申请人提交时还没有集团，因此固定挂在这条
     * 保留集团上，运营在「商家入驻」跟进后再改挂真实集团。group_code 取 JT000000，
     * 落在 BizSeqService 自增起点之前，不会与真实集团撞号。
     * <p>幂等靠 NOT EXISTS + uk_group_code 唯一键双保险；后置校验查不到即抛异常，
     * 交给 applyOnce 不记版本、下次启动重试。
     */
    private void seedPendingAssignGroup() {
        int inserted = jdbcTemplate.update(
                "INSERT INTO biz_merchant_group (group_code, group_name, source_channel, deleted) "
                        + "SELECT ?, ?, ?, 0 FROM DUAL "
                        + "WHERE NOT EXISTS (SELECT 1 FROM biz_merchant_group WHERE group_code = ?)",
                MerchantGroupCodes.PENDING_ASSIGN, MerchantGroupCodes.PENDING_ASSIGN_NAME,
                MerchantGroupCodes.SOURCE_PLATFORM, MerchantGroupCodes.PENDING_ASSIGN);
        log.info("待分配集團占位已就緒（本次新增 {} 条）", inserted);
    }

    /** 后置校验：占位集团必须真的在库里（唯一键冲突后的重跑也要能查到） */
    private void verifyPendingAssignGroup() {
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM biz_merchant_group WHERE group_code = ? AND deleted = 0",
                Long.class, MerchantGroupCodes.PENDING_ASSIGN);
        if (ids.isEmpty()) {
            throw new IllegalStateException("待分配集團 " + MerchantGroupCodes.PENDING_ASSIGN + " 未就绪");
        }
    }

    /**
     * 商家意見表（商家端反馈台账）。
     * <p>后台侧没有「新增」入口（源系统同），数据由商家端提交；本批只建表并写入少量演示数据，
     * 否则菜单永久空表无法验收。演示数据只在表为空时按已存在的种子门店写入，不覆盖真实反馈。
     */
    private void createMerchantFeedbackTable() {
        if (!tableExists("biz_merchant_feedback")) {
            jdbcTemplate.execute(
                    "CREATE TABLE biz_merchant_feedback ("
                            + "id BIGINT PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                            + "group_id BIGINT NOT NULL COMMENT '集团主键（关联 biz_merchant_group.id）', "
                            + "store_id BIGINT NULL COMMENT '门店主键（关联 biz_store.id；集团级反馈可空）', "
                            + "brand VARCHAR(64) NULL COMMENT '所属品牌（提交时快照，码值与 biz_store.brand 一致）', "
                            + "biz_type VARCHAR(32) NULL COMMENT '业务类型（提交时快照，码值与 biz_store.biz_channel 一致）', "
                            + "issue_type VARCHAR(64) NOT NULL COMMENT '问题类型', "
                            + "description VARCHAR(500) NOT NULL COMMENT '问题描述', "
                            + "login_port TINYINT NOT NULL DEFAULT 1 COMMENT '登录端口：1=商家端 App 2=商家端 Web', "
                            + "app_version VARCHAR(32) NULL COMMENT 'App 版本号', "
                            + "contact_name VARCHAR(64) NULL COMMENT '联系人', "
                            + "user_phone VARCHAR(32) NULL COMMENT '用户电话', "
                            + "status TINYINT NOT NULL DEFAULT 1 COMMENT '状态：1=待处理 2=已处理', "
                            + "feedback_at DATETIME NOT NULL COMMENT '反馈时间', "
                            + "handled_by VARCHAR(64) NULL COMMENT '处理人（服务端取当前操作人）', "
                            + "handled_at DATETIME NULL COMMENT '处理时间', "
                            + "deleted TINYINT NOT NULL DEFAULT 0 COMMENT '逻辑删除：0=未删除 1=已删除', "
                            + "created_at DATETIME DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间', "
                            + "updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                            + "KEY idx_feedback_group (group_id), "
                            + "KEY idx_feedback_store (store_id), "
                            + "KEY idx_feedback_status (status), "
                            + "KEY idx_feedback_at (feedback_at)"
                            + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='商家意見（商家端反饋）'");
            log.info("已创建商家意见表 biz_merchant_feedback");
        }
        seedMerchantFeedbackDemo();
    }

    /**
     * 商家意见演示数据（幂等：仅当表内一条记录都没有时才写入，真实反馈落库后不再触发）。
     * <p>不写死 store_code：门店编码会被 migrateLegacyStoreCodes 重写，写死会让种子在存量库上全部落空。
     * 改为取现有门店（按 id 升序最多 4 家）逐条套模板，业务类型取该门店自己的首个频道码值，
     * 保证快照与门店真实归属一致。
     */
    private void seedMerchantFeedbackDemo() {
        Integer existing = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_merchant_feedback", Integer.class);
        if (existing != null && existing > 0) {
            return;
        }
        List<Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT id, group_id, brand, biz_channel FROM biz_store WHERE deleted = 0 ORDER BY id LIMIT 4");
        if (stores.isEmpty()) {
            log.warn("无可用门店，跳过商家意见演示数据写入");
            return;
        }
        // {问题类型, 问题描述, 端口(1=App 2=Web), app版本, 联系人, 电话, 状态(1=待处理 2=已处理), 反馈时间, 处理人}
        String[][] templates = {
                {"結算對賬", "半月結賬單金額與訂單明細不一致，疑似漏計配送費", "1", "3.4.2", "陳志明", "853-6612 3388", "1", "2026-11-28 09:12:00", null},
                {"商品上下架", "團購套餐上架後門店端看不到，提示審核中", "2", "3.4.0", "李嘉欣", "853-6620 9911", "1", "2026-11-30 14:35:00", null},
                {"門店資料", "門店營業時間修改後未同步到消費者端", "1", "3.3.8", "黃偉強", "853-6633 7722", "2", "2026-11-20 16:20:00", "運營專員"},
                {"核銷", "核銷碼掃描後提示已使用，但顧客未到店", "1", "3.4.2", "張美玲", "853-6688 5520", "2", "2026-11-25 11:48:00", "運營主管"},
        };
        int inserted = 0;
        for (int i = 0; i < stores.size(); i++) {
            Map<String, Object> store = stores.get(i);
            String[] t = templates[i % templates.length];
            int status = Integer.parseInt(t[6]);
            LocalDateTime feedbackAt = LocalDateTime.parse(t[7], DEMO_TIMESTAMP);
            boolean handled = status == 2;
            inserted += jdbcTemplate.update(
                    "INSERT INTO biz_merchant_feedback (group_id, store_id, brand, biz_type, issue_type, description, "
                            + "login_port, app_version, contact_name, user_phone, status, feedback_at, handled_by, handled_at, deleted) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)",
                    store.get("group_id"), store.get("id"), store.get("brand"), firstChannel(store.get("biz_channel")),
                    t[0], t[1], Integer.parseInt(t[2]), t[3], t[4], t[5], status, feedbackAt,
                    handled ? t[8] : null, handled ? feedbackAt.plusDays(1) : null);
        }
        if (inserted > 0) {
            log.info("已写入 {} 条商家意见演示数据", inserted);
        }
    }

    /** 取门店业务频道的首个码值（空频道回退 1=美食外賣，与门店列表页默认口径一致） */
    private static String firstChannel(Object bizChannel) {
        String raw = bizChannel == null ? "" : bizChannel.toString().trim();
        for (String part : raw.split(",")) {
            if (!part.isBlank()) {
                return part.trim();
            }
        }
        return "1";
    }

    /** 后置校验：表就绪才允许记录迁移版本 */
    private void verifyMerchantFeedbackTable() {
        if (!tableExists("biz_merchant_feedback")) {
            throw new IllegalStateException("biz_merchant_feedback 表未就绪");
        }
    }

    /**
     * 批次2 外卖到家商品域：门店运营状态两列 + 分类树/标签/参数/商品四张表。
     * <p>到家域包含美食外送与超市百货两条频道（源系统「主業務類型=到家業務」+二级频道），
     * 因此商品/分类表带 channel 列，批次4 超市直接复用同一套表而不是再建一套。
     */
    private void createDeliveryCatalogTables() {
        addStoreColumnIfAbsent("store_status",
                "TINYINT NOT NULL DEFAULT 1 COMMENT '门店状态：1=正常 2=已关闭' AFTER settle_at");
        addStoreColumnIfAbsent("business_status",
                "TINYINT NOT NULL DEFAULT 1 COMMENT '营业状态：1=营业中 2=休息中' AFTER store_status");
        int created = executeCreateTablesFromClasspath("379_delivery_catalog_tables.sql");
        if (created > 0) {
            log.info("外卖到家商品域新建 {} 张表", created);
        }
        seedDeliveryCatalog();
    }

    /** 后置校验：4 张表 + 2 列全部就绪才记版本 */
    private void verifyDeliveryCatalogTables() {
        for (String table : List.of("biz_delivery_category", "biz_delivery_tag",
                "biz_delivery_param", "biz_delivery_product")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
        for (String column : List.of("store_status", "business_status")) {
            if (!columnExists("biz_store", column)) {
                throw new IllegalStateException("biz_store." + column + " 列未就绪");
            }
        }
    }

    /** 分类树/标签/参数/商品的规范种子（每张表仅在为空时写入，不覆盖运营真实维护的数据） */
    private void seedDeliveryCatalog() {
        if (countRows("biz_delivery_category") == 0) {
            // {scope, channel, 一级名称, 一级英文, 二级名称列表}
            Object[][] trees = {
                    {1, 1, "快餐簡餐", "Fast Food", List.of("漢堡", "炸雞", "便當")},
                    {1, 1, "日式料理", "Japanese", List.of("壽司", "拉麵", "丼飯")},
                    {1, 1, "甜品飲品", "Desserts & Drinks", List.of("奶茶", "咖啡", "甜點")},
                    {1, 2, "休閒零食", "Snacks", List.of("薯片糖果", "堅果肉乾")},
                    {1, 2, "酒水飲料", "Beverages", List.of("汽水", "啤酒")},
                    {2, 1, "中式餐飲", "Chinese Cuisine", List.of("粵菜", "茶餐廳", "麵食")},
                    {2, 1, "異國美食", "International", List.of("東南亞", "西式快餐")},
                    {2, 1, "烘焙甜品", "Bakery", List.of("面包", "蛋糕")},
            };
            int topSort = 1;
            for (Object[] tree : trees) {
                int scope = (Integer) tree[0];
                int channel = (Integer) tree[1];
                long parentId = insertCategory(scope, channel, null, 1, (String) tree[2], (String) tree[3], topSort++);
                int sort = 1;
                for (String child : (List<String>) tree[4]) {
                    insertCategory(scope, channel, parentId, 2, child, null, sort++);
                }
            }
            log.info("已种子化外卖到家分类树");
        }
        if (countRows("biz_delivery_tag") == 0) {
            String[][] tags = {
                    {"招牌推薦", "Signature", "#E8720C", "#E8720C"},
                    {"辣度可選", "Spicy Option", "#D4380D", "#D4380D"},
                    {"現做限量", "Made to Order", "#0958D9", "#0958D9"},
                    {"冰飲", "Cold Drink", "#13C2C2", "#13C2C2"},
            };
            int sort = 1;
            for (String[] tag : tags) {
                jdbcTemplate.update("INSERT INTO biz_delivery_tag (name_zh, name_en, border_color, text_color, sort_order, status, updated_by, deleted) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)", tag[0], tag[1], tag[2], tag[3], sort++);
            }
            log.info("已种子化 {} 个商品标签", tags.length);
        }
        if (countRows("biz_delivery_param") == 0) {
            // {参数名称, 候选值 JSON, 必填, 可搜索}
            String[][] params = {
                    {"辣度", "[\"不辣\",\"微辣\",\"中辣\",\"特辣\"]", "1", "1"},
                    {"溫度", "[\"冷\",\"熱\",\"常溫\"]", "1", "0"},
                    {"份量", "[\"小份\",\"中份\",\"大份\"]", "0", "0"},
            };
            int sort = 1;
            for (String[] param : params) {
                jdbcTemplate.update("INSERT INTO biz_delivery_param (name, options, sort_order, required, searchable, status, updated_by, deleted) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)",
                        param[0], param[1], sort++, Integer.parseInt(param[2]), Integer.parseInt(param[3]));
            }
            log.info("已种子化 {} 个商品参数", params.length);
        }
        seedDeliveryProducts();
    }

    private long insertCategory(int scope, int channel, Long parentId, int level, String name, String nameEn, int sort) {
        jdbcTemplate.update("INSERT INTO biz_delivery_category (scope, channel, parent_id, level, name, name_en, sort_order, status, updated_by, deleted) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'system', 0)",
                scope, channel, parentId, level, name, nameEn, sort);
        return jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    /**
     * 商品演示数据：按现有门店（channel=1 外卖 / channel=2 超市各挂不同菜品）写入，
     * 不写死 store_code——存量库的门店编码会被 migrateLegacyStoreCodes 重写。
     */
    private void seedDeliveryProducts() {
        if (countRows("biz_delivery_product") > 0) {
            return;
        }
        List<Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT id, group_id, brand FROM biz_store WHERE deleted = 0 ORDER BY id LIMIT 4");
        if (stores.isEmpty()) {
            log.warn("无可用门店，跳过外卖商品演示数据写入");
            return;
        }
        String[][] templates = {
                {"招牌滑蛋飯", "1", "48.00", "3.00", "30", "[{\"kind\":1,\"name\":\"份量\",\"values\":[\"小份\",\"大份\"]}]"},
                {"凍檸茶(大杯)", "3", "22.00", "1.00", "60", "[{\"kind\":2,\"name\":\"溫度\",\"values\":[\"冷\",\"常溫\"]}]"},
                {"豬腩飯套餐", "1", "58.00", "3.00", "18", "[{\"kind\":1,\"name\":\"辣度\",\"values\":[\"不辣\",\"微辣\"]}]"},
        };
        List<Long> categoryIds = jdbcTemplate.queryForList(
                "SELECT id FROM biz_delivery_category WHERE scope = 1 AND channel = 1 AND level = 2 AND deleted = 0 ORDER BY id",
                Long.class);
        int inserted = 0;
        for (Map<String, Object> store : stores) {
            for (int i = 0; i < templates.length; i++) {
                String[] template = templates[i];
                Long categoryId = categoryIds.isEmpty() ? null : categoryIds.get((i + inserted) % categoryIds.size());
                inserted += jdbcTemplate.update("INSERT INTO biz_delivery_product (store_id, group_id, channel, product_name, product_type, category_id, "
                                + "price, meal_fee, stock, shelf_status, shelf_mode, audit_status, sale_start_time, sale_end_time, tag_ids, specs, updated_by, deleted) "
                                + "VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 1, 1, 2, '10:00:00', '22:00:00', ?, ?, 'system', 0)",
                        store.get("id"), store.get("group_id"), template[0], Integer.parseInt(template[1]), categoryId,
                        template[2], template[3], Integer.parseInt(template[4]), i == 0 ? "1" : null, template[5]);
            }
        }
        if (inserted > 0) {
            log.info("已写入 {} 条外卖商品演示数据", inserted);
        }
    }

    private long countRows(String table) {
        Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table, Long.class);
        return count == null ? 0L : count;
    }

    // 注：本批曾规划新建商圈字典表 biz_business_district，已推翻——平台已有商圈真值
    // biz_store.region（枚举 Region + AREA_TO_REGIONS，盘活复苏按商圈售卖在用），
    // 再造一份会让同一门店在两个页面归属不同商圈；外賣视图的「業務商圈」直接用 region。

    /**
     * 合同台账演示种子：取前三家门店，覆盖「生效中 + 已过期」两种状态，
     * 使門店列表的簽約狀態两个分支都能被看到。只在表为空时写入，不覆盖用户自建的合同。
     */
    private void seedMerchantContractDemo() {
        if (countRows("biz_merchant_contract") > 0) {
            return;
        }
        java.util.List<java.util.Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT id, group_id, brand, biz_channel FROM biz_store WHERE deleted = 0 ORDER BY id LIMIT 3");
        // {合同开始, 合同结束, 状态}
        String[][] periods = {
                {"2026-01-01", "2026-12-31", "1"},
                {"2026-03-01", "2027-02-28", "1"},
                {"2025-01-01", "2025-12-31", "2"},
        };
        int seq = 1;
        for (java.util.Map<String, Object> store : stores) {
            int index = seq - 1;
            if (index >= periods.length) {
                break;
            }
            Object groupId = store.get("group_id");
            if (groupId == null) {
                continue;
            }
            // 品牌字段在门店上是逗号分隔的多值，合同只挂首个品牌
            String brand = firstOf(store.get("brand"));
            String bizType = firstOf(store.get("biz_channel"));
            String start = periods[index][0];
            String contractNo = "HT" + start.replace("-", "").substring(0, 6) + String.format("%04d", seq);
            jdbcTemplate.update(
                    "INSERT INTO biz_merchant_contract (contract_no, group_id, store_id, brand, biz_type, settlement, "
                            + "currency, reconcile_cycle, use_template, status, period_start, period_end, updated_by, deleted) "
                            + "VALUES (?, ?, ?, ?, ?, ?, 'MOP', ?, 0, ?, ?, ?, 'system', 0)",
                    contractNo, groupId, store.get("id"), brand, bizType,
                    seq % 2 == 0 ? "現金結算" : "支票結算",
                    seq % 2 == 0 ? "半月結" : "月結",
                    Integer.valueOf(periods[index][2]), start, periods[index][1]);
            seq++;
        }
        log.info("已种子化 {} 条商家合同演示数据", seq - 1);
    }

    /** 取多值字段的首个非空码值 */
    private static String firstOf(Object raw) {
        if (raw == null) {
            return null;
        }
        for (String part : raw.toString().split(",")) {
            String trimmed = part.trim();
            if (!trimmed.isEmpty()) {
                return trimmed;
            }
        }
        return null;
    }

    /** 后置校验：有门店就必须至少种子出一条合同（否则门店列表的合同列仍会全空） */
    private void verifyMerchantContractDemo() {
        if (countRows("biz_store") > 0 && countRows("biz_merchant_contract") == 0) {
            throw new IllegalStateException("biz_merchant_contract 种子未写入");
        }
    }

    /**
     * 批次3 團購到店「門店管理域」建表 + 字典种子。
     * <p>四张表都是团购侧独立的：門店分類按到店业态而非外賣菜系；
     * 自定義商圈与平台既有行政商圈（biz_store.region）并存，不是一回事；
     * 退款原因与外賣退款理由字段不同构，分表比共用一表再加一堆可空列干净。
     */
    private void createGroupbuyStoreTables() {
        int created = executeCreateTablesFromClasspath("382_groupbuy_store_tables.sql");
        if (created > 0) {
            log.info("團購门店域新建 {} 张表", created);
        }
        addStoreColumnIfAbsent("custom_district_id", "BIGINT NULL COMMENT '自定義商圈（关联 biz_groupbuy_district.id）' AFTER business_status");
        addStoreColumnIfAbsent("groupbuy_category_id", "BIGINT NULL COMMENT '團購門店分類（关联 biz_groupbuy_store_category.id）'");
        addStoreColumnIfAbsent("store_level", "TINYINT NOT NULL DEFAULT 1 COMMENT '門店等級：1~5'");
        addStoreColumnIfAbsent("facility_ids", "VARCHAR(255) NULL COMMENT '服務設施ID（逗号分隔）'");
        addStoreColumnIfAbsent("package_expire_days", "INT NULL COMMENT '套餐默認有效期（天）'");
        seedGroupbuyStoreCategories();
        seedGroupbuyDistricts();
        seedGroupbuyFacilities();
        seedGroupbuyRefundReasons();
    }

    /** 門店分類：{中文, 英文, 地图Icon, 休息Icon}，三级样本验证层级约束 */
    private void seedGroupbuyStoreCategories() {
        if (countRows("biz_groupbuy_store_category") > 0) {
            return;
        }
        // {顶级中文, 顶级英文, 子项中文...}
        Object[][] tree = {
                {"美食", "Dining", new String[][]{{"火鍋", "Hot Pot"}, {"日式料理", "Japanese"}, {"東南亞菜", "South-east Asian"}, {"甜品飲品", "Desserts & Drinks"}}},
                {"休閒娛樂", "Leisure", new String[][]{{"KTV", "Karaoke"}, {"密室逃脫", "Escape Room"}, {"電影院", "Cinema"}}},
                {"美體綜合", "Beauty & Wellness", new String[][]{{"美髮沙龍", "Hair Salon"}, {"美容SPA", "Spa"}, {"瑜伽健身", "Yoga & Fitness"}}},
                {"生活服務", "Life Services", new String[][]{{"汽車養護", "Car Care"}, {"寵物服務", "Pet Care"}}},
        };
        int topSort = 1;
        for (Object[] node : tree) {
            long topId = insertStoreCategory(null, 1, (String) node[0], (String) node[1], topSort++);
            String[][] children = (String[][]) node[2];
            int childSort = 1;
            for (String[] child : children) {
                long childId = insertStoreCategory(topId, 2, child[0], child[1], childSort++);
                if ("火鍋".equals(child[0])) {
                    // 三级样本：源系统允许到三级，种子留一条以便页面能直接看到层级效果
                    insertStoreCategory(childId, 3, "廣東打邊爐", "Cantonese Hot Pot", 1);
                }
            }
        }
        log.info("已种子化團購門店分類字典");
    }

    private long insertStoreCategory(Long parentId, int level, String nameZh, String nameEn, int sort) {
        if (parentId != null && columnExists("biz_groupbuy_store_category", "parent_id")) {
            Long exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM biz_groupbuy_store_category WHERE parent_id = ? AND name_zh = ? AND deleted = 0",
                    Long.class, parentId, nameZh);
            if (exists != null && exists > 0) {
                return jdbcTemplate.queryForObject(
                        "SELECT id FROM biz_groupbuy_store_category WHERE parent_id = ? AND name_zh = ? AND deleted = 0 LIMIT 1",
                        Long.class, parentId, nameZh);
            }
        }
        jdbcTemplate.update(
                "INSERT INTO biz_groupbuy_store_category (parent_id, level, name_zh, name_en, sort_order, status, updated_by, deleted) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)",
                parentId, level, nameZh, nameEn, sort);
        return jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
    }

    /** 自定義商圈：带樓層，讓門店推薦配置与地圖页有数据可读 */
    private void seedGroupbuyDistricts() {
        if (countRows("biz_groupbuy_district") > 0) {
            return;
        }
        // {城市, 中文, 英文, 樓層}
        String[][] rows = {
                {"澳門", "新馬路舊城區", "S. Lourenço Downtown", "F1,F2,F3"},
                {"澳門", "高士德區", "Garden City", "F1,F2"},
                {"澳門", "黑沙環", "Areia Preta", "F1,F3,F5"},
                {"氹仔", "官也街", "Cunha Street", "F1,F2"},
                {"路環", "路環市區", "Coloane Village", "F1"},
                {"珠海", "拱北口岸", "Gongbei Port", "B1,F1,F4"},
        };
        int sort = 1;
        for (String[] row : rows) {
            jdbcTemplate.update(
                    "INSERT INTO biz_groupbuy_district (city, name_zh, name_en, floors, sort_order, status, updated_by, deleted) "
                            + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)",
                    row[0], row[1], row[2], row[3], sort++);
        }
        log.info("已种子化 {} 个自定義商圈", rows.length);
    }

    /** 服務設施 */
    private void seedGroupbuyFacilities() {
        if (countRows("biz_groupbuy_facility") > 0) {
            return;
        }
        String[][] rows = {
                {"無線上網", "Free Wi-Fi"},
                {"停車設施", "Parking"},
                {"獨立包間", "Private Room"},
                {"無障礙通道", "Barrier-free Access"},
                {"充電服務", "Charging Service"},
                {"會員休息區", "Member Lounge"},
        };
        int sort = 1;
        for (String[] row : rows) {
            jdbcTemplate.update(
                    "INSERT INTO biz_groupbuy_facility (name_zh, name_en, sort_order, status, updated_by, deleted) "
                            + "VALUES (?, ?, ?, 1, 'system', 0)",
                    row[0], row[1], sort++);
        }
        log.info("已种子化 {} 项門店服務設施", rows.length);
    }

    /** 團購退款原因 */
    private void seedGroupbuyRefundReasons() {
        if (countRows("biz_groupbuy_refund_reason") > 0) {
            return;
        }
        String[][] rows = {
                {"臨時有事無法前往", "Cannot Visit As Planned", null},
                {"門店臨時歇業", "Store Temporarily Closed", null},
                {"與描述不符", "Not As Described", "美食"},
                {"重複下單", "Duplicate Order", null},
                {"服務體驗欠佳", "Unsatisfactory Service", "美體綜合"},
        };
        int sort = 1;
        for (String[] row : rows) {
            jdbcTemplate.update(
                    "INSERT INTO biz_groupbuy_refund_reason (name_zh, name_en, category, sort_order, updated_by, deleted) "
                            + "VALUES (?, ?, ?, ?, 'system', 0)",
                    row[0], row[1], row[2], sort++);
        }
        log.info("已种子化 {} 条團購退款原因", rows.length);
    }

    /** 后置校验：四表与四列都就绪才记版本 */
    private void verifyGroupbuyStoreTables() {
        for (String table : List.of("biz_groupbuy_store_category", "biz_groupbuy_district",
                "biz_groupbuy_facility", "biz_groupbuy_refund_reason")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
        for (String column : List.of("custom_district_id", "groupbuy_category_id", "store_level", "facility_ids", "package_expire_days")) {
            if (!columnExists("biz_store", column)) {
                throw new IllegalStateException("biz_store." + column + " 列未就绪");
            }
        }
    }

    /**
     * 门店等级口径重置：原 Lv.1~Lv.5 改为 7 档（1=大KA 2=充值大户 3=A 4=B 5=C 6=D 7=E）。
     * <p>列由 NOT NULL DEFAULT 1 改为可空无默认值（界面允许清空）；存量 1~5 与新口径无对应关系，统一清空。
     * 不吞异常：任何一步失败都交给 applyOnce 不记版本、下次启动重试。
     */
    private void resetStoreLevel() {
        jdbcTemplate.execute("ALTER TABLE biz_store MODIFY COLUMN store_level TINYINT NULL DEFAULT NULL "
                + "COMMENT '門店等級：1=大KA 2=充值大戶 3=A級 4=B級 5=C級 6=D級 7=E級'");
        int cleared = jdbcTemplate.update("UPDATE biz_store SET store_level = NULL WHERE store_level BETWEEN 1 AND 5");
        log.info("门店等级口径重置：存量 Lv.1~5 已清空 {} 条", cleared);
    }

    /** 后置校验：列已可空且不再有 Lv.1~5 存量值（校验只在迁移当时执行，迁移记版本后不再重跑） */
    private void verifyStoreLevelReset() {
        Integer nullable = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() "
                        + "AND TABLE_NAME = 'biz_store' AND COLUMN_NAME = 'store_level' AND IS_NULLABLE = 'YES'",
                Integer.class);
        if (nullable == null || nullable == 0) {
            throw new IllegalStateException("biz_store.store_level 仍为非空列");
        }
        Integer legacy = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store WHERE store_level BETWEEN 1 AND 5", Integer.class);
        if (legacy != null && legacy > 0) {
            throw new IllegalStateException("biz_store.store_level 仍有 " + legacy + " 条 Lv.1~5 存量值");
        }
    }

    /**
     * 批次3 團購到店「商品管理域」建表与扩列。
     * <p>商品池不新建表：biz_groupbuy_product / biz_groupbuy_category 已被廣告推薦系統在用，
     * 且字段与采集档案重合，另建会让同一套餐的价格与库存两处不一致；本迁移只补团购侧缺的标签与積分模板。
     */
    private void createGroupbuyProductTables() {
        int created = executeCreateTablesFromClasspath("383_groupbuy_product_tables.sql");
        if (created > 0) {
            log.info("團購商品域新建 {} 张表", created);
        }
        addColumnIfAbsent("biz_groupbuy_product", "tag_ids", "VARCHAR(255) NULL COMMENT '商品標籤ID（逗号分隔）'");
        addColumnIfAbsent("biz_groupbuy_product", "points_template_id", "BIGINT NULL COMMENT '積分抵扣模板（关联 biz_groupbuy_points_template.id）'");
        addColumnIfAbsent("biz_groupbuy_category", "image_zh", "VARCHAR(255) NULL COMMENT '分類圖片（中文）'");
        addColumnIfAbsent("biz_groupbuy_category", "image_en", "VARCHAR(255) NULL COMMENT '分類圖片（英文）'");
        seedGroupbuyTags();
        seedGroupbuyPointsTemplates();
    }

    /** 商品標籤：{中文, 英文, 背景色, 文字色} */
    private void seedGroupbuyTags() {
        if (countRows("biz_groupbuy_tag") > 0) {
            return;
        }
        String[][] rows = {
                {"人氣推薦", "Popular", "#FFF1E6", "#E8720C"},
                {"限時特惠", "Limited Offer", "#FFECE8", "#F54A45"},
                {"新店開張", "New Store", "#E8F4FF", "#1677FF"},
                {"買一送一", "Buy 1 Get 1", "#F0F9E8", "#52C41A"},
        };
        int sort = 1;
        for (String[] row : rows) {
            jdbcTemplate.update("INSERT INTO biz_groupbuy_tag (name_zh, name_en, bg_color, text_color, sort_order, status, updated_by, deleted) "
                            + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)",
                    row[0], row[1], row[2], row[3], sort++);
        }
        log.info("已种子化 {} 个團購商品標籤", rows.length);
    }

    /** 積分抵扣模板：{名稱, 抵扣比例, 每份補貼上限} */
    private void seedGroupbuyPointsTemplates() {
        if (countRows("biz_groupbuy_points_template") > 0) {
            return;
        }
        String[][] rows = {
                {"20% 積分抵扣（每份上限 MOP 30）", "20.00", "30.00"},
                {"30% 積分抵扣（每份上限 MOP 50）", "30.00", "50.00"},
                {"50% 積分抵扣（每份上限 MOP 120）", "50.00", "120.00"},
        };
        for (String[] row : rows) {
            jdbcTemplate.update("INSERT INTO biz_groupbuy_points_template (template_name, deduct_ratio, subsidy_cap, status, updated_by, deleted) "
                            + "VALUES (?, ?, ?, 1, 'system', 0)",
                    row[0], new java.math.BigDecimal(row[1]), new java.math.BigDecimal(row[2]));
        }
        log.info("已种子化 {} 个積分抵扣模板", rows.length);
    }

    /** 后置校验：两张新表与四个扩列都就绪才记版本 */
    private void verifyGroupbuyProductTables() {
        for (String table : List.of("biz_groupbuy_tag", "biz_groupbuy_points_template")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
        for (String column : List.of("tag_ids", "points_template_id")) {
            if (!columnExists("biz_groupbuy_product", column)) {
                throw new IllegalStateException("biz_groupbuy_product." + column + " 列未就绪");
            }
        }
        for (String column : List.of("image_zh", "image_en")) {
            if (!columnExists("biz_groupbuy_category", column)) {
                throw new IllegalStateException("biz_groupbuy_category." + column + " 列未就绪");
            }
        }
    }

    /**
     * 批次6 第二步 S3a：商家員工帳號建表。
     * <p>不复用 sys_user：商家账号的归属（集团/门店）、角色（role_scope=2）与平台员工是两套受众，
     * 混表等于让两套人共用同一套鉴权与会话。本片只建表与平台侧维护接口，
     * 商家侧登录端点与 token 域属 S3b。
     */
    private void createMerchantAccountTables() {
        int created = executeCreateTablesFromClasspath("386_merchant_account_tables.sql");
        if (created > 0) {
            log.info("商家員工帳號新建 {} 张表", created);
        }
    }

    /** 后置校验：两张表都在，且登录账号唯一键没被建漏（漏了就会允许同名账号并存） */
    private void verifyMerchantAccountTables() {
        for (String table : List.of("biz_merchant_account", "biz_merchant_account_store")) {
            if (!tableExists(table)) {
                throw new IllegalStateException("商家員工帳號結構未就緒：" + table);
            }
        }
        Integer uk = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE() "
                        + "AND table_name = 'biz_merchant_account' AND index_name = 'uk_merchant_account_login'",
                Integer.class);
        if (uk == null || uk == 0) {
            throw new IllegalStateException("商家員工帳號缺少登錄帳號唯一鍵，會允許同名帳號並存");
        }
    }

    /**
     * biz_merchant_account 加 token_version 列。
     * <p>为什么必须加：商家令牌是无状态 JWT（TTL 24 小时），没有版本位就没法在改密后
     * 让改密前签发的令牌失效——被盗令牌的主人改了密码仍然被登录着，改密就失去意义。
     * <p>不吞异常：加不上就抛出，applyOnce 不记版本、下次启动重试。
     */
    private void addMerchantAccountTokenVersion() {
        addColumnIfAbsent("biz_merchant_account", "token_version",
                "INT NOT NULL DEFAULT 0 COMMENT '令牌版本号：改密即 +1，签发时写入 tv 声明，不匹配立刻失效' AFTER status");
    }

    /** 后置校验：列不在就不记版本，避免「记了迁移但实体带列」的生产事故重演 */
    private void verifyMerchantAccountTokenVersion() {
        if (!columnExists("biz_merchant_account", "token_version")) {
            throw new IllegalStateException("biz_merchant_account.token_version 未就绪，商家改密无法撤销旧令牌");
        }
    }

    /**
     * 批次3 團購到店「订单中心」建表与台账种子。
     * <p>四张台账均为只读口径：接口不开放状态流转，因此种子只需字段自洽（金额守恒、
     * 时间与状态不矛盾），而不需模拟真实交易机。
     */
    private void createGroupbuyOrderTables() {
        int created = executeCreateTablesFromClasspath("385_groupbuy_order_tables.sql");
        if (created > 0) {
            log.info("團購订单中心新建 {} 张表", created);
        }
        // 存量库可能已按旧 DDL 建好窄列：group_code/group_name 存的是多集团逗号快照，
        // 32/128 装不下上游 biz_groupbuy_product 的 255/512，不改宽则种子直接报 Data too long。
        for (String table : List.of("biz_groupbuy_order", "biz_groupbuy_verification",
                "biz_groupbuy_appointment", "biz_groupbuy_review")) {
            widenColumnIfNarrower(table, "group_code", 255, "VARCHAR(255) NULL COMMENT '集團編碼快照（多集團逗號分隔）'");
            widenColumnIfNarrower(table, "group_name", 512, "VARCHAR(512) NULL COMMENT '集團名稱快照（多集團逗號分隔）'");
        }
        seedGroupbuyOrderLedgers();
        seedGroupbuyReviewKeywords();
        syncGroupbuyKeywordHits();
    }

    /**
     * 核銷碼台账補門店歸屬列（冪等）。
     * <p>列存在性探測用「SELECT 該列 WHERE 1=0」而不是 INFORMATION_SCHEMA + DATABASE()：
     * 後者在 H2 下 TABLE_SCHEMA 與 DATABASE() 永不相等、恆判為缺列，會導致每次啟動重複 ALTER；
     * ALTER 本身不 catch，失敗必須讓啟動暴露（否則 applyOnce 會誤記成功、下次不再重試）。
     * <p>表名與列名均為程式內常量，非外部輸入。
     */
    private void addGroupbuyVerificationStoreColumns() {
        addColumnIfMissing("biz_groupbuy_verification", "store_id",
                "BIGINT NULL COMMENT '核銷門店主鍵（業務系統回傳；無歸屬為 NULL）'");
        addColumnIfMissing("biz_groupbuy_verification", "store_name",
                "VARCHAR(128) NULL COMMENT '核銷門店名稱快照'");
    }

    /** 缺列才補（冪等）；表不存在時跳過，由建表遷移負責。 */
    private void addColumnIfMissing(String table, String column, String definition) {
        if (!tableExistsByProbe(table)) {
            log.info("{} 表不存在，跳過補列 {}", table, column);
            return;
        }
        if (columnExistsByProbe(table, column)) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
        log.info("已為 {} 補列 {}", table, column);
    }

    /**
     * 贈送记录与消费流水補業務分類列（冪等）。
     * <p>NOT NULL DEFAULT 1：MySQL 给存量行回填 1，即「存量一律归外卖到家」——与商家端
     * 「到家商户通取外卖额度」的口径一致，不需要人工逐笔改判（用户 2026-12-28 定版）。
     * <p>列存在性探测与 ALTER 沿用 addColumnIfMissing 的口径：不用 INFORMATION_SCHEMA + DATABASE()
     * （H2 下恒判缺列会每次启动重复 ALTER），ALTER 不 catch，失败必须让启动暴露。
     */
    private void addGiftBusinessTypeColumns() {
        addColumnIfMissing("biz_gift_record", "business_type",
                "TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类: 1=外卖到家 2=团购到店'");
        addColumnIfMissing("biz_gift_consume", "business_type",
                "TINYINT NOT NULL DEFAULT 1 COMMENT '业务分类快照: 1=外卖到家 2=团购到店'");
    }

    /** 后置校验：两表的业务分类列都必须就绪；表未建（未播种）不算失败。 */
    private void verifyGiftBusinessTypeColumns() {
        for (String table : List.of("biz_gift_record", "biz_gift_consume")) {
            if (!tableExistsByProbe(table)) {
                continue;
            }
            if (!columnExistsByProbe(table, "business_type")) {
                throw new IllegalStateException(table + " 缺列 business_type，赠送额度按业务隔离未就绪");
            }
        }
    }

    /**
     * 存量粗标签回填：订单关联行（flow_no=订单号）按订单 RecommendChannel 换算字典标签；
     * 其余粗标签行（集团级充值/扣款等无频道归属）诚实记 '--'，不得默认挂外卖。
     */
    private void normalizeFinDetailChannels() {
        if (!tableExistsByProbe("biz_fin_detail")) {
            return;
        }
        if (tableExistsByProbe("biz_ad_order")) {
            jdbcTemplate.update("UPDATE biz_fin_detail SET channel = '團購到店' WHERE channel IN ('外賣','團購') "
                    + "AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 4)");
            jdbcTemplate.update("UPDATE biz_fin_detail SET channel = '超市百貨' WHERE channel IN ('外賣','團購') "
                    + "AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 3)");
            jdbcTemplate.update("UPDATE biz_fin_detail SET channel = '美食外賣' WHERE channel IN ('外賣','團購') "
                    + "AND flow_no IN (SELECT order_no FROM biz_ad_order WHERE channel = 2 OR channel IS NULL)");
        }
        jdbcTemplate.update("UPDATE biz_fin_detail SET channel = '--' WHERE channel IN ('外賣','團購')");
    }

    /** 后置校验：不得残留粗标签，否则商家端三值字典筛选会串频道 */
    private void verifyFinDetailChannels() {
        if (!tableExistsByProbe("biz_fin_detail")) {
            return;
        }
        Integer coarse = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_fin_detail WHERE channel IN ('外賣','團購')", Integer.class);
        if (coarse != null && coarse > 0) {
            throw new IllegalStateException("biz_fin_detail 仍存粗频道标签，字典化未就绪");
        }
    }

    private void addMerchantPromotionIndexes() {
        addIndexIfAbsent("biz_fin_detail", "idx_fin_detail_group_brand_currency_time",
                "ALTER TABLE biz_fin_detail ADD INDEX idx_fin_detail_group_brand_currency_time (group_code, brand, currency_code, trade_time)");
        addIndexIfAbsent("biz_gift_record", "idx_gift_store_business_ad_status_expire",
                "ALTER TABLE biz_gift_record ADD INDEX idx_gift_store_business_ad_status_expire (store_id, business_type, ad_type, status, expire_date)");
        addIndexIfAbsent("biz_gift_consume", "idx_gift_consume_store_business_date_ad",
                "ALTER TABLE biz_gift_consume ADD INDEX idx_gift_consume_store_business_date_ad (store_id, business_type, change_date, ad_type)");
    }

    private void verifyMerchantPromotionIndexes() {
        requireIndex("biz_fin_detail", "idx_fin_detail_group_brand_currency_time");
        requireIndex("biz_gift_record", "idx_gift_store_business_ad_status_expire");
        requireIndex("biz_gift_consume", "idx_gift_consume_store_business_date_ad");
    }

    private void addIndexIfAbsent(String table, String indexName, String ddl) {
        if (!indexExists(table, indexName)) {
            jdbcTemplate.execute(ddl);
            log.info("商家推广明细索引已补齐: {}.{}", table, indexName);
        }
    }

    private void requireIndex(String table, String indexName) {
        if (!indexExists(table, indexName)) {
            throw new IllegalStateException("商家推广明细索引未就绪: " + table + "." + indexName);
        }
    }

    private boolean indexExists(String table, String indexName) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?",
                Integer.class, table, indexName);
        return count != null && count > 0;
    }

    /**
     * 存量赠送审批流程的 group_code 归一：把历史写入的集團主键换成集團業務編碼。
     * <p>为什么必须改：审批中心列表与详情都按数据范围过滤 group_code
     * （sys_data_authorization.group_code 存的是 JT 编码），而赠送服务早先写的是 biz_merchant_group.id。
     * 结果是除超管外没有任何节点审批人看得到赠送流程（生产事件 ZS202612250000）。
     * <p>只碰 approval_type='gift' 的行，且只改「值是纯数字且能命中现有集團」的行；
     * 命中不到的原样保留并记日志——宁可留一条看不见的旧流程，也不能猜一个编码把额度挂到别人家。
     * <p>不读列名 Map（H2 回列名大写、MySQL 小写），全程用单列强类型查询。
     */
    private void normalizeGiftApprovalGroupCodes() {
        if (!tableExistsByProbe("biz_fin_approval")) {
            log.info("biz_fin_approval 表不存在，跳過贈送流程 group_code 歸一");
            return;
        }
        List<String> codes = jdbcTemplate.queryForList(
                "SELECT DISTINCT group_code FROM biz_fin_approval WHERE approval_type = 'gift'", String.class);
        int fixed = 0;
        int unmapped = 0;
        List<String> normalized = new ArrayList<>();
        for (String raw : codes) {
            Long groupId = digitalGroupId(raw);
            if (groupId == null) {
                continue;
            }
            List<String> groupCodes = jdbcTemplate.query(
                    "SELECT group_code FROM biz_merchant_group WHERE id = ?", (rs, i) -> rs.getString(1), groupId);
            if (groupCodes.isEmpty() || !StringUtils.hasText(groupCodes.get(0))) {
                log.warn("贈送流程 group_code={} 命中不到集團，保留原值待人查", raw);
                unmapped++;
                continue;
            }
            fixed += jdbcTemplate.update(
                    "UPDATE biz_fin_approval SET group_code = ? WHERE approval_type = 'gift' AND group_code = ?",
                    groupCodes.get(0), raw);
            normalized.add(raw + "→" + groupCodes.get(0));
        }
        // 把旧值（即集團主鍵）逐条打出来：回滚时要按这份清单反查 flow_no 回填，只报条数等于没法回
        log.info("贈送流程 group_code 歸一：修正 {} 條 {}，無法匹配集團 {} 條", fixed, normalized, unmapped);
    }

    /** 后置校验：仍能用主鍵查到集團的纯数字 group_code 必须已清零（查不到集團的旧值不算残余） */
    private void verifyGiftApprovalGroupCodes() {
        if (!tableExistsByProbe("biz_fin_approval")) {
            return;
        }
        List<String> codes = jdbcTemplate.queryForList(
                "SELECT DISTINCT group_code FROM biz_fin_approval WHERE approval_type = 'gift'", String.class);
        long residual = 0;
        for (String raw : codes) {
            Long groupId = digitalGroupId(raw);
            if (groupId == null) {
                continue;
            }
            List<String> groupCodes = jdbcTemplate.query(
                    "SELECT group_code FROM biz_merchant_group WHERE id = ?", (rs, i) -> rs.getString(1), groupId);
            if (!groupCodes.isEmpty()) {
                residual++;
            }
        }
        if (residual > 0) {
            throw new IllegalStateException("仍有 " + residual + " 條贈送流程的 group_code 是集團主鍵，節點審批人看不到這些流程");
        }
    }

    /** 纯数字且能当作集團主键的值才需要归一；已是 JT 编码或非法值返回 null。 */
    private static Long digitalGroupId(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String trimmed = value.trim();
        if (!trimmed.chars().allMatch(Character::isDigit)) {
            return null;
        }
        try {
            return Long.valueOf(trimmed);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** 語法探測表是否存在（同樣不用 INFORMATION_SCHEMA + DATABASE()，H2 下該寫法恆判不存在）。 */
    private boolean tableExistsByProbe(String table) {
        try {
            jdbcTemplate.query("SELECT 1 FROM " + table + " WHERE 1=0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /** 語法探測列是否存在：列缺失時 SELECT 拋 DataAccessException，存在時零行回調正常返回。 */
    private boolean columnExistsByProbe(String table, String column) {
        try {
            jdbcTemplate.query("SELECT " + column + " FROM " + table + " WHERE 1=0", rs -> { });
            return true;
        } catch (DataAccessException e) {
            return false;
        }
    }

    /** 後置校驗：兩列都必須就緒；表未建（未播種）不算失敗。 */
    private void verifyGroupbuyVerificationStoreColumns() {
        if (!tableExistsByProbe("biz_groupbuy_verification")) {
            return;
        }
        for (String column : List.of("store_id", "store_name")) {
            if (!columnExistsByProbe("biz_groupbuy_verification", column)) {
                throw new IllegalStateException("biz_groupbuy_verification 缺列 " + column + "，核銷門店歸屬未就緒");
            }
        }
    }

    /**
     * 列宽不足时改宽（幂等）。
     * <p>只做放宽不做收窄：收窄会静默截断存量数据，属不可逆变更，不得在启动期自动执行。
     */
    private void widenColumnIfNarrower(String table, String column, int wanted, String definition) {
        if (!tableExists(table) || !columnExists(table, column)) {
            return;
        }
        Integer current = jdbcTemplate.queryForObject(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                Integer.class, table, column);
        if (current != null && current < wanted) {
            jdbcTemplate.execute("ALTER TABLE " + table + " MODIFY COLUMN " + column + " " + definition);
            log.info("已放宽 {}.{}：{} → {}", table, column, current, wanted);
        }
    }

    /**
     * 订单/核销码/预约单/评价台账种子。
     * <p>不写死商品编码与门店编码：存量编码会被 migrateLegacyStoreCodes 等一次性迁移重写，
     * 写死会让种子在存量库全部落空（批次2 实测踩过），因此从现有商品与门店反推。
     */
    private void seedGroupbuyOrderLedgers() {
        java.util.List<java.util.Map<String, Object>> products = jdbcTemplate.queryForList(
                "SELECT id, product_code, product_name, product_type, category_name, group_code, group_name, brand, price "
                        + "FROM biz_groupbuy_product WHERE deleted = 0 ORDER BY id LIMIT 8");
        if (products.isEmpty()) {
            log.warn("团购商品表为空，跳过订单台账种子");
            return;
        }
        java.util.List<java.util.Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT id, store_name FROM biz_store WHERE deleted = 0 ORDER BY id LIMIT 4");
        // {訂單狀態, 活動類型, 交易渠道, 銷售平台}
        Object[][] shapes = {
                {3, 1, "MPay", "mFood"},
                {3, 2, "支付寶", "mFood"},
                {2, 1, "微信", "抖音"},
                {3, 1, "MPay", "mFood"},
                {5, 1, "银行卡", "美团"},
                {3, 3, "支付寶", "mFood"},
                {1, 1, "MPay", "抖音"},
                {3, 2, "微信", "mFood"},
                {6, 1, "银行卡", "美团"},
                {2, 1, "MPay", "mFood"},
                {3, 3, "微信", "抖音"},
                {4, 1, "支付寶", "mFood"},
        };
        java.time.LocalDateTime now = java.time.LocalDateTime.now();
        int seq = 1;
        for (Object[] shape : shapes) {
            java.util.Map<String, Object> product = products.get((seq - 1) % products.size());
            int status = (Integer) shape[0];
            java.math.BigDecimal price = product.get("price") == null
                    ? new java.math.BigDecimal("88.00") : new java.math.BigDecimal(product.get("price").toString());
            int qty = seq % 3 + 1;
            java.math.BigDecimal goods = price.multiply(java.math.BigDecimal.valueOf(qty));
            java.math.BigDecimal pointsAmount = goods.multiply(new java.math.BigDecimal("0.10")).setScale(2, java.math.RoundingMode.HALF_UP);
            java.math.BigDecimal orderAmount = goods.subtract(pointsAmount);
            java.math.BigDecimal subsidy = orderAmount.multiply(new java.math.BigDecimal("0.05")).setScale(2, java.math.RoundingMode.HALF_UP);
            java.math.BigDecimal paid = orderAmount.subtract(subsidy);
            java.time.LocalDateTime orderedAt = now.minusDays(seq);
            java.time.LocalDateTime finishedAt = status == 3 ? orderedAt.plusDays(2) : null;
            String orderNo = String.format("GB20261200%03d", seq);
            // INSERT IGNORE + 唯一键：上一次失败留下的部分行不会被重复插入，也不会挡住本次重播
            jdbcTemplate.update("INSERT IGNORE INTO biz_groupbuy_order (order_no, order_status, activity_type, group_code, group_name, brand, "
                            + "product_id, product_code, product_name, product_type, category_name, sale_platform, pay_channel, "
                            + "user_phone, user_nickname, goods_amount, order_amount, points_deduct, points_amount, platform_subsidy, "
                            + "user_paid, ordered_at, finished_at, updated_by, deleted) "
                            + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', 0)",
                    orderNo, status, shape[1], product.get("group_code"), product.get("group_name"), product.get("brand"),
                    product.get("id"), product.get("product_code"), product.get("product_name"), product.get("product_type"),
                    product.get("category_name"), shape[3], shape[2],
                    String.format("63%02d%04d", seq % 100, 1000 + seq), String.format("用戶%03d", seq),
                    goods, orderAmount, pointsAmount.multiply(java.math.BigDecimal.valueOf(100)).intValue(), pointsAmount,
                    subsidy, paid, orderedAt, finishedAt);
            // 已支付/已完成的订单才产券码；一份商品可能多张，按 qty 逐张发码
            if (status == 2 || status == 3) {
                for (int index = 0; index < qty; index++) {
                    int codeStatus = index == 0 ? 2 : 1;
                    // 占位符个数必须与列序逐个对得上（上一版把 third_party 写成字面量后参数错位，直接拉挂启动）
                    jdbcTemplate.update("INSERT IGNORE INTO biz_groupbuy_verification (verify_code, code_status, code_type, record_no, "
                                    + "third_party, revoked, verify_count, order_no, group_code, group_name, brand, product_id, "
                                    + "product_code, product_name, product_type, category_name, activity_type, sale_channel, pay_channel, "
                                    + "user_phone, user_nickname, goods_amount, order_amount, points_amount, platform_subsidy, user_paid, "
                                    + "valid_start, valid_end, verified_at, ordered_at, finished_at, updated_by, deleted) "
                                    + "VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', 0)",
                            String.format("VC%08d%02d", seq, index), codeStatus, seq % 4 + 1,
                            codeStatus == 2 ? String.format("VR%08d", seq * 10 + index) : null,
                            codeStatus == 2 ? 1 : 0,
                            orderNo, product.get("group_code"), product.get("group_name"), product.get("brand"),
                            product.get("id"), product.get("product_code"), product.get("product_name"),
                            product.get("product_type"), product.get("category_name"), shape[1], shape[3], shape[2],
                            String.format("63%02d%04d", seq % 100, 1000 + seq), String.format("用戶%03d", seq),
                            goods, orderAmount, pointsAmount, subsidy, paid,
                            orderedAt, orderedAt.plusDays(90),
                            codeStatus == 2 ? orderedAt.plusDays(1) : null,
                            orderedAt, finishedAt);
                }
            }
            seq++;
        }
        // 预约单：取前四家门店与商品，状态覆盖待确认/已确认/已拒单/已核销
        if (countRows("biz_groupbuy_appointment") == 0) {
            int appointIndex = 1;
            int[] appointStatuses = {1, 2, 3, 4};
            for (int statusValue : appointStatuses) {
                java.util.Map<String, Object> product = products.get((appointIndex - 1) % products.size());
                java.util.Map<String, Object> store = stores.isEmpty()
                        ? null : stores.get((appointIndex - 1) % stores.size());
                java.time.LocalDateTime orderedAt = now.minusDays(appointIndex);
                jdbcTemplate.update("INSERT INTO biz_groupbuy_appointment (order_no, verify_code, appointment_status, store_id, store_name, "
                                + "group_code, group_name, brand, product_id, product_code, product_name, spec_label, category_name, "
                                + "activity_type, sale_channel, pay_channel, appoint_name, appoint_phone, notify_method, platform_remark, "
                                + "user_remark, user_phone, user_nickname, goods_amount, order_amount, points_amount, platform_subsidy, "
                                + "user_paid, appoint_at, ordered_at, finished_at, updated_by, deleted) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', 0)",
                        String.format("GB20261200%03d", appointIndex), String.format("VC%08d00", appointIndex), statusValue,
                        store == null ? null : store.get("id"), store == null ? null : store.get("store_name"),
                        product.get("group_code"), product.get("group_name"), product.get("brand"),
                        product.get("id"), product.get("product_code"), product.get("product_name"),
                        appointIndex % 2 == 0 ? "雙人套餐" : "四人套餐", product.get("category_name"),
                        1, "mFood", "MPay",
                        String.format("陳先生%02d", appointIndex), String.format("28%06d", appointIndex),
                        appointIndex % 3 + 1, statusValue == 2 ? "已電話確認" : null, "希望靠窗位置",
                        String.format("63%02d%04d", appointIndex, 1000 + appointIndex), String.format("用戶%03d", appointIndex),
                        new java.math.BigDecimal("188.00"), new java.math.BigDecimal("168.00"), new java.math.BigDecimal("20.00"),
                        new java.math.BigDecimal("8.00"), new java.math.BigDecimal("160.00"),
                        orderedAt.plusDays(3).withHour(18).withMinute(30), orderedAt,
                        statusValue == 4 ? orderedAt.plusDays(3) : null);
                appointIndex++;
            }
        }
        // 订单评价：分值与优质/违规/回复/置顶标记组合出各分支，方便页面一眼看到差异
        if (countRows("biz_groupbuy_review") == 0) {
            String[][] reviewSeeds = {
                    // {综合, 口味, 服务, 环境, 性价比, 描述, 图片数, 优质, 违规, 商家回覆, 置顶, 显示}
                    {"5.0", "5.0", "5.0", "5.0", "4.5", "湯底鮮甜，服務員主動加水，回頭客還會再買", "6", "1", "0", "1", "1", "1"},
                    {"4.5", "4.0", "5.0", "4.5", "4.5", "環境舒適，停車方便，份量充足，套餐對兩人剛好", "3", "1", "0", "1", "0", "1"},
                    {"3.0", "3.0", "2.5", "3.5", "4.0", "尖峰等位二十分鐘，券碼核銷順利", "0", "0", "0", "0", "0", "1"},
                    {"2.0", "2.0", "1.5", "3.0", "2.5", "菜品與描述不符，已申請退款", "2", "0", "1", "0", "0", "1"},
                    {"5.0", "5.0", "5.0", "5.0", "5.0", "包間安靜，適合家庭聚會，服務熱情", "8", "1", "0", "1", "1", "1"},
                    {"4.0", "4.5", "4.0", "3.5", "4.0", "性價比高，飲品任選有點限制", "1", "0", "0", "1", "0", "1"},
                    {"1.0", "1.0", "1.0", "2.0", "1.0", "含违规内容的测试评价", "0", "0", "1", "0", "0", "2"},
                    {"4.5", "4.0", "5.0", "5.0", "4.0", "自助餐品项丰富，补货及时", "4", "1", "0", "0", "0", "1"},
            };
            for (int index = 0; index < reviewSeeds.length; index++) {
                String[] seed = reviewSeeds[index];
                java.util.Map<String, Object> product = products.get(index % products.size());
                java.util.Map<String, Object> store = stores.isEmpty()
                        ? null : stores.get(index % stores.size());
                java.time.LocalDateTime reviewedAt = now.minusDays(index + 1);
                jdbcTemplate.update("INSERT INTO biz_groupbuy_review (order_no, store_id, store_name, group_code, group_name, user_phone, "
                                + "user_nickname, review_source, reviewed_at, quality, score_total, score_taste, score_service, score_env, "
                                + "score_price, content, image_count, violation, merchant_replied, is_top, top_at, visible, updated_by, deleted) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system', 0)",
                        String.format("GB20261200%03d", index + 1),
                        store == null ? null : store.get("id"), store == null ? null : store.get("store_name"),
                        product.get("group_code"), product.get("group_name"),
                        String.format("63%02d%04d", index + 1, 2000 + index), String.format("用戶%03d", index + 1),
                        index % 3 + 1, reviewedAt, seed[7],
                        new java.math.BigDecimal(seed[0]), new java.math.BigDecimal(seed[1]), new java.math.BigDecimal(seed[2]),
                        new java.math.BigDecimal(seed[3]), new java.math.BigDecimal(seed[4]), seed[5],
                        Integer.valueOf(seed[6]), seed[8], seed[9], seed[10],
                        "1".equals(seed[10]) ? reviewedAt.plusDays(1) : null, Integer.valueOf(seed[11]));
            }
        }
        log.info("已种子化團購订单台账（訂單 {} / 核銷碼與預約與评价随单生成）", shapes.length);
    }

    /** 评价高频词配置种子 */
    private void seedGroupbuyReviewKeywords() {
        if (countRows("biz_groupbuy_review_keyword") > 0) {
            return;
        }
        // 命中数一律先落 0，由 syncGroupbuyKeywordHits() 按评价正文实算回写。
        // 采集档案里的 128/96/74 是源系统生产量级，本库只有几条样本评价；照抄会让
        // 「命中 128 条」与评价列表里一个也找不到共存，正是服务层注释警告过的不一致。
        Object[][] rows = {
                {"環境舒適", 1},
                {"服務熱情", 1},
                {"性價比高", 1},
                {"份量充足", 1},
                {"停車方便", 2},
        };
        for (Object[] row : rows) {
            jdbcTemplate.update("INSERT INTO biz_groupbuy_review_keyword (keyword, hit_count, status, updated_by, deleted) "
                            + "VALUES (?, 0, ?, 'system', 0)",
                    row[0], row[1]);
        }
        log.info("已种子化 {} 个评价高频词（命中数随后按正文实算）", rows.length);
    }

    /**
     * 高频词命中数按评价正文重算。
     * <p>为什么不在种子 SQL 里写死：数字是词面的统计结果，与评价语料必须同源；
     * 而本方法与前端/服务层的列表列用同一个 contains 判据，不会出现两套口径。
     * <p>只更新不一致的行，重跑不产生写操作；量级为词表数 × 评价数，启动期一次可接受。
     */
    private void syncGroupbuyKeywordHits() {
        if (!tableExists("biz_groupbuy_review_keyword") || !tableExists("biz_groupbuy_review")) {
            return;
        }
        List<String> contents = jdbcTemplate.queryForList(
                "SELECT content FROM biz_groupbuy_review WHERE deleted = 0 AND content IS NOT NULL", String.class);
        List<Map<String, Object>> keywords = jdbcTemplate.queryForList(
                "SELECT id, keyword, hit_count FROM biz_groupbuy_review_keyword WHERE deleted = 0");
        int fixed = 0;
        for (Map<String, Object> keyword : keywords) {
            String text = (String) keyword.get("keyword");
            int hits = 0;
            for (String content : contents) {
                if (content != null && content.contains(text)) {
                    hits++;
                }
            }
            Number stored = (Number) keyword.get("hit_count");
            if (stored == null || stored.intValue() != hits) {
                fixed += jdbcTemplate.update("UPDATE biz_groupbuy_review_keyword SET hit_count = ?, updated_by = 'system' "
                        + "WHERE id = ?", hits, keyword.get("id"));
            }
        }
        if (fixed > 0) {
            log.info("已按评价正文重算 {} 个高频词的命中数", fixed);
        }
    }

    // ==================== 批次4：超市百貨频道演示数据 ====================

    /**
     * 给超市百貨频道（channel=2）补齐经营品类、商品与订单台账。
     * <p>为什么不新建一套表：到家域本来就是一条域两条频道（源系统新增门店表单里
     * 「主業務類型=到家」+二级频道美食外送/超市百货），再建一套商品与订单就是两份真值。
     * <p>商品平台分類（scope=1/channel=2）批次2 已种，本处只补经营品类（scope=2）与业务行。
     * <p>类目 ID 一律按「作用域+频道+名称」回查而不是写死：新库的自增 id 与现库不同，
     * 写死会让商品挂到一个不存在的分类上，界面表现为「分类为空」但不报错。
     */
    private void seedSupermarketDemo() {
        List<Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT s.id AS store_id, s.store_code, s.store_name, s.brand, s.group_id, g.group_code, g.group_name "
                        + "FROM biz_store s JOIN biz_merchant_group g ON g.id = s.group_id "
                        + "WHERE s.deleted = 0 AND FIND_IN_SET('2', s.biz_channel) ORDER BY s.id LIMIT 2");
        if (stores.isEmpty()) {
            // fail-closed：没门店就造不出合法订单，与其静默跳过让门户空转，不如不记版本下次重试
            throw new IllegalStateException("没有开通超市百貨频道的门店，无法种子化超市演示数据");
        }
        seedSupermarketStoreCategories();
        seedSupermarketProducts(stores);
        seedSupermarketOrders(stores);
        // 退款单单独一个守卫：把它放在订单种子内部会在「订单已存在」时被提前 return 跳过，重播永远补不上
        seedSupermarketRefunds();
    }

    /** 超市经营品类（scope=2/channel=2）：源系统未采超市界面，名称按零售业态常用分类命名 */
    private void seedSupermarketStoreCategories() {
        Long exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_category WHERE scope = 2 AND channel = 2 AND deleted = 0", Long.class);
        if (exists != null && exists > 0) {
            return;
        }
        long fresh = insertCategory(2, 2, null, 1, "生鮮果蔬", "Fresh Produce", 1);
        insertCategory(2, 2, fresh, 2, "時蔬", "Vegetables", 1);
        insertCategory(2, 2, fresh, 2, "水果", "Fruits", 2);
        insertCategory(2, 2, null, 1, "飲品酒水", "Beverages", 2);
        insertCategory(2, 2, null, 1, "日用百貨", "Household", 3);
        log.info("已种子化超市经营品类（scope=2/channel=2）");
    }

    /** 超市商品：挂到已开通超市频道的门店，分类按超市的商品平台分类树回查 */
    private void seedSupermarketProducts(List<Map<String, Object>> stores) {
        Long exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_product WHERE channel = 2 AND deleted = 0", Long.class);
        if (exists != null && exists > 0) {
            return;
        }
        Map<String, Long> categoryIds = new LinkedHashMap<>();
        jdbcTemplate.query(
                "SELECT id, name FROM biz_delivery_category WHERE scope = 1 AND channel = 2 AND deleted = 0",
                rs -> {
                    categoryIds.put(rs.getString("name"), rs.getLong("id"));
                });
        if (categoryIds.isEmpty()) {
            throw new IllegalStateException("超市商品平台分类（channel=2）为空，无法挂商品分类");
        }
        // {商品名, 英文名, 类型, 分类名, 价格, 餐盒费, 库存, 规格}
        String[][] templates = {
                {"進口馬鈴薯片", "Imported Potato Chips", "1", "薯片糖果", "25.00", "0.00", "180", "120g/包"},
                {"每日堅果混装", "Daily Mixed Nuts", "1", "堅果肉乾", "68.00", "0.00", "90", "30包/盒"},
                {"可樂汽水六罐装", "Cola 6-Pack", "1", "汽水", "36.00", "0.00", "240", "330ml×6"},
                {"精釀啤酒", "Craft Beer", "1", "啤酒", "58.00", "0.00", "120", "500ml×4"},
        };
        int inserted = 0;
        for (Map<String, Object> store : stores) {
            for (String[] template : templates) {
                Long categoryId = categoryIds.get(template[3]);
                if (categoryId == null) {
                    throw new IllegalStateException("找不到超市商品分类：" + template[3]);
                }
                inserted += insertDemoRow("biz_delivery_product",
                        new String[]{"store_id", "group_id", "channel", "product_name", "product_name_en", "product_type",
                                "category_id", "price", "meal_fee", "stock", "shelf_status", "shelf_mode", "audit_status",
                                "sale_start_time", "sale_end_time", "specs", "updated_by", "deleted"},
                        new Object[]{store.get("store_id"), store.get("group_id"), 2, template[0], template[1],
                                Integer.parseInt(template[2]), categoryId, template[4], template[5],
                                Integer.parseInt(template[6]), 1, 1, 2, "09:00:00", "23:00:00", template[7], "system", 0});
            }
        }
        log.info("已种子化 {} 个超市商品（channel=2）", inserted);
    }

    /** 超市订单台账：单号前缀 SM，与外卖 DO 不互撞，金额保留两位小数字面量不用 float */
    private void seedSupermarketOrders(List<Map<String, Object>> stores) {
        Long exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_order WHERE channel = 2 AND deleted = 0", Long.class);
        if (exists != null && exists > 0) {
            return;
        }
        // {商品金额, 配送费, 订单状态(3=已完成 2=配送中), 售后状态(0=无 2=已退款), 下单时间}
        String[][] shapes = {
                {"132.00", "8.00", "3", "0", "2026-12-08 15:20:00"},
                {"216.00", "0.00", "3", "2", "2026-12-09 20:05:00"},
                {"86.00", "8.00", "2", "0", "2026-12-10 10:40:00"},
        };
        int seq = 0;
        int inserted = 0;
        for (Map<String, Object> store : stores) {
            for (String[] shape : shapes) {
                seq++;
                String orderNo = String.format("SM202612%02d%04d", 8 + seq % 3, seq);
                LocalDateTime orderedAt = LocalDateTime.parse(shape[4], DEMO_TIMESTAMP);
                int orderStatus = Integer.parseInt(shape[2]);
                boolean finished = orderStatus == 3;
                inserted += insertDemoRow("biz_delivery_order",
                        new String[]{"order_no", "order_seq", "group_id", "group_code", "group_name", "store_id",
                                "store_code", "store_name", "channel", "brand", "pre_order", "user_phone",
                                "ordered_at", "finished_at", "amount", "merchant_discount", "platform_discount",
                                "delivery_fee", "free_delivery_fee", "delivery_mode", "delivery_type", "accepted_at",
                                "ready_at", "ready_overtime_minutes", "finish_overtime_minutes", "order_status",
                                "after_sale_status", "deleted"},
                        new Object[]{orderNo, String.valueOf(500 + seq), store.get("group_id"), store.get("group_code"),
                                store.get("group_name"), store.get("store_id"), store.get("store_code"),
                                store.get("store_name"), 2, store.get("brand"), 0, "853-62008866",
                                orderedAt, finished ? orderedAt.plusMinutes(46) : null,
                                shape[0], "6.00", "4.00", shape[1], "0.00", 2, 1,
                                orderedAt.plusMinutes(3), finished ? orderedAt.plusMinutes(25) : null,
                                0, 0, orderStatus, Integer.parseInt(shape[3]), 0});
            }
        }
        log.info("已种子化 {} 笔超市订单（channel=2）", inserted);
    }

    /** 退款单：只对已发生售后（after_sale_status=2）的超市订单生成，与台账口径一致 */
    private void seedSupermarketRefunds() {
        Long exists = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_refund_order WHERE channel = 2 AND deleted = 0", Long.class);
        if (exists != null && exists > 0) {
            return;
        }
        List<Map<String, Object>> refundable = jdbcTemplate.queryForList(
                "SELECT id, order_no, group_id, group_code, group_name, store_id, store_code, store_name, ordered_at "
                        + "FROM biz_delivery_order WHERE channel = 2 AND deleted = 0 AND after_sale_status = 2 ORDER BY id");
        int inserted = 0;
        for (Map<String, Object> order : refundable) {
            LocalDateTime orderedAt = order.get("ordered_at") instanceof java.sql.Timestamp stamp
                    ? stamp.toLocalDateTime() : LocalDateTime.now();
            inserted += insertDemoRow("biz_delivery_refund_order",
                    new String[]{"refund_no", "order_id", "order_no", "group_id", "group_code", "group_name", "store_id",
                            "store_code", "store_name", "channel", "refund_type", "refund_reason", "refund_amount",
                            "arrival_status", "applied_at", "finished_at", "deleted"},
                    new Object[]{"RF" + order.get("order_no"), order.get("id"),
                            order.get("order_no"), order.get("group_id"), order.get("group_code"), order.get("group_name"),
                            order.get("store_id"), order.get("store_code"), order.get("store_name"),
                            2, 2, "商品破損，已拍照上传", "60.00", 2, orderedAt.plusMinutes(40), orderedAt.plusHours(6), 0});
        }
        log.info("已种子化 {} 笔超市退款单", inserted);
    }

    /**
     * 按列名与值同步生成占位符的演示行写入。
     * <p>上一批手写 VALUES 子句时踩到「列数与参数数错位」（报 Parameter index out of range，
     * 直接中断启动）。占位符由列名数组派生后，这类错在结构上就不可能出现；长度不等则抛错而非默默错位。
     */
    private int insertDemoRow(String table, String[] columns, Object[] values) {
        if (columns.length != values.length) {
            throw new IllegalStateException("演示数据列数与值数不一致 " + table + "："
                    + columns.length + " != " + values.length);
        }
        String placeholders = String.join(", ", java.util.Collections.nCopies(columns.length, "?"));
        return jdbcTemplate.update("INSERT IGNORE INTO " + table + " (" + String.join(", ", columns) + ") VALUES ("
                + placeholders + ")", values);
    }

    /**
     * 后置校验：超市频道四个面都有数据才记版本。
     * <p>不这样校会出现“版本已记、门户点进去空列表”的静默半截态（批次3 踩过一次）。
     * <p>退款单按守恒校而不是只校非空：写入用的 INSERT IGNORE，撞唯一键时不报错也不落行，
     * 单看「>0」不够，必须跟「已发生售后的订单数」对上才算真写入。
     */
    private void verifySupermarketDemo() {
        Map<String, String> required = new LinkedHashMap<>();
        required.put("biz_delivery_category(scope=2,channel=2)",
                "SELECT COUNT(*) FROM biz_delivery_category WHERE scope = 2 AND channel = 2 AND deleted = 0");
        required.put("biz_delivery_product(channel=2)",
                "SELECT COUNT(*) FROM biz_delivery_product WHERE channel = 2 AND deleted = 0");
        required.put("biz_delivery_order(channel=2)",
                "SELECT COUNT(*) FROM biz_delivery_order WHERE channel = 2 AND deleted = 0");
        for (Map.Entry<String, String> entry : required.entrySet()) {
            Long counted = jdbcTemplate.queryForObject(entry.getValue(), Long.class);
            if (counted == null || counted == 0) {
                throw new IllegalStateException("超市百貨演示数据缺失：" + entry.getKey());
            }
        }
        // 守恒：每一笔已发生售后的超市订单都必须有对应退款单（INSERT IGNORE 撞键会默默少行）
        Long expected = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_order WHERE channel = 2 AND deleted = 0 AND after_sale_status = 2", Long.class);
        Long actual = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_delivery_refund_order WHERE channel = 2 AND deleted = 0", Long.class);
        if (expected == null || expected == 0 || !expected.equals(actual)) {
            throw new IllegalStateException("超市退款单与售后订单不守恒：期望 " + expected + " 实际 " + actual);
        }
    }

    /** 后置校验：五表就绪才记版本 */
    private void verifyGroupbuyOrderTables() {
        for (String table : List.of("biz_groupbuy_order", "biz_groupbuy_verification", "biz_groupbuy_appointment",
                "biz_groupbuy_review", "biz_groupbuy_review_keyword")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
    }

    /** 批次2 外卖到家订单域：订单/退款单台账 + 退款理由配置 */
    private void createDeliveryOrderTables() {
        int created = executeCreateTablesFromClasspath("380_delivery_order_tables.sql");
        if (created > 0) {
            log.info("外卖到家订单域新建 {} 张表", created);
        }
        seedDeliveryOrders();
    }

    /** 后置校验：3 张表全部就绪才记版本 */
    private void verifyDeliveryOrderTables() {
        for (String table : List.of("biz_delivery_order", "biz_delivery_refund_order", "biz_delivery_refund_reason")) {
            if (!tableExists(table)) {
                throw new IllegalStateException(table + " 表未就绪");
            }
        }
    }

    /** 退款理由配置种子（配置页有 CRUD，需要初始目录；台账数据只在表为空时造演示行） */
    private void seedDeliveryOrders() {
        if (countRows("biz_delivery_refund_reason") == 0) {
            // {中文, 英文, 责任归属, 退款类型, 排序}
            String[][] reasons = {
                    {"餐品灑漏/包装破損", "Spillage or damaged packaging", "1", "1", "1"},
                    {"送錯商品", "Wrong item delivered", "1", "1", "2"},
                    {"未按時送達", "Delivered late", "2", "2", "3"},
                    {"用戶臨時改變計劃", "User changed plan", "3", "2", "4"},
            };
            for (String[] reason : reasons) {
                jdbcTemplate.update("INSERT INTO biz_delivery_refund_reason (reason_zh, reason_en, liability, refund_type, sort_order, status, updated_by, deleted) "
                                + "VALUES (?, ?, ?, ?, ?, 1, 'system', 0)",
                        reason[0], reason[1], Integer.parseInt(reason[2]), Integer.parseInt(reason[3]), Integer.parseInt(reason[4]));
            }
            log.info("已种子化 {} 条外卖退款理由", reasons.length);
        }
        if (countRows("biz_delivery_order") > 0) {
            return;
        }
        List<Map<String, Object>> stores = jdbcTemplate.queryForList(
                "SELECT s.id AS store_id, s.store_code, s.store_name, s.brand, s.group_id, g.group_code, g.group_name "
                        + "FROM biz_store s JOIN biz_merchant_group g ON g.id = s.group_id "
                        + "WHERE s.deleted = 0 ORDER BY s.id LIMIT 4");
        if (stores.isEmpty()) {
            log.warn("无可用门店，跳过外卖订单演示数据写入");
            return;
        }
        // {订单金额, 配送费, 订单状态(3=已完成 2=配送中), 售后状态(0=无 2=已退款), 下单时间}
        String[][] shapes = {
                {"48.00", "12.00", "3", "0", "2026-12-08 12:10:00"},
                {"96.00", "0.00", "3", "2", "2026-12-09 18:32:00"},
                {"32.00", "6.00", "2", "0", "2026-12-10 11:05:00"},
        };
        int seq = 0;
        int inserted = 0;
        for (Map<String, Object> store : stores) {
            for (String[] shape : shapes) {
                seq++;
                String orderNo = String.format("DO202612%02d%04d", 8 + seq % 3, seq);
                LocalDateTime orderedAt = LocalDateTime.parse(shape[4], DEMO_TIMESTAMP);
                int orderStatus = Integer.parseInt(shape[2]);
                int afterSaleStatus = Integer.parseInt(shape[3]);
                boolean finished = orderStatus == 3;
                inserted += jdbcTemplate.update("INSERT INTO biz_delivery_order (order_no, order_seq, group_id, group_code, group_name, store_id, store_code, "
                                + "store_name, channel, brand, pre_order, user_phone, ordered_at, finished_at, amount, merchant_discount, platform_discount, "
                                + "delivery_fee, free_delivery_fee, delivery_mode, delivery_type, accepted_at, ready_at, ready_overtime_minutes, "
                                + "finish_overtime_minutes, order_status, after_sale_status, deleted) "
                                + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?, ?, 4.00, 3.00, ?, 2.00, 2, 1, ?, ?, ?, ?, ?, ?, 0)",
                        orderNo, String.valueOf(100 + seq), store.get("group_id"), store.get("group_code"), store.get("group_name"),
                        store.get("store_id"), store.get("store_code"), store.get("store_name"), store.get("brand"),
                        "853-6" + (1_000_000 + (seq * 7919L) % 900_000), orderedAt,
                        finished ? orderedAt.plusMinutes(42) : null, shape[0], shape[1],
                        finished ? orderedAt.plusMinutes(3) : null, finished ? orderedAt.plusMinutes(18) : null,
                        finished ? 0 : 6, finished ? 0 : 12, orderStatus, afterSaleStatus);
                if (afterSaleStatus == 2) {
                    // 售后状态=已退款的订单同步造一条退款单，保证台账两表可互相跳转
                    Long orderId = jdbcTemplate.queryForObject("SELECT id FROM biz_delivery_order WHERE order_no = ?", Long.class, orderNo);
                    jdbcTemplate.update("INSERT INTO biz_delivery_refund_order (refund_no, order_id, order_no, group_id, group_code, group_name, store_id, "
                                    + "store_code, store_name, channel, refund_type, refund_reason, refund_amount, arrival_status, applied_at, finished_at, deleted) "
                                    + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 2, ?, ?, 2, ?, ?, 0)",
                            "RF" + orderNo.substring(2), orderId, orderNo, store.get("group_id"), store.get("group_code"), store.get("group_name"),
                            store.get("store_id"), store.get("store_code"), store.get("store_name"),
                            "餐品灑漏，已拍照上传", "20.00", orderedAt.plusMinutes(50), orderedAt.plusHours(6));
                }
            }
        }
        if (inserted > 0) {
            log.info("已写入 {} 条外卖订单演示数据", inserted);
        }
    }


    /**
     * 存量违规业务频道收敛：同时含 1（美食外卖）与 2（超市百货）时按口径保留 1，并保留 3（团购到店）。
     * 只改数据不改结构；空频道只告警不代填，避免凭空给门店造业务归属。
     */
    private void normalizeStoreBizChannels() {
        int updated = jdbcTemplate.update(
                "UPDATE biz_store SET biz_channel = CONCAT_WS(',', '1', IF(FIND_IN_SET('3', biz_channel) > 0, '3', NULL)) "
                        + "WHERE deleted = 0 AND FIND_IN_SET('1', biz_channel) > 0 AND FIND_IN_SET('2', biz_channel) > 0");
        if (updated > 0) {
            log.info("已收敛 {} 条同时包含美食外卖与超市百货的违规门店业务频道", updated);
        }
        Integer empty = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store WHERE deleted = 0 AND (biz_channel IS NULL OR TRIM(biz_channel) = '')",
                Integer.class);
        if (empty != null && empty > 0) {
            log.warn("仍有 {} 家门店业务频道为空，需人工补齐后才能编辑保存", empty);
        }
    }

    private void verifyStoreBizChannels() {
        Integer remaining = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store WHERE deleted = 0 "
                        + "AND FIND_IN_SET('1', biz_channel) > 0 AND FIND_IN_SET('2', biz_channel) > 0",
                Integer.class);
        if (remaining != null && remaining > 0) {
            throw new IllegalStateException("仍存在美食外卖+超市百货违规组合 " + remaining + " 条");
        }
    }

    private boolean tableExists(String table) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
                Integer.class, table);
        return count != null && count > 0;
    }

    private boolean columnExists(String table, String column) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.COLUMNS "
                        + "WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                Integer.class, table, column);
        return count != null && count > 0;
    }

    /**
     * 修复 AI 申请记录的 flow_no / current_node_name / current_approver
     * 1. 从 biz_workflow_config 读取节点配置和路由规则，更新审批节点和审批人
     * 2. 使用 BizSeqService 按 ai_access 编号规则重新生成流程编号
     */
    private void fixAiAccessOaData() {
        try {
            // 先确保 biz_workflow_config 表有 nodes_config 和 routing_rules 列
            if (!columnExists("biz_workflow_config", "nodes_config")) {
                jdbcTemplate.execute("ALTER TABLE biz_workflow_config ADD COLUMN nodes_config TEXT DEFAULT NULL COMMENT '审批节点配置JSON' AFTER description");
            }
            if (!columnExists("biz_workflow_config", "routing_rules")) {
                jdbcTemplate.execute("ALTER TABLE biz_workflow_config ADD COLUMN routing_rules TEXT DEFAULT NULL COMMENT '路由规则JSON' AFTER nodes_config");
            }

            // 读取 AI 申请的流程配置
            var configList = jdbcTemplate.queryForList(
                "SELECT nodes_config, routing_rules FROM biz_workflow_config WHERE flow_type = 'ai_access'");
            if (configList.isEmpty()) {
                log.info("biz_workflow_config 中无 ai_access 配置，跳过修复");
                return;
            }
            var config = configList.get(0);
            String nodesConfigJson = (String) config.get("nodes_config");
            String routingRulesJson = (String) config.get("routing_rules");

            String nodeName = null;
            String approverName = null;

            if (nodesConfigJson != null && routingRulesJson != null) {
                // 解析节点配置和路由规则
                List<Map<String, Object>> nodesConfig = com.mftb.admin.util.JsonUtils.parseMapList(nodesConfigJson);
                List<Map<String, Object>> routingRules = com.mftb.admin.util.JsonUtils.parseMapList(routingRulesJson);

                if (!nodesConfig.isEmpty() && !routingRules.isEmpty()) {
                    // 获取第一条路由规则的激活节点
                    Map<String, Object> firstRule = routingRules.get(0);
                    @SuppressWarnings("unchecked")
                    List<String> activatedNodeIds = (List<String>) firstRule.get("activatedNodeIds");

                    if (activatedNodeIds != null && !activatedNodeIds.isEmpty()) {
                        String firstNodeId = activatedNodeIds.get(0);
                        Map<String, Object> firstNode = nodesConfig.stream()
                            .filter(n -> firstNodeId.equals(n.get("id")))
                            .findFirst().orElse(null);

                        if (firstNode != null) {
                            nodeName = (String) firstNode.get("name");
                            // 解析审批人
                            @SuppressWarnings("unchecked")
                            Map<String, Object> approverConfig = (Map<String, Object>) firstNode.get("approverConfig");
                            if (approverConfig != null) {
                                @SuppressWarnings("unchecked")
                                Map<String, Object> defaultSetting = (Map<String, Object>) approverConfig.get("default");
                                if (defaultSetting != null) {
                                    @SuppressWarnings("unchecked")
                                    List<String> approverIds = (List<String>) defaultSetting.get("approverIds");
                                    if (approverIds != null && !approverIds.isEmpty()) {
                                        String placeholders = approverIds.stream().map(id -> "?").collect(java.util.stream.Collectors.joining(","));
                                        var users = jdbcTemplate.queryForList(
                                            "SELECT name FROM sys_user WHERE id IN (" + placeholders + ") AND deleted = 0",
                                            approverIds.toArray());
                                        approverName = users.stream()
                                            .map(u -> (String) u.get("name"))
                                            .filter(java.util.Objects::nonNull)
                                            .collect(java.util.stream.Collectors.joining(","));
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (nodeName == null) {
                log.info("ai_access 流程配置缺少节点信息，请先在流程配置页面配置节点和审批人");
            }

            // 查询所有 pending 的 AI 申请记录
            var pendingRecords = jdbcTemplate.queryForList(
                "SELECT id, flow_no, apply_time FROM biz_oa_request " +
                "WHERE process_code = 'ai_access' AND flow_status = 'pending'");

            if (pendingRecords.isEmpty()) {
                log.info("无待修复的 AI 申请记录");
                return;
            }

            int flowNoFixed = 0;
            int nodeFixed = 0;

            for (var record : pendingRecords) {
                String currentFlowNo = (String) record.get("flow_no");
                Long id = ((Number) record.get("id")).longValue();

                // 用 BizSeqService 按 AI 使用申請编号规则重新生成流程编号
                Object applyTimeObj = record.get("apply_time");
                LocalDate applyDate = applyTimeObj != null
                    ? ((java.time.LocalDateTime) applyTimeObj).toLocalDate()
                    : LocalDate.now();
                String newFlowNo = bizSeqService.next(BizSeqService.RULE_AI_ACCESS_REQUEST, applyDate);

                if (nodeName != null) {
                    jdbcTemplate.update(
                        "UPDATE biz_oa_request SET flow_no = ?, current_node_name = ?, current_approver = ? WHERE id = ?",
                        newFlowNo, nodeName, approverName != null ? approverName : "", id);
                    nodeFixed++;
                } else {
                    jdbcTemplate.update(
                        "UPDATE biz_oa_request SET flow_no = ? WHERE id = ?",
                        newFlowNo, id);
                }
                flowNoFixed++;
            }

            log.info("已修复 biz_oa_request 中 {} 条 AI 申请记录的流程编号, {} 条记录的节点和审批人 (node={}, approver={})",
                flowNoFixed, nodeFixed, nodeName, approverName);
        } catch (Exception e) {
            log.warn("修复 AI 申请数据失败: {}", e.getMessage());
        }
    }
}

