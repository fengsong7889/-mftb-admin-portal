/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.GroupbuyProductVO;
import com.mftb.admin.entity.AdOrder;
import com.mftb.admin.entity.AdOrderItemStar;
import com.mftb.admin.mapper.AdAlgorithmMapper;
import com.mftb.admin.mapper.AdOrderItemHotMapper;
import com.mftb.admin.mapper.AdOrderItemNewStoreMapper;
import com.mftb.admin.mapper.AdOrderItemReviveMapper;
import com.mftb.admin.mapper.AdOrderItemSignboardMapper;
import com.mftb.admin.mapper.AdOrderItemStarMapper;
import com.mftb.admin.mapper.AdOrderItemTimeSlotMapper;
import com.mftb.admin.mapper.AdOrderItemTrafficMapper;
import com.mftb.admin.mapper.AdOrderMapper;
import com.mftb.admin.mapper.AdPricingHotMapper;
import com.mftb.admin.mapper.AdPricingHotSkinMapper;
import com.mftb.admin.mapper.AdPricingSignboardMapper;
import com.mftb.admin.mapper.AdPricingTrafficMapper;
import com.mftb.admin.mapper.BizStoreMapper;
import com.mftb.admin.mapper.FinDetailMapper;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.service.impl.AdOrderServiceImpl;
import com.mftb.admin.service.GiftService;
import com.mftb.admin.util.BizSeqService;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 订单列表的入口分流与商品/门店筛选口径，以及商品订单详情的推广商品聚合。
 * <p>
 * 三件容易写错的事：
 * <ol>
 *   <li>团购到店与美食外賣两个入口共用一份订单列表，不裁频道就互相串单；
 *       而频道为空的存量单（早期入库未写 channel）必须仍能在美食外賣入口看到；</li>
 *   <li>团购到店商品订单不选门店，按「門店」筛订单必须命中商品的适用门店，
 *       只比 {@code store_code} 会永远筛不到商品单；</li>
 *   <li>多商品订单主表商品列为空，商品搜索与详情的商品清单都必须落到明细行归属，
 *       否则详情只看得到集团、看不出推了哪些商品。</li>
 * </ol>
 */
@DisplayName("广告订单: 频道分流与商品门店筛选")
class AdOrderQueryScopeTest {

