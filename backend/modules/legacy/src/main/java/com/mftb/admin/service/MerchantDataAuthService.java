/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.dto.MerchantDataAuthRequest;
import com.mftb.admin.dto.MerchantDataAuthVO;

import java.util.List;
import java.util.Map;

/**
 * 商家数据授权服务（商家角色 → 集团 → 门店）。
 * <p>与平台侧数据授权共用同一对表（sys_data_authorization / sys_data_authorization_store，
 * target_type='role'），差别只在受众：这里只治理 role_scope=2 的集團側角色，
 * 且门店必须属于所选集团——商家员工账号在创建时已绑定集团。
 */
public interface MerchantDataAuthService {

    /** 全部启用中的商家角色及其当前数据授权（含员工人数与最后更新信息） */
    List<MerchantDataAuthVO> list();

    /** 读取某商家角色当前的数据授权（集团 + 门店） */
    MerchantDataAuthVO get(Long roleId);

    /** 整集合替换保存：集团只保留所选一个，门店只保留所选集合 */
    MerchantDataAuthVO save(Long roleId, MerchantDataAuthRequest request);

    /** 集团下拉选项（groupCode / groupName） */
    List<Map<String, Object>> groupOptions();

    /** 门店下拉选项（storeCode / storeName），只返回该集团下的门店 */
    List<Map<String, Object>> storeOptions(String groupCode);
}
