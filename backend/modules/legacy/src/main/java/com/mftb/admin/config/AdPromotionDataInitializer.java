package com.mftb.admin.config;

import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.ConvertUtils;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.config.migration.LegacyCoreContracts;
import com.mftb.admin.config.migration.ContractSpec;
import com.mftb.admin.config.migration.MigrationLock;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StreamUtils;

import java.io.InputStream;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * 广告推广模块数据初始化器: 启动时自动创建 biz_ad_* 表并写入种子数据
 * <p>
 * 对应脚本 backend/sql/09_ad_promotion.sql、backend/sql/13_waterfall_strategy.sql、
 * backend/sql/15_hot_merchant_ad.sql
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class AdPromotionDataInitializer implements CommandLineRunner {

    /** 启动时自动执行的初始化脚本（classpath 下，幂等可重复执行） */
    private static final List<String> INIT_SCRIPTS = List.of(
            "09_ad_promotion.sql",
            "13_waterfall_strategy.sql",
            "15_hot_merchant_ad.sql",
            "63_card_order.sql");

    private final JdbcTemplate jdbcTemplate;
    private final SchemaVersionTracker versionTracker;
    private final MigrationLock migrationLock;
    private final BizSeqService bizSeqService;

    @Override
    public void run(String... args) {
        // 各脚本/步骤独立容错 + 独立版本: 已执行的步骤重启时直接跳过 (启动提速);
        // 脚本内容变更后递增脚本名后的版本号 (如 :v1 → :v1.1) 即可重跑
        for (String script : INIT_SCRIPTS) {
            try {
                versionTracker.applyOnce("adpromo:" + script + (script.equals("15_hot_merchant_ad.sql") ? ":v1.1" : ":v1"), () -> {
                    try {
                        executeSqlScript(script);
                    } catch (java.io.IOException e) {
                        throw new IllegalStateException("读取初始化脚本失败: " + script, e);
                    }
                });
            } catch (Exception e) {
                log.error("执行 {} 失败: {}", script, e.getMessage(), e);
            }
        }
        runSafely("biz_ad_pricing_star.sell_time_slots 补列", "adpromo:sell_time_slots:v1", this::ensureSellTimeSlotsColumn);
        runSafely("biz_ad_pricing_star.slot_discounts 补列", "adpromo:slot_discounts:v1", this::ensureSlotDiscountsColumn);
        runSafely("biz_ad_order 扩展列补齐", "adpromo:order_extra_cols:v1", this::ensureOrderExtraColumns);
        runSafely("库存与赠送快照列补齐", "adpromo:stock_gift_cols:v1", this::ensureStockAndGiftColumns);
        runSafely("biz_store.region 补列", "adpromo:store_region:v1", this::ensureStoreRegionColumn);
        runSafely("biz_ad_cell_lock 唯一键升级", "adpromo:cell_lock_uk:v1", this::ensureCellLockGroupKey);
        runSafely("存量广告消费明细迁移", "adpromo:consume_migrate:v1", this::migrateAdConsumeDetails);
        runSafely("广告明细实收变动修复", "adpromo:actual_change_fix:v1", this::repairAdDetailActualChange);
        // v2: 金字招牌计价表建表/补列，附结构后置校验；v1 因补列吞异常可能误记成功，故用新版本键重跑并以校验兜底
        runVerified("金字招牌计价表自动创建与补列", "adpromo:signboard_pricing_tables:v2",
                this::ensureSignboardPricingTables, this::verifySignboardPricing);
        runVerified("時段推薦計價表自動創建與補列", "adpromo:timeslot_pricing_tables:v1",
                this::ensureTimeSlotPricingTables, this::verifyTimeSlotPricing);
        runVerified("時段推薦訂單明細表自動創建", "adpromo:timeslot_order_item_table:v1",
                this::ensureTimeSlotOrderItemTable, this::verifyTimeSlotOrderItemTable);
        // 历史 55/59 SQL 未登记自动执行，缺表会让库存、下单和订单详情同时失败。
        runVerified("金字招牌订单明细建表与场景补列", AdSignboardOrderSchema.VERSION,
                () -> AdSignboardOrderSchema.ensure(jdbcTemplate), () -> AdSignboardOrderSchema.verify(jdbcTemplate));
        // 投流订单明细补「起投日」：购买时可预约起投，未到起投日为待推广且退款不收手续费
        runVerified("投流訂單明細起投日補列", "adpromo:traffic-start-date-v1.0",
                this::ensureTrafficStartDateColumn, this::verifyTrafficStartDateColumn);
        runVerified("投流订单精确起投时刻补列", "adpromo:traffic-start-at-v1.0",
                this::ensureTrafficStartAtColumn, this::verifyTrafficStartAtColumn);
        runVerified("订单推广效果共享快照建表", "adpromo:order-promo-snapshot-v1.0",
                () -> jdbcTemplate.execute(AdOrderPromoSchema.DDL), () -> AdOrderPromoSchema.verify(jdbcTemplate));
        // 6 张定价表补「广告名称」：同一算法被多次定价时算法名称列无法区分，购买页改按广告名称选方案
        runVerified("定價廣告名稱補列", "adpromo:pricing-ad-name-v1.0",
                this::ensurePricingAdNameColumns, this::verifyPricingAdNameColumns);
        // 订单主表补「成交广告名称」快照列：运营改定价名称不得改写历史订单展示
        runVerified("訂單成交廣告名稱補列", "adpromo:order-ad-name-v1.0",
                this::ensureOrderAdNameColumn, this::verifyOrderAdNameColumn);
        runVerified("交互式相似推薦配置三表自動創建", "adpromo:similar_recommendation_tables:v1",
                () -> {
                    try {
                        executeSqlScript("339_similar_recommendation.sql");
                    } catch (java.io.IOException e) {
                        throw new IllegalStateException("读取初始化脚本失败: 339_similar_recommendation.sql", e);
                    }
                }, this::verifySimilarRecommendationTables);
        // 团购瀑布流服务端化（参考 SQL: 341_group_buy_waterfall.sql）：补列失败不记版本，下次启动重试
        runVerified("团购瀑布流维度列补齐", "adpromo:groupbuy_waterfall_cols:v1",
                this::ensureGroupBuyWaterfallColumns, this::verifyGroupBuyWaterfallColumns);
        // 星星定价推广对象快照（参考 SQL: 342_star_product_pricing.sql）：商品星星开放定价的前置结构
        runVerified("星星定價推广对象快照列补齐", "adpromo:star_pricing_target_col:v1",
                this::ensureStarPricingTargetColumn, this::verifyStarPricingTargetColumn);
        // 团购商品星星订单列（参考 SQL: 343_star_product_order.sql）：商品下单写 target_type/product_id/product_name
        runVerified("商品星星訂單快照列補齊", "adpromo:star_order_product_cols:v1",
                this::ensureStarOrderProductColumns, this::verifyStarOrderProductColumns);
        // 团购投流定价推广对象快照（参考 SQL: 410_groupbuy_traffic_target_type.sql）：商品投流开放定价与售卖切片的前置结构；
        // 本期仅加列且 DEFAULT 1=门店，不改现有写路径，下一批按算法协议写 target_type=2。
        runVerified("投流定價推廣對象快照列補齊", "adpromo:traffic_pricing_target_col:v1",
                this::ensureTrafficPricingTargetColumn, this::verifyTrafficPricingTargetColumn);
        // 团购投流展示配置推广对象切片（参考 SQL: 410_groupbuy_traffic_target_type.sql）：卡片级展示配置的第三种维度；
        // 本期仅加列且 DEFAULT 1=门店，不改现有 assertSalesEnabled/toDisplayChannel 行为，下一批按 target_type 分片。
        runVerified("展示配置推廣對象切片列補齊", "adpromo:display_config_target_col:v1",
                this::ensureDisplayConfigTargetColumn, this::verifyDisplayConfigTargetColumn);
        // 团购商品目录真源（参考 SQL: 351_groupbuy_product_catalog.sql）：商品归属校验与目录接口的表+种子，关闭「目录接入前不得开售」例外
        runVerified("团购商品目录表自动创建与种子", "adpromo:groupbuy_product_catalog:v1",
                this::ensureGroupbuyProductCatalog, this::verifyGroupbuyProductCatalog);
        // 多商品订单结构（参考 SQL: 352_star_order_multi_product.sql）：items 下单明细归属列与主表子行数
        runVerified("星星訂單明細商品列補齊", "adpromo:star_item_product_cols:v1",
                this::ensureStarItemProductColumns, this::verifyStarItemProductColumns);
        // 团购商品主数据（参考 SQL: 355_groupbuy_product_master.sql）：商品管理菜单把目录表升为一品一条主数据，
        // 扩列 + 可售门店绑定表 + 归属列改可空 + TG 商品ID发号规则种子
        runVerified("团购商品主数据扩列与门店绑定", "adpromo:groupbuy_product_master:v1",
                this::ensureGroupbuyProductMaster, this::verifyGroupbuyProductMaster);
        // 可售门店允许跨集团（参考 SQL: 358_groupbuy_product_multi_group.sql）：
        // group_code/group_name 改为逗号多值快照，列宽同步扩容
        runVerified("团购商品多集团归属扩容", "adpromo:groupbuy_product_multi_group:v1",
                this::ensureGroupbuyProductMultiGroup, this::verifyGroupbuyProductMultiGroup);
        // 商品类目树真源（参考 SQL: 359_groupbuy_category_tree.sql）：建表 + 从现存商品类目编码派生种子，
        // 商品管理级联改读真实类目；类目维护界面属下一批
        runVerified("团购商品类目树建表与种子", "adpromo:groupbuy_category_tree:v1",
                this::ensureGroupbuyCategoryTree, this::verifyGroupbuyCategoryTree);
        // 商品类目参数值定版（参考 SQL: 360_groupbuy_category_taxonomy.sql）：用户 2026-12-02 给出截图口径，
        // 10 个一级 + 70 个二级（暂无三级），并停用 359 从存量商品派生的 4 个旧种子类目
        runVerified("团购商品类目参数值定版", "adpromo:groupbuy_category_taxonomy:v1",
                this::ensureGroupbuyCategoryTaxonomy, this::verifyGroupbuyCategoryTaxonomy);
        // 订单成交定价快照（参考 SQL: 361_ad_order_pricing_snapshot.sql）：退款/取消/金额重算的唯一依据。
        // 先补列再冻结存量：缺列时下单写入会直接报错，不能让订单在没有快照的状态下落库。
        runVerified("訂單成交定價快照列補齊", "adpromo:order_pricing_snapshot_cols:v1",
                this::ensureOrderPricingSnapshotColumns, this::verifyOrderPricingSnapshotColumns);
        // 存量在途订单一次性冻结：按当时定价生成快照并标 source=2；定价已不可查的标 3 待核验。
        // 已终态（已退款/已取消）不回溯：金额已定并已入财务账，回溯改写反而是风险。
        runVerified("存量訂單成交定價快照凍結", "adpromo:order_pricing_snapshot_backfill:v1",
                this::backfillOrderPricingSnapshot, this::verifyOrderPricingSnapshotBackfill);
        // 广告展示配置（卡片级：广告类型×频道）：销售总开关 + 三张展示图 + 宣传语；未登记记录按可售处理，故不补种子
        runVerified("廣告展示配置表自動創建", "adpromo:display_config_table:v1",
                this::ensureAdDisplayConfigTable, this::verifyAdDisplayConfigTable);
        // 品牌维度：NULL 保留为全品牌兜底记录，flashBee/mFood 记录可覆盖全局配置
        runVerified("廣告展示配置品牌列與唯一鍵", "adpromo:display_config_brand:v1",
                this::ensureAdDisplayConfigBrand, this::verifyAdDisplayConfigBrand);
        // 活动示例图下沉到定价：6 张定价表补列，并用广告级历史示例图回填
        runVerified("定價活動示例圖補列與回填", "adpromo:pricing-example-img:v1.0",
                this::ensurePricingExampleImgColumns, this::verifyPricingExampleImgColumns);
        // 退款策略二期（参考 SQL: 407_pricing_refund_policy.sql）：6 张定价表补退款范围/门槛/推广中扣费列。
        // NULL=旧语义，存量订单只读成交快照不受影响；新单下单时把三字段固化进 v3 快照。
        runVerified("定價退款策略補列", "adpromo:pricing-refund-policy:v1.0",
                this::ensurePricingRefundPolicyColumns, this::verifyPricingRefundPolicyColumns);
        String schema = jdbcTemplate.queryForObject("SELECT DATABASE()", String.class);
        migrationLock.runExclusive("mftb:schema:" + schema, 120, () ->
                versionTracker.applyOnce("adpromo:hot-skin-discount-v1.0",
                        this::ensureHotDiscountColumns, this::verifyHotDiscountColumns));
        seedTrafficPricingIfAbsent();
        // 币种 expand/backfill 必须晚于六类广告基础表；不在子应用或其它初始化器重复执行。
        BillingCurrencySnapshots.ensureAfterAds(jdbcTemplate, versionTracker, migrationLock);
    }

    /** 投流廣告固定算法类型（algo_type=15，與 BizSeqService.algoRuleKey 一致） */
    private static final int TRAFFIC_ALGO_TYPE = 15;

    /** 投流廣告種子操作人標識（與其它預置數據一致，便於與運營自建配置區分） */
    private static final String TRAFFIC_SEED_OPERATOR = "系統";

    /**
     * 投流廣告默認定價種子（一個算法 × 3 個業務頻道）。
     * <p>
     * 銷售定價列表已改走後端 biz_ad_pricing_traffic，而該表在接後端之前從未寫入過，
     * 不補種會導致列表直接空掉。用「表內無任何行（含軟刪）」作為條件，每次啟動判一次：
     * 一旦有數據就不再重播（軟刪行仍計入 COUNT，不會讓用戶刪掉的配置復活），
     * 同時避免「投流算法晚於本次部署才建立」時被 applyOnce 永久漏種。
     * 屬數據種子而非結構遷移，失敗僅記错並下次啟動重試，不阻斷啟動。
     */
    private void seedTrafficPricingIfAbsent() {
        try {
            if (!tableExists("biz_ad_pricing_traffic")) {
                return;
            }
            Integer existing = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM biz_ad_pricing_traffic", Integer.class);
            if (existing != null && existing > 0) {
                return;
            }
            List<Map<String, Object>> algos = jdbcTemplate.queryForList(
                    "SELECT id, algo_name, brand FROM biz_ad_algorithm "
                            + "WHERE algo_type = ? AND deleted = 0 AND (channel IS NULL OR channel <> 4) ORDER BY id LIMIT 1",
                    TRAFFIC_ALGO_TYPE);
            if (algos.isEmpty()) {
                log.info("投流廣告定價種子跳過: 尚無 algo_type={} 的非团购算法", TRAFFIC_ALGO_TYPE);
                return;
            }
            Map<String, Object> algo = algos.get(0);
            Long algoId = ((Number) algo.get("id")).longValue();
            String algoName = (String) algo.get("algo_name");
            String brand = (String) algo.get("brand");
            for (TrafficPricingSeed seed : TRAFFIC_PRICING_SEEDS) {
                seedOneTrafficPricing(seed, algoId, algoName, brand);
            }
            log.info("投流廣告定價種子完成: {} 個外賣業務頻道（算法 id={} code/name={}）；"
                            + "团购到店频道（bizChannel=3）不自动种子，避免把外卖算法绑到团购定价；"
                            + "需由运营在批次 6 新建团购专属算法后手动配价。",
                    TRAFFIC_PRICING_SEEDS.size(), algoId, algoName);
        } catch (Exception e) {
            log.error("投流廣告定價種子失敗(下次啟動重試): {}", e.getMessage(), e);
        }
    }

    /** 写入單個頻道的定價主表 + 檔位子表 + 階梯單價子表（定價編號走 BizSeqService，與規則中樞一致） */
    private void seedOneTrafficPricing(TrafficPricingSeed seed, Long algoId, String algoName, String brand) {
        String pricingNo = bizSeqService.next(BizSeqService.RULE_PRICING_TRAFFIC);
        // target_type=1 与迁移 410 默认一致；显式写入避免依赖 DEFAULT，也方便下一批次把商品目标同机制写入 2。
        jdbcTemplate.update(
                "INSERT INTO biz_ad_pricing_traffic "
                        + "(pricing_no, algo_id, algo_name, brand, biz_channel, target_type, custom_min_qty, custom_step, "
                        + "refund_enabled, refund_fee_percent, status, remark, updated_by, deleted) "
                        + "VALUES (?, ?, ?, ?, ?, 1, 100, 100, 1, 0, 1, ?, ?, 0)",
                pricingNo, algoId, algoName, brand, seed.bizChannel(),
                "系統預置流量包定價", TRAFFIC_SEED_OPERATOR);
        Long pricingId = jdbcTemplate.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        for (int i = 0; i < seed.tierNames().length; i++) {
            jdbcTemplate.update(
                    "INSERT INTO biz_ad_pricing_traffic_tier "
                            + "(pricing_id, tier_name, impressions, price, on_sale, sort, discount_enabled, "
                            + "discount_time_mode, deleted) VALUES (?, ?, ?, ?, 1, ?, 0, 'unlimited', 0)",
                    pricingId, seed.tierNames()[i], seed.impressions()[i],
                    new BigDecimal(seed.prices()[i]), i + 1);
        }
        for (int i = 0; i < seed.ladderMins().length; i++) {
            int minQty = Integer.parseInt(seed.ladderMins()[i]);
            int maxQty = i < seed.ladderMins().length - 1
                    ? Integer.parseInt(seed.ladderMins()[i + 1]) - 1 : 0;
            jdbcTemplate.update(
                    "INSERT INTO biz_ad_pricing_traffic_ladder "
                            + "(pricing_id, min_qty, max_qty, unit_price, sort, deleted) VALUES (?, ?, ?, ?, ?, 0)",
                    pricingId, minQty, maxQty, new BigDecimal(seed.ladderPrices()[i]), i + 1);
        }
    }

    /** 投流廣告默認定價（與歷史前端默認值一致：3 檔套餐 + 3 段階梯單價） */
    private record TrafficPricingSeed(int bizChannel, String[] tierNames, int[] impressions,
                                      String[] prices, String[] ladderMins, String[] ladderPrices) {
    }

    private static final List<TrafficPricingSeed> TRAFFIC_PRICING_SEEDS = List.of(
            // 仅覆盖外卖两个频道（1=美食外賣 / 2=超市百貨）；团购到店频道（bizChannel=3）不自动种子，
            // 避免把外卖算法绑到团购定价（旧行为），需由运营在批次 6 新建团购专属算法后手动配价。
            new TrafficPricingSeed(1,
                    new String[] {"體驗包", "成長包", "爆款包"}, new int[] {1000, 5000, 10000},
                    new String[] {"200", "900", "1600"}, new String[] {"1", "1000", "5000"},
                    new String[] {"0.25", "0.20", "0.16"}),
            new TrafficPricingSeed(2,
                    new String[] {"體驗包", "成長包", "爆款包"}, new int[] {1000, 5000, 10000},
                    new String[] {"180", "800", "1450"}, new String[] {"1", "1000", "5000"},
                    new String[] {"0.22", "0.18", "0.15"}));

    private void ensureHotDiscountColumns() {
        log.info("开始迁移人气商家大小图折扣结构");
        for (ContractSpec contract : LegacyCoreContracts.hotDiscountContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
    }

    private void verifyHotDiscountColumns() {
        for (ContractSpec contract : LegacyCoreContracts.hotDiscountContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("人气商家折扣列未就绪: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("人气商家大小图折扣结构就绪");
    }

    /** 单步容错执行: 异常仅记录不抛出, 版本化后重启跳过已完成步骤 */
    private void runSafely(String name, String versionKey, Runnable task) {
        try {
            versionTracker.applyOnce(versionKey, task);
        } catch (Exception e) {
            log.error("广告推广初始化 [{}] 失败: {}", name, e.getMessage(), e);
        }
    }

    /**
     * 带后置校验的执行：任务成功且校验通过后 {@link SchemaVersionTracker#applyOnce} 才记录版本；
     * 校验失败会向上抛出（不记录、写失败审计），本方法捕获后仅记录错误、下次启动重试。
     */
    private void runVerified(String name, String versionKey, Runnable task, Runnable verify) {
        try {
            versionTracker.applyOnce(versionKey, task, verify);
        } catch (Exception e) {
            log.error("广告推广初始化 [{}] 失败(未记录版本, 下次启动重试): {}", name, e.getMessage(), e);
        }
    }

    /** 执行单个初始化脚本（去除行注释后按分号逐条执行） */
    private void executeSqlScript(String scriptName) throws java.io.IOException {
        ClassPathResource resource = new ClassPathResource(scriptName);
        if (!resource.exists()) {
            log.warn("未找到 {}，跳过初始化", scriptName);
            return;
        }
        try (InputStream is = resource.getInputStream()) {
            String raw = StreamUtils.copyToString(is, StandardCharsets.UTF_8);
            // 先去除行注释（-- 与 # 两种形态），避免分号分割后注释与下一条语句粘连。
            // # 也要剔：版权头模板对 .sql 就是用 # 写的（见 LICENSE-HEADER.txt），
            // 只剔 -- 会把版权头拼到第一条 DDL 上，能不能跑就全押在 MySQL 方言兼容上
            String noComment = raw.replaceAll("(?m)^\\s*--.*$", "").replaceAll("(?m)^\\s*#.*$", "");
            // 按分号分割并逐条执行（忽略空语句）
            for (String stmt : noComment.split(";")) {
                String trimmed = stmt.trim();
                if (!trimmed.isEmpty()) {
                    jdbcTemplate.execute(trimmed);
                }
            }
            log.info("已执行 {} 初始化数据表", scriptName);
        }
    }

    /**
     * 存量库兼容: biz_ad_pricing_star 旧表无 sell_time_slots 列时自动补列（幂等，失败上抛）。
     */
    private void ensureSellTimeSlotsColumn() {
        addColumnIfAbsent("biz_ad_pricing_star", "sell_time_slots",
                "ALTER TABLE biz_ad_pricing_star ADD COLUMN sell_time_slots JSON"
                        + " COMMENT '可售时段(JSON数组, 如[\"breakfast\",\"lunch\"], 空或含fullDay=全部时段)'");
    }

    /**
     * 存量库兼容: biz_ad_pricing_star 旧表无 slot_discounts 列时自动补列（幂等，失败上抛）。
     */
    private void ensureSlotDiscountsColumn() {
        addColumnIfAbsent("biz_ad_pricing_star", "slot_discounts",
                "ALTER TABLE biz_ad_pricing_star ADD COLUMN slot_discounts JSON"
                        + " COMMENT '时段折扣配置(JSON数组, 分商圈, 百分比记法)'");
    }

    /**
     * 存量库兼容: 库存与赠送快照列补齐（幂等）
     * 1) biz_ad_pricing_star_region.daily_sales_limit: 每日销售个数=库存, 默认 1 保持存量独家占行为
     * 2) biz_ad_order.gift_days / gift_amount: 赠送天数抵扣快照
     */
    private void ensureStockAndGiftColumns() {
        addColumnIfAbsent("biz_ad_pricing_star_region", "daily_sales_limit",
                "ALTER TABLE biz_ad_pricing_star_region ADD COLUMN daily_sales_limit INT NOT NULL DEFAULT 1"
                        + " COMMENT '每天销售个数(库存)' AFTER daily_price");
        addColumnIfAbsent("biz_ad_order", "gift_days",
                "ALTER TABLE biz_ad_order ADD COLUMN gift_days INT DEFAULT 0"
                        + " COMMENT '赠送天数抵扣快照' AFTER refund_amount");
        addColumnIfAbsent("biz_ad_order", "gift_amount",
                "ALTER TABLE biz_ad_order ADD COLUMN gift_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00"
                        + " COMMENT '赠送抵扣金额快照' AFTER gift_days");
    }

    /**
     * 存量库兼容: biz_store.region 门店所在商圈列补齐（幂等）
     * 盘活复苏按商圈定价售卖, 购买时商圈跟随门店所在区域
     */
    private void ensureStoreRegionColumn() {
        addColumnIfAbsent("biz_store", "region",
                "ALTER TABLE biz_store ADD COLUMN region INT"
                        + " COMMENT '所在区域/商圈: 1=黑沙环区 … 11=黑沙滩区' AFTER login_account");
    }

    /**
     * 存量库兼容: biz_ad_cell_lock 唯一键补充 group_code（幂等）
     * 库存>1 时多商家可分别锁定同一格子, 旧键 (algo_id,biz_date,region,meal_slot) 需替换
     */
    private void ensureCellLockGroupKey() {
        try {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE()"
                            + " AND table_name = 'biz_ad_cell_lock' AND index_name = 'uk_ad_cell_lock'"
                            + " AND column_name = 'group_code'",
                    Integer.class);
            if (count != null && count > 0) {
                return;
            }
            Integer exists = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.statistics WHERE table_schema = DATABASE()"
                            + " AND table_name = 'biz_ad_cell_lock' AND index_name = 'uk_ad_cell_lock'",
                    Integer.class);
            if (exists != null && exists > 0) {
                jdbcTemplate.execute("ALTER TABLE biz_ad_cell_lock DROP INDEX uk_ad_cell_lock");
            }
            jdbcTemplate.execute("ALTER TABLE biz_ad_cell_lock ADD UNIQUE KEY uk_ad_cell_lock"
                    + " (algo_id, biz_date, region, meal_slot, group_code)");
            log.info("已重建 biz_ad_cell_lock 唯一键(含 group_code)");
        } catch (Exception e) {
            log.warn("biz_ad_cell_lock 唯一键升级失败: {}", e.getMessage());
        }
    }

    /** 广告变动类别集合（与 AdAlgoTypeNames 保持一致，含兑底名称） */
    private static final List<String> AD_CHANGE_TYPES = List.of(
            "無敵星星", "新店廣告", "盤活復蘇", "流量廣告", "人氣商家", "廣告消費");

    /**
     * 存量修复（幂等）: 旧代码写入的广告消费/退款明细缺失实收变动（actual_change 为 NULL），
     * 按「有实收就按比例变动」规则补齐: 消费按所挂充值批次实收比例补扣，退款按原消费批次比例回补，
     * 并同步调整账户实收余额。修复后 actual_change 非 NULL，重复启动不会重复修复。
     */
    private void repairAdDetailActualChange() {
        try {
            String inClause = String.join(",", AD_CHANGE_TYPES.stream().map(t -> "'" + t + "'").toList());
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                    "SELECT id, group_code, brand, batch_no, flow_no, virtual_change FROM biz_fin_detail"
                            + " WHERE trade_type = '消費' AND actual_change IS NULL"
                            + " AND change_type IN (" + inClause + ")");
            int repaired = 0;
            for (Map<String, Object> row : rows) {
                BigDecimal virtual = new BigDecimal(String.valueOf(row.get("virtual_change")));
                BigDecimal ratio = virtual.signum() < 0
                        ? batchActualRatioForRepair(ConvertUtils.toStr(row.get("batch_no")), ConvertUtils.toStr(row.get("group_code")))
                        : refundRatioForRepair(ConvertUtils.toStr(row.get("flow_no")), ConvertUtils.toStr(row.get("group_code")));
                if (ratio == null) {
                    continue;
                }
                BigDecimal actual = virtual.multiply(ratio).setScale(2, RoundingMode.HALF_UP);
                jdbcTemplate.update("UPDATE biz_fin_detail SET actual_change = ? WHERE id = ?",
                        actual, row.get("id"));
                jdbcTemplate.update(
                        "UPDATE biz_fin_account SET actual_balance = IFNULL(actual_balance, 0) + ?"
                                + " WHERE group_code = ? AND brand = ?",
                        actual, row.get("group_code"), row.get("brand"));
                repaired++;
            }
            if (repaired > 0) {
                log.info("已修復 {} 條廣告明細的實收變動金額並同步賬戶實收余額", repaired);
            }
        } catch (Exception e) {
            log.warn("廣告明細實收變動修復失敗: {}", e.getMessage());
        }
    }

    /** 充值批次实收比例（实收充值 ÷ 虚拟充值），无实收批次返回 null */
    private BigDecimal batchActualRatioForRepair(String batchNo, String groupCode) {
        if (batchNo == null || "--".equals(batchNo)) {
            return groupActualRatioForRepair(groupCode);
        }
        List<Map<String, Object>> batches = jdbcTemplate.queryForList(
                "SELECT actual_amount, virtual_amount FROM biz_fin_batch"
                        + " WHERE batch_no = ? AND batch_type = 'recharge' LIMIT 1", batchNo);
        return ratioFromBatchRow(batches.isEmpty() ? null : batches.get(0));
    }

    /** 退款比例: 优先取原订单消费明细所挂批次的比例，找不到时用集团综合实收比例 */
    private BigDecimal refundRatioForRepair(String flowNo, String groupCode) {
        if (flowNo != null && !"--".equals(flowNo)) {
            List<Map<String, Object>> consumes = jdbcTemplate.queryForList(
                    "SELECT batch_no FROM biz_fin_detail WHERE flow_no = ? AND trade_type = '消費'"
                            + " AND virtual_change < 0 ORDER BY id LIMIT 1", flowNo);
            if (!consumes.isEmpty()) {
                BigDecimal ratio = batchActualRatioForRepair(ConvertUtils.toStr(consumes.get(0).get("batch_no")), groupCode);
                if (ratio != null) {
                    return ratio;
                }
            }
        }
        return groupActualRatioForRepair(groupCode);
    }

    /** 集团综合实收比例（Σ实收充值 ÷ Σ虚拟充值） */
    private BigDecimal groupActualRatioForRepair(String groupCode) {
        List<Map<String, Object>> sums = jdbcTemplate.queryForList(
                "SELECT IFNULL(SUM(actual_amount), 0) AS actual_total, IFNULL(SUM(virtual_amount), 0) AS virtual_total"
                        + " FROM biz_fin_batch WHERE group_code = ? AND batch_type = 'recharge'"
                        + " AND virtual_amount > 0", groupCode);
        return ratioFromBatchRow(sums.isEmpty() ? null : sums.get(0));
    }

    /** 从 actual_amount/virtual_amount 行计算比例，任一非正返回 null */
    private BigDecimal ratioFromBatchRow(Map<String, Object> row) {
        if (row == null) {
            return null;
        }
        Object actualRaw = row.containsKey("actual_amount") ? row.get("actual_amount") : row.get("actual_total");
        Object virtualRaw = row.containsKey("virtual_amount") ? row.get("virtual_amount") : row.get("virtual_total");
        if (actualRaw == null || virtualRaw == null) {
            return null;
        }
        BigDecimal actual = new BigDecimal(String.valueOf(actualRaw));
        BigDecimal virtual = new BigDecimal(String.valueOf(virtualRaw));
        if (actual.signum() <= 0 || virtual.signum() <= 0) {
            return null;
        }
        return actual.divide(virtual, 10, RoundingMode.HALF_UP);
    }

    /**
     * 存量库兼容: biz_ad_order 旧表无 algo_code / operator_* 列时自动补列（幂等）
     */
    private void ensureOrderExtraColumns() {
        addColumnIfAbsent("biz_ad_order", "algo_code",
                "ALTER TABLE biz_ad_order ADD COLUMN algo_code VARCHAR(64) COMMENT '算法ID快照' AFTER algo_name");
        addColumnIfAbsent("biz_ad_order", "operator_type",
                "ALTER TABLE biz_ad_order ADD COLUMN operator_type TINYINT COMMENT '下单人类型: 1=商家 2=业务人员' AFTER bd_emp_id");
        addColumnIfAbsent("biz_ad_order", "operator_id",
                "ALTER TABLE biz_ad_order ADD COLUMN operator_id VARCHAR(64) COMMENT '下单人ID (商家=门店ID, 业务人员=工号)' AFTER operator_type");
        addColumnIfAbsent("biz_ad_order", "operator_name",
                "ALTER TABLE biz_ad_order ADD COLUMN operator_name VARCHAR(64) COMMENT '下单人姓名' AFTER operator_id");
    }

    /**
     * 存量广告消费/退款明细迁移（幂等）:
     * 1) 旧口径变动类别「广告消费/广告退款」按备注识别广告类型（如无敌星星）;
     * 2) 未挂批次号的广告消费明细挂集团最早充值批次，使批次明细页可见消费记录
     */
    private void migrateAdConsumeDetails() {
        try {
            int renamed = jdbcTemplate.update(
                    "UPDATE biz_fin_detail SET change_type = SUBSTRING_INDEX(remark, '廣告', 1)"
                            + " WHERE change_type IN ('廣告消費', '廣告退款') AND remark LIKE '%廣告%'");
            int linked = jdbcTemplate.update(
                    "UPDATE biz_fin_detail d SET d.batch_no = ("
                            + "SELECT b.batch_no FROM biz_fin_batch b"
                            + " WHERE b.group_code = d.group_code AND b.batch_type = 'recharge'"
                            + " ORDER BY b.trade_time ASC, b.id ASC LIMIT 1)"
                            + " WHERE d.trade_type = '消費' AND d.virtual_change < 0"
                            + " AND (d.batch_no IS NULL OR d.batch_no = '')"
                            + " AND EXISTS (SELECT 1 FROM biz_fin_batch b2"
                            + " WHERE b2.group_code = d.group_code AND b2.batch_type = 'recharge')");
            if (renamed > 0 || linked > 0) {
                log.info("存量广告明细迁移完成: 變動類別重命名 {} 条, 补挂批次号 {} 条", renamed, linked);
            }
        } catch (Exception e) {
            log.warn("存量广告明细迁移失败: {}", e.getMessage());
        }
    }

    /**
     * 金字招牌计价表自动创建与补列（幂等）
     * 对应脚本: 54_golden_signboard_pricing.sql / 57_signboard_discount_mode.sql / 58_signboard_label_scenario.sql
     * 生产环境若未手动执行上述脚本，表或列缺失会导致 INSERT 报数据库异常。
     */
    private void ensureSignboardPricingTables() {
        // ── 1. 创建主表 biz_ad_pricing_signboard（含 discount_mode / global_discount_tiers 列） ──
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_signboard ("
                + "id              BIGINT        PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                + "pricing_no      VARCHAR(32)   NOT NULL                   COMMENT '定价编号（DJZP + YYYYMMDD + 3位）', "
                + "algo_id         BIGINT        NOT NULL                   COMMENT '关联算法ID', "
                + "algo_name       VARCHAR(128)  DEFAULT NULL               COMMENT '算法名称快照', "
                + "brand           VARCHAR(32)   DEFAULT NULL               COMMENT '所属品牌', "
                + "channel         INT           DEFAULT NULL               COMMENT '业务频道', "
                + "presale_days    INT           NOT NULL DEFAULT 7         COMMENT '预售天数', "
                + "refund_enabled  INT           NOT NULL DEFAULT 1         COMMENT '退款开关: 1=允许 2=不允许', "
                + "cancel_fee_tiers TEXT         DEFAULT NULL               COMMENT '取消扣费梯度JSON', "
                + "discount_mode   VARCHAR(10)   NOT NULL DEFAULT 'local'   COMMENT '折扣模式: global/local', "
                + "global_discount_tiers TEXT    DEFAULT NULL               COMMENT '全局折扣梯度JSON', "
                + "status          INT           NOT NULL DEFAULT 1         COMMENT '服务状态: 1=启用 2=停用', "
                + "remark          VARCHAR(255)  DEFAULT NULL               COMMENT '备注', "
                + "updated_by      VARCHAR(64)   DEFAULT NULL               COMMENT '最后更新人', "
                + "deleted         TINYINT       DEFAULT 0                  COMMENT '逻辑删除', "
                + "created_at      DATETIME      DEFAULT CURRENT_TIMESTAMP  COMMENT '创建时间', "
                + "updated_at      DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                + "UNIQUE KEY uk_pricing_signboard_no (pricing_no), "
                + "KEY idx_pricing_signboard_algo (algo_id), "
                + "KEY idx_pricing_signboard_status (status)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌计价主表'");

        // ── 2. 创建标签明细表 biz_ad_pricing_signboard_label（含 scenario 列） ──
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_signboard_label ("
                + "id              BIGINT        PRIMARY KEY AUTO_INCREMENT COMMENT '主键ID', "
                + "pricing_id      BIGINT        NOT NULL                   COMMENT '计价主表ID', "
                + "label_type      VARCHAR(32)   NOT NULL                   COMMENT '标签类型', "
                + "scenario        VARCHAR(32)   DEFAULT NULL               COMMENT '场景（all_macau/all_macau_category/district/district_category/NULL）', "
                + "enabled         TINYINT       NOT NULL DEFAULT 1         COMMENT '是否启用', "
                + "price           DECIMAL(12,2) NOT NULL DEFAULT 0.00      COMMENT '标签日单价', "
                + "discount_tiers  TEXT          DEFAULT NULL               COMMENT '梯度折扣JSON', "
                + "deleted         TINYINT       DEFAULT 0                  COMMENT '逻辑删除', "
                + "created_at      DATETIME      DEFAULT CURRENT_TIMESTAMP  COMMENT '创建时间', "
                + "updated_at      DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间', "
                + "KEY idx_signboard_label_pricing (pricing_id)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='金字招牌标签计价明细表'");

        // ── 3. 存量表补列（表已存在但缺列的场景） ──
        addColumnIfAbsent("biz_ad_pricing_signboard", "discount_mode",
                "ALTER TABLE biz_ad_pricing_signboard ADD COLUMN discount_mode VARCHAR(10) NOT NULL DEFAULT 'local'"
                + " COMMENT '折扣模式: global/local' AFTER cancel_fee_tiers");
        addColumnIfAbsent("biz_ad_pricing_signboard", "global_discount_tiers",
                "ALTER TABLE biz_ad_pricing_signboard ADD COLUMN global_discount_tiers TEXT DEFAULT NULL"
                + " COMMENT '全局折扣梯度JSON' AFTER discount_mode");
        addColumnIfAbsent("biz_ad_pricing_signboard_label", "scenario",
                "ALTER TABLE biz_ad_pricing_signboard_label ADD COLUMN scenario VARCHAR(32) DEFAULT NULL"
                + " COMMENT '场景（all_macau/all_macau_category/district/district_category/NULL）' AFTER label_type");

        log.info("金字招牌计价表结构就绪: biz_ad_pricing_signboard + biz_ad_pricing_signboard_label");
    }

    /**
     * 金字招牌计价结构后置校验：确认两张表及关键列（discount_mode/global_discount_tiers/scenario）均已就绪，
     * 任一缺失即抛异常，使 {@code applyOnce} 不记录成功版本并在下次启动重试。
     */
    private void verifySignboardPricing() {
        if (!tableExists("biz_ad_pricing_signboard")) {
            throw new IllegalStateException("金字招牌计价主表未就绪: biz_ad_pricing_signboard");
        }
        if (!columnExists("biz_ad_pricing_signboard", "discount_mode")) {
            throw new IllegalStateException("列未就绪: biz_ad_pricing_signboard.discount_mode");
        }
        if (!columnExists("biz_ad_pricing_signboard", "global_discount_tiers")) {
            throw new IllegalStateException("列未就绪: biz_ad_pricing_signboard.global_discount_tiers");
        }
        if (!tableExists("biz_ad_pricing_signboard_label")) {
            throw new IllegalStateException("金字招牌标签明细表未就绪: biz_ad_pricing_signboard_label");
        }
        if (!columnExists("biz_ad_pricing_signboard_label", "scenario")) {
            throw new IllegalStateException("列未就绪: biz_ad_pricing_signboard_label.scenario");
        }
    }

    /**
     * 時段推薦計價表自動創建（幂等）。主表存商家範圍/折扣/退款等 JSON 配置，時段明細獨立子表。
     * 對應參考腳本: sql/327_time_slot_ad_pricing.sql
     */
    private void ensureTimeSlotPricingTables() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_timeslot ("
                + "id              BIGINT        PRIMARY KEY AUTO_INCREMENT COMMENT '主鍵ID', "
                + "pricing_no      VARCHAR(32)   NOT NULL                   COMMENT '定價編號（DJSD + YYYYMMDD + 3位）', "
                + "algo_id         BIGINT        DEFAULT NULL               COMMENT '關聯算法ID（時段推薦可空）', "
                + "algo_name       VARCHAR(128)  DEFAULT NULL               COMMENT '時段推薦名稱', "
                + "brand           VARCHAR(32)   DEFAULT NULL               COMMENT '所属品牌', "
                + "channel         INT           DEFAULT NULL               COMMENT '業務頻道', "
                + "presale_days    INT           NOT NULL DEFAULT 7         COMMENT '預售天數', "
                + "merchant_scope  VARCHAR(16)   NOT NULL DEFAULT 'all'     COMMENT '商家可購範圍: all/whitelist/blacklist/category', "
                + "allow_categories TEXT         DEFAULT NULL               COMMENT '可購分類編碼JSON', "
                + "whitelist_merchants TEXT      DEFAULT NULL               COMMENT '可購商家白名單JSON', "
                + "blacklist_merchants TEXT      DEFAULT NULL               COMMENT '不可購商家黑名單JSON', "
                + "category_exclude_merchants TEXT DEFAULT NULL             COMMENT '分類內排除商家JSON', "
                + "days_discount_enabled TINYINT NOT NULL DEFAULT 0         COMMENT '按天數折扣開關: 1/0', "
                + "days_discount_tiers TEXT      DEFAULT NULL               COMMENT '按天數折扣梯度JSON', "
                + "refund_enabled  INT           NOT NULL DEFAULT 1         COMMENT '退款開關: 1=允許 2=不允許', "
                + "cancel_fee_tiers TEXT         DEFAULT NULL               COMMENT '取消扣費梯度JSON', "
                + "status          INT           NOT NULL DEFAULT 1         COMMENT '服務狀態: 1=啟用 2=停用', "
                + "remark          VARCHAR(255)  DEFAULT NULL               COMMENT '備註', "
                + "updated_by      VARCHAR(64)   DEFAULT NULL               COMMENT '最後更新人', "
                + "deleted         TINYINT       DEFAULT 0                  COMMENT '邏輯刪除', "
                + "created_at      DATETIME      DEFAULT CURRENT_TIMESTAMP  COMMENT '創建時間', "
                + "updated_at      DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                + "UNIQUE KEY uk_pricing_timeslot_no (pricing_no), "
                + "KEY idx_pricing_timeslot_channel (channel), "
                + "KEY idx_pricing_timeslot_status (status)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='時段推薦計價主表'");

        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_pricing_timeslot_slot ("
                + "id              BIGINT        PRIMARY KEY AUTO_INCREMENT COMMENT '主鍵ID', "
                + "pricing_id      BIGINT        NOT NULL                   COMMENT '計價主表ID', "
                + "slot_key        VARCHAR(32)   NOT NULL                   COMMENT '時段標識', "
                + "slot_name       VARCHAR(64)   NOT NULL                   COMMENT '時段名稱', "
                + "start_time      VARCHAR(8)    DEFAULT NULL               COMMENT '售卖開始時間 HH:mm', "
                + "end_time        VARCHAR(8)    DEFAULT NULL               COMMENT '售卖結束時間 HH:mm', "
                + "price           DECIMAL(12,2) NOT NULL DEFAULT 0.00      COMMENT '售卖價格（MOP）', "
                + "discount_enabled TINYINT      NOT NULL DEFAULT 0         COMMENT '時段折扣開關: 1/0', "
                + "discount        DECIMAL(5,2)  DEFAULT NULL               COMMENT '折扣（折，如 9.5）', "
                + "discount_time_mode VARCHAR(16) NOT NULL DEFAULT 'unlimited' COMMENT '折扣時間模式: limited/unlimited', "
                + "discount_start_date VARCHAR(10) DEFAULT NULL              COMMENT '限時折扣開始日期 YYYY-MM-DD', "
                + "discount_end_date   VARCHAR(10) DEFAULT NULL              COMMENT '限時折扣結束日期 YYYY-MM-DD', "
                + "sort_order      INT           NOT NULL DEFAULT 0         COMMENT '排序', "
                + "deleted         TINYINT       DEFAULT 0                  COMMENT '邏輯刪除', "
                + "created_at      DATETIME      DEFAULT CURRENT_TIMESTAMP  COMMENT '創建時間', "
                + "updated_at      DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                + "KEY idx_timeslot_slot_pricing (pricing_id)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='時段推薦計價時段明細表'");

        log.info("時段推薦計價表結構就緒: biz_ad_pricing_timeslot + biz_ad_pricing_timeslot_slot");
    }

    /** 時段推薦計價結構后置校驗：兩表及關鍵列就緒，任一缺失即抛異常使 applyOnce 不記版本。 */
    private void verifyTimeSlotPricing() {
        if (!tableExists("biz_ad_pricing_timeslot")) {
            throw new IllegalStateException("時段推薦計價主表未就緒: biz_ad_pricing_timeslot");
        }
        if (!columnExists("biz_ad_pricing_timeslot", "merchant_scope")) {
            throw new IllegalStateException("列未就緒: biz_ad_pricing_timeslot.merchant_scope");
        }
        if (!tableExists("biz_ad_pricing_timeslot_slot")) {
            throw new IllegalStateException("時段推薦時段明細表未就緒: biz_ad_pricing_timeslot_slot");
        }
        if (!columnExists("biz_ad_pricing_timeslot_slot", "discount")) {
            throw new IllegalStateException("列未就緒: biz_ad_pricing_timeslot_slot.discount");
        }
    }

    /**
     * 時段推薦訂單明細表自動創建（幂等）。一行 = 一個「時段 x 日期」格子，仿金字招牌訂單明細。
     * 對應參考腳本: sql/328_time_slot_order_item.sql
     */
    private void ensureTimeSlotOrderItemTable() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_order_item_timeslot ("
                + "id              BIGINT        PRIMARY KEY AUTO_INCREMENT COMMENT '主鍵ID', "
                + "order_id        BIGINT        NOT NULL                   COMMENT '訂單主表ID', "
                + "order_no        VARCHAR(32)   DEFAULT NULL               COMMENT '訂單編號快照', "
                + "biz_date        DATE          NOT NULL                   COMMENT '投放日期', "
                + "slot_key        VARCHAR(32)   NOT NULL                   COMMENT '時段標識', "
                + "slot_name       VARCHAR(64)   DEFAULT NULL               COMMENT '時段名稱快照', "
                + "original_price  DECIMAL(12,2) NOT NULL DEFAULT 0.00      COMMENT '格子原價（時段日單價）', "
                + "sale_price      DECIMAL(12,2) NOT NULL DEFAULT 0.00      COMMENT '實付分攤價（折扣後）', "
                + "refund_price    DECIMAL(12,2) NOT NULL DEFAULT 0.00      COMMENT '已退款金額', "
                + "delivery_status INT           NOT NULL DEFAULT 1         COMMENT '投放狀態: 1=待投放 2=已投放 3=已退款', "
                + "deleted         TINYINT       DEFAULT 0                  COMMENT '邏輯刪除', "
                + "created_at      DATETIME      DEFAULT CURRENT_TIMESTAMP  COMMENT '創建時間', "
                + "updated_at      DATETIME      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                + "KEY idx_timeslot_item_order (order_id), "
                + "KEY idx_timeslot_item_date (biz_date)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='時段推薦訂單明細表'");
        log.info("時段推薦訂單明細表結構就緒: biz_ad_order_item_timeslot");
    }

    /** 時段推薦訂單明細表結構后置校驗：表與關鍵列就緒，否則抛異常使 applyOnce 不記版本。 */
    private void verifyTimeSlotOrderItemTable() {
        if (!tableExists("biz_ad_order_item_timeslot")) {
            throw new IllegalStateException("時段推薦訂單明細表未就緒: biz_ad_order_item_timeslot");
        }
        if (!columnExists("biz_ad_order_item_timeslot", "slot_key")) {
            throw new IllegalStateException("列未就緒: biz_ad_order_item_timeslot.slot_key");
        }
    }

    /**
     * 列不存在時執行 ALTER（幂等）。
     * 兼容式治理：不再吞异常——补列失败必须向上抛出，使 {@link SchemaVersionTracker#applyOnce}
     * 不记录成功版本、写失败审计并在下次启动重试，杜绝“结构未就绪却被记为已迁移”。
     */
    /** 投流订单明细补「起投日」列（幂等：先查 INFORMATION_SCHEMA 再加列，失败由 applyOnce 不记版本） */
    private void ensureTrafficStartDateColumn() {
        addColumnIfAbsent("biz_ad_order_item_traffic", "start_date",
                "ALTER TABLE biz_ad_order_item_traffic ADD COLUMN start_date DATE NULL "
                        + "COMMENT '起投日（预约起投；为空表示购买即投）' AFTER delivery_slot");
    }

    /** 后置校验：列必须真的就绪，否则不记版本、下次启动重试 */
    private void verifyTrafficStartDateColumn() {
        if (!columnExists("biz_ad_order_item_traffic", "start_date")) {
            throw new IllegalStateException("投流订单明细起投日列未就绪: biz_ad_order_item_traffic.start_date");
        }
    }

    private void ensureTrafficStartAtColumn() {
        ContractSpec contract = LegacyCoreContracts.trafficStartAtContract();
        for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
            addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
        }
    }

    private void verifyTrafficStartAtColumn() {
        if (!columnExists("biz_ad_order_item_traffic", "start_at")) {
            throw new IllegalStateException("投流订单精确起投时刻列未就绪");
        }
    }

    /** 6 张定价表清单（广告名称补列与后置校验共用，避免两处各写一份漏改） */
    private static final List<String> PRICING_AD_NAME_TABLES = List.of(
            "biz_ad_pricing_star", "biz_ad_pricing_revive", "biz_ad_pricing_hot",
            "biz_ad_pricing_signboard", "biz_ad_pricing_traffic", "biz_ad_pricing_timeslot");

    /** 407: 退款策略二期三列（参考 SQL: sql/407_pricing_refund_policy.sql），表清单与广告名称补列同源。 */
    private record RefundPolicyColumn(String column, String ddl) {
    }

    private static final List<RefundPolicyColumn> PRICING_REFUND_POLICY_COLUMNS = List.of(
            new RefundPolicyColumn("refund_scope", "ALTER TABLE %s ADD COLUMN refund_scope TINYINT NULL COMMENT '退款範圍:1=僅推廣前 2=推廣前與推廣中;NULL=舊語義'"),
            new RefundPolicyColumn("min_remain_units", "ALTER TABLE %s ADD COLUMN min_remain_units INT NULL COMMENT '推廣中退款剩餘量門檻;NULL=1'"),
            new RefundPolicyColumn("in_progress_fee_percent", "ALTER TABLE %s ADD COLUMN in_progress_fee_percent INT NULL COMMENT '推廣中未消耗付費本金扣費比例0-100;NULL=0'"));

    /** 定价示例图迁移目标：表名、广告类型、定价表频道列名（投流为 biz_channel，其余为 channel） */
    private static final List<PricingExampleImgTarget> PRICING_EXAMPLE_IMG_TABLES = List.of(
            new PricingExampleImgTarget("biz_ad_pricing_star", 1, "channel"),
            new PricingExampleImgTarget("biz_ad_pricing_revive", 3, "channel"),
            new PricingExampleImgTarget("biz_ad_pricing_hot", 5, "channel"),
            new PricingExampleImgTarget("biz_ad_pricing_signboard", 13, "channel"),
            new PricingExampleImgTarget("biz_ad_pricing_traffic", 15, "biz_channel"),
            new PricingExampleImgTarget("biz_ad_pricing_timeslot", 16, "channel"));

    private record PricingExampleImgTarget(String table, int algoType, String channelColumn) {
    }

    /**
     * 6 张定价表补「广告名称」列。
     * <p>
     * 广告名称由运营自拟（如「南山区推广」「五一特惠活动」），解决同一算法被多次定价时
     * 算法名称列完全相同、购买页无法区分的问题。纯展示字段，不参与金额、权限与唯一性判定。
     */
    private void ensurePricingAdNameColumns() {
        for (String table : PRICING_AD_NAME_TABLES) {
            addColumnIfAbsent(table, "ad_name",
                    "ALTER TABLE " + table + " ADD COLUMN ad_name VARCHAR(128) NULL "
                            + "COMMENT '广告名称（运营自拟，供购买页选择；不参与金额与唯一性判定）' AFTER algo_name");
        }
    }

    private void verifyPricingAdNameColumns() {
        for (String table : PRICING_AD_NAME_TABLES) {
            if (!columnExists(table, "ad_name")) {
                throw new IllegalStateException("定价广告名称列未就绪: " + table + ".ad_name");
            }
        }
    }

    /** 407: 退款策略二期三列补列（参考 SQL: sql/407_pricing_refund_policy.sql）；NULL=旧语义，不改存量行为。 */
    private void ensurePricingRefundPolicyColumns() {
        for (String table : PRICING_AD_NAME_TABLES) {
            for (var spec : PRICING_REFUND_POLICY_COLUMNS) {
                addColumnIfAbsent(table, spec.column(), String.format(spec.ddl(), table));
            }
        }
        // 星星专属：区域限制开关（仅 biz_ad_pricing_star，商品维度服务端不生效）
        addColumnIfAbsent("biz_ad_pricing_star", "area_restriction_enabled",
                "ALTER TABLE biz_ad_pricing_star ADD COLUMN area_restriction_enabled TINYINT NULL COMMENT '區域限制:1=澳門與氹仔跨區不可見不可購 2=不限制;NULL=不限制'");
    }

    /** 后置校验：任一表任一列缺失即抛异常，applyOnce 不记版本、下次启动重试。 */
    private void verifyPricingRefundPolicyColumns() {
        for (String table : PRICING_AD_NAME_TABLES) {
            for (var spec : PRICING_REFUND_POLICY_COLUMNS) {
                if (!columnExists(table, spec.column())) {
                    throw new IllegalStateException("定價退款策略列未就緒: " + table + "." + spec.column());
                }
            }
        }
        if (!columnExists("biz_ad_pricing_star", "area_restriction_enabled")) {
            throw new IllegalStateException("定價退款策略列未就緒: biz_ad_pricing_star.area_restriction_enabled");
        }
    }

    /** 6 张定价表补「活动示例图」列；存在性探测走真实 SQL，兼容 H2 与 MySQL。 */
    private void ensurePricingExampleImgColumns() {
        for (PricingExampleImgTarget target : PRICING_EXAMPLE_IMG_TABLES) {
            if (pricingExampleImgColumnExists(target.table())) {
                continue;
            }
            jdbcTemplate.execute("ALTER TABLE " + target.table()
                    + " ADD COLUMN example_img VARCHAR(128) NULL");
            log.info("已为 {} 补充 example_img 列", target.table());
        }
        // 先品牌专属、后全局兜底；只填空值，重复执行不覆盖运营后续配置
        for (PricingExampleImgTarget target : PRICING_EXAMPLE_IMG_TABLES) {
            backfillPricingExampleImg(target);
        }
    }

    private void verifyPricingExampleImgColumns() {
        for (PricingExampleImgTarget target : PRICING_EXAMPLE_IMG_TABLES) {
            if (!pricingExampleImgColumnExists(target.table())) {
                throw new IllegalStateException("定价活动示例图列未就绪: " + target.table() + ".example_img");
            }
        }
        log.info("定价活动示例图列就绪");
    }

    private boolean pricingExampleImgColumnExists(String table) {
        try {
            jdbcTemplate.query("SELECT example_img FROM " + table + " WHERE 1=0", rs -> { });
            return true;
        } catch (DataAccessException ex) {
            return false;
        }
    }

    private void backfillPricingExampleImg(PricingExampleImgTarget target) {
        List<Map<String, Object>> configs = jdbcTemplate.queryForList(
                "SELECT algo_type, channel, brand, example_img FROM biz_ad_display_config WHERE example_img IS NOT NULL");
        if (configs.isEmpty()) {
            return;
        }
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(
                "SELECT id, brand, " + target.channelColumn() + " AS channel FROM " + target.table()
                        + " WHERE example_img IS NULL");
        for (Map<String, Object> row : rows) {
            Number channel = row.get("channel") instanceof Number value ? value : null;
            String brand = row.get("brand") instanceof String value ? value : null;
            String exampleImg = matchingExampleImg(configs, target.algoType(), channel, brand);
            if (exampleImg == null) {
                exampleImg = matchingExampleImg(configs, target.algoType(), channel, null);
            }
            if (exampleImg != null) {
                jdbcTemplate.update("UPDATE " + target.table()
                        + " SET example_img = ? WHERE id = ? AND example_img IS NULL", exampleImg, row.get("id"));
            }
        }
    }

    private String matchingExampleImg(List<Map<String, Object>> configs, int algoType, Number channel, String brand) {
        for (Map<String, Object> config : configs) {
            Number configAlgoType = config.get("algo_type") instanceof Number value ? value : null;
            Number configChannel = config.get("channel") instanceof Number value ? value : null;
            if (configAlgoType == null || configChannel == null || channel == null
                    || configAlgoType.intValue() != algoType || configChannel.intValue() != channel.intValue()) {
                continue;
            }
            if (!Objects.equals(config.get("brand"), brand)) {
                continue;
            }
            Object exampleImg = config.get("example_img");
            if (exampleImg instanceof String value && !value.isBlank()) {
                return value;
            }
        }
        return null;
    }

    /** 订单主表补「成交广告名称」快照列（幂等：先查 INFORMATION_SCHEMA 再加列） */
    private void ensureOrderAdNameColumn() {
        addColumnIfAbsent("biz_ad_order", "ad_name",
                "ALTER TABLE biz_ad_order ADD COLUMN ad_name VARCHAR(128) NULL "
                        + "COMMENT '成交定价的广告名称快照（改名不改历史；存量订单为空）' AFTER pricing_no");
    }

    private void verifyOrderAdNameColumn() {
        if (!columnExists("biz_ad_order", "ad_name")) {
            throw new IllegalStateException("订单成交广告名称列未就绪: biz_ad_order.ad_name");
        }
    }

    private void addColumnIfAbsent(String table, String column, String ddl) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()"
                        + " AND table_name = ? AND column_name = ?",
                Integer.class, table, column);
        if (count == null || count == 0) {
            jdbcTemplate.execute(ddl);
            log.info("已为 {} 补充 {} 列", table, column);
        }
    }

    /** 交互式相似推荐配置三表后置校验：任一缺失即抛异常，不记录版本、下次启动重试。 */
    private void verifySimilarRecommendationTables() {
        for (String table : List.of("biz_ad_algorithm_revision", "biz_ad_waterfall_recommendation",
                "biz_ad_waterfall_recommendation_traffic")) {
            if (!tableExists(table)) {
                throw new IllegalStateException("相似推荐配置表未就绪: " + table);
            }
        }
        log.info("交互式相似推荐配置三表就绪");
    }

    /** 341: 团购瀑布流服务端化所需列（业务线/展示维度/内容来源/布局/频道/排序/类目兜底/固定内容）。 */
    private void ensureGroupBuyWaterfallColumns() {
        for (ContractSpec contract : LegacyCoreContracts.groupBuyWaterfallContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
    }

    /** 团购瀑布流维度列后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyGroupBuyWaterfallColumns() {
        for (ContractSpec contract : LegacyCoreContracts.groupBuyWaterfallContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("团购瀑布流列未就绪: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("团购瀑布流维度列就绪");
    }

    /** 342: 星星定价推广对象快照列，商品星星开放定价后列表/售卖链路免解析 params 区分门店与商品。 */
    private void ensureStarPricingTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.starPricingTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
    }

    /** 星星定價快照列后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyStarPricingTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.starPricingTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("星星定價快照列未就绪: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("星星定價推广对象快照列就绪");
    }

    /** 343: 商品星星订单快照列 + 商品编码索引；索引创建幂等（先查 statistics 再建）。 */
    private void ensureStarOrderProductColumns() {
        for (ContractSpec contract : LegacyCoreContracts.starOrderProductContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
        Integer indexCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE table_schema = DATABASE()"
                        + " AND table_name = 'biz_ad_order' AND index_name = 'idx_ad_order_product'",
                Integer.class);
        if (indexCount == null || indexCount == 0) {
            jdbcTemplate.execute("ALTER TABLE biz_ad_order ADD KEY idx_ad_order_product (product_id)");
            log.info("已为 biz_ad_order 补建 idx_ad_order_product 索引");
        }
    }

    /** 商品星星订单快照列后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyStarOrderProductColumns() {
        for (ContractSpec contract : LegacyCoreContracts.starOrderProductContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("商品星星訂單快照列未就緒: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("商品星星訂單快照列就緒");
    }

    /**
     * 410: 投流定價推廣對象快照列（target_type，默认 1=門店）。
     * <p>本期只加列 + 契约自愈，不改现有 biz_ad_pricing_traffic 写入库为 1 的语义，
     * 商品投流的 target_type=2 记录由下一批 AdPricingTrafficServiceImpl 从算法协议推导写入。
     */
    private void ensureTrafficPricingTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.trafficPricingTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
    }

    /** 投流定價推廣對象列后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyTrafficPricingTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.trafficPricingTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("投流定價推廣對象快照列未就緒: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("投流定價推廣對象快照列就緒");
    }

    /**
     * 410: 展示配置推廣對象切片列（target_type，默认 1=門店）。
     * <p>本期只加列 + 契约自愈，不改现有 biz_ad_display_config 以「算法×頻道」为唯一键的行为；
     * findExact/findEffective 仍先只按 algoType/channel/brand 命中，商品维度的 target_type=2
     * 由下一批接入时同步扩展唯一键与 find 参数，旧存量卡片保持 target_type=1。
     */
    private void ensureDisplayConfigTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.displayConfigTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
    }

    /** 展示配置推廣對象切片列后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyDisplayConfigTargetColumn() {
        for (ContractSpec contract : LegacyCoreContracts.displayConfigTargetContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("展示配置推廣對象切片列未就緒: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("展示配置推廣對象切片列就緒");
    }

    /**
     * 订单成交定价快照列补齐（参考 SQL: 361_ad_order_pricing_snapshot.sql）。
     * <p>DDL 清单取自契约，缺列才补；索引同样幂等补建。
     */
    private void ensureOrderPricingSnapshotColumns() {
        for (ContractSpec contract : LegacyCoreContracts.orderPricingSnapshotContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
            for (ContractSpec.IndexSpec index : contract.requiredIndexes()) {
                if (!indexExists(contract.table(), index.index())) {
                    jdbcTemplate.execute(index.addIndexDdl());
                    log.info("已为 {} 补建 {} 索引", contract.table(), index.index());
                }
            }
        }
    }

    /**
     * 后置校验：快照列与索引必须就绪。缺列等于订单失去成交依据可读，
     * 退款会退回“读当前定价”的旧行为，因此缺列/缺索引都抛异常使版本不被记录、下次启动重试。
     */
    private void verifyOrderPricingSnapshotColumns() {
        for (ContractSpec contract : LegacyCoreContracts.orderPricingSnapshotContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("成交定價快照列未就緒: " + contract.table() + "." + column.column());
                }
            }
            for (ContractSpec.IndexSpec index : contract.requiredIndexes()) {
                if (!indexExists(contract.table(), index.index())) {
                    throw new IllegalStateException("成交定價快照索引未就緒: " + index.index());
                }
            }
        }
        log.info("訂單成交定價快照列與索引就緒");
    }

    /** 索引存在性检查（供结构补齐与后置校验使用）。 */
    private boolean indexExists(String table, String index) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE table_schema = DATABASE()"
                        + " AND table_name = ? AND index_name = ?",
                Integer.class, table, index);
        return count != null && count > 0;
    }

    /** 每批冻结的存量订单数：分批推进，避免一次性把整表读进内存 */
    private static final int SNAPSHOT_BACKFILL_BATCH = 200;

    /**
     * 存量在途订单一次性冻结成交定价快照。
     * <p>幂等：只处理 pricing_snapshot 与 snapshot_source 双双为空的行，重跑不会覆盖已冻结快照。
     * <p>algo_id 语义按类型分派，不能统一解释（历史口径）：星星(1)/盘活(3) 存算法主键，需按
     * 「算法+頻道」定位定价行；人气商家(5)/金字招牌(13)/投流(15)/时段推荐(16) 存的是定价配置主键。
     * <p>定价查询故意不过滤 deleted：「定价已被删除」恰恰是最需要冻结的场景，跳过它们会把订单
     * 留成无快照，退款时只能转人工。
     * <p>新店广告(2) 无独立定价、退款也不读定价，不参与冻结。
     */
    private void backfillOrderPricingSnapshot() {
        int frozen = 0;
        int unverified = 0;
        int fetched;
        do {
            List<Map<String, Object>> orders = jdbcTemplate.queryForList(
                    "SELECT id, algo_type, algo_id, channel, target_type FROM biz_ad_order"
                            + " WHERE pricing_snapshot IS NULL AND snapshot_source IS NULL"
                            + " AND status IN (1, 2, 3) AND deleted = 0 AND algo_type <> 2"
                            + " ORDER BY id LIMIT ?",
                    SNAPSHOT_BACKFILL_BATCH);
            fetched = orders.size();
            for (Map<String, Object> order : orders) {
                Long orderId = asLong(order.get("id"));
                AdOrderPricingSnapshot snapshot = snapshotForLegacyOrder(
                        asInt(order.get("algo_type")), asLong(order.get("algo_id")),
                        asInt(order.get("channel")), asInt(order.get("target_type")));
                if (orderId == null) {
                    throw new IllegalStateException("存量訂單缺少主鍵，無法凍結成交定價快照");
                }
                if (snapshot == null) {
                    // 定价已不可查：标待核验，由退款侧拒绝自动处理并转人工，绝不按 0 手续费放行
                    jdbcTemplate.update("UPDATE biz_ad_order SET snapshot_source = ? WHERE id = ?",
                            AdOrderPricingSnapshot.SOURCE_UNVERIFIED, orderId);
                    unverified++;
                    continue;
                }
                jdbcTemplate.update("UPDATE biz_ad_order SET pricing_type = ?, pricing_id = ?, pricing_no = ?,"
                                + " algorithm_ref_id = ?, pricing_snapshot = ?, snapshot_source = ? WHERE id = ?",
                        snapshot.pricingType(), snapshot.pricingId(), snapshot.pricingNo(), snapshot.algoId(),
                        snapshot.encode(), AdOrderPricingSnapshot.SOURCE_BACKFILL, orderId);
                frozen++;
            }
        } while (fetched == SNAPSHOT_BACKFILL_BATCH);
        log.info("存量訂單成交定價快照凍結完成: 冻结 {} 筆, 待人工核驗 {} 筆", frozen, unverified);
    }

    /**
     * 回填后置校验：未终态、非新店订单必须都有快照来源标记。
     * <p>仍有未冻结行说明回填没跑完或有链路漏写，抛异常使版本不被记录、下次启动续跑；
     * 绝不能让“迁移记成功但订单没快照”再次发生。
     */
    private void verifyOrderPricingSnapshotBackfill() {
        Integer remaining = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_ad_order WHERE snapshot_source IS NULL"
                        + " AND status IN (1, 2, 3) AND deleted = 0 AND algo_type <> 2",
                Integer.class);
        if (remaining != null && remaining > 0) {
            throw new IllegalStateException("仍有 " + remaining + " 筆在途訂單未凍結成交定價快照");
        }
        // 来源分布留一条可审计摘要：上线后财务要按它核对「待人工核验」有多少单要处理
        List<Map<String, Object>> distribution = jdbcTemplate.queryForList(
                "SELECT snapshot_source, COUNT(*) AS order_count FROM biz_ad_order"
                        + " WHERE status IN (1, 2, 3) AND deleted = 0 AND algo_type <> 2"
                        + " GROUP BY snapshot_source ORDER BY snapshot_source");
        log.info("存量訂單成交定價快照凍結校驗通過: 在途訂單来源分布 {}", distribution);
    }

    /**
     * 按 algo_type 定位存量订单当时的定价行并构造快照；查不到返回 null（转待核验）。
     * <p>每个分支都是字面 SQL（表名/列名不拼接变量），参数全部走 ? 绑定；
     * 故意不加 {@code deleted = 0}，已删除的定价行也要能冻结。
     */
    private AdOrderPricingSnapshot snapshotForLegacyOrder(Integer algoType, Long algoRef, Integer channel,
                                                          Integer orderTargetType) {
        if (algoType == null || algoRef == null) {
            return null;
        }
        Map<String, Object> row = switch (algoType) {
            case 1 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                    + " target_type, discount_tiers, slot_discounts, NULL AS refund_fee_percent"
                    + " FROM biz_ad_pricing_star WHERE algo_id = ? AND channel = ? ORDER BY id DESC LIMIT 1",
                    algoRef, channel);
            case 3 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                    + " NULL AS target_type, discount_tiers, NULL AS slot_discounts, NULL AS refund_fee_percent"
                    + " FROM biz_ad_pricing_revive WHERE algo_id = ? AND channel = ? ORDER BY id DESC LIMIT 1",
                    algoRef, channel);
            case 5 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                    + " NULL AS target_type, discount_tiers, NULL AS slot_discounts, NULL AS refund_fee_percent"
                    + " FROM biz_ad_pricing_hot WHERE id = ? LIMIT 1", algoRef);
            case 13 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                    + " NULL AS target_type, NULL AS discount_tiers, NULL AS slot_discounts, NULL AS refund_fee_percent"
                    + " FROM biz_ad_pricing_signboard WHERE id = ? LIMIT 1", algoRef);
            case 15 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, NULL AS cancel_fee_tiers,"
                    + " biz_channel AS channel, NULL AS target_type, NULL AS discount_tiers,"
                    + " NULL AS slot_discounts, refund_fee_percent"
                    + " FROM biz_ad_pricing_traffic WHERE id = ? LIMIT 1", algoRef);
            case 16 -> firstRow("SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                    + " NULL AS target_type, NULL AS discount_tiers, NULL AS slot_discounts, NULL AS refund_fee_percent"
                    + " FROM biz_ad_pricing_timeslot WHERE id = ? LIMIT 1", algoRef);
            default -> null;
        };
        // 星星/盘活按「算法+頻道」查不到且订单频道为空时（早期单条定价口径），退回该算法最新一条
        if (row == null && channel == null && (algoType == 1 || algoType == 3)) {
            row = firstRow(algoType == 1
                    ? "SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                      + " target_type, discount_tiers, slot_discounts, NULL AS refund_fee_percent"
                      + " FROM biz_ad_pricing_star WHERE algo_id = ? ORDER BY id DESC LIMIT 1"
                    : "SELECT id, pricing_no, algo_id, refund_enabled, cancel_fee_tiers, channel,"
                      + " NULL AS target_type, discount_tiers, NULL AS slot_discounts, NULL AS refund_fee_percent"
                      + " FROM biz_ad_pricing_revive WHERE algo_id = ? ORDER BY id DESC LIMIT 1",
                    algoRef);
        }
        if (row == null) {
            return null;
        }
        Integer pricingTargetType = asInt(row.get("target_type"));
        return new AdOrderPricingSnapshot(AdOrderPricingSnapshot.SCHEMA_VERSION, algoType,
                asLong(row.get("id")), asText(row.get("pricing_no")), asLong(row.get("algo_id")),
                asInt(row.get("channel")), pricingTargetType != null ? pricingTargetType : orderTargetType,
                asInt(row.get("refund_enabled")), asText(row.get("cancel_fee_tiers")),
                asText(row.get("discount_tiers")), asText(row.get("slot_discounts")),
                asInt(row.get("refund_fee_percent")),
                // 存量回填不取当前定价的广告名称：那等于用今天的名称描述历史订单，界面展示「—」更诚实
                null,
                // v3 退款策略四字段：存量冻结单按旧语义回放，NULL 使引擎走逐日梯度分支
                null, null, null, null);
    }

    /** 取查询结果首行；无行返回 null。表名与列名均为方法内字面量，参数走 ? 绑定。 */
    private Map<String, Object> firstRow(String sql, Object... args) {
        List<Map<String, Object>> rows = jdbcTemplate.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private static Integer asInt(Object value) {
        return value instanceof Number number ? number.intValue() : null;
    }

    private static Long asLong(Object value) {
        return value instanceof Number number ? number.longValue() : null;
    }

    private static String asText(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    /** 表存在性检查（供结构后置校验使用）。 */
    private boolean tableExists(String table) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES WHERE table_schema = DATABASE() AND table_name = ?",
                Integer.class, table);
        return count != null && count > 0;
    }

    /** 351: 团购商品目录表建表自愈 + 表空时写入一次样例种子（种子不重播，上下架走数据变更）。 */
    private void ensureGroupbuyProductCatalog() {
        for (ContractSpec contract : LegacyCoreContracts.groupbuyProductCatalogContracts()) {
            if (contract.createTableIfMissing() != null) {
                jdbcTemplate.execute(contract.createTableIfMissing());
            }
        }
        Integer existing = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_product", Integer.class);
        if (existing != null && existing > 0) {
            return;
        }
        jdbcTemplate.update("INSERT IGNORE INTO biz_groupbuy_product (product_code, product_name, brand,"
                + " group_code, group_name, category_code, category_name, channel, price, origin_price,"
                + " monthly_sales, stock, image, enabled, created_by, updated_by) VALUES"
                + " ('GD9001','【火鍋】雙人海鮮火鍋套餐（含飲品任選）','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_set','套餐','groupBuy',299,458,560,88,'🍲',1,'系統','系統')"
                + ",('GD9002','【19店通用】100元代金券（新花城超級市場）【新】','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_voucher','代金券','groupBuy',97,100,242,NULL,'🎫',1,'系統','系統')"
                + ",('GD9003','招牌暴打檸檬茶(中杯)','mFood','GRP0002','M美食茶飲集團（样例）','pc_drink','飲品','groupBuy',26.1,29,1196,200,'🧋',1,'系統','系統')"
                + ",('GD9004','五星酒店自助晚餐·雙人套餐（含酒水暢飲·週末節假日通用·限時特惠搶購價）','flashBee','GRP0003','澳門酒店餐飲集團（样例）','pc_buffet','自助餐','groupBuy',599,899,320,12,'🍽️',1,'系統','系統')"
                + ",('GD9005','【已下架】下午茶套餐(失效示例)','flashBee','GRP0001','閃蜂餐飲集團（样例）','pc_set','套餐','groupBuy',88,128,0,0,'🍰',0,'系統','系統')"
                + ",('GD9006','烤糖粉粿奶茶(中杯)','mFood','GRP0002','M美食茶飲集團（样例）','pc_drink','飲品','groupBuy',26.1,29,630,150,'🧋',1,'系統','系統')");
        log.info("团购商品目录样例种子写入完成");
    }

    /** 团购商品目录表后置校验：表与关键列就绪，否则抛异常使 applyOnce 不记版本。 */
    private void verifyGroupbuyProductCatalog() {
        if (!tableExists("biz_groupbuy_product")) {
            throw new IllegalStateException("团购商品目录表未就緒: biz_groupbuy_product");
        }
        for (String column : List.of("product_code", "group_code", "brand", "enabled", "price")) {
            if (!columnExists("biz_groupbuy_product", column)) {
                throw new IllegalStateException("团购商品目录列未就緒: biz_groupbuy_product." + column);
            }
        }
        log.info("团购商品目录表就绪");
    }

    /**
     * 355: 团购商品主数据（商品管理菜单）：目录表扩列 + 可售门店绑定表 + 归属列改可空 + TG 商品ID发号规则种子。
     * <p>未绑定可售门店的新商品尚无集团/品牌/类目归属，对应列改为可空；
     * 商品ID由服务端走 BizSeqService 发号，不信任前端传值。
     */
    private void ensureGroupbuyProductMaster() {
        for (ContractSpec contract : LegacyCoreContracts.groupbuyProductMasterContracts()) {
            if (contract.createTableIfMissing() != null) {
                jdbcTemplate.execute(contract.createTableIfMissing());
            }
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
        // 归属列改可空（幂等：先查 IS_NULLABLE）：新商品在绑定可售门店前允许无集团/品牌/类目
        modifyColumnNullableIfNotNull("biz_groupbuy_product", "group_code",
                "VARCHAR(64) NULL COMMENT '归属集团编码（可售门店绑定后由门店主数据反推；未绑定为 NULL）'" );
        modifyColumnNullableIfNotNull("biz_groupbuy_product", "group_name",
                "VARCHAR(128) NULL COMMENT '归属集团名称快照（服务端从集团主数据覆盖）'");
        modifyColumnNullableIfNotNull("biz_groupbuy_product", "brand",
                "VARCHAR(32) NULL COMMENT '品牌: flashBee/mFood/flashBee,mFood（可售门店绑定后由门店品牌反推，逗号分隔）'");
        modifyColumnNullableIfNotNull("biz_groupbuy_product", "category_code",
                "VARCHAR(32) NULL COMMENT '商品分类编码（未配置为 NULL）'");
        // 商品图片列扩容：原 emoji 16 字符→URL 255 字符（幂等：先查 CHARACTER_MAXIMUM_LENGTH）
        Integer imageLen = jdbcTemplate.queryForObject(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns"
                        + " WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_product' AND column_name = 'image'",
                Integer.class);
        if (imageLen != null && imageLen < 255) {
            jdbcTemplate.execute("ALTER TABLE biz_groupbuy_product MODIFY COLUMN image VARCHAR(255) DEFAULT NULL"
                    + " COMMENT '商品图片（URL 或 emoji）'");
            log.info("已将 biz_groupbuy_product.image 扩容至 VARCHAR(255)");
        }
        seedGroupbuyProductSeqRule();
    }

    /** 列当前为 NOT NULL 时才执行 MODIFY 改可空；已可空则跳过，不重复审表 */
    private void modifyColumnNullableIfNotNull(String table, String column, String definition) {
        Integer nullable = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()"
                        + " AND table_name = ? AND column_name = ? AND is_nullable = 'YES'",
                Integer.class, table, column);
        if (nullable != null && nullable > 0) {
            return;
        }
        jdbcTemplate.execute("ALTER TABLE " + table + " MODIFY COLUMN " + column + " " + definition);
        log.info("已将 {}.{} 改为可空（商品未绑定可售门店前允许无归属）", table, column);
    }

    /** 商品ID发号规则种子（TG + YYYYMMDD + 8位）：只刷规则元数据，不动 sys_biz_seq 流水水位 */
    private void seedGroupbuyProductSeqRule() {
        jdbcTemplate.update(
                "INSERT INTO sys_biz_seq_rule "
                        + "(rule_key, rule_name, biz_menu, prefix, date_format, seq_length, seq_start, status, remark) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) "
                        + "ON DUPLICATE KEY UPDATE "
                        + "rule_name = VALUES(rule_name), biz_menu = VALUES(biz_menu), "
                        + "prefix = VALUES(prefix), date_format = VALUES(date_format), "
                        + "seq_length = VALUES(seq_length), seq_start = VALUES(seq_start), "
                        + "remark = VALUES(remark), status = VALUES(status)",
                BizSeqService.RULE_GROUPBUY_PRODUCT, "團購商品ID", "到店業務(團購)-商品管理",
                "TG", "YYYYMMDD", 8, 1, 1,
                "{prefix} + YYYYMMDD + {n}位自增序號（服务端发号，不可手填）");
        bizSeqService.refreshRules();
    }

    /** 355 后置校验：扩列/绑定表/归属列可空/发号规则就绪，否则抛异常使 applyOnce 不记版本、下次启动重试 */
    private void verifyGroupbuyProductMaster() {
        for (ContractSpec contract : LegacyCoreContracts.groupbuyProductMasterContracts()) {
            if (!tableExists(contract.table())) {
                throw new IllegalStateException("团购商品主数据表未就緒: " + contract.table());
            }
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("团购商品主数据列未就緒: " + contract.table() + "." + column.column());
                }
            }
        }
        for (String column : List.of("group_code", "group_name", "brand", "category_code")) {
            Integer nullable = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()"
                            + " AND table_name = 'biz_groupbuy_product' AND column_name = ? AND is_nullable = 'YES'",
                    Integer.class, column);
            if (nullable == null || nullable == 0) {
                throw new IllegalStateException("团购商品归属列未改可空: biz_groupbuy_product." + column);
            }
        }
        Integer imageLen = jdbcTemplate.queryForObject(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns"
                        + " WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_product' AND column_name = 'image'",
                Integer.class);
        if (imageLen == null || imageLen < 255) {
            throw new IllegalStateException("商品图片列未扩容: biz_groupbuy_product.image 应至少 VARCHAR(255)");
        }
        Integer rule = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM sys_biz_seq_rule WHERE rule_key = ? AND status = 1",
                Integer.class, BizSeqService.RULE_GROUPBUY_PRODUCT);
        if (rule == null || rule == 0) {
            throw new IllegalStateException("商品ID发号规则未就绪: " + BizSeqService.RULE_GROUPBUY_PRODUCT);
        }
        log.info("团购商品主数据结构与发号规则就绪");
    }

    /** 352: 多商品订单结构：明细行商品归属列 + 主表子行数 + 明细商品索引（幂等补建）。 */
    private void ensureStarItemProductColumns() {
        for (ContractSpec contract : LegacyCoreContracts.starItemProductColsContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                addColumnIfAbsent(contract.table(), column.column(), column.addColumnDdl());
            }
        }
        Integer indexCount = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE table_schema = DATABASE()"
                        + " AND table_name = 'biz_ad_order_item_star' AND index_name = 'idx_star_item_product'",
                Integer.class);
        if (indexCount == null || indexCount == 0) {
            jdbcTemplate.execute("ALTER TABLE biz_ad_order_item_star ADD KEY idx_star_item_product (product_id)");
            log.info("已为 biz_ad_order_item_star 补建 idx_star_item_product 索引");
        }
    }

    /** 多商品订单结构后置校验：缺列即抛异常使 applyOnce 不记版本、下次启动重试。 */
    private void verifyStarItemProductColumns() {
        for (ContractSpec contract : LegacyCoreContracts.starItemProductColsContracts()) {
            for (ContractSpec.ColumnSpec column : contract.requiredColumns()) {
                if (!columnExists(contract.table(), column.column())) {
                    throw new IllegalStateException("多商品訂單結構列未就緒: " + contract.table() + "." + column.column());
                }
            }
        }
        log.info("多商品訂單明細商品列與主表子數列就緒");
    }

    /** 列存在性检查（供结构后置校验使用）。 */
    private boolean columnExists(String table, String column) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE()"
                        + " AND table_name = ? AND column_name = ?",
                Integer.class, table, column);
        return count != null && count > 0;
    }

    /**
     * 358: 可售门店跨集团——group_code/group_name 改为逗号多值快照（与 brand 同口径），列宽扩容。
     * 参考 SQL: sql/358_groupbuy_product_multi_group.sql
     */
    private void ensureGroupbuyProductMultiGroup() {
        widenColumnIfNarrower("biz_groupbuy_product", "group_code", 255,
                "ALTER TABLE biz_groupbuy_product MODIFY COLUMN group_code VARCHAR(255) NULL"
                        + " COMMENT '归属集团编码（可售门店反推，多集团逗号分隔；未绑定为 NULL）'");
        widenColumnIfNarrower("biz_groupbuy_product", "group_name", 512,
                "ALTER TABLE biz_groupbuy_product MODIFY COLUMN group_name VARCHAR(512) NULL"
                        + " COMMENT '归属集团名称快照（多集团逗号分隔，服务端从集团主数据覆盖）'");
    }

    /** 列宽不足目标值时才 MODIFY 扩宽（幂等：先查 CHARACTER_MAXIMUM_LENGTH，失败不吞异常） */
    private void widenColumnIfNarrower(String table, String column, int minLength, String ddl) {
        Integer length = jdbcTemplate.queryForObject(
                "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns"
                        + " WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?",
                Integer.class, table, column);
        if (length != null && length < minLength) {
            jdbcTemplate.execute(ddl);
            log.info("已扩容 {}.{} 至至少 {} 字符", table, column, minLength);
        }
    }

    /** 358 后置校验：两列宽度就绪，否则抛异常使 applyOnce 不记版本、下次启动重试 */
    private void verifyGroupbuyProductMultiGroup() {
        String[][] targets = {{"group_code", "255"}, {"group_name", "512"}};
        for (String[] target : targets) {
            Integer length = jdbcTemplate.queryForObject(
                    "SELECT CHARACTER_MAXIMUM_LENGTH FROM information_schema.columns"
                            + " WHERE table_schema = DATABASE() AND table_name = 'biz_groupbuy_product' AND column_name = ?",
                    Integer.class, target[0]);
            if (length == null || length < Integer.parseInt(target[1])) {
                throw new IllegalStateException("团购商品归属列未扩容: biz_groupbuy_product." + target[0]);
            }
        }
        log.info("团购商品多集团归属列扩容就绪");
    }

    /**
     * 359: 商品类目树建表 + 数据驱动种子：从 biz_groupbuy_product 现存非空 category_code/name 去重派生顶层类目。
     * 不虚构业务分类：种子只覆盖库里已经存在并被商品引用的类目；INSERT IGNORE 幂等且后续启动不重播。
     * 参考 SQL: sql/359_groupbuy_category_tree.sql
     */
    private void ensureGroupbuyCategoryTree() {
        for (ContractSpec contract : LegacyCoreContracts.groupbuyCategoryTreeContracts()) {
            if (contract.createTableIfMissing() != null) {
                jdbcTemplate.execute(contract.createTableIfMissing());
            }
        }
        int seeded = jdbcTemplate.update(
                "INSERT IGNORE INTO biz_groupbuy_category "
                        + "(category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by) "
                        + "SELECT DISTINCT p.category_code, p.category_name, 0, 1, 1, 1, '系统', '系统' "
                        + "FROM biz_groupbuy_product p "
                        + "WHERE p.deleted = 0 AND p.category_code IS NOT NULL AND p.category_name IS NOT NULL");
        log.info("商品类目树种子完成（从现存商品类目编码派生，新增 {} 行）", seeded);
    }

    /** 359 后置校验：表就绪且商品引用的每个类目编码都能在类目树找到（引用完整性） */
    private void verifyGroupbuyCategoryTree() {
        if (!tableExists("biz_groupbuy_category")) {
            throw new IllegalStateException("商品类目树表未就绪: biz_groupbuy_category");
        }
        Integer orphan = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_product p "
                        + "WHERE p.deleted = 0 AND p.category_code IS NOT NULL "
                        + "AND NOT EXISTS (SELECT 1 FROM biz_groupbuy_category c "
                        + "WHERE c.category_code = p.category_code AND c.deleted = 0)",
                Integer.class);
        if (orphan != null && orphan > 0) {
            throw new IllegalStateException("商品类目编码未全部落入类目树，孤儿数: " + orphan);
        }
        log.info("商品类目树与引用完整性就绪");
    }

    /**
     * 商品类目参数值定版（用户 2026-12-02 截图口径）：[0] 一级类目名，[1] 二级类目名单（顿号分隔）。
     * 编码规则 gcNN / gcNNnn，顺序与截图一致；三级暂无，后续由类目维护或数据变更追加。
     */
    private static final String[][] GROUPBUY_CATEGORY_TAXONOMY = {
        {"火鍋烤肉", "川渝火鍋、潮汕牛肉火鍋、椰子雞火鍋、海鮮火鍋、燒烤、烤魚、烤肉"},
        {"甜品飲品", "咖啡奶茶、檸檬茶果汁、糖水甜品、涼茶、冰激淋、果汁、麵包蛋糕"},
        {"地方菜系", "粵菜、潮汕菜、川湘菜、東北菜、台灣/客家菜、上海菜、雲南菜、私房菜、北京菜"},
        {"異國料理", "葡國菜、日本料理、韓國料理、泰國菜、越南菜、印度菜、西餐、披薩意麵、沙律輕食"},
        {"快餐小食", "漢堡薯條、炸雞炸串、包子粥點、麻辣燙、螺螄粉、煲仔飯、海南雞飯、燒味滷味、街頭小食"},
        {"粥粉麵飯", "潮式粉麵、過橋米線、酸辣粉、粉麵、飯類、粥品、餃子餛飩"},
        {"自助餐", "海鮮自助、火鍋自助、烤肉自助、自助餐"},
        {"生活服務", "超市便利、手信零食、寵物寄養、醫藥健康、家政服務、乾洗服務、維修服務、DIY、鮮花禮品"},
        {"休閒娛樂", "親子娛樂、酒吧KTV、旅遊門票、文化藝術"},
        {"美容美髮", "美髮造型、美睫美甲、養生護理、醫美整形、瑜伽舞蹈"},
    };

    /**
     * 360: 按用户截图参数值重建类目树：10 个一级 + 70 个二级，INSERT IGNORE 幂等可重跑；
     * 同时停用 359 派生的 4 个旧种子（pc_set/pc_voucher/pc_drink/pc_buffet，status=0 保留行：
     * 存量商品列表展示走行内名称快照，不受影响），级联选项与截图口径一致。
     */
    private void ensureGroupbuyCategoryTaxonomy() {
        for (int i = 0; i < GROUPBUY_CATEGORY_TAXONOMY.length; i++) {
            String parentCode = String.format("gc%02d", i + 1);
            jdbcTemplate.update(
                    "INSERT IGNORE INTO biz_groupbuy_category "
                            + "(category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by) "
                            + "VALUES (?, ?, 0, 1, ?, 1, '系统', '系统')",
                    parentCode, GROUPBUY_CATEGORY_TAXONOMY[i][0], i + 1);
            Long parentId = jdbcTemplate.queryForObject(
                    "SELECT id FROM biz_groupbuy_category WHERE category_code = ? AND deleted = 0",
                    Long.class, parentCode);
            String[] children = GROUPBUY_CATEGORY_TAXONOMY[i][1].split("、");
            for (int j = 0; j < children.length; j++) {
                jdbcTemplate.update(
                        "INSERT IGNORE INTO biz_groupbuy_category "
                                + "(category_code, category_name, parent_id, level, sort_order, status, created_by, updated_by) "
                                + "VALUES (?, ?, ?, 2, ?, 1, '系统', '系统')",
                        parentCode + String.format("%02d", j + 1), children[j].trim(), parentId, j + 1);
            }
        }
        int retired = jdbcTemplate.update(
                "UPDATE biz_groupbuy_category SET status = 0 "
                        + "WHERE category_code IN ('pc_set', 'pc_voucher', 'pc_drink', 'pc_buffet') "
                        + "AND deleted = 0 AND status = 1");
        log.info("商品类目参数值定版完成：一级 {} 个，旧种子停用 {} 行", GROUPBUY_CATEGORY_TAXONOMY.length, retired);
    }

    /** 360 后置校验：启用中的一级/二级数量与截图一致，旧种子已全部停用，无挂在停用/缺失父级下的启用子节点 */
    private void verifyGroupbuyCategoryTaxonomy() {
        Integer level1 = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_category WHERE level = 1 AND status = 1 AND deleted = 0",
                Integer.class);
        Integer level2 = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_category WHERE level = 2 AND status = 1 AND deleted = 0",
                Integer.class);
        if (level1 == null || level1 != GROUPBUY_CATEGORY_TAXONOMY.length) {
            throw new IllegalStateException("启用一级类目数应为 " + GROUPBUY_CATEGORY_TAXONOMY.length + "，实际: " + level1);
        }
        int expectedLevel2 = Arrays.stream(GROUPBUY_CATEGORY_TAXONOMY)
                .mapToInt(row -> row[1].split("、").length).sum();
        if (level2 == null || level2 != expectedLevel2) {
            throw new IllegalStateException("启用二级类目数应为 " + expectedLevel2 + "，实际: " + level2);
        }
        Integer retiredActive = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_category WHERE category_code IN ('pc_set', 'pc_voucher', 'pc_drink', 'pc_buffet') "
                        + "AND deleted = 0 AND status = 1",
                Integer.class);
        if (retiredActive != null && retiredActive > 0) {
            throw new IllegalStateException("旧种子类目未全部停用，仍在启用数: " + retiredActive);
        }
        Integer orphanChild = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_groupbuy_category c "
                        + "WHERE c.level = 2 AND c.status = 1 AND c.deleted = 0 "
                        + "AND NOT EXISTS (SELECT 1 FROM biz_groupbuy_category p "
                        + "WHERE p.id = c.parent_id AND p.status = 1 AND p.deleted = 0)",
                Integer.class);
        if (orphanChild != null && orphanChild > 0) {
            throw new IllegalStateException("存在挂在停用/缺失父级下的启用子类目，数: " + orphanChild);
        }
        log.info("商品类目参数值定版就绪：一级 {}，二级 {}", level1, level2);
    }

    /** 广告展示配置表（卡片级：广告类型 × 频道）：CREATE TABLE IF NOT EXISTS 幂等；未登记记录按可售处理，无需种子 */
    private void ensureAdDisplayConfigTable() {
        jdbcTemplate.execute(
                "CREATE TABLE IF NOT EXISTS biz_ad_display_config ("
                + "id             BIGINT       PRIMARY KEY AUTO_INCREMENT COMMENT '主鍵ID', "
                + "algo_type      INT          NOT NULL                   COMMENT '廣告類型（與前端 AlgorithmType 一致）', "
                + "channel        INT          NOT NULL                   COMMENT '業務頻道: 1=外賣到家 2=團購到店', "
                + "sales_enabled  TINYINT      NOT NULL DEFAULT 1         COMMENT '銷售總開關: 1=可售 0=停售', "
                + "cover_img      VARCHAR(128) DEFAULT NULL               COMMENT '廣告封面圖 object_key', "
                + "intro_img      VARCHAR(128) DEFAULT NULL               COMMENT '廣告介紹圖 object_key', "
                + "example_img    VARCHAR(128) DEFAULT NULL               COMMENT '廣告示例圖 object_key', "
                + "slogan         VARCHAR(64)  DEFAULT NULL               COMMENT '廣告宣傳語（≤20 字）', "
                + "updated_by     VARCHAR(64)  DEFAULT NULL               COMMENT '最後修改人', "
                + "created_at     DATETIME     DEFAULT CURRENT_TIMESTAMP  COMMENT '創建時間', "
                + "updated_at     DATETIME     DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新時間', "
                + "UNIQUE KEY uk_ad_display_algo_channel (algo_type, channel)"
                + ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='廣告展示配置（卡片級：廣告類型×頻道）'");
    }

    /**
     * 后置校验：整表列一次查全（空回调查询）。缺表或缺列都会抛错，applyOnce 因此不会误记成功；
     * 不用 INFORMATION_SCHEMA + DATABASE() 探测（该写法在 H2 下恒为 0，见迁移踩坑记录）。
     */
    private void verifyAdDisplayConfigTable() {
        jdbcTemplate.query("SELECT id, algo_type, channel, sales_enabled, cover_img, intro_img, example_img, slogan, updated_by, "
                + "created_at, updated_at FROM biz_ad_display_config WHERE 1=0", rs -> { });
        log.info("廣告展示配置表就緒");
    }

    /**
     * 广告展示配置补品牌列，并把唯一键升级为（广告类型×频道×品牌）。
     * <p>旧记录 brand=NULL，继续充当全品牌兜底；MySQL 与 H2 的索引语法差异通过容错降级处理，
     * 后置校验至少保证应用读写所需的 brand 列存在。</p>
     */
    private void ensureAdDisplayConfigBrand() {
        try {
            jdbcTemplate.execute("ALTER TABLE biz_ad_display_config ADD COLUMN brand VARCHAR(32) DEFAULT NULL"
                    + " COMMENT '品牌：NULL=全品牌兜底，flashBee/mFood=品牌覆盖' AFTER channel");
        } catch (Exception e) {
            if (!isDuplicateColumnError(e)) {
                throw e;
            }
        }
        try {
            jdbcTemplate.execute("ALTER TABLE biz_ad_display_config DROP INDEX uk_ad_display_algo_channel");
        } catch (Exception e) {
            log.debug("廣告展示配置舊唯一鍵不存在或已刪除: {}", e.getMessage());
        }
        try {
            jdbcTemplate.execute("ALTER TABLE biz_ad_display_config ADD UNIQUE KEY uk_ad_display_algo_channel_brand"
                    + " (algo_type, channel, brand)");
        } catch (Exception e) {
            log.warn("廣告展示配置品牌唯一鍵升級未完成: {}", e.getMessage());
        }
    }

    private void verifyAdDisplayConfigBrand() {
        jdbcTemplate.query("SELECT id, algo_type, channel, brand, sales_enabled, cover_img, intro_img, example_img, slogan, updated_by, "
                + "created_at, updated_at FROM biz_ad_display_config WHERE 1=0", rs -> { });
        log.info("廣告展示配置品牌維度就緒");
    }

    private static boolean isDuplicateColumnError(Exception e) {
        Throwable current = e;
        while (current != null) {
            String message = current.getMessage();
            if (message != null && (message.contains("Duplicate column") || message.contains("already exists"))) {
                return true;
            }
            current = current.getCause();
        }
        return false;
    }
}
