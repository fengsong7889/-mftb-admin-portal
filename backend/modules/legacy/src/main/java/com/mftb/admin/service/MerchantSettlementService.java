/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantSettlementVO;
import com.mftb.admin.dto.PageResult;

/**
 * 商家入驻服务（商家入駐 / 未入駐商家 两个菜单的门店派生视图）
 */
public interface MerchantSettlementService {

    /** 已入驻门店视图 */
    PageResult<MerchantSettlementVO> listSettled(String storeKeyword, String contactKeyword, long page, long size);

    /** 未入驻门店视图 */
    PageResult<MerchantSettlementVO> listUnsettled(String groupKeyword, String storeKeyword, long page, long size);

    /** 记录跟进：写备注、操作人与时间 */
    MerchantSettlementVO follow(Long storeId, String remark);

    /** 标记已入驻 */
    MerchantSettlementVO settle(Long storeId);

    /** 删除未入驻门店（仅未入驻可删，运营中门店须走门店管理） */
    void deleteUnsettled(Long storeId);
}
