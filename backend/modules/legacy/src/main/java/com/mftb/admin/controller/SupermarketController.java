/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.Result;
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
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.service.DeliveryCatalogService;
import com.mftb.admin.service.DeliveryOrderService;
import com.mftb.admin.service.DeliveryProductService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 超市百貨系統接口（商家中台批次 4）
 * <p>不新建商品/订单表：到家域本来就是一条域、两条频道（{@code biz_delivery_*.channel}
 * 1=美食外送 2=超市百货），再建一套等于养两份商品真值。本控制器只做两件事——
 * ① 把频道**强制**为超市（2），不接受调用方传值；② 挂到 {@code supermarket-*} 权限锚点，
 * 与外卖入口分开授权，避免「能看超市商品即可改外卖商品」。
 * <p>按 id 的读改删一律先确认该行属于频道 2，否则 404：否则换个外卖行 id 就能从超市锚点动手。
 */
@RestController
@RequestMapping("/api/supermarket")
@RequiredArgsConstructor
public class SupermarketController {

    /** 超市百貨频道（与 biz_store.biz_channel、biz_delivery_*.channel 同码值） */
    private static final int CHANNEL_MARKET = 2;

    private final DeliveryCatalogService deliveryCatalogService;
    private final DeliveryProductService deliveryProductService;
    private final DeliveryOrderService deliveryOrderService;

    // ---------------- 商品平台分類 / 門店營業品類 ----------------

    @GetMapping("/product-categories")
    @RequirePermission(menu = "supermarket-product-category")
    public Result<List<CategoryVO>> listProductCategories(CategoryQuery query) {
        return Result.success(deliveryCatalogService.listCategories(
                DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, withMarket(query)));
    }

    @PostMapping("/product-categories")
    @RequirePermission(menu = "supermarket-product-category", action = "create")
    public Result<CategoryVO> createProductCategory(@RequestBody CategoryRequest request) {
        request.setChannel(CHANNEL_MARKET);
        return Result.success("分類已新增", deliveryCatalogService.createCategory(
                DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, request));
    }

    @PutMapping("/product-categories/{id}")
    @RequirePermission(menu = "supermarket-product-category", action = "edit")
    public Result<CategoryVO> updateProductCategory(@PathVariable Long id, @RequestBody CategoryRequest request) {
        assertCategoryOwned(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id);
        request.setChannel(CHANNEL_MARKET);
        return Result.success("分類已更新", deliveryCatalogService.updateCategory(
                DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id, request));
    }

    @DeleteMapping("/product-categories/{id}")
    @RequirePermission(menu = "supermarket-product-category", action = "delete")
    public Result<Void> deleteProductCategory(@PathVariable Long id) {
        assertCategoryOwned(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id);
        deliveryCatalogService.deleteCategory(DeliveryCatalogService.SCOPE_PRODUCT_CATEGORY, id);
        return Result.success("分類已刪除", null);
    }

    @GetMapping("/store-categories")
    @RequirePermission(menu = "supermarket-store-category")
    public Result<List<CategoryVO>> listStoreCategories(CategoryQuery query) {
        return Result.success(deliveryCatalogService.listCategories(
                DeliveryCatalogService.SCOPE_STORE_CATEGORY, withMarket(query)));
    }

    @PostMapping("/store-categories")
    @RequirePermission(menu = "supermarket-store-category", action = "create")
    public Result<CategoryVO> createStoreCategory(@RequestBody CategoryRequest request) {
        request.setChannel(CHANNEL_MARKET);
        return Result.success("分類已新增", deliveryCatalogService.createCategory(
                DeliveryCatalogService.SCOPE_STORE_CATEGORY, request));
    }

    @PutMapping("/store-categories/{id}")
    @RequirePermission(menu = "supermarket-store-category", action = "edit")
    public Result<CategoryVO> updateStoreCategory(@PathVariable Long id, @RequestBody CategoryRequest request) {
        assertCategoryOwned(DeliveryCatalogService.SCOPE_STORE_CATEGORY, id);
        request.setChannel(CHANNEL_MARKET);
        return Result.success("分類已更新", deliveryCatalogService.updateCategory(
                DeliveryCatalogService.SCOPE_STORE_CATEGORY, id, request));
    }

    @DeleteMapping("/store-categories/{id}")
    @RequirePermission(menu = "supermarket-store-category", action = "delete")
    public Result<Void> deleteStoreCategory(@PathVariable Long id) {
        assertCategoryOwned(DeliveryCatalogService.SCOPE_STORE_CATEGORY, id);
        deliveryCatalogService.deleteCategory(DeliveryCatalogService.SCOPE_STORE_CATEGORY, id);
        return Result.success("分類已刪除", null);
    }

    // ---------------- 商品 ----------------

