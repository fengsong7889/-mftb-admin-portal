/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.SaleTagDTOs.AssignVO;
import com.mftb.admin.dto.SaleTagDTOs.OptionVO;
import com.mftb.admin.dto.SaleTagDTOs.TagRequest;
import com.mftb.admin.dto.SaleTagDTOs.TagVO;

import java.util.List;

/**
 * 商品售卖标签（独立词库）服务。
 * <p>频道（1外卖/2超市/3团购）贯穿字典与赋值：词条只属于一个频道，赋值只允许命中本频道启用词条，
 * 上限、去重、存在性、频道一致性与按业务线菜单的权限全部由服务端裁决，不信任前端传值。
 */
public interface SaleTagService {

    /** 字典列表（带被商品引用计数），供标签管理页。 */
    List<TagVO> listTags(int channel, String keyword);

    /** 选标下拉项（默认仅启用词条），供商品表单。 */
    List<OptionVO> listOptions(int channel, boolean includeDisabled, String keyword);

    TagVO createTag(int channel, TagRequest request);

    TagVO updateTag(Long id, TagRequest request);

    void deleteTag(Long id);

    /** 读取商品当前售卖标签。 */
    AssignVO getAssignment(int channel, Long productId);

    /** 整批替换商品售卖标签（≤10、去重、频道一致、存在性、启用）。 */
    AssignVO replaceAssignment(int channel, Long productId, List<Long> tagIds);
}
