/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

/**
 * 合同台账统计（列表页统计卡片口径：跟随关键字条件）
 */
@Data
public class MerchantContractStatsVO {

    /** 合同总数 */
    private long total;

    /** 生效中 */
    private long active;

    /** 已过期 */
    private long expired;

    /** 已终止 */
    private long terminated;
}
