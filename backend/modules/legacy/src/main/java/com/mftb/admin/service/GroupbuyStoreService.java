/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryNode;
import com.mftb.admin.dto.GroupbuyStoreDTOs.CategoryRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.DistrictVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.FacilityVO;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonRequest;
import com.mftb.admin.dto.GroupbuyStoreDTOs.RefundReasonVO;

import java.util.List;
import java.util.Map;

/**
 * 團購到店「門店管理域」服务：門店分類 / 自定義商圈 / 服務設施 / 退款原因
 */
public interface GroupbuyStoreService {

    /**
     * 門店分類树
     *
     * @param parentId 传值只取该节点的直接子级；为空返回整棵树（三级内）
     * @param keyword  分类名称模糊匹配（命中子级时一并带出父级路径）
     */
    List<CategoryNode> listCategories(Long parentId, String keyword);

    CategoryNode createCategory(CategoryRequest request);

    CategoryNode updateCategory(Long id, CategoryRequest request);

    /** 隱藏/顯示：源系统该列只有这两个态，不做删除以外的第三态 */
    CategoryNode toggleCategory(Long id, Integer status);

    void deleteCategory(Long id);

    List<DistrictVO> listDistricts(String keyword, Boolean status);

    DistrictVO createDistrict(DistrictRequest request);

    DistrictVO updateDistrict(Long id, DistrictRequest request);

    DistrictVO toggleDistrict(Long id, Integer status);

    void deleteDistrict(Long id);

    List<FacilityVO> listFacilities(String keyword);

    FacilityVO createFacility(FacilityRequest request);

    FacilityVO updateFacility(Long id, FacilityRequest request);

    void deleteFacility(Long id);

    /** 設施ID → 名稱，供门店列表回填設施列（一次取全量，字典规模有限） */
    Map<Long, String> facilityNames();

    List<RefundReasonVO> listRefundReasons(String keyword);

    RefundReasonVO createRefundReason(RefundReasonRequest request);

    RefundReasonVO updateRefundReason(Long id, RefundReasonRequest request);

    void deleteRefundReason(Long id);

    /** 批量刪除（源系统页操作）：整批校验，任一被占用即整批不删，避免半成功 */
    void deleteRefundReasons(List<Long> ids);
}
