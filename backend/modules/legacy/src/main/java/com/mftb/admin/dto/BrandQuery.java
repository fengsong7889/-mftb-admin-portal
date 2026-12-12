/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.dto;

import lombok.Getter;
import lombok.Setter;

/**
 * 品牌库列表查询条件
 */
@Getter
@Setter
public class BrandQuery {

    /** 页码，从 1 开始 */
    private long page = 1;

    /** 每页条数 */
    private long size = 10;

    /** 品牌名称/英文名/码值（模糊匹配） */
    private String keyword;

    /** 状态：1=启用 2=停用 */
    private Integer status;
}
