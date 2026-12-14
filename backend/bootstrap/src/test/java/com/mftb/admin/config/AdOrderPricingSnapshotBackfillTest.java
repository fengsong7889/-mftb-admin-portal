/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.config.migration.MigrationLock;
import com.mftb.admin.service.support.AdOrderPricingSnapshot;
import com.mftb.admin.util.BizSeqService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;

/**
 * 存量在途订单成交定价快照冻结迁移（adpromo:order_pricing_snapshot_backfill:v1）。
 * <p>
 * 回填是「一次性冻结」的唯一执行点，也是最容易把历史订单做错的地方：
 * <ol>
 *   <li>{@code algo_id} 语义按类型分派——星星(1)/盘活(3) 存算法主键要按「算法+頻道」查定价，
 *       人气商家(5)/金字招牌(13)/投流(15)/时段推荐(16) 存的是定价配置主键，绝不能统一解释；</li>
 *   <li>定价查询必须含逻辑删除行——「定价已被删除」恰恰是最需要冻结的场景，跳过它们会把订单
 *       留成无快照，退款只能转人工；</li>
 *   <li>查不到定价要标 {@code snapshot_source=3 待核验}，由退款侧拒绝自动处理，
 *       绝不留空让退款回退成「按 0 手续费全额退」；</li>
 *   <li>已终态（已退款/已取消）与新店广告不回溯，重跑幂等。</li>
 * </ol>
 * 用 H2（MySQL 兼容模式）跑真实 SQL，避免 mock 把分派条件一起 mock 掉而失去回归意义。
 */
@DisplayName("存量訂單成交定價快照凍結遷移")
class AdOrderPricingSnapshotBackfillTest {

    private JdbcTemplate jdbc;
    private AdPromotionDataInitializer initializer;

    @BeforeEach
    void setUp() {
        jdbc = new JdbcTemplate(new DriverManagerDataSource(
                "jdbc:h2:mem:order_snapshot_" + UUID.randomUUID()
                        + ";MODE=MySQL;DATABASE_TO_UPPER=FALSE;DB_CLOSE_DELAY=-1", "sa", ""));
        jdbc.execute("CREATE TABLE biz_ad_order (id BIGINT PRIMARY KEY, algo_type INT, algo_id BIGINT,"
                + " channel INT, target_type INT, status INT, deleted INT NOT NULL DEFAULT 0,"
                + " pricing_type INT, pricing_id BIGINT, pricing_no VARCHAR(32), algorithm_ref_id BIGINT,"
                + " pricing_snapshot TEXT, snapshot_source INT)");
        jdbc.execute("CREATE TABLE biz_ad_pricing_star (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, channel INT, target_type INT, refund_enabled INT,"
                + " cancel_fee_tiers VARCHAR(1000), discount_tiers VARCHAR(1000), slot_discounts VARCHAR(1000))");
        jdbc.execute("CREATE TABLE biz_ad_pricing_revive (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, channel INT, refund_enabled INT,"
                + " cancel_fee_tiers VARCHAR(1000), discount_tiers VARCHAR(1000))");
        jdbc.execute("CREATE TABLE biz_ad_pricing_hot (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, channel INT, refund_enabled INT,"
                + " cancel_fee_tiers VARCHAR(1000), discount_tiers VARCHAR(1000))");
        jdbc.execute("CREATE TABLE biz_ad_pricing_signboard (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, channel INT, refund_enabled INT, cancel_fee_tiers VARCHAR(1000))");
        jdbc.execute("CREATE TABLE biz_ad_pricing_traffic (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, biz_channel INT, refund_enabled INT, refund_fee_percent INT)");
        jdbc.execute("CREATE TABLE biz_ad_pricing_timeslot (id BIGINT PRIMARY KEY, pricing_no VARCHAR(32),"
                + " algo_id BIGINT, channel INT, refund_enabled INT, cancel_fee_tiers VARCHAR(1000))");
        initializer = new AdPromotionDataInitializer(jdbc, mock(SchemaVersionTracker.class),
                mock(MigrationLock.class), mock(BizSeqService.class));
    }

    private void backfill() {
        ReflectionTestUtils.invokeMethod(initializer, "backfillOrderPricingSnapshot");
    }

    private Map<String, Object> row(long orderId) {
        List<Map<String, Object>> rows = jdbc.queryForList("SELECT * FROM biz_ad_order WHERE id = ?", orderId);
        assertTrue(rows.size() == 1, "訂單不存在: " + orderId);
        return rows.get(0);
    }

    private static boolean frozen(Map<String, Object> row) {
        return row.get("snapshot_source") != null;
    }

