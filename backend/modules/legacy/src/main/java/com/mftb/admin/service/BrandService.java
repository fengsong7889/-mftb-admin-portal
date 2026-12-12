/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.BrandQuery;
import com.mftb.admin.dto.BrandRequest;
import com.mftb.admin.dto.BrandVO;
import com.mftb.admin.dto.PageResult;

/**
 * 集团门店品牌库服务
 */
public interface BrandService {

    /** 分页查询品牌 */
    PageResult<BrandVO> list(BrandQuery query);

    /** 新增品牌 */
    BrandVO create(BrandRequest request);

    /** 编辑品牌（品牌码值不可修改） */
    BrandVO update(Long id, BrandRequest request);

    /** 删除品牌（存在关联门店时禁止删除） */
    void delete(Long id);
}
