/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantContractQuery;
import com.mftb.admin.dto.MerchantContractRequest;
import com.mftb.admin.dto.MerchantContractStatsVO;
import com.mftb.admin.dto.MerchantContractVO;
import com.mftb.admin.dto.PageResult;

/**
 * 商家合同台账服务（本期台账口径：登记 + 状态，不做审核流）
 */
public interface MerchantContractService {

    /** 分页查询合同 */
    PageResult<MerchantContractVO> list(MerchantContractQuery query);

    /** 合同统计（口径跟随关键字条件，供列表页统计卡片使用） */
    MerchantContractStatsVO stats(MerchantContractQuery query);

    /** 查询合同详情（含历史活动与审核记录） */
    MerchantContractVO get(Long id);

    /** 新增合同 */
    MerchantContractVO create(MerchantContractRequest request);

    /** 终止合同（仅生效中可终止） */
    MerchantContractVO terminate(Long id);
}
