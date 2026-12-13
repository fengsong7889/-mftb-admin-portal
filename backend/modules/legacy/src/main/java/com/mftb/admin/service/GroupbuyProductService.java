/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.PointsTemplateVO;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.ProductRow;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagRequest;
import com.mftb.admin.dto.GroupbuyCatalogDTOs.TagVO;
import com.mftb.admin.dto.GroupbuyProductDTOs.ProductRequest;
import com.mftb.admin.dto.PageResult;

import java.time.LocalDate;
import java.util.List;

/**
 * 團購到店「商品管理域」服务（商家中台批次3）
 * <p>商品本体不另建一套读写：仍走 {@link GroupbuyProductAdminService}（同一张 biz_groupbuy_product、
 * 同一套字段白名单），本服务只负责团购侧的视图补名与三套字典。
 */
public interface GroupbuyProductService {

    /** 商品分页：与广告侧同口径过滤，额外批量回填标签名与模板名 */
    PageResult<ProductRow> listProducts(String brand, String groupCode, String storeCode, String keyword,
                                        String categoryCode, Integer listed, String saleStatus,
                                        LocalDate saleDateFrom, LocalDate saleDateTo, long page, long size);

    /** 编辑回显：按ID取单个商品行（含标签名与模板名） */
    ProductRow getProduct(Long id);

    ProductRow createProduct(ProductRequest request);

    ProductRow updateProduct(Long id, ProductRequest request);

    ProductRow setListed(Long id, Integer enabled);

    ProductRow copyProduct(Long id);

    void deleteProduct(Long id);

    ProductRow bindStores(Long id, List<Long> storeIds);

    /**
     * 商品分类树
     *
     * @param includeDisabled true=含停用（团购管理页要看全量并逐条启用/停用）；
     *                        false=只返回启用中的树（供下拉选择用）
     */
    List<CategoryNode> listCategories(boolean includeDisabled, String keyword);

    CategoryNode createCategory(CategoryRequest request);

    CategoryNode updateCategory(Long id, CategoryRequest request);

    /** 狀態切换：沿用存量 1=启用 0=停用 */
    CategoryNode toggleCategory(Long id, Integer status);

    /* 商品分类刻意不开放删除：源系统菜单名就是「商品分类(主管勿刪)」，行操作只有編輯/隱藏/顯示；
     * 类目编码已写进商品行，删类目会让存量商品挂在一个不存在的分类上。 */

    List<TagVO> listTags(String keyword);

    TagVO createTag(TagRequest request);

    /**
     * 编辑标签（状态在表单内改）。
     * <p>源系统该行只有 商品管理/編輯/刪除，没有停用开关，因此不开独立 toggle 入门：
     * 多一个接口只会多一个没人能授权到的死路径。
     */
    TagVO updateTag(Long id, TagRequest request);

    void deleteTag(Long id);

    List<PointsTemplateVO> listTemplates(String keyword, Integer status);

    PointsTemplateVO createTemplate(PointsTemplateRequest request);

    PointsTemplateVO updateTemplate(Long id, PointsTemplateRequest request);

    void deleteTemplate(Long id);
}
