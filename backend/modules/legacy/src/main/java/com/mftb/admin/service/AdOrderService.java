package com.mftb.admin.service;

import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderProductOptionVO;
import com.mftb.admin.dto.AdOrderSummaryVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.PageResult;

import java.util.List;

/**
 * 推广广告订单服务（订单查询 + 退款）
 */
public interface AdOrderService {

    /**
     * 订单分页查询。
     *
     * @param targetType     1=门店 2=商品
     * @param productId      商品編碼精確匹配（商品訂單：主表快照與明細行歸屬任一命中）
     * @param channels       業務頻道範圍（廣告銷售入口 Tab 分流）：null/空=不限。
     *                       含美食外賣(2) 時一併放行頻道為空的存量單（前端也把它們歸美食外賣，兩邊口徑要一致）
     * @param storeCode      訂單門店**或**商品適用門店：團購到店商品訂單不選門店，
     *                       核銷範圍掛在商品的門店綁定表上，只比訂單 store_code 會永遠篩不到商品單
     */
    default PageResult<AdOrderVO> page(long page, long size, String orderNo, Integer algoType,
                                        String groupCode, String storeCode, Integer status,
                                        String startDate, String endDate, Integer targetType, String productId,
                                        List<Integer> channels) {
        return page(page, size, orderNo, algoType, groupCode, storeCode, status, startDate, endDate,
                targetType, productId, channels, null, null);
    }

    /**
     * 订单分页查询（品牌与推广阶段均为动态有效状态口径）。
     *
     * @param brand          品牌快照；为空时沿用数据范围授权，不额外收窄
     * @param promotionPhase active=待推广+推广中，history=已完成+已退款/存量取消；其他值不限
     */
    PageResult<AdOrderVO> page(long page, long size, String orderNo, Integer algoType,
                               String groupCode, String storeCode, Integer status,
                               String startDate, String endDate, Integer targetType, String productId,
                               List<Integer> channels, String brand, String promotionPhase);

    /** 推广记录摘要；状态按服务端动态有效状态计算，不受前端分页影响 */
    AdOrderSummaryVO summary(String groupCode, String storeCode, String brand, Integer algoType,
                             List<Integer> channels, String startDate, String endDate);

    /** 订单详情（含明细） */
    AdOrderDetailVO detail(String orderNo);

    /**
     * 订单列表「推廣商品」下拉候选：来源是<b>当前用户可见订单</b>的商品快照，不是团购目录。
     * <p>目录里已下架/已删除的商品，其历史订单仍需能被筛出；候选与列表共用同一集团数据范围。
     *
     * @param algoType   推广类型（为空则不限；明细表本身只承载無敵星星订单）
     * @param channels   業務頻道範圍（与列表入口 Tab 同一分流），null/空=不限
     */
    PageResult<AdOrderProductOptionVO> productOptions(String keyword, long page, long size,
                                                       Integer algoType, String groupCode,
                                                       String storeCode, List<Integer> channels);

    /** 退款：按取消扣费梯度计算应退金额，回补推广金账户并释放格子 */
    AdOrderDetailVO refund(String orderNo);

    /**
     * 按商品行部分退款（多商品订单）：退款基数 = 退款前剩余应付 − 退款后剩余应付
     * （时段折扣按商品×商圈×日、梯度按剩余总格子数重算），跌档差额由退款方承担；
     * 再逐格叠加取消扣费梯度，回补推广金并释放格子。剩余订单不补扣、不停投。
     */
    AdOrderDetailVO refundProduct(String orderNo, String productId);

    /** 取消订单：状态变为已取消(5)，释放格子并回补推广金 */
    AdOrderDetailVO cancel(String orderNo);
}
