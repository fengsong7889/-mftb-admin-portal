/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

/**
 * 推广记录摘要（商家 APP 首页入口使用）
 * <p>
 * active 包含待推广与推广中；history 包含已推广、已退款与存量已取消记录。
 */
@Data
public class AdOrderSummaryVO {

    /** 进行中订单数 */
    private long active;

    /** 历史订单数 */
    private long history;

    /** 待推广订单数 */
    private long pending;

    /** 推广中订单数 */
    private long promoting;

    /** 已完成订单数 */
    private long completed;

    /** 已退款订单数（含存量已取消记录） */
    private long refunded;
}
