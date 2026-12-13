/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantFeedbackQuery;
import com.mftb.admin.dto.MerchantFeedbackVO;
import com.mftb.admin.dto.PageResult;

/**
 * 商家意見服务（商家中台 · 商戶集團管理）
 * <p>后台只提供查看与标记已处理，不提供新增/编辑/删除：反馈内容由商家端提交，
 * 后台改内容等于伪造商家原话。
 */
public interface MerchantFeedbackService {

    /** 分页查询商家意見（筛选口径跟随源系统 6 项） */
    PageResult<MerchantFeedbackVO> list(MerchantFeedbackQuery query);

    /** 查询单条详情 */
    MerchantFeedbackVO get(Long id);

    /** 标记已处理：写入处理人（服务端当前操作人）与处理时间 */
    MerchantFeedbackVO markHandled(Long id);
}
