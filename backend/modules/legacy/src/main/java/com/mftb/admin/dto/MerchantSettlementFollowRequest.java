/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 商家入驻跟进请求（写备注 + 操作人 + 时间）
 */
@Data
public class MerchantSettlementFollowRequest {

    @NotBlank(message = "跟進內容不能為空")
    @Size(max = 255, message = "跟進內容最多 255 個字符")
    private String remark;
}
