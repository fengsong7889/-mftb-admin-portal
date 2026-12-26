/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.config.AdOrderPromoSchema;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemTraffic;
import com.mftb.admin.mapper.AdOrderPromoSnapshotMapper;
import com.mftb.admin.service.impl.AdOrderServiceImpl;
import com.mftb.admin.service.support.AdPromotionReportBuilder;
import org.h2.jdbcx.JdbcDataSource;
import org.junit.jupiter.api.Test;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.transaction.support.TransactionTemplate;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AdOrderPromotionReportTest {
    private static final ZoneId ZONE = ZoneId.of("Asia/Macau");
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 12, 19, 12, 0);
    private static final ObjectMapper JSON = new ObjectMapper().registerModule(new JavaTimeModule());

    private static AdOrderDetailVO order(int type) {
        AdOrderDetailVO order = new AdOrderDetailVO();
        order.setId(1L); order.setOrderNo("DDMOCK1"); order.setAlgoType(type); order.setStatus(2);
        order.setCurrencyCode("MOP"); order.setTerritoryCode("MO"); order.setCurrencySnapshotSource(1);
        order.setAdName("冬季推廣"); order.setPricingNo("DJ20261219001"); order.setBrand("flashBee"); order.setChannel(2);
        order.setOrderTime(NOW.minusDays(1)); order.setRefundEnabled(1); order.setRegions(List.of(1));
        AdOrderDetailVO.Item item = new AdOrderDetailVO.Item();
        item.setId(10L); item.setBizDate(LocalDate.of(2026, 12, 18)); item.setDeliveryStatus(2);
        item.setRegion(1); item.setMealSlot("breakfast"); item.setSkinName(type == 13 ? "hot" : "紅運");
        item.setProductId("GD1"); item.setProductName("套餐"); item.setImpressions(1000L);
        item.setTrafficStartDate(LocalDate.of(2026, 12, 18)); item.setUnitPrice(new BigDecimal("0.2"));
        item.setPackageName("體驗包"); order.setItems(List.of(item));
        return order;
    }

    @Test
    void allSevenTypesHaveStableOwnedRowsAndReconciledPaths() throws Exception {
        for (int type : List.of(1, 3, 2, 5, 13, 16, 15)) {
            AdOrderDetailVO order = order(type);
            String before = JSON.writeValueAsString(order);
            var rows = AdPromotionReportBuilder.appendMock(order, List.of(), NOW);
            assertEquals(1, rows.size());
            assertEquals(JSON.writeValueAsString(rows), JSON.writeValueAsString(AdPromotionReportBuilder.appendMock(order, List.of(), NOW)));
            var row = rows.get(0); var paths = row.getPaths();
            assertTrue(row.getImpressions() > 0); assertTrue(row.getClicks() <= row.getImpressions());
            assertEquals(row.getImpressions(), paths.getRows().stream().mapToLong(r -> r.getImpressions()).sum() + paths.getUnattributedImpressions());
            assertEquals(row.getClicks(), paths.getRows().stream().mapToLong(r -> r.getClicks()).sum() + paths.getUnattributedClicks());
            assertEquals(before, JSON.writeValueAsString(order));
            AdPromotionReportBuilder.validateReal(order, rows, NOW);
        }
    }

    @Test
    void pendingFutureAndPreciseStartDoNotHaveMockExposure() {
        var order = order(15); order.setStatus(1);
        assertTrue(AdPromotionReportBuilder.appendMock(order, List.of(), NOW).isEmpty());
        order.setStatus(2); order.getItems().get(0).setTrafficStartAt(NOW.plusMinutes(1));
        assertTrue(AdPromotionReportBuilder.appendMock(order, List.of(), NOW).isEmpty());
        order.getItems().get(0).setTrafficStartAt(NOW.minusSeconds(1));
        assertEquals(1, AdPromotionReportBuilder.appendMock(order, List.of(), NOW).size());
        var star = order(1); star.getItems().get(0).setBizDate(NOW.toLocalDate().plusDays(1));
        assertTrue(AdPromotionReportBuilder.appendMock(star, List.of(), NOW).isEmpty());
    }

    @Test
    void terminalWithoutDeliveredProofAndClickOverflowAreRejected() {
        var order = order(1); order.setStatus(4); order.getItems().get(0).setDeliveryStatus(3);
        assertTrue(AdPromotionReportBuilder.appendMock(order, List.of(), NOW).isEmpty());
        order.setStatus(2); order.getItems().get(0).setDeliveryStatus(2);
        var rows = AdPromotionReportBuilder.appendMock(order, List.of(), NOW);
        rows.get(0).setClicks(rows.get(0).getImpressions() + 1);
        assertThrows(BusinessException.class, () -> AdPromotionReportBuilder.validateReal(order, rows, NOW));
    }

    @Test
    void realWriteRejectsForeignDimensionsAndBrokenPaths() {
        var order = order(1); var rows = AdPromotionReportBuilder.appendMock(order, List.of(), NOW);
        rows.get(0).setProductId("OTHER");
        assertThrows(BusinessException.class, () -> AdPromotionReportBuilder.validateReal(order, rows, NOW));
        var broken = AdPromotionReportBuilder.appendMock(order, List.of(), NOW);
        broken.get(0).getPaths().setTotalClicks(99999);
        assertThrows(BusinessException.class, () -> AdPromotionReportBuilder.validateReal(order, broken, NOW));
    }

    @Test
    void unauthorizedOrderDoesNotEvenReadSnapshot() {
        var orders = mock(AdOrderService.class); var mapper = mock(AdOrderPromoSnapshotMapper.class);
        when(orders.detail("FOREIGN")).thenThrow(new BusinessException(403, "無權訪問"));
        var service = new AdOrderPromotionReportService(orders, mapper, JSON);
        assertThrows(BusinessException.class, () -> service.report("FOREIGN"));
        verifyNoInteractions(mapper);
    }

    @Test
    void detailCopiesNameIdAndMockNeverChangesRefundPreview() {
        var entity = new AdOrder(); entity.setAdName("冬季推廣"); entity.setPricingNo("DJ1"); entity.setRefundEnabled(1);
        var detail = AdOrderDetailVO.from(AdOrderVO.from(entity));
        assertEquals("冬季推廣", detail.getAdName()); assertEquals("DJ1", detail.getPricingNo());
        assertEquals("MOP", detail.getMoney().currencyCode()); assertEquals("MO", detail.getTerritoryCode());
        var item = new AdOrderItemTraffic(); item.setImpressions(1000); item.setConsumedImpressions(120);
        item.setUnitPrice(new BigDecimal("0.2")); item.setRefundFeePercent(10); item.setDeliveryStatus(1);
        var before = (AdOrderDetailVO.TrafficRefundPreview) ReflectionTestUtils.invokeMethod(AdOrderServiceImpl.class,
                "trafficRefundPreview", entity, List.of(item), 2, (Object) null);
        AdPromotionReportBuilder.appendMock(order(15), List.of(), NOW);
        var after = (AdOrderDetailVO.TrafficRefundPreview) ReflectionTestUtils.invokeMethod(AdOrderServiceImpl.class,
                "trafficRefundPreview", entity, List.of(item), 2, (Object) null);
        assertNotNull(before); assertNotNull(after);
        assertEquals(new BigDecimal("158.40"), before.getRefundAmount());
        assertEquals(before.getRefundAmount(), after.getRefundAmount());
        assertEquals(120, item.getConsumedImpressions()); assertEquals(1, item.getDeliveryStatus());
    }

    private static class Database implements AutoCloseable {
        final JdbcTemplate jdbc;
        final TransactionTemplate tx;
        final SqlSessionTemplate sessions;
        final AdOrderService orders = mock(AdOrderService.class);
        final AdOrderPromotionReportService service;
        Database() throws Exception {
            String name = "promo_" + UUID.randomUUID().toString().replace("-", "");
            JdbcDataSource ds = new JdbcDataSource();
            ds.setURL("jdbc:h2:mem:" + name + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1;"
                    + "INIT=CREATE SCHEMA IF NOT EXISTS " + name + "\\;SET SCHEMA " + name);
            jdbc = new JdbcTemplate(ds);
            jdbc.execute("CREATE TABLE biz_ad_order (id BIGINT PRIMARY KEY)");
            jdbc.update("INSERT INTO biz_ad_order VALUES (1)");
            // H2 JDBC 把字符串绑定到 JSON 时自动包成 JSON 字符串；此测试只隔离存储驱动，迁移另测原始 JSON DDL。
            jdbc.execute(AdOrderPromoSchema.DDL.replace("payload JSON NOT NULL", "payload CLOB NOT NULL"));
            MybatisConfiguration cfg = new MybatisConfiguration(); cfg.setMapUnderscoreToCamelCase(true);
            cfg.addMapper(AdOrderPromoSnapshotMapper.class);
            MybatisSqlSessionFactoryBean factory = new MybatisSqlSessionFactoryBean();
            factory.setDataSource(ds); factory.setConfiguration(cfg);
            sessions = new SqlSessionTemplate(factory.getObject());
            tx = new TransactionTemplate(new DataSourceTransactionManager(ds));
            service = new AdOrderPromotionReportService(orders, sessions.getMapper(AdOrderPromoSnapshotMapper.class), JSON);
            ReflectionTestUtils.setField(service, "clock", Clock.fixed(NOW.atZone(ZONE).toInstant(), ZONE));
            when(orders.detail("DDMOCK1")).thenReturn(order(15));
        }
        AdOrderPromotionReportVO read() { return tx.execute(status -> service.report("DDMOCK1")); }
        @Override public void close() { sessions.clearCache(); }
    }

    @Test
    void persistedReportIsIdenticalAcrossReadersAndRealNeverFallsBack() throws Exception {
        try (var db = new Database()) {
            var first = db.read();
            var second = db.read();
            assertEquals(JSON.writeValueAsString(first), JSON.writeValueAsString(second));
            assertEquals(1, db.jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order_promo_snapshot", Integer.class));
            var real = db.tx.execute(status -> db.service.replaceWithReal("DDMOCK1", 1, first.getRecords()));
            assertEquals("REAL", real.getSource()); assertEquals(2, real.getDataVersion());
            ReflectionTestUtils.setField(db.service, "mockEnabled", false);
            assertEquals(JSON.writeValueAsString(real), JSON.writeValueAsString(db.read()));
            assertThrows(BusinessException.class, () -> db.tx.execute(status -> db.service.replaceWithReal("DDMOCK1", 1, first.getRecords())));
        }
    }

    @Test
    void simultaneousFirstReadsPersistExactlyOneSnapshot() throws Exception {
        try (var db = new Database()) {
            CyclicBarrier start = new CyclicBarrier(2);
            Callable<AdOrderPromotionReportVO> read = () -> { start.await(5, TimeUnit.SECONDS); return db.read(); };
            var executor = Executors.newFixedThreadPool(2);
            try {
                var a = executor.submit(read); var b = executor.submit(read);
                assertEquals(JSON.writeValueAsString(a.get(10, TimeUnit.SECONDS)), JSON.writeValueAsString(b.get(10, TimeUnit.SECONDS)));
                assertEquals(1, db.jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order_promo_snapshot", Integer.class));
            } finally { executor.shutdownNow(); }
        }
    }

    @Test
    void newEligibleRowsAppendWithoutChangingSavedRowsAndTerminalFreezes() throws Exception {
        try (var db = new Database()) {
            var star = order(1); when(db.orders.detail("DDMOCK1")).thenReturn(star);
            var first = db.read();
            var next = new AdOrderDetailVO.Item(); next.setId(11L); next.setBizDate(NOW.toLocalDate().plusDays(1)); next.setDeliveryStatus(1);
            star.setItems(List.of(star.getItems().get(0), next));
            assertEquals(1, db.read().getDataVersion());
            ReflectionTestUtils.setField(db.service, "clock", Clock.fixed(NOW.plusDays(1).atZone(ZONE).toInstant(), ZONE));
            var expanded = db.read(); assertEquals(2, expanded.getDataVersion()); assertEquals(2, expanded.getRecords().size());
            assertEquals(JSON.writeValueAsString(first.getRecords().get(0)), JSON.writeValueAsString(expanded.getRecords().get(0)));
            star.setStatus(4); next.setId(12L);
            assertEquals(JSON.writeValueAsString(expanded), JSON.writeValueAsString(db.read()));
        }
    }

    @Test
    void realCanInitializeWithoutEverEnablingMock() throws Exception {
        try (var db = new Database()) {
            ReflectionTestUtils.setField(db.service, "mockEnabled", false);
            var records = AdPromotionReportBuilder.appendMock(order(15), List.of(), NOW);
            var real = db.tx.execute(status -> db.service.replaceWithReal("DDMOCK1", 0, records));
            assertEquals("REAL", real.getSource()); assertEquals(1, real.getDataVersion());
            assertEquals(JSON.writeValueAsString(real), JSON.writeValueAsString(db.read()));
            assertThrows(BusinessException.class, () -> db.tx.execute(status -> db.service.replaceWithReal("DDMOCK1", 0, records)));
        }
    }

    @Test
    void realCannotWriteExposureAheadOfPreciseStartOrWithoutPathIdentity() {
        var order = order(15); order.getItems().get(0).setTrafficStartAt(NOW.minusMinutes(1));
        var records = AdPromotionReportBuilder.appendMock(order, List.of(), NOW);
        order.getItems().get(0).setTrafficStartAt(NOW.plusMinutes(1));
        assertThrows(BusinessException.class, () -> AdPromotionReportBuilder.validateReal(order, records, NOW));
        order.getItems().get(0).setTrafficStartAt(NOW.minusMinutes(1));
        records.get(0).getPaths().getRows().get(0).setStrategyName(null);
        assertThrows(BusinessException.class, () -> AdPromotionReportBuilder.validateReal(order, records, NOW));
    }

    @Test
    void mockDisabledDoesNotCreateSnapshot() throws Exception {
        try (var db = new Database()) {
            ReflectionTestUtils.setField(db.service, "mockEnabled", false);
            assertEquals("EMPTY", db.read().getSource());
            assertEquals(0, db.jdbc.queryForObject("SELECT COUNT(*) FROM biz_ad_order_promo_snapshot", Integer.class));
        }
    }
}
