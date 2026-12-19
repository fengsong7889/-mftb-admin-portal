/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属作者个人所有的专有软件，完整许可见仓库根目录 LICENSE。
 */
package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
import java.time.LocalDateTime;

/** 独立展示快照，不属于订单账本。 */
@Data
@TableName("biz_ad_order_promo_snapshot")
public class AdOrderPromoSnapshot {
    @TableId(type = IdType.AUTO)
    private Long id;
    private Long orderId;
    private String source;
    private Integer schemaVersion;
    private Long dataVersion;
    private String generatorVersion;
    private String eligibilityKey;
    private String payload;
    private LocalDateTime generatedAt;
    private LocalDateTime updatedAt;
}
