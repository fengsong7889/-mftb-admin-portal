package com.mftb.admin.service;

import com.mftb.admin.dto.BatchDataAuthorizationRequest;
import com.mftb.admin.dto.BatchDataAuthorizationStoreRequest;
import com.mftb.admin.dto.DataAuthorizationRequest;
import com.mftb.admin.dto.DataAuthorizationStoreVO;
import com.mftb.admin.dto.DataAuthorizationVO;

import java.util.List;
import java.util.Map;

/**
 * 数据授权管理服务
 */
public interface DataAuthorizationService {

    /** 查询全部数据授权记录(关联角色/部门/商家名称) */
    List<DataAuthorizationVO> list(String targetType, Long targetId);

    /** 新增数据授权 */
    DataAuthorizationVO create(DataAuthorizationRequest request);

    /** 编辑数据授权 */
    DataAuthorizationVO update(Long id, DataAuthorizationRequest request);

    /** 删除数据授权(逻辑删除) */
    void delete(Long id);

    /** 启用状态的角色下拉选项 (id, name, userCount) */
    List<Map<String, Object>> roleOptions();

    /** 全部部门下拉选项 (id, name, nameEn, parentId, status, userCount) */
    List<Map<String, Object>> departmentOptions();

    /** 全部商家集团下拉选项 (groupCode, groupName) */
    List<Map<String, Object>> merchantGroupOptions();

    /** 诊断：检查数据授权相关表与字段是否就绪 */
    List<Map<String, Object>> diagnose();

    /** 批量新增数据授权（跳过已存在的组合） */
    List<DataAuthorizationVO> batchCreate(BatchDataAuthorizationRequest request);

    /** 批量删除数据授权 */
    void batchDelete(List<Long> ids);

    /** 查询门店粒度授权记录（关联门店/集团/对象名称） */
    List<DataAuthorizationStoreVO> listStores(String targetType, Long targetId);

    /**
     * 批量新增门店授权（跳过已存在的组合）。
     * <p>门店必须属于该授权对象当前已授权的集团，否则 422——否则会出现「集团已撤、门店仍生效」的残留提权。
     */
    List<DataAuthorizationStoreVO> batchCreateStores(BatchDataAuthorizationStoreRequest request);

    /** 批量删除门店授权 */
    void batchDeleteStores(List<Long> ids);

    /** 门店下拉选项（按集团：storeCode / storeName / groupCode / groupName） */
    List<Map<String, Object>> storeOptions(List<String> groupCodes);
}
