/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 團購訂單評價台账（只读）
 * <p>一单一评价（uk_order），与订单一对一：源系统就是这个粒度，多商品订单的评价挂在订单上。
 * 五分制分项 + 综合评分同时存：列表展示综合分，趋势分析要按分项算。
 */
@Data
@TableName("biz_groupbuy_review")
public class GroupbuyReview {

    @TableId
    private Long id;

    /** 關聯訂單編號 */
    private String orderNo;

    /** 門店 ID（不建外键，门店停用后评价仍要留档） */
    private Long storeId;

    /** 門店名稱快照 */
    private String storeName;

    private String groupCode;

    private String groupName;

    private String userPhone;

    private String userNickname;

    /** 评价来源：1=用户评价 2=系统邀请 */
    private Integer reviewSource;

    /** 评价时间 */
    private LocalDateTime reviewedAt;

    /** 品質分（高頻詞命中判定用） */
    private Integer quality;

    /** 綜合評分 1-5 */
    private Integer scoreTotal;

    /** 口味評分 */
    private Integer scoreTaste;

    /** 服務評分 */
    private Integer scoreService;

    /** 環境評分 */
    private Integer scoreEnv;

    /** 性價比評分 */
    private Integer scorePrice;

    /** 評價內容 */
    private String content;

    /** 圖片數 */
    private Integer imageCount;

    /** 是否違規：1=是 0=否 */
    private Integer violation;

    /** 商家是否已回覆：1=是 0=否 */
    private Integer merchantReplied;

    /** 是否置頂：1=是 0=否 */
    private Integer isTop;

    /** 是否可见：1=是 0=否 */
    private Integer visible;

    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