    @Test
    @DisplayName("星星在途單按「算法+頻道」凍結定價配置，引用列與快照一併寫入")
    void starOrderFreezesPricingResolvedByAlgorithmAndChannel() {
        // 同算法另一頻道有一條干擾定價：只按 algo_id 查会取错配置（频道折扣档位不同）
        jdbc.update("INSERT INTO biz_ad_pricing_star (id, pricing_no, algo_id, channel, target_type, refund_enabled,"
                + " cancel_fee_tiers, discount_tiers, slot_discounts) VALUES"
                + " (12,'DJWD20261201001',101,2,1,1,'[{\"remainDays\":1,\"ratio\":99}]','[]','[]')");
        jdbc.update("INSERT INTO biz_ad_pricing_star (id, pricing_no, algo_id, channel, target_type, refund_enabled,"
                + " cancel_fee_tiers, discount_tiers, slot_discounts) VALUES"
                + " (11,'DJWD20261201000',101,4,2,1,'[{\"remainDays\":3,\"ratio\":20}]',"
                + "'[{\"minSlots\":3,\"discount\":90}]','[{\"region\":1,\"fullDay\":80}]')");
        insertOrder(501L, 1, 101L, 4, 2, 2);

        backfill();

        Map<String, Object> order = row(501L);
        assertEquals(AdOrderPricingSnapshot.SOURCE_BACKFILL, order.get("snapshot_source"));
        assertEquals(AdOrderPricingSnapshot.PRICING_TYPE_STAR, order.get("pricing_type"));
        assertEquals(11L, order.get("pricing_id"));
        assertEquals("DJWD20261201000", order.get("pricing_no"));
        // 星星的 algo_id 是算法主键，明确落到 algorithm_ref_id，不与 pricing_id 混用
        assertEquals(101L, order.get("algorithm_ref_id"));
        AdOrderPricingSnapshot snapshot = AdOrderPricingSnapshot.parse((String) order.get("pricing_snapshot"))
                .orElseThrow(() -> new AssertionError("回填後快照仍不可解析: " + order.get("pricing_snapshot")));
        assertEquals("[{\"remainDays\":3,\"ratio\":20}]", snapshot.cancelFeeTiers());
        assertEquals("[{\"minSlots\":3,\"discount\":90}]", snapshot.discountTiers());
        assertEquals("[{\"region\":1,\"fullDay\":80}]", snapshot.slotDiscounts());
        assertEquals(4, snapshot.channel());
    }

    @Test
    @DisplayName("定价已逻辑删除仍冻结成功：删除定价不得让旧单退化成无成交依据")
    void deletedPricingRowIsStillFrozen() {
        // 人气商家已解耦：algo_id 存定价配置主键（89 与算法表主键区间重叠）
        jdbc.update("INSERT INTO biz_ad_pricing_hot (id, pricing_no, algo_id, channel, refund_enabled,"
                + " cancel_fee_tiers) VALUES (89,'DJRQ20260813000',7,2,1,'[{\"remainDays\":3,\"ratio\":20}]')");
        insertOrder(502L, 5, 89L, 2, 1, 1);

        backfill();

        Map<String, Object> order = row(502L);
        assertEquals(AdOrderPricingSnapshot.SOURCE_BACKFILL, order.get("snapshot_source"));
        assertEquals(89L, order.get("pricing_id"));
        // 定价行自身的算法绑定被固化到 algorithm_ref_id，与定价主键分列存放不混用
        assertEquals(7L, order.get("algorithm_ref_id"));
        assertTrue(((String) order.get("pricing_snapshot")).contains("remainDays"));
    }

    @Test
    @DisplayName("投流按定价主键取手续费，频道取 biz_channel 原语义")
    void trafficOrderFreezesRefundFeePercentFromBizChannel() {
        jdbc.update("INSERT INTO biz_ad_pricing_traffic (id, pricing_no, algo_id, biz_channel, refund_enabled,"
                + " refund_fee_percent) VALUES (1,'DJTL20261201000',106,2,1,5)");
        insertOrder(503L, 15, 1L, 3, 1, 2);

        backfill();

        AdOrderPricingSnapshot snapshot = AdOrderPricingSnapshot.parse((String) row(503L).get("pricing_snapshot"))
                .orElseThrow();
        assertEquals(2, snapshot.channel(), "投流频道来自 biz_channel，不是订单频道列");
        assertEquals(5, snapshot.refundFeePercent());
        assertNull(snapshot.cancelFeeTiers(), "投流按剩余曝光折算，本就没有取消扣费梯度");
    }

    @Test
    @DisplayName("定价查不到的订单标待核验且不写快照，退款侧据此拒绝自动处理")
    void missingPricingIsMarkedUnverifiedWithoutSnapshot() {
        insertOrder(504L, 13, 999L, 2, 1, 1);

        backfill();

        Map<String, Object> order = row(504L);
        assertEquals(AdOrderPricingSnapshot.SOURCE_UNVERIFIED, order.get("snapshot_source"));
        assertNull(order.get("pricing_snapshot"), "待核验订单不得留下一份来历不明的快照");
    }

