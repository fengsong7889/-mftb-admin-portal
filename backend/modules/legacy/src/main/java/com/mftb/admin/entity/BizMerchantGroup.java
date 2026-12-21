package com.mftb.admin.entity;

import com.baomidou.mybatisplus.annotation.FieldFill;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableLogic;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 商户集团实体
 */
@Data
@TableName("biz_merchant_group")
public class BizMerchantGroup {

    @TableId
    private Long id;

    /** 集团ID（如 G001） */
    private String groupCode;

    /** 集团名称 */
    private String groupName;

    /** 登录主账号 */
    private String loginAccount;

    /** 來源渠道：platform=平台入駐 / bd=BD拓展 / invite=邀請入駐（商家中台批次1） */
    private String sourceChannel;

    /** 默认广告/资金交易地区；不改变门店地址、商圈或经营结算币种。 */
    private String defaultBillingTerritoryCode;

    /** 最后更新人 */
    private String updatedBy;

    /** 逻辑删除 */
    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
