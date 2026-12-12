/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.Data;

/**
 * 品牌库新增/编辑请求
 * <p>brandCode 创建后不可修改（门店 brand 字段按码值关联，改码会断开关联）。
 */
@Data
public class BrandRequest {

    @NotBlank(message = "品牌碼值不能為空")
    @Size(max = 32, message = "品牌碼值最多 32 個字符")
    @Pattern(regexp = "^[A-Za-z0-9_-]+$", message = "品牌碼值僅允許字母、數字、下劃線與連字符")
    private String brandCode;

    @NotBlank(message = "品牌名稱不能為空")
    @Size(max = 64, message = "品牌名稱最多 64 個字符")
    private String brandName;

    @Size(max = 64, message = "品牌英文名稱最多 64 個字符")
    private String brandNameEn;

    /** 状态：1=启用 2=停用；不传按启用处理 */
    private Integer status;
}
