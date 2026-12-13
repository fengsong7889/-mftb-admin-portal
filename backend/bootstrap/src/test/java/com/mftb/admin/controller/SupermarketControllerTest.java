/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryQuery;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.OrderVO;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundQuery;
import com.mftb.admin.dto.DeliveryOrderDTOs.RefundVO;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductQuery;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductRequest;
import com.mftb.admin.dto.DeliveryProductDTOs.ProductVO;
import com.mftb.admin.service.DeliveryCatalogService;
import com.mftb.admin.service.DeliveryOrderService;
import com.mftb.admin.service.DeliveryProductService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 超市百貨入口的频道边界（批次 4 唯一真正的安全属性）。
 * <p>超市与外卖共用同一批表，只靠 channel 列分流，因此本入口的越权面不是「有没有权限」，
 * 而是「换个外卖行 id 能不能从超市锚点动手」。这类缺陷全部静默：不报错、不改频道、
 * 数据却串到另一条业务线上，事后极难归因。所以钉住：
 * <ol>
 *   <li>任何查询与写入都以频道 2 为准，调用方传什么都被覆盖；</li>
 *   <li>按 id 的读改删遇到非本频道的行一律 404，且 service 根本不被调用；</li>
 *   <li>分类的归属判定走超市那棵树，而不是「库里存在即可」。</li>
 * </ol>
 */
class SupermarketControllerTest {

    private static final int MARKET = 2;

    private DeliveryCatalogService catalogService;
    private DeliveryProductService productService;
    private DeliveryOrderService orderService;
    private SupermarketController controller;

    @BeforeEach
    void setUp() {
        catalogService = mock(DeliveryCatalogService.class);
        productService = mock(DeliveryProductService.class);
        orderService = mock(DeliveryOrderService.class);
        controller = new SupermarketController(catalogService, productService, orderService);
    }

    private static ProductVO product(long id, Integer channel) {
        ProductVO vo = new ProductVO();
        vo.setId(id);
        vo.setChannel(channel);
        return vo;
    }

    @Test
    @DisplayName("商品列表：调用方传外卖频道也被强制改写成超市，不返回混合数据")
    void listProductsForcesMarketChannel() {
        ProductQuery query = new ProductQuery();
        query.setChannel(1);

        controller.listProducts(query);

        ArgumentCaptor<ProductQuery> captor = ArgumentCaptor.forClass(ProductQuery.class);
        verify(productService).list(captor.capture());
        assertEquals(MARKET, captor.getValue().getChannel());
    }

    @Test
    @DisplayName("商品详情：外卖行的 id 从超市入口取回 404，且不把该行数据返回出去")
    void getProductRejectsOtherChannel() {
        when(productService.get(9L)).thenReturn(product(9L, 1));

        BusinessException error = assertThrows(BusinessException.class, () -> controller.getProduct(9L));

        assertEquals(404, error.getCode());
        // 对照组：同一方法遇到频道为 2 的行必须放行——否则上面的 404 可能是其它原因抛的，测试绿了也没证明守卫存在
        when(productService.get(10L)).thenReturn(product(10L, MARKET));
        assertDoesNotThrow(() -> controller.getProduct(10L));
    }

    @Test
    @DisplayName("新建商品：请求体自带 channel=1 也写不成外卖商品")
    void createProductForcesMarketChannel() {
        ProductRequest request = new ProductRequest();
        request.setChannel(1);
        when(productService.create(any(ProductRequest.class))).thenReturn(product(11L, MARKET));

        controller.createProduct(request);

        assertEquals(MARKET, request.getChannel(), "控制器必须就地改写频道，否则前端能伪造归属");
        verify(productService).create(request);
    }

    @Test
    @DisplayName("上下架与删除：先判频道归属，不属于超市就不碰 service")
    void shelfAndDeleteGuardChannel() {
        when(productService.get(12L)).thenReturn(product(12L, 1));

        assertThrows(BusinessException.class, () -> controller.updateShelf(12L, 2));
        assertThrows(BusinessException.class, () -> controller.deleteProduct(12L));

        verify(productService, never()).updateShelf(anyLong(), any());
        verify(productService, never()).delete(anyLong());
    }

    @Test
    @DisplayName("分类改删按超市那棵树判归属：外卖树里的同名 id 不算属于超市")
    void categoryOwnershipUsesMarketTree() {
        CategoryVO marketNode = new CategoryVO();
        marketNode.setId(21L);
        marketNode.setChannel(MARKET);
        when(catalogService.listCategories(eq(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY), any(CategoryQuery.class)))
                .thenReturn(List.of(marketNode));

        controller.updateProductCategory(21L, new CategoryRequest());
        verify(catalogService).updateCategory(eq(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY), eq(21L),
                any(CategoryRequest.class));

        BusinessException error = assertThrows(BusinessException.class,
                () -> controller.deleteProductCategory(99L));
        assertEquals(404, error.getCode());
        verify(catalogService, never()).deleteCategory(anyInt(), eq(99L));
        // 对照组：存在于超市树里的 id 必须能删，证明上面的 404 来自归属判定而不是方法本身错
        controller.deleteProductCategory(21L);
        verify(catalogService).deleteCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, 21L);
    }

    @Test
    @DisplayName("订单与退款单：列表强制频道，详情拒绝跨频道")
    void ledgersGuardChannel() {
        OrderQuery orderQuery = new OrderQuery();
        controller.listOrders(orderQuery);
        assertEquals(MARKET, orderQuery.getChannel());

        RefundQuery refundQuery = new RefundQuery();
        controller.listRefunds(refundQuery);
        assertEquals(MARKET, refundQuery.getChannel());

        OrderVO foreignOrder = new OrderVO();
        foreignOrder.setChannel(1);
        when(orderService.getOrder(5L)).thenReturn(foreignOrder);
        assertEquals(404, assertThrows(BusinessException.class, () -> controller.getOrder(5L)).getCode());

        RefundVO foreignRefund = new RefundVO();
        foreignRefund.setChannel(null);
        when(orderService.getRefund(6L)).thenReturn(foreignRefund);
        assertEquals(404, assertThrows(BusinessException.class, () -> controller.getRefund(6L)).getCode());
    }
}
