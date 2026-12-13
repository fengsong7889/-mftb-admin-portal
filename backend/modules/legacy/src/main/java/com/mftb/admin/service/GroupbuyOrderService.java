/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.AppointmentVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordRequest;
import com.mftb.admin.dto.GroupbuyOrderDTOs.KeywordVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.LedgerPage;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.OrderVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.ReviewVO;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationQuery;
import com.mftb.admin.dto.GroupbuyOrderDTOs.VerificationVO;

import java.util.List;

/**
 * 團購到店「订单中心」服务（商家中台批次 3C）
 * <p>四个台账只读：订单/核销码/预约/评价的写入方是交易平台、门店端与第三方回传，
 * 本入口改这些行等于伪造交易记录。唯一可写的是高频词配置（它是分析口径，不是交易事实）。
 */
public interface GroupbuyOrderService {

    /** 订单分页：统计口径与列表同一份过滤条件（§E.8，禁止单独发不带条件的统计请求） */
    LedgerPage<OrderVO> listOrders(OrderQuery query);

    /** 订单详情：含该单全部核销码 */
    OrderVO getOrder(Long id);

    /** 核销码分页：批量回带关联预约状态，避免前端逐行问 */
    LedgerPage<VerificationVO> listVerifications(VerificationQuery query);

    /** 预约单分页 */
    LedgerPage<AppointmentVO> listAppointments(AppointmentQuery query);

    /** 评价分页：命中高频词由后端算好返回（前后端各写一遍匹配逻辑必然漂移） */
    LedgerPage<ReviewVO> listReviews(ReviewQuery query);

    /** 评价详情 */
    ReviewVO getReview(Long id);

    /** 高频词列表（不分页：词表本身是分析配置，量级为几十） */
    List<KeywordVO> listKeywords(String keyword, Integer status);

    KeywordVO createKeyword(KeywordRequest request);

    /** 编辑（含改名）：改名后命中数立即重算，否则列表数字与词面不符 */
    KeywordVO updateKeyword(Long id, KeywordRequest request);

    /** 状态切换：1=启用 2=停用。停用不重算命中数——历史命中数要留给人追溯 */
    KeywordVO setKeywordStatus(Long id, Integer status);

    /** 删除（逻辑删） */
    void deleteKeyword(Long id);
}
