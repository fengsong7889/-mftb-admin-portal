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
 * 赠送申请提交结果。
 * <p>为什么要单独一个返回体而不是直接返回赠送记录：审批启用时申请提交不产生额度记录
 * （额度必须等流程终态通过后才入账），此时只有流程编号可回显。
 */
@Data
public class GiftApplyVO {

    /** true=已进入审批流（额度未生效）; false=审批停用，已直接入账 */
    private boolean needApproval;

    /** 审批流程编号（ZS + 年月日 + 4位自增），直接入账时为空 */
    private String flowNo;

    /** 赠送ID（仅直接入账时返回，供列表立即定位） */
    private String giftId;

    /** 赠送记录主键（仅直接入账时返回） */
    private Long recordId;

    public static GiftApplyVO ofFlow(String flowNo) {
        GiftApplyVO vo = new GiftApplyVO();
        vo.setNeedApproval(true);
        vo.setFlowNo(flowNo);
        return vo;
    }

    public static GiftApplyVO ofDirect(Long recordId, String giftId) {
        GiftApplyVO vo = new GiftApplyVO();
        vo.setNeedApproval(false);
        vo.setGiftId(giftId);
        vo.setRecordId(recordId);
        return vo;
    }
}
