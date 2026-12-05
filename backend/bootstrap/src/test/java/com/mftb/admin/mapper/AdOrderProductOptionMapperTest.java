/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import com.mftb.admin.dto.AdOrderProductOptionVO;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 订单列表「推廣商品」候选查询的真实执行测试。
 *
 * <p>为什么必须用 H2 真跑 SQL：候选口径全落在一段动态 SQL 里——按商品去重、按最近订单排序、
 * 集团数据范围、频道为空存量单归属、门店绑定 EXISTS。Mockito 只能验证「调用了几次」，验证不了
 * 去重与分页是否算对；而「已删除商品的历史订单选不到」恰恰是这次要修的缺陷本身。
 *
 * <p>用 H2(MySQL 模式) 跑真实 Mapper，覆盖去重/筛选/分页语义；不替代 MySQL 方言与索引验收。
 */
@DisplayName("广告订单: 推广商品候选查询")
class AdOrderProductOptionMapperTest {

    private SqlSession session;
    private AdOrderMapper mapper;

    @BeforeEach
    void setUp() throws Exception {
        var dataSource = new UnpooledDataSource("org.h2.Driver",
                "jdbc:h2:mem:ad_product_option_" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE",
                "sa", "");
        var configuration = new MybatisConfiguration();
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.setEnvironment(new Environment("test", new JdbcTransactionFactory(), dataSource));
        configuration.addMapper(AdOrderMapper.class);
        session = new MybatisSqlSessionFactoryBuilder().build(configuration).openSession(true);
        try (var statement = session.getConnection().createStatement()) {
            statement.execute("""
                    CREATE TABLE biz_ad_order (
                        id BIGINT PRIMARY KEY, target_type INT, algo_type INT, channel INT,
                        group_code VARCHAR(32), deleted TINYINT NOT NULL DEFAULT 0)
                    """);
            statement.execute("""
                    CREATE TABLE biz_ad_order_item_star (
                        id BIGINT PRIMARY KEY, order_id BIGINT, product_id VARCHAR(32),
                        product_name VARCHAR(128), deleted TINYINT NOT NULL DEFAULT 0)
                    """);
            statement.execute("""
                    CREATE TABLE biz_groupbuy_product (
                        id BIGINT PRIMARY KEY, product_code VARCHAR(32), deleted TINYINT NOT NULL DEFAULT 0)
                    """);
            statement.execute("""
                    CREATE TABLE biz_groupbuy_product_store (
                        id BIGINT PRIMARY KEY, product_id BIGINT, store_id BIGINT)
                    """);
            statement.execute("""
                    CREATE TABLE biz_store (
                        id BIGINT PRIMARY KEY, store_code VARCHAR(32), deleted TINYINT NOT NULL DEFAULT 0)
                    """);
        }
        mapper = session.getMapper(AdOrderMapper.class);
    }

    @AfterEach
    void tearDown() {
        if (session != null) {
            session.close();
        }
    }

