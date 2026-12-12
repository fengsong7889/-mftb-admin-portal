package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 商户集团新增/编辑请求
 * <p>
 * 集团ID（group_code）由系统按 JT+6位序号自增生成，不接受前端传入
 */
@Data
public class MerchantGroupRequest {

    @NotBlank(message = "集團名稱不能為空")
    private String groupName;

    /** 登录主账号 */
    private String loginAccount;

    /** 來源渠道：platform=平台入駐 / bd=BD拓展 / invite=邀請入駐；可空 */
    @Size(max = 32, message = "來源渠道最多 32 個字符")
    private String sourceChannel;
}
