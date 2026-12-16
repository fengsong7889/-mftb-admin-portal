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
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 商家員工帳號（批次6 第二步 S3a）。
 * <p>不复用 sys_user：商家账号的归属（集团/门店）、角色（role_scope=2）与平台员工完全不同，
 * 混表等于让两套受众共用同一套鉴权与会话，商家登录后能看到的范围无法只靠角色收敛。
 * <p>口令只存 BCrypt 散列；{@code status=2} 为冻结登录，由登录端点服务端校验。
 */
@Data
@TableName("biz_merchant_account")
public class BizMerchantAccount {

    @TableId
    private Long id;

    /** 所屬集團 */
    private Long groupId;

    /** 人員姓名 */
    private String name;

    /** 手機號碼 */
    private String phone;

    /** 登錄帳號（全局唯一） */
    private String loginAccount;

    /** 口令散列（BCrypt），出参一律不帶 */
    private String passwordHash;

    /** 員工角色（sys_role.id，必须 role_scope=2） */
    private Long roleId;

    /** 狀態：1=啟用 2=凍結登錄 */
    private Integer status;

    /**
     * 令牌版本：签发商家令牌时写进 {@code tv} 声明，自助改密即 +1。
     * <p>商家令牌是无状态 JWT，库里没有会话登记位；没这个版本位就无法在改密后
     * 让改密前签发的令牌失效（被盗令牌会一直用到 24h 自然过期）。
     * <p>不对外输出：它只是会话失效凭据，不是业务字段。
     */
    @JsonIgnore
    private Integer tokenVersion;

    private String remark;

    private LocalDateTime lastLoginAt;

    private String updatedBy;

    @TableLogic
    private Integer deleted;

    @TableField(fill = FieldFill.INSERT)
    private LocalDateTime createdAt;

    @TableField(fill = FieldFill.INSERT_UPDATE)
    private LocalDateTime updatedAt;
}
