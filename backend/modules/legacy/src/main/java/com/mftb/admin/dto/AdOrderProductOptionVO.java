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
 * 订单列表「推廣商品」下拉候选（来自历史订单的商品快照，不是当前团购目录）。
 * <p>
 * 只两个字段是刻意的：下拉要的是「能筛到单的编码 + 看得懂的名字」，把价格、上下架状态
 * 一并带出来会让用户误以为这里能选到「可新下单的商品」——那是购买页目录接口的职责。
 */
@Data
public class AdOrderProductOptionVO {

    /** 团购商品编码（选中后按编码精确筛单） */
    private String productId;

    /** 商品名称成交快照：目录改名或商品已删除，历史订单里仍按当初的名称显示 */
    private String productName;
}
