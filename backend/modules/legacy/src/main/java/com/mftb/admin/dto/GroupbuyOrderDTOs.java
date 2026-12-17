/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * 團購到店「订单中心」传输对象：訂單 / 核銷碼 / 預約單 / 評價 / 高頻詞
 * <p>四个台账一律只读（拆分方案 §九 第 4 条），因此没有 XxxRequest 写模型；
 * 唯一可写的是高频词配置。查询条件用 GET + @RequestParam 绑定到本文件的 Query 类，
 * 不引入 POST 查询——台账查询无副作用，语义上就该是可缓存的读请求。
 */
public final class GroupbuyOrderDTOs {

    private GroupbuyOrderDTOs() {
    }

    /**
     * 台账分页结果。
     * <p>stats 用 Map 而不是四份近重复的 Stats 类：键集合由服务层固定并在文档里写死，
     * 前端按 key 取数（类型收成 Record&lt;string, number&gt;），加一个卡片不用改后端类型定义。
     * 值一律放 BigDecimal——计数与金额混在一张 Map 里，用 Long 会强制前端区分两种数字格式。
     */
    @Data
    public static class LedgerPage<T> {
        private List<T> records;
        private long total;
        private Map<String, BigDecimal> stats;
    }

    // ---------------- 訂單 ----------------

    @Data
    public static class OrderQuery {
        /** 訂單編號（模糊） */
        private String orderNo;
        /** 商品編號 / 商品名稱（模糊，源系统就是一个输入框匹配两列） */
        private String product;
        /** 核銷碼（模糊，命中即返回该订单） */
        private String verifyCode;
        /** 集團名稱（模糊，匹配快照列） */
        private String groupName;
        private Integer orderStatus;
        private Integer activityType;
        private String payChannel;
        /** 下單時間起（含） */
        private LocalDate dateFrom;
        /** 下單時間止（含当天） */
        private LocalDate dateTo;
        private long page = 1;
        private long pageSize = 20;
    }

    @Data
    public static class OrderVO {
        private Long id;
        private String orderNo;
        private Integer orderStatus;
        private Integer activityType;
        private String groupCode;
        private String groupName;
        private String brand;
        private Long productId;
        private String productCode;
        private String productName;
        private String productType;
        private String categoryName;
        private String salePlatform;
        private String payChannel;
        /** 脱敏后的手机号：本入口不做「查用户手机」的活，整库明文手机号外泄面不值得 */
        private String userPhone;
        private String userNickname;
        private BigDecimal goodsAmount;
        private BigDecimal orderAmount;
        private Integer pointsDeduct;
        private BigDecimal pointsAmount;
        private BigDecimal platformSubsidy;
        private BigDecimal userPaid;
        private LocalDateTime orderedAt;
        private LocalDateTime finishedAt;
        /** 该订单下的核銷碼（列表最多展示 2 张 + 省略号由前端处理） */
        private List<String> verifyCodes;
    }

    // ---------------- 核銷碼 ----------------

    @Data
    public static class VerificationQuery {
        private String verifyCode;
        private String orderNo;
        /** 商品編號 / 名稱（模糊） */
        private String product;
        private Integer codeStatus;
        private Integer codeType;
        /** 是否第三方核銷：1/0，null=不限 */
        private Integer thirdParty;
        private LocalDate dateFrom;
        private LocalDate dateTo;
        private long page = 1;
        private long pageSize = 20;
    }

    @Data
    public static class VerificationVO {
        private Long id;
        private String verifyCode;
        private Integer codeStatus;
        private Integer codeType;
        private String recordNo;
        private Integer thirdParty;
        private Integer revoked;
        private Integer verifyCount;
        private String orderNo;
        /** 核銷門店（業務系統回傳；無歸屬為 null） */
        private Long storeId;
        private String storeName;
        private String groupName;
        private String brand;
        private String productCode;
        private String productName;
        private String productType;
        private String categoryName;
        private Integer activityType;
        private String saleChannel;
        private String payChannel;
        private String userPhone;
        private String userNickname;
        private BigDecimal orderAmount;
        private BigDecimal userPaid;
        private LocalDateTime validStart;
        private LocalDateTime validEnd;
        private LocalDateTime verifiedAt;
        private LocalDateTime orderedAt;
        /** 关联预约单状态（无预约则为 null）——核销码列表要能看出这张券是否已排期 */
        private Integer appointmentStatus;
    }

    // ---------------- 預約單 ----------------

    @Data
    public static class AppointmentQuery {
        private String orderNo;
        private String verifyCode;
        private String appointName;
        private String appointPhone;
        private String storeName;
        private Integer appointmentStatus;
        private LocalDate dateFrom;
        private LocalDate dateTo;
        private long page = 1;
        private long pageSize = 20;
    }

    @Data
    public static class AppointmentVO {
        private Long id;
        private String orderNo;
        private String verifyCode;
        private Integer appointmentStatus;
        private Long storeId;
        private String storeName;
        private String groupName;
        private String brand;
        private String productCode;
        private String productName;
        private String specLabel;
        private String categoryName;
        private Integer activityType;
        private String saleChannel;
        private String payChannel;
        private String appointName;
        private String appointPhone;
        private String appointEmail;
        private String notifyMethod;
        private String platformRemark;
        private String userRemark;
        private BigDecimal orderAmount;
        private BigDecimal userPaid;
        private LocalDateTime appointAt;
        private LocalDateTime orderedAt;
    }

    // ---------------- 評價 ----------------

    @Data
    public static class ReviewQuery {
        private String orderNo;
        private String storeName;
        private String userNickname;
        /** 綜合評分下限（含） */
        private Integer scoreMin;
        /** 綜合評分上限（含） */
        private Integer scoreMax;
        /** 是否违规：1/0，null=不限 */
        private Integer violation;
        /** 商家是否已回覆：1/0，null=不限 */
        private Integer merchantReplied;
        private LocalDate dateFrom;
        private LocalDate dateTo;
        private long page = 1;
        private long pageSize = 20;
    }

    @Data
    public static class ReviewVO {
        private Long id;
        private String orderNo;
        private Long storeId;
        private String storeName;
        private String groupName;
        private String userPhone;
        private String userNickname;
        private Integer reviewSource;
        private LocalDateTime reviewedAt;
        private Integer quality;
        private Integer scoreTotal;
        private Integer scoreTaste;
        private Integer scoreService;
        private Integer scoreEnv;
        private Integer scorePrice;
        private String content;
        private Integer imageCount;
        private Integer violation;
        private Integer merchantReplied;
        private Integer isTop;
        private Integer visible;
        /** 命中的高频词（列表「高頻詞」列与详情都用它，避免前端再拼一遍匹配逻辑） */
        private List<String> hitKeywords;
    }

    // ---------------- 高頻詞（本批唯一可写） ----------------

    @Data
    public static class KeywordVO {
        private Long id;
        private String keyword;
        private Integer hitCount;
        private Integer status;
        private String updatedBy;
        private LocalDateTime updatedAt;
    }

    @Data
    public static class KeywordRequest {
        /** 高頻詞 */
        private String keyword;
        /** 狀態：1=啟用 2=停用 */
        private Integer status;
    }
}
