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
 * 商家意見（商家端反馈台账）实体（商家中台 · 商戶集團管理）
 * <p>后台只读 + 标记已处理，新增入口在商家端；品牌与业务类型存提交时的码值快照，
 * 避免门店后续改品牌后历史反馈失真。
 */
@Data
@TableName("biz_merchant_feedback")
public class BizMerchantFeedback {

    @TableId
    private Long id;

    /** 集团主键（关联 biz_merchant_group.id） */
    private Long groupId;

    /** 门店主键（关联 biz_store.id；集团级反馈可空） */
    private Long storeId;

    /** 所属品牌（提交时快照，码值与 biz_store.brand 一致） */
    private String brand;

    /** 业务类型（提交时快照，码值与 biz_store.biz_channel 一致） */
    private String bizType;

    /** 问题类型 */
    private String issueType;

    /** 问题描述 */
    private String description;

    /** 登录端口：1=商家端 App 2=商家端 Web */
    private Integer loginPort;

    /** App 版本号 */
    private String appVersion;

    /** 联系人 */
    private String contactName;

    /** 用户电话 */
    private String userPhone;

    /** 状态：1=待处理 2=已处理 */
    private Integer status;

    /** 反馈时间（商家端提交时间，非入库时间） */
    private LocalDateTime feedbackAt;

    /** 处理人（服务端取当前操作人，不接受前端传入） */
    private String handledBy;

    /** 处理时间 */
    private LocalDateTime handledAt;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
