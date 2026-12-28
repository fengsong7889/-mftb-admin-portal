package com.mftb.admin.service;

import com.mftb.admin.dto.GiftApplyVO;
import com.mftb.admin.dto.GiftAvailableSummaryVO;
import com.mftb.admin.dto.GiftConsumeVO;
import com.mftb.admin.dto.GiftDeductRequest;
import com.mftb.admin.dto.GiftRecordRequest;
import com.mftb.admin.dto.GiftRecordVO;
import com.mftb.admin.dto.PageResult;

import java.util.List;

/**
 * 赠送管理服务
 */
public interface GiftService {

    /** 分页查询赠送记录（推广赠送列表，按门店+广告类型聚合为一行） */
    PageResult<GiftRecordVO> listRecords(long page, long size, Long groupId, Long storeId, String brand, String adType);

    /** 查询指定门店+广告类型下的逐笔赠送记录（赠送明细页） */
    List<GiftRecordVO> listRecordsByStore(Long storeId, String adType);

    /**
     * 提交赠送申请：需审批时只建审批流程（不产生额度），停用时直接入账。
     * <p>界面必须调本方法而不是 createRecord，否则「提交」会在跳过审批的情况下直接加额度。
     */
    GiftApplyVO apply(GiftRecordRequest request);

    /** 直接入账赠送额度（仅限审批停用；审批启用中的类型会被拒绝） */
    GiftRecordVO createRecord(GiftRecordRequest request);

    /** 查询赠送明细详情（按集团+门店+广告类型聚合） */
    GiftRecordVO getRecordDetail(Long id);

    /** 扣除赠送天数 */
    void deductDays(Long id, GiftDeductRequest request);

    /** 分页查询消费流水；tradeTypes 为逗号分隔的多类型筛选，tradeType 仍保留单值精确匹配 */
    PageResult<GiftConsumeVO> listConsume(long page, long size, Long groupId, Long storeId, String brand,
                                          String adType, String tradeType, String tradeTypes, String giftId, String orderNo,
                                          String algorithmId, String startDate, String endDate);

    /** 门店在指定广告类型下的可用赠送天数合计（可用、未过期、有余额） */
    int availableDays(Long storeId, String adType);
    int availableDays(Long storeId, String adType, String currencyCode, String brand);

    /** 门店全广告类型可用赠送汇总；与下单抵扣共用可用性口径，天数/曝光分单位 */
    GiftAvailableSummaryVO availableSummary(Long storeId);

    /**
     * 广告下单扣减赠送天数: 按到期时间 FIFO 扣减可用记录并写消费流水（tradeType=ad_purchase）
     * 余额不足时抛业务异常
     */
    void deductForOrder(Long storeId, String adType, int days, String orderNo,
                        String algorithmId, String algorithmName);
    void deductForOrder(Long storeId, String adType, int days, String orderNo,
                        String algorithmId, String algorithmName, String currencyCode, String brand);

    /**
     * 广告退款回补赠送权益: 按该订单 ad_purchase 消费流水逆序（先到期晚的先回）原批次，
     * 仅回补尚未过期的批次，不顺延效期、不新建批次、不折现（tradeType=ad_refund_restore）。
     * <p>调用方同一事务内持订单行锁，重复调用由「已回补流水 ≥ 应回」拦截；天数/曝光共用同一数量口径。
     */
    int restoreForOrder(Long storeId, String adType, int days, String orderNo,
                        String algorithmId, String algorithmName);
}
