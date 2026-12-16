/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.security;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.DataScopeService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.List;
import java.util.Set;

/**
 * 门店数据范围守卫：把「谁能看、谁能操作哪些门店」收敛成唯一入口。
 * <p>
 * 为什么需要它：{@link MerchantDataScope} 只认商家会话，平台员工会话一律放行——
 * 店铺随心推要求员工账号也只能看到和操作被授权的门店，因此门店归属校验必须对
 * 两种会话同时生效。
 * <p>
 * 口径（与 {@link DataScopeService#resolveAuthorizedStoreIds()} 一致）：
 * <ul>
 *   <li>商家会话 = 账号关联门店；</li>
 *   <li>平台员工 = 门店授权（角色 ∪ 部门），未配置门店授权时回退到已授权集团下的全部门店；</li>
 *   <li>超管 = 不限制。</li>
 * </ul>
 * <p>
 * 「放行」的方向必须偏保守：门店为空、门店不存在、门店不在授权范围内，一律 403；
 * 宁可让页面报错，也不能退化成「全部可见」。
 */
@Service
@RequiredArgsConstructor
public class StoreScopeGuard {

    private final DataScopeService dataScopeService;
    private final JdbcTemplate jdbcTemplate;

    /** 当前会话可见门店 id；null=不限制（超管），空集合=无任何门店 */
    public List<Long> allowedStoreIds() {
        return dataScopeService.resolveAuthorizedStoreIds();
    }

    /** 校验门店编码归属；越权 403 */
    public void assertStoreAllowed(String storeCode) {
        List<Long> allowed = allowedStoreIds();
        if (allowed == null) {
            return;
        }
        if (!StringUtils.hasText(storeCode)) {
            throw new BusinessException(403, "無權操作非本帳號授權的門店");
        }
        List<Long> ids = jdbcTemplate.queryForList(
                "SELECT id FROM biz_store WHERE deleted = 0 AND store_code = ?",
                Long.class, storeCode.trim());
        if (ids.isEmpty() || !allowed.contains(ids.get(0))) {
            throw new BusinessException(403, "無權操作非本帳號授權的門店");
        }
    }

    /** 校验门店主键归属；越权 403 */
    public void assertStoreIdAllowed(Long storeId) {
        List<Long> allowed = allowedStoreIds();
        if (allowed == null) {
            return;
        }
        if (storeId == null || !allowed.contains(storeId)) {
            throw new BusinessException(403, "無權操作非本帳號授權的門店");
        }
    }

    /**
     * 校验集团归属；越权 403。
     * <p>集团为空时不拦（由门店校验兜底，与 {@link MerchantDataScope} 保持一致）。
     * <p>只配了门店授权、没配集团授权的员工：集团维度改为要求「该集团下存在授权门店」，
     * 否则下单链路会因为集团授权集合为空而误判越权。
     */
    public void assertGroupAllowed(String groupCode) {
        if (!StringUtils.hasText(groupCode)) {
            return;
        }
        Set<String> groups = dataScopeService.resolveAuthorizedGroupCodes();
        if (groups == null || groups.contains(groupCode.trim())) {
            return;
        }
        List<Long> allowedStores = allowedStoreIds();
        if (allowedStores != null && !allowedStores.isEmpty() && hasAuthorizedStoreInGroup(allowedStores, groupCode.trim())) {
            return;
        }
        throw new BusinessException(403, "無權操作其它集團的數據");
    }

    /** 授权门店中是否存在属于该集团的门店 */
    private boolean hasAuthorizedStoreInGroup(List<Long> allowedStoreIds, String groupCode) {
        String marks = allowedStoreIds.stream().map(id -> "?").collect(java.util.stream.Collectors.joining(","));
        // 占位符顺序与 SQL 一致：先 group_code，再门店 id 列表
        Object[] args = new Object[allowedStoreIds.size() + 1];
        args[0] = groupCode;
        for (int i = 0; i < allowedStoreIds.size(); i++) {
            args[i + 1] = allowedStoreIds.get(i);
        }
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM biz_store s JOIN biz_merchant_group g ON g.id = s.group_id "
                        + "WHERE s.deleted = 0 AND g.deleted = 0 AND g.group_code = ? AND s.id IN (" + marks + ")",
                Integer.class, args);
        return count != null && count > 0;
    }
}