    private void insertOrder(long id, int targetType, Integer channel, String groupCode, boolean deleted) {
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_ad_order (id, target_type, algo_type, channel, group_code, deleted)"
                        + " VALUES (?, ?, 1, ?, ?, ?)")) {
            ps.setLong(1, id);
            ps.setInt(2, targetType);
            ps.setObject(3, channel);
            ps.setString(4, groupCode);
            ps.setInt(5, deleted ? 1 : 0);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private void insertItem(long id, long orderId, String productId, String productName, boolean deleted) {
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_ad_order_item_star (id, order_id, product_id, product_name, deleted)"
                        + " VALUES (?, ?, ?, ?, ?)")) {
            ps.setLong(1, id);
            ps.setLong(2, orderId);
            ps.setString(3, productId);
            ps.setString(4, productName);
            ps.setInt(5, deleted ? 1 : 0);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** 商品编码 → 绑定门店编码（绑定表自身无逻辑删除，商品/门店的 deleted 才生效） */
    private void bindStore(String productCode, long productId, String storeCode, long storeId, boolean storeDeleted) {
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_groupbuy_product (id, product_code, deleted) VALUES (?, ?, 0)")) {
            ps.setLong(1, productId);
            ps.setString(2, productCode);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_store (id, store_code, deleted) VALUES (?, ?, ?)")) {
            ps.setLong(1, storeId);
            ps.setString(2, storeCode);
            ps.setInt(3, storeDeleted ? 1 : 0);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_groupbuy_product_store (id, product_id, store_id) VALUES (?, ?, ?)")) {
            ps.setLong(1, productId * 1000 + storeId);
            ps.setLong(2, productId);
            ps.setLong(3, storeId);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private List<String> queryIds(String keyword, List<Integer> channels, boolean allowNullChannel, Set<String> groups) {
        return mapper.selectProductOptionIds(keyword, null, null, null, channels, allowNullChannel, groups, 30, 0);
    }

    @Test
    @DisplayName("同商品在多单/多格出现只出一条，且按最近订单倒序")
    void deduplicatesProductsAndOrdersByLatestOrder() {
        insertOrder(10, 2, 4, "GRP0001", false);
        insertOrder(11, 2, 4, "GRP0001", false);
        // GD9001 出现在旧单(10)与新单(11)，GD9002 只在旧单(10)
        insertItem(1, 10, "GD9001", "火鍋套餐", false);
        insertItem(2, 10, "GD9001", "火鍋套餐", false);
        insertItem(3, 10, "GD9002", "代金券", false);
        insertItem(4, 11, "GD9001", "火鍋套餐（改名後）", false);

        List<String> ids = queryIds(null, List.of(4), false, null);

        assertEquals(List.of("GD9001", "GD9002"), ids, String.valueOf(ids));
        assertEquals(2, mapper.countProductOptions(null, null, null, null, List.of(4), false, null));
    }

    @Test
    @DisplayName("商品編號与名称都可搜索（历史单常只记得其中一个）")
    void keywordMatchesBothIdAndName() {
        insertOrder(10, 2, 4, "GRP0001", false);
        insertItem(1, 10, "GD9001", "雙人海鮮火鍋套餐", false);
        insertItem(2, 10, "GD9002", "100元代金券", false);

        assertEquals(List.of("GD9001"), queryIds("GD9001", List.of(4), false, null));
        assertEquals(List.of("GD9002"), queryIds("代金", List.of(4), false, null));
    }

    @Test
    @DisplayName("目录已删除商品的订单仍能筛出（候选来自订单快照而非当前目录）")
    void keepsProductsWhoseCatalogRowIsDeleted() {
        insertOrder(10, 2, 4, "GRP0001", false);
        insertItem(1, 10, "GD9001", "已下架火鍋", false);
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_groupbuy_product (id, product_code, deleted) VALUES (1, 'GD9001', 1)")) {
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }

        assertEquals(List.of("GD9001"), queryIds(null, List.of(4), false, null));
    }

    @Test
    @DisplayName("門店推广单、已删单、无权集团、外賣频道的商品都不进候选")
    void excludesStoreOrdersDeletedOrdersForeignGroupsAndOtherChannels() {
        insertOrder(10, 2, 4, "GRP0001", false);   // 团购商品单 ✓
        insertOrder(11, 1, 4, "GRP0001", false);   // 門店推广 → 无商品归属
        insertOrder(12, 2, 4, "GRP0001", true);    // 已逻辑删除
        insertOrder(13, 2, 4, "GRP9999", false);   // 未授权集团
        insertOrder(14, 2, 2, "GRP0001", false);   // 美食外賣频道
        insertItem(1, 10, "GD9001", "可見商品", false);
        insertItem(2, 11, "GD9002", "門店單商品", false);
        insertItem(3, 12, "GD9003", "已刪單商品", false);
        insertItem(4, 13, "GD9004", "他集團商品", false);
        insertItem(5, 14, "GD9005", "外賣商品", false);

        assertEquals(List.of("GD9001"), queryIds(null, List.of(4), false, Set.of("GRP0001")));
        // 超管（groups=null）不受集团收窄，多看到的只有未授权集团那一条
        // 排序按最近订单倒序：GD9004 在订单 13，GD9001 在订单 10
        assertEquals(List.of("GD9004", "GD9001"), queryIds(null, List.of(4), false, null));
    }

    @Test
    @DisplayName("频道为空的存量单只在筛选含美食外賣时放行（与列表口径一致）")
    void nullChannelOrderJoinsOnlyDeliveryScope() {
        insertOrder(10, 2, null, "GRP0001", false);
        insertItem(1, 10, "GD9001", "無頻道商品", false);

        assertTrue(queryIds(null, List.of(4), false, null).isEmpty());
        assertEquals(List.of("GD9001"), queryIds(null, List.of(2, 3), true, null));
    }

    @Test
    @DisplayName("按門店筛候选只留真正绑定该店的商品，已删门店不算")
    void storeFilterRequiresActiveBinding() {
        insertOrder(10, 2, 4, "GRP0001", false);
        insertItem(1, 10, "GD9001", "有綁定商品", false);
        insertItem(2, 10, "GD9002", "僅有已刪門店商品", false);
        insertItem(3, 10, "GD9003", "無綁定商品", false);
        bindStore("GD9001", 1, "MD000001", 101, false);
        bindStore("GD9002", 2, "MD000002", 102, true);

        List<String> matched = mapper.selectProductOptionIds(null, null, null, "MD000001",
                List.of(4), false, null, 30, 0);
        assertEquals(List.of("GD9001"), matched, String.valueOf(matched));
        // 门店已删除时不能靠它命中
        assertTrue(mapper.selectProductOptionIds(null, null, null, "MD000002",
                List.of(4), false, null, 30, 0).isEmpty());
    }

    @Test
    @DisplayName("名称取最近订单的快照，分页边界不丢商品也不重复")
    void resolvesLatestNameSnapshotAndPagesWithoutGaps() {
        insertOrder(10, 2, 4, "GRP0001", false);
        insertOrder(11, 2, 4, "GRP0001", false);
        insertItem(1, 10, "GD9001", "舊名稱", false);
        insertItem(2, 11, "GD9001", "新名稱", false);
        insertItem(3, 10, "GD9002", "另一商品", false);

        List<String> firstPage = mapper.selectProductOptionIds(null, null, null, null,
                List.of(4), false, null, 1, 0);
        List<String> secondPage = mapper.selectProductOptionIds(null, null, null, null,
                List.of(4), false, null, 1, 1);
        assertEquals(List.of("GD9001"), firstPage);
        assertEquals(List.of("GD9002"), secondPage);

        List<AdOrderProductOptionVO> names = mapper.selectProductOptionNames(
                List.of("GD9001", "GD9002"), null, null, null, null, List.of(4), false, null);
        // 明细按主键倒序整体返回，服务层按编码取第一条非空名称即最新快照
        assertEquals("GD9002", names.get(0).getProductId());
        assertEquals("新名稱", names.stream()
                .filter(option -> "GD9001".equals(option.getProductId()))
                .map(AdOrderProductOptionVO::getProductName)
                .findFirst().orElseThrow());
    }
}
