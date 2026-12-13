/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryQuery;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.CategoryVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.ParamVO;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagRequest;
import com.mftb.admin.dto.DeliveryCatalogDTOs.TagVO;

import java.util.List;

/**
 * 外卖到家分类配置服务（商品平台分类 / 门店营业品类 / 商品标签 / 商品参数）
 * <p>scope 由调用方（控制器按权限锚点）传入并强制覆盖请求体里的同名字段，
 * 否则一次越权提交就能把「门店营业品类」写进「商品平台分类」的树里。
 */
public interface DeliveryCatalogService {

    /** 分类域：商品平台分类 */
    int SCOPE_PRODUCT_CATEGORY = 1;
    /** 分类域：门店营业品类 */
    int SCOPE_STORE_CATEGORY = 2;

    /** 按域/频道查询分类列表（含子分类数与商品数） */
    List<CategoryVO> listCategories(int scope, CategoryQuery query);

    /** 新增分类（层级由父级推导，最多三级） */
    CategoryVO createCategory(int scope, CategoryRequest request);

    /** 编辑分类（不允许把自己或自己的后代设为父级，避免环） */
    CategoryVO updateCategory(int scope, Long id, CategoryRequest request);

    /** 删除分类：有子分类或被商品引用时拒绝 */
    void deleteCategory(int scope, Long id);

    /** 标签列表（含关联商品数） */
    List<TagVO> listTags(String keyword);

    TagVO createTag(TagRequest request);

    TagVO updateTag(Long id, TagRequest request);

    /** 删除标签：仍被商品引用时拒绝，避免商品挂到不存在的标签上 */
    void deleteTag(Long id);

    /** 参数列表 */
    List<ParamVO> listParams(String keyword);

    ParamVO createParam(ParamRequest request);

    ParamVO updateParam(Long id, ParamRequest request);

    void deleteParam(Long id);
}
