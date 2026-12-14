/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

/**
 * 商家員工帳號↔門店（一員工可多店）。
 * <p>不用唯一约束之外的任何外键：门店停用后账号仍要留档，外键会挡住停用/删除。
 */
@Data
@TableName("biz_merchant_account_store")
public class BizMerchantAccountStore {

    @TableId
    private Long id;

    /** 商家員工帳號 id */
    private Long accountId;

    /** 門店 id */
    private Long storeId;
}
