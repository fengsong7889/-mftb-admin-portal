package com.mftb.admin.controller;

import com.mftb.admin.annotation.RequirePermission;
import com.mftb.admin.common.Result;
import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderPromotionReportVO;
import com.mftb.admin.service.AdOrderPromotionReportService;
import com.mftb.admin.dto.AdOrderProductOptionVO;
import com.mftb.admin.dto.AdOrderSummaryVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.PageResult;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.AdOrderService;
import com.mftb.admin.util.ApiRateLimiter;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * 推广广告订单接口（订单查询 + 退款）
 * <p>
 * 权限锚点用 {@code promotion-sales-config}（店鋪隨心推）而非「訂單管理」：
 * 后者（menuKey {@code promotion-order-manage}）已从 sys_menu 退役，只剩一个同名前端路由
 * {@code /promotion-order-manage}，而 {@code ROUTE_MENU_KEY_MAP} 已把该路由归到
 * {@code promotion-sales-config}。若注解仍挂在退役 key 上，就会出现「页面守卫放行、
 * 接口全部 403」的前后端口径分裂，非超管完全看不到订单列表。
 */
@RestController
@RequestMapping("/api/ad/orders")
@RequiredArgsConstructor
public class AdOrderController {

    private final AdOrderService orderService;
    private final ApiRateLimiter rateLimiter;
    private final AdOrderPromotionReportService promotionReportService;

    /** 订单分页查询 */
    @GetMapping
    @RequirePermission(menu = "promotion-sales-config", anyOf = "promotion-sales-insights")
    public Result<PageResult<AdOrderVO>> page(
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "10") long size,
            @RequestParam(required = false) String orderNo,
            @RequestParam(required = false) Integer algoType,
            @RequestParam(required = false) String groupCode,
            @RequestParam(required = false) String storeCode,
            @RequestParam(required = false) Integer status,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate,
            @RequestParam(required = false) Integer targetType,
            @RequestParam(required = false) String productId,
            // 業務頻道範圍（廣告投放入口 Tab 分流），前端傳逗號串如 "2,3"
            @RequestParam(required = false) List<Integer> channels,
            @RequestParam(required = false) String brand,
            // 推廣階段：active=待推廣+推廣中，history=已完成+已退款/存量取消
            @RequestParam(required = false) String promotionPhase) {
        return Result.success(orderService.page(page, size, orderNo, algoType, groupCode, storeCode,
                status, startDate, endDate, targetType, productId, channels, brand, promotionPhase));
    }

    /** 已鉴权订单的共享推广效果快照；不开放客户端写入。 */
    @GetMapping("/{orderNo}/promotion-data")
    @RequirePermission(menu = "promotion-sales-config", anyOf = "promotion-sales-insights")
    public Result<AdOrderPromotionReportVO> promotionData(@PathVariable String orderNo) {
        return Result.success(promotionReportService.report(orderNo));
    }

    /** 订单详情（含明细） */
    @GetMapping("/{orderNo}")
    @RequirePermission(menu = "promotion-sales-config", anyOf = "promotion-sales-insights")
    public Result<AdOrderDetailVO> detail(@PathVariable String orderNo) {
        return Result.success(orderService.detail(orderNo));
    }

    /**
     * 推廣記錄摘要：服务端按动态有效状态统计，不受前端分页影响。
     * <p>路径必须比 {@code /{orderNo}} 更具体，Spring 才会把本路径判为字面量匹配而不是当成单号查详情。
     */
    @GetMapping("/summary")
    @RequirePermission(menu = "promotion-sales-config", anyOf = "promotion-sales-insights")
    public Result<AdOrderSummaryVO> summary(
            @RequestParam(required = false) String groupCode,
            @RequestParam(required = false) String storeCode,
            @RequestParam(required = false) String brand,
            @RequestParam(required = false) Integer algoType,
            @RequestParam(required = false) List<Integer> channels,
            @RequestParam(required = false) String startDate,
            @RequestParam(required = false) String endDate) {
        return Result.success(orderService.summary(groupCode, storeCode, brand, algoType, channels, startDate, endDate));
    }

    /**
     * 訂單列表「推廣商品」下拉候選（只读）。
     * <p>路径必须比 {@code /{orderNo}} 更具体，Spring 才会把本路径判为字面量匹配而不是当成单号查详情。
     */
    @GetMapping("/product-options")
    @RequirePermission(menu = "promotion-sales-config", anyOf = "promotion-sales-insights")
    public Result<PageResult<AdOrderProductOptionVO>> productOptions(
            @RequestParam(required = false) String keyword,
            @RequestParam(defaultValue = "1") long page,
            // 默认 30：下拉一次取满一屏搜索词，又不把全量商品灌进浏览器
            @RequestParam(defaultValue = "30") long size,
            @RequestParam(required = false) Integer algoType,
            @RequestParam(required = false) String groupCode,
            @RequestParam(required = false) String storeCode,
            @RequestParam(required = false) List<Integer> channels) {
        return Result.success(orderService.productOptions(keyword, page, size, algoType, groupCode, storeCode, channels));
    }

    /** 退款 */
    @PostMapping("/{orderNo}/refund")
    @RequirePermission(menu = "promotion-sales-config", action = "edit")
    public Result<AdOrderDetailVO> refund(@PathVariable String orderNo) {
        if (!rateLimiter.tryAcquire("ad:refund", 5, 60_000L)) {
            throw new BusinessException("退款操作過於頻繁，請稍後再試");
        }
        return Result.success("退款成功", orderService.refund(orderNo));
    }

    /** 按商品行部分退款（多商品订单）：剩余格子重算裁决，跌档差额由退款方承担 */
    @PostMapping("/{orderNo}/refund-product")
    @RequirePermission(menu = "promotion-sales-config", action = "edit")
    public Result<AdOrderDetailVO> refundProduct(@PathVariable String orderNo, @RequestParam String productId) {
        if (!rateLimiter.tryAcquire("ad:refund", 5, 60_000L)) {
            throw new BusinessException("退款操作過於頻繁，請稍後再試");
        }
        return Result.success("退款成功", orderService.refundProduct(orderNo, productId));
    }

    /** 取消订单 */
    @PostMapping("/{orderNo}/cancel")
    @RequirePermission(menu = "promotion-sales-config", action = "edit")
    public Result<AdOrderDetailVO> cancel(@PathVariable String orderNo) {
        if (!rateLimiter.tryAcquire("ad:cancel", 5, 60_000L)) {
            throw new BusinessException("取消操作過於頻繁，請稍後再試");
        }
        return Result.success("取消成功", orderService.cancel(orderNo));
    }
}
