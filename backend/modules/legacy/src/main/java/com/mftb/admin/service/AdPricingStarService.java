package com.mftb.admin.service;

import com.mftb.admin.dto.AdPricingStarRequest;
import com.mftb.admin.dto.AdPricingStarVO;
import com.mftb.admin.dto.PageResult;

import java.util.List;

/**
 * 无敌星星销售定价服务
 */
public interface AdPricingStarService {

    /**
     * 计价配置分页查询。
     *
     * @param channel    展示頻道（RecommendChannel：1=大首頁 2=外賣頻道 3=超市百貨 4=團購到店），非空时分页前过滤
     * @param targetType 推廣對象快照：1=門店 2=商品。传 1 时兼容存量 NULL（改造前的记录一律视为门店），
     *                   传 2 时精确匹配；不传则返回全部。筛选先于分页，避免跨对象混排。
     */
    PageResult<AdPricingStarVO> page(long page, long size, Long algoId, String brand, Integer status,
                                     Integer channel, Integer targetType);

    /** 计价配置详情（含分商圈日单价） */
    AdPricingStarVO detail(Long id);

    /** 按算法查询启用中的计价配置，无配置返回 null */
    AdPricingStarVO activeByAlgo(Long algoId);

    /**
     * 按「算法 + 業務頻道」查询启用中的计价配置，无配置返回 null。
     * <p>定价维度是算法×頻道，购买页必须带上頻道，否则会退化成「取 id 最大的一条」而错配价格。
     */
    AdPricingStarVO activeByAlgoAndChannel(Long algoId, Integer channel);

    /** 指定算法类型下存在启用中定价配置的業務頻道（去重升序；brand 非空时再按品牌过滤） */
    List<Integer> listActiveChannels(Integer algoType, String brand);

    /** 新增计价配置 */
    AdPricingStarVO create(AdPricingStarRequest request);

    /** 编辑计价配置（商圈日单价整体替换） */
    AdPricingStarVO update(Long id, AdPricingStarRequest request);

    /** 启用/停用 */
    void updateStatus(Long id, Integer status);

    /** 删除（逻辑删除） */
    void delete(Long id);
}
