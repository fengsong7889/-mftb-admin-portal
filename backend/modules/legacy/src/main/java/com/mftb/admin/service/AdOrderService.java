package com.mftb.admin.service;

import com.mftb.admin.dto.AdOrderDetailVO;
import com.mftb.admin.dto.AdOrderVO;
import com.mftb.admin.dto.PageResult;

/**
 * 推广广告订单服务（订单查询 + 退款）
 */
public interface AdOrderService {

    /** 订单分页查询（targetType 1=门店 2=商品；productId 商品编码精确匹配） */
    PageResult<AdOrderVO> page(long page, long size, String orderNo, Integer algoType,
                               String groupCode, String storeCode, Integer status,
                               String startDate, String endDate, Integer targetType, String productId);

    /** 订单详情（含明细） */
    AdOrderDetailVO detail(String orderNo);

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
