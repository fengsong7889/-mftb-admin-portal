/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 商家员工自助改密请求。
 * <p>字段与平台 ChangePasswordRequest 同口径：长度上限与 PasswordPolicy.MAX_LENGTH 一致，
 * 超长在进 BCrypt 之前就被挡掉，避免拿 4KB 输入做慢哈希当 DoS 面。
 * <p>不含账号字段：改的是谁由认证主体决定，前端传 accountId 一律不认。
 */
@Data
public class MerchantChangePasswordRequest {

    /** 当前口令，服务端与 password_hash 比对后才允许改 */
    @NotBlank(message = "當前密碼不能為空")
    @Size(max = 64, message = "當前密碼長度超出允許範圍")
    private String oldPassword;

    /** 新口令，须通过 PasswordPolicy（长度/字符类别/个人信息/弱口令） */
    @NotBlank(message = "新密碼不能為空")
    @Size(max = 64, message = "新密碼長度超出允許範圍")
    private String newPassword;

    /** 确认口令，服务端仍要比一致——前端校验只是 UX，不是安全边界 */
    @NotBlank(message = "確認密碼不能為空")
    @Size(max = 64, message = "確認密碼長度超出允許範圍")
    private String confirmPassword;
}