    @Test
    @DisplayName("已终态与无独立定价订单不回溯：金额已入账，回溯改写反而是风险")
    void terminalAndNewStoreOrdersAreNotTouched() {
        jdbc.update("INSERT INTO biz_ad_pricing_signboard (id, pricing_no, algo_id, channel, refund_enabled,"
                + " cancel_fee_tiers) VALUES (93,'DJZP20260909000',8,2,1,'[{\"remainDays\":1,\"ratio\":30}]')");
        insertOrder(505L, 13, 93L, 2, 1, 4); // 已退款
        insertOrder(506L, 13, 93L, 2, 1, 5); // 已取消
        insertOrder(507L, 2, 66L, 2, 1, 1);  // 新店广告：无独立定价，退款不读定价
        insertOrder(508L, 13, 93L, 2, 1, 1, 1); // 已逻辑删除的订单

        backfill();

        assertFalse(frozen(row(505L)), "已退款订单不应被回填快照");
        assertFalse(frozen(row(506L)), "已取消订单不应被回填快照");
        assertFalse(frozen(row(507L)), "新店广告不参与快照冻结");
        assertFalse(frozen(row(508L)), "逻辑删除订单不应被回填快照");
    }

    @Test
    @DisplayName("重跑幂等：已冻结的快照不被改后的定价顶掉")
    void rerunDoesNotOverwriteFrozenSnapshot() {
        jdbc.update("INSERT INTO biz_ad_pricing_revive (id, pricing_no, algo_id, channel, refund_enabled,"
                + " cancel_fee_tiers, discount_tiers) VALUES (21,'DJPH20261201000',3,2,1,"
                + "'[{\"remainDays\":3,\"ratio\":20}]','[{\"minDays\":7,\"discount\":95}]')");
        insertOrder(509L, 3, 3L, 2, 1, 2);

        backfill();
        String frozenSnapshot = (String) row(509L).get("pricing_snapshot");
        assertNotNull(frozenSnapshot);
        // 定价随后被改成无梯度：若回填重跑覆盖，历史单就会退化成 0 手续费全额退
        jdbc.update("UPDATE biz_ad_pricing_revive SET cancel_fee_tiers = '[]' WHERE id = 21");

        backfill();

        Map<String, Object> order = row(509L);
        assertEquals(AdOrderPricingSnapshot.SOURCE_BACKFILL, order.get("snapshot_source"));
        assertEquals(frozenSnapshot, order.get("pricing_snapshot"));
    }

    @Test
    @DisplayName("成交时已自持快照的新单不被回填触碰，来源标记不被降级")
    void orderWrittenSnapshotIsNeverRewrittenByBackfill() {
        insertOrder(511L, 1, 101L, 4, 1, 1);
        String placed = new AdOrderPricingSnapshot(AdOrderPricingSnapshot.SCHEMA_VERSION,
                AdOrderPricingSnapshot.PRICING_TYPE_STAR, 11L, "DJWD20261201000", 101L, 4, 1, 1,
                "[{\"remainDays\":3,\"ratio\":100}]", null, null, null, null).encode();
        jdbc.update("UPDATE biz_ad_order SET pricing_snapshot = ?, snapshot_source = 1 WHERE id = 511", placed);

        backfill();

        Map<String, Object> order = row(511L);
        assertEquals(AdOrderPricingSnapshot.SOURCE_ORDER, order.get("snapshot_source"));
        assertEquals(placed, order.get("pricing_snapshot"));
    }

    @Test
    @DisplayName("后置校验能把未冻结的在途订单暴露出来，避免迁移记成功但订单没快照")
    void verifyFailsWhileUnfrozenOrdersRemain() {
        jdbc.update("INSERT INTO biz_ad_pricing_timeslot (id, pricing_no, algo_id, channel, refund_enabled,"
                + " cancel_fee_tiers) VALUES (7,'DJSD20261201000',9,2,1,'[{\"remainDays\":2,\"ratio\":10}]')");
        insertOrder(510L, 16, 7L, 2, 1, 2);

        IllegalStateException before = assertThrows(IllegalStateException.class, this::verifyBackfill);
        assertTrue(before.getMessage().contains("未凍結"), before.getMessage());

        backfill();
        verifyBackfill();
        assertEquals(AdOrderPricingSnapshot.SOURCE_BACKFILL, row(510L).get("snapshot_source"));
    }

    private void verifyBackfill() {
        ReflectionTestUtils.invokeMethod(initializer, "verifyOrderPricingSnapshotBackfill");
    }

    private void insertOrder(long id, int algoType, long algoId, int channel, int targetType, int status) {
        insertOrder(id, algoType, algoId, channel, targetType, status, 0);
    }

    private void insertOrder(long id, int algoType, long algoId, int channel, int targetType, int status, int deleted) {
        jdbc.update("INSERT INTO biz_ad_order (id, algo_type, algo_id, channel, target_type, status, deleted)"
                + " VALUES (?, ?, ?, ?, ?, ?, ?)", id, algoType, algoId, channel, targetType, status, deleted);
    }
}
