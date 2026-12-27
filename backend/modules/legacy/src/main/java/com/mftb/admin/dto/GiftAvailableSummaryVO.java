/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/** 门店全广告类型可用赠送汇总（首页展示，天数与曝光次数分单位） */
@Data
public class GiftAvailableSummaryVO {
    private int totalDays;
    private int totalExposures;
    private List<Item> items = new ArrayList<>();

    @Data
    public static class Item {
        private String adType;
        private int available;
        /** day=赠送天数；exposure=投流赠送曝光次数 */
        private String unit;
    }
}
