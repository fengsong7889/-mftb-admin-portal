/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.dto;

import lombok.Data;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/** 两端共用的推广效果读模型；来源标识不能作为资金或投放状态的依据。 */
@Data
public class AdOrderPromotionReportVO {
    private String orderNo;
    private Integer algoType;
    private String adName;
    private String pricingNo;
    private String brand;
    private Integer channel;
    private String storeName;
    private String source;
    private long dataVersion;
    private LocalDateTime generatedAt;
    private Summary summary = new Summary();
    private List<PromotionRecord> records = new ArrayList<>();

    @Data
    public static class Summary {
        private long totalImpressions;
        private long totalClicks;
        private long promotionDays;
        private long promotionSlots;
        private BigDecimal averageClickRate = BigDecimal.ZERO;
        private Long purchasedImpressions;
        private Long consumedImpressions;
        private Long remainingImpressions;
    }

    @Data
    public static class PromotionRecord {
        private String recordKey;
        private String date;
        private Integer regionCode;
        private String region;
        private String slot;
        private String productId;
        private String productName;
        private String labelName;
        private String scenario;
        private String skinName;
        private String packageName;
        private long impressions;
        private long clicks;
        private BigDecimal clickRate = BigDecimal.ZERO;
        private BigDecimal consumedAmount;
        private PathData paths = new PathData();
    }

    @Data
    public static class PathData {
        private List<PathRow> rows = new ArrayList<>();
        private long totalImpressions;
        private long totalClicks;
        private long unattributedImpressions;
        private long unattributedClicks;
    }

    @Data
    public static class PathRow {
        private String waterfallId;
        private String strategyCode;
        private String strategyName;
        private long impressions;
        private long clicks;
    }
}