    // LambdaQueryWrapper 依赖实体 lambda 缓存；单测无 Spring 容器，需手动初始化表信息。
    static {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), AdOrder.class);
    }

    private static final List<Integer> DELIVERY_SCOPE = List.of(2, 3);
    private static final List<Integer> GROUP_BUY_SCOPE = List.of(4);

    private final AdOrderMapper orderMapper = mock(AdOrderMapper.class);
    private final AdOrderItemStarMapper itemMapper = mock(AdOrderItemStarMapper.class);
    private final GroupbuyCatalogService catalogService = mock(GroupbuyCatalogService.class);
    private final DataScopeService dataScopeService = mock(DataScopeService.class);
    {
        // 数据范围默认按超管（null=不限制）stub：本类只验证查询 SQL 拼装与详情装配，不验证数据权限。
        // 不 stub 时 Mockito 对集合返回空值，会被门店级收敛/订单归属校验当成「无任何授权」而短路或抛 403。
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(dataScopeService.resolveAuthorizedStoreIds()).thenReturn(null);
    }

    private final AdOrderServiceImpl service = new AdOrderServiceImpl(
            orderMapper, itemMapper, mock(AdCellQuotaService.class),
            mock(AdOrderItemReviveMapper.class), mock(AdOrderItemNewStoreMapper.class),
            mock(AdOrderItemHotMapper.class), mock(AdOrderItemSignboardMapper.class),
            mock(AdOrderItemTimeSlotMapper.class), mock(AdOrderItemTrafficMapper.class),
            mock(AdAlgorithmMapper.class), mock(AdPricingHotMapper.class), mock(AdPricingHotSkinMapper.class),
            mock(AdPricingSignboardMapper.class), mock(AdPricingTrafficMapper.class), mock(FinDetailMapper.class),
            mock(FinAccountService.class), mock(FinWriteChainService.class), mock(GiftService.class), mock(BizSeqService.class),
            mock(OperatorResolver.class), dataScopeService, mock(BizStoreMapper.class), catalogService,
            mock(SysConfigService.class));

    /** 执行一次列表查询，返回真正下发给 mapper 的 wrapper SQL 片段 */
    private String captureSql(List<Integer> channels, String storeCode, String productId) {
        return captureSql(channels, storeCode, productId, null);
    }

    private String captureSql(List<Integer> channels, String storeCode, String productId, Integer targetType) {
        // 数据范围为 null（超管）才继续拼条件；空集合会被提前短路成空结果
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(orderMapper.selectPage(any(), any())).thenReturn(new Page<>(1, 20));
        service.page(1, 20, null, null, null, storeCode, null, null, null, targetType, productId, channels);
        ArgumentCaptor<LambdaQueryWrapper<AdOrder>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        org.mockito.Mockito.verify(orderMapper).selectPage(any(), captor.capture());
        return captor.getValue().getSqlSegment();
    }

    /** 统计子查询出现次数：商品与门店各自一条 EXISTS 就是「不同商品拼接」的错误口径 */
    private static int countOccurrences(String text, String needle) {
        int count = 0;
        int from = 0;
        while (true) {
            int hit = text.indexOf(needle, from);
            if (hit < 0) return count;
            count++;
            from = hit + needle.length();
        }
    }

    @Test
    @DisplayName("團購到店入口只给团购频道，不再串进外卖单")
    void groupBuyScopeKeepsOnlyGroupBuyChannel() {
        String sql = captureSql(GROUP_BUY_SCOPE, null, null);

        assertTrue(sql.contains("channel IN"), sql);
        // 团购频道不含外卖，存量无频道单也不能被算进团购入口
        assertFalse(sql.contains("channel IS NULL"), sql);
    }

    @Test
    @DisplayName("美食外賣入口给外卖+超市百货，并把频道为空的存量单一起放行")
    void deliveryScopeIncludesLegacyNullChannel() {
        String sql = captureSql(DELIVERY_SCOPE, null, null);

        assertTrue(sql.contains("channel IN"), sql);
        assertTrue(sql.contains("channel IS NULL"), sql);
    }

    @Test
    @DisplayName("不带頻道範圍时不追加頻道条件（店鋪推廣入口仍看全量）")
    void noScopeAddsNoChannelCondition() {
        String sql = captureSql(null, null, null);

        assertFalse(sql.contains("channel IN"), sql);
        assertFalse(sql.contains("channel IS NULL"), sql);
    }

    @Test
    @DisplayName("門店筛选按「訂單門店 或 商品適用門店」命中，商品单不会被漏掉")
    void storeFilterAlsoMatchesProductApplicableStores() {
        String sql = captureSql(GROUP_BUY_SCOPE, "MD000009", null);

        assertTrue(sql.contains("store_code ="), sql);
        // 命中路径要经过商品-门店绑定表，且门店编码是参数绑定而非拼接
        assertTrue(sql.contains("biz_groupbuy_product_store"), sql);
        assertTrue(sql.contains("st.store_code = #{"), sql);
    }

    @Test
    @DisplayName("商品筛选同时匹配主表快照与明细行归属（多商品订单主表商品列为空）")
    void productFilterMatchesItemLevelOwnership() {
        String sql = captureSql(GROUP_BUY_SCOPE, null, "GD9001");

        assertTrue(sql.contains("biz_ad_order_item_star"), sql);
        assertTrue(sql.contains("product_id ="), sql);
    }

    @Test
    @DisplayName("商品+門店同时筛选只能命中同一个商品（不能用同单另一商品的门店拼接）")
    void productAndStoreMustHitTheSameProduct() {
        String sql = captureSql(GROUP_BUY_SCOPE, "MD000009", "GD9001");

        // 两条独立 EXISTS 会变成「商品A命中商品条件 + 商品B命中门店条件」，必须只剩一条
        assertEquals(1, countOccurrences(sql, "biz_ad_order_item_star"), sql);
        // 同一条子查询里同时约束商品归属与门店编码，且都为参数绑定
        assertTrue(sql.contains("gi.product_id = #{"), sql);
        assertTrue(sql.contains("st.store_code = #{"), sql);
    }

    @Test
    @DisplayName("筛「門店推廣」一并放行 target_type 为空的存量单（与展示默认值同口径）")
    void storeTargetFilterAlsoMatchesNullTargetType() {
        String sql = captureSql(GROUP_BUY_SCOPE, null, null, 1);

        assertTrue(sql.contains("target_type ="), sql);
        assertTrue(sql.contains("target_type IS NULL"), sql);
    }

    @Test
    @DisplayName("筛「商品推廣」不放行空对象，否则门店单会混进商品结果里")
    void productTargetFilterKeepsNullTargetTypeOut() {
        String sql = captureSql(GROUP_BUY_SCOPE, null, null, 2);

        assertTrue(sql.contains("target_type ="), sql);
        assertFalse(sql.contains("target_type IS NULL"), sql);
    }

    @Test
    @DisplayName("商品订单详情聚合推广商品：格子数、金额与跨集团适用门店")
    void detailAggregatesPromotedProductsWithApplicableStores() {
        AdOrder order = productOrder(2);
        when(orderMapper.selectOne(any())).thenReturn(order);
        when(itemMapper.selectList(any())).thenReturn(List.of(
                cell("GD9001", "【火鍋】雙人海鮮火鍋套餐", LocalDate.now().plusDays(1), "100.00", 2),
                cell("GD9001", "【火鍋】雙人海鮮火鍋套餐", LocalDate.now().plusDays(2), "60.00", 3),
                cell("GD9002", "【19店通用】100元代金券", LocalDate.now().plusDays(1), "240.00", 2)));
        when(catalogService.storesByProductCodes(anyList())).thenReturn(Map.of(
                "GD9001", List.of(store("MD000009", "新馬路店", "JT000001", "閃蜂餐飲集團"),
                        store("MD000088", "華發店", "JT000006", "灣區酒店集團"))));

        AdOrderDetailVO vo = service.detail("DDWD202611300000");

        // 详情走 fillProductLines 一次批量，不得被列表摘要逻辑重复装配一遍
        verify(catalogService, times(1)).storesByProductCodes(anyList());
        // 主表商品快照必须随详情下发，否则前端 targetType 判定失效、商品区域整块不出现
        assertEquals(2, vo.getTargetType());
        assertEquals(2, vo.getProducts().size());
        AdOrderDetailVO.ProductLine hotpot = vo.getProducts().get(0);
        assertEquals("GD9001", hotpot.getProductId());
        assertEquals("【火鍋】雙人海鮮火鍋套餐", hotpot.getProductName());
        assertEquals(2, hotpot.getCellCount());
        // 已退款格子仍计入成交额，但不算在投数量（前端据此收口按行退款入口）
        assertEquals(new BigDecimal("160.00"), hotpot.getAmount());
        assertEquals(1, hotpot.getActiveCount());
        assertEquals(2, hotpot.getStores().size());
        assertEquals("JT000006", hotpot.getStores().get(1).getGroupCode());
        // 目录里已删除的商品保留行、门店留空，不能让商品从详情里消失
        AdOrderDetailVO.ProductLine voucher = vo.getProducts().get(1);
        assertEquals("GD9002", voucher.getProductId());
        assertEquals(new BigDecimal("240.00"), voucher.getAmount());
        assertTrue(voucher.getStores().isEmpty());
    }

    @Test
    @DisplayName("门店订单不产出商品行，商家信息仍按门店展示")
    void storeOrderHasNoProductLines() {
        when(orderMapper.selectOne(any())).thenReturn(productOrder(1));
        when(itemMapper.selectList(any())).thenReturn(List.of(
                cell("GD9001", "幽靈商品", LocalDate.now().plusDays(1), "100.00", 2)));

        AdOrderDetailVO vo = service.detail("DDWD202611300000");

        assertEquals(1, vo.getTargetType());
        assertTrue(vo.getProducts().isEmpty(), vo.getProducts().toString());
    }

    @Test
    @DisplayName("列表下发逐商品摘要：同商品多格只出一条，整页只发一次门店批量查询")
    void listAssemblesProductSummariesWithSingleBatchStoreQuery() {
        AdOrder order = productOrder(2);
        order.setProductId("GD9002");
        order.setProductName("【19店通用】100元代金券");
        Page<AdOrder> result = new Page<>(1, 20);
        result.setRecords(List.of(order));
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(orderMapper.selectPage(any(), any())).thenReturn(result);
        when(itemMapper.selectList(any())).thenReturn(List.of(
                cell("GD9001", "【火鍋】雙人海鮮火鍋套餐", LocalDate.now().plusDays(1), "100.00", 2),
                cell("GD9001", "【火鍋】雙人海鮮火鍋套餐", LocalDate.now().plusDays(2), "60.00", 3),
                cell(null, null, LocalDate.now().plusDays(3), "240.00", 2)));
        when(catalogService.storesByProductCodes(anyList())).thenReturn(Map.of(
                "GD9001", List.of(store("MD000009", "新馬路店", "JT000001", "閃蜂餐飲集團"))));

        AdOrderVO vo = service.page(1, 20, null, null, null, null, null, null, null, null, null, GROUP_BUY_SCOPE)
                .getRecords().get(0);

        List<AdOrderVO.ProductSummary> summaries = vo.getProductSummaries();
        assertEquals(2, summaries.size(), String.valueOf(summaries));
        // 同商品多格合并为一条；已退款格子仍属本单购买内容，不从清单里消失
        assertEquals("GD9001", summaries.get(0).getProductId());
        assertEquals(1, summaries.get(0).getStores().size());
        // 明细行无商品归属时回退主表快照；目录查不到的商品 stores=null（範圍不可用）而不是空列表
        assertEquals("GD9002", summaries.get(1).getProductId());
        assertEquals("【19店通用】100元代金券", summaries.get(1).getProductName());
        assertNull(summaries.get(1).getStores());
        verify(catalogService, times(1)).storesByProductCodes(anyList());
    }

    @Test
    @DisplayName("门店推广订单不装配商品摘要（无商品可装，多查一次就是白付的成本）")
    void storeOrderSkipsProductSummaries() {
        Page<AdOrder> result = new Page<>(1, 20);
        result.setRecords(List.of(productOrder(1)));
        when(dataScopeService.resolveAuthorizedGroupCodes()).thenReturn(null);
        when(orderMapper.selectPage(any(), any())).thenReturn(result);
        when(itemMapper.selectList(any())).thenReturn(List.of(
                cell("GD9001", "幽靈商品", LocalDate.now().plusDays(1), "100.00", 2)));

        AdOrderVO vo = service.page(1, 20, null, null, null, null, null, null, null, null, null, GROUP_BUY_SCOPE)
                .getRecords().get(0);

        assertNull(vo.getProductSummaries());
        verify(catalogService, never()).storesByProductCodes(anyList());
    }

    private static AdOrder productOrder(int targetType) {
        AdOrder order = new AdOrder();
        order.setId(14L);
        order.setOrderNo("DDWD202611300000");
        order.setAlgoType(1);
        order.setAlgoId(101L);
        order.setBrand("flashBee");
        order.setChannel(4);
        order.setGroupCode("GRP0001");
        order.setGroupName("閃蜂餐飲集團");
        order.setTargetType(targetType);
        order.setProductCount(2);
        order.setStatus(2);
        order.setOriginalAmount(new BigDecimal("500.00"));
        order.setDiscountAmount(new BigDecimal("100.00"));
        order.setActualAmount(new BigDecimal("400.00"));
        order.setRefundAmount(BigDecimal.ZERO);
        order.setRefundEnabled(1);
        order.setOrderTime(LocalDate.now().atStartOfDay());
        return order;
    }

    private static AdOrderItemStar cell(String productId, String productName, LocalDate bizDate,
                                        String salePrice, int deliveryStatus) {
        AdOrderItemStar item = new AdOrderItemStar();
        item.setOrderId(14L);
        item.setOrderNo("DDWD202611300000");
        item.setProductId(productId);
        item.setProductName(productName);
        item.setBizDate(bizDate);
        item.setRegion(1);
        item.setMealSlot("breakfast");
        item.setOriginalPrice(new BigDecimal("200.00"));
        item.setSalePrice(new BigDecimal(salePrice));
        item.setDeliveryStatus(deliveryStatus);
        return item;
    }

    private static GroupbuyProductVO.StoreRef store(String code, String name, String groupCode, String groupName) {
        GroupbuyProductVO.StoreRef ref = new GroupbuyProductVO.StoreRef();
        ref.setStoreCode(code);
        ref.setStoreName(name);
        ref.setGroupCode(groupCode);
        ref.setGroupName(groupName);
        return ref;
    }
}
