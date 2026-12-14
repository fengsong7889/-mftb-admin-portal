/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Data;

import java.util.List;

/** 商家员工登录结果（S3b）。不含口令散列，也不含平台员工的任何字段。 */
@Data
public class MerchantLoginVO {

    private String token;
    private Long accountId;
    private String name;
    private String loginAccount;
    private Long groupId;
    private Long roleId;
    private List<Long> storeIds;
}
