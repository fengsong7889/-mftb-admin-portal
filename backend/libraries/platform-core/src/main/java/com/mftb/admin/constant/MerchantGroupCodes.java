/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.constant;

/**
 * 商户集团保留编码与来源渠道常量。
 * <p>
 * biz_merchant_group.group_code 由 {@code BizSeqService} 自增生成（JT000001 起），
 * 本类只登记**不参与自增**的保留值，供免登申请等「还没有真实集团」的链路挂靠。
 */
public final class MerchantGroupCodes {

    private MerchantGroupCodes() {
    }

    /**
     * 待分配集团编码：商家端 APP 免登提交的入驻申请先挂这里。
     * <p>biz_store.group_id 为 NOT NULL，而申请时申请人还没有集团，运营在
     * 「商家入驻」跟进后再把门店改挂到真实集团。取值 JT000000 刻意落在自增序列
     * 起点之前，不会与 BizSeqService 生成的编号撞车。
     */
    public static final String PENDING_ASSIGN = "JT000000";

    /** 待分配集团名称 */
    public static final String PENDING_ASSIGN_NAME = "待分配集團";

    /** 来源渠道：平台入驻（商家端 APP 自助申请） */
    public static final String SOURCE_PLATFORM = "platform";
}
