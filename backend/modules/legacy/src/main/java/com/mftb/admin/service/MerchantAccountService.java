/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantAccountDTOs.AccountQuery;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountRequest;
import com.mftb.admin.dto.MerchantAccountDTOs.AccountVO;
import com.mftb.admin.dto.PageResult;

/**
 * 商家員工帳號服务（批次6 第二步 S3a）。
 * <p>本片只做「平台运营维护商家账号」；商家侧登录边界（独立端点、token 域、权限快照）
 * 属 S3b，届时登录时才会校验冻结状态。
 */
public interface MerchantAccountService {

    /** 分页：门店名/角色名先收敛成 id 集合，命不中直接空页（不退化成不过滤） */
    PageResult<AccountVO> list(AccountQuery query);

    AccountVO create(AccountRequest request);

    /** 编辑：登录账号可改（改后唯一性重新校验）；口令留空表示不改 */
    AccountVO update(Long id, AccountRequest request);

    /** 凍結/啟用：1=啟用 2=凍結登錄 */
    AccountVO setStatus(Long id, Integer status);

    /** 逻辑删除；会释放登录账号唯一键，避免同名账号再也建不出来 */
    void delete(Long id);

    /** 重置口令（运营侧代改，不回显旧口令） */
    void resetPassword(Long id, String newPassword);
}