    @GetMapping("/products")
    @RequirePermission(menu = "supermarket-product-list")
    public Result<PageResult<ProductVO>> listProducts(ProductQuery query) {
        if (query == null) {
            query = new ProductQuery();
        }
        query.setChannel(CHANNEL_MARKET);
        return Result.success(deliveryProductService.list(query));
    }

    @GetMapping("/products/{id}")
    @RequirePermission(menu = "supermarket-product-list")
    public Result<ProductVO> getProduct(@PathVariable Long id) {
        return Result.success(assertProductOwned(id));
    }

    @PostMapping("/products")
    @RequirePermission(menu = "supermarket-product-list", action = "create")
    public Result<ProductVO> createProduct(@RequestBody ProductRequest request) {
        request.setChannel(CHANNEL_MARKET);
        return Result.success("商品已新增", deliveryProductService.create(request));
    }

    @PutMapping("/products/{id}")
    @RequirePermission(menu = "supermarket-product-list", action = "edit")
    public Result<ProductVO> updateProduct(@PathVariable Long id, @RequestBody ProductRequest request) {
        assertProductOwned(id);
        request.setChannel(CHANNEL_MARKET);
        return Result.success("商品已更新", deliveryProductService.update(id, request));
    }

    /** 上下架：与外賣端保持同一个动词（共用一套前端 api，PUT/PATCH 分叉会直接 405） */
    @PutMapping("/products/{id}/shelf")
    @RequirePermission(menu = "supermarket-product-list", action = "shelf")
    public Result<ProductVO> updateShelf(@PathVariable Long id, @RequestParam Integer shelfStatus) {
        assertProductOwned(id);
        return Result.success("上下架已更新", deliveryProductService.updateShelf(id, shelfStatus));
    }

    @DeleteMapping("/products/{id}")
    @RequirePermission(menu = "supermarket-product-list", action = "delete")
    public Result<Void> deleteProduct(@PathVariable Long id) {
        assertProductOwned(id);
        deliveryProductService.delete(id);
        return Result.success("商品已刪除", null);
    }

    // ---------------- 訂單 / 退款訂單（只读台账） ----------------

    @GetMapping("/orders")
    @RequirePermission(menu = "supermarket-order-list")
    public Result<PageResult<OrderVO>> listOrders(OrderQuery query) {
        if (query == null) {
            query = new OrderQuery();
        }
        query.setChannel(CHANNEL_MARKET);
        return Result.success(deliveryOrderService.listOrders(query));
    }

    @GetMapping("/orders/{id}")
    @RequirePermission(menu = "supermarket-order-list")
    public Result<OrderVO> getOrder(@PathVariable Long id) {
        OrderVO vo = deliveryOrderService.getOrder(id);
        assertMarketChannel(vo.getChannel(), "訂單");
        return Result.success(vo);
    }

    @GetMapping("/refunds")
    @RequirePermission(menu = "supermarket-refund-order")
    public Result<PageResult<RefundVO>> listRefunds(RefundQuery query) {
        if (query == null) {
            query = new RefundQuery();
        }
        query.setChannel(CHANNEL_MARKET);
        return Result.success(deliveryOrderService.listRefunds(query));
    }

    @GetMapping("/refunds/{id}")
    @RequirePermission(menu = "supermarket-refund-order")
    public Result<RefundVO> getRefund(@PathVariable Long id) {
        RefundVO vo = deliveryOrderService.getRefund(id);
        assertMarketChannel(vo.getChannel(), "退款單");
        return Result.success(vo);
    }

    // ---------------- 跨频道边界 ----------------

    /** 列表查询统一覆盖频道：调用方传什么都不影响归属判定 */
    private CategoryQuery withMarket(CategoryQuery query) {
        CategoryQuery safe = query == null ? new CategoryQuery() : query;
        safe.setChannel(CHANNEL_MARKET);
        return safe;
    }

    private ProductVO assertProductOwned(Long id) {
        ProductVO vo = deliveryProductService.get(id);
        assertMarketChannel(vo.getChannel(), "商品");
        return vo;
    }

    /**
     * 分类按 id 的归属判定：外卖与超市共用同一张分类树，只靠 channel 分流，
     * 因此必须先在超市频道的那棵树里找到这个 id，找不到就当不存在（404，不暴露它在别的频道）。
     */
    private void assertCategoryOwned(int scope, Long id) {
        CategoryQuery query = new CategoryQuery();
        query.setChannel(CHANNEL_MARKET);
        List<CategoryVO> nodes = deliveryCatalogService.listCategories(scope, query);
        boolean owned = id != null && nodes.stream().anyMatch(node -> id.equals(node.getId()));
        if (!owned) {
            throw new BusinessException(404, "該分類不屬於超市百貨頻道");
        }
    }

    private static void assertMarketChannel(Integer channel, String label) {
        if (channel == null || channel != CHANNEL_MARKET) {
            throw new BusinessException(404, "該" + label + "不屬於超市百貨頻道");
        }
    }
}
