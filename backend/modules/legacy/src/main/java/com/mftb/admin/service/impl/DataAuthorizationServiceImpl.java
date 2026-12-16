package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.BatchDataAuthorizationRequest;
import com.mftb.admin.dto.BatchDataAuthorizationStoreRequest;
import com.mftb.admin.dto.DataAuthorizationRequest;
import com.mftb.admin.dto.DataAuthorizationStoreVO;
import com.mftb.admin.dto.DataAuthorizationVO;
import com.mftb.admin.entity.BizMerchantGroup;
import com.mftb.admin.entity.SysDataAuthorization;
import com.mftb.admin.entity.SysDataAuthorizationStore;
import com.mftb.admin.entity.SysRole;
import com.mftb.admin.mapper.BizMerchantGroupMapper;
import com.mftb.admin.mapper.SysDataAuthorizationMapper;
import com.mftb.admin.mapper.SysDataAuthorizationStoreMapper;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.service.DataAuthorizationService;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.service.DepartmentService;
import com.mftb.admin.dto.DepartmentVO;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 数据授权管理服务实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DataAuthorizationServiceImpl implements DataAuthorizationService {

    private final SysDataAuthorizationMapper dataAuthMapper;
    private final SysDataAuthorizationStoreMapper storeAuthMapper;
    private final BizMerchantGroupMapper merchantGroupMapper;
    private final SysRoleMapper roleMapper;
    private final DepartmentService departmentService;
    private final DataScopeService dataScopeService;
    private final OperatorResolver operatorResolver;
    private final JdbcTemplate jdbcTemplate;

    @Override
    public List<DataAuthorizationVO> list(String targetType, Long targetId) {
        LambdaQueryWrapper<SysDataAuthorization> wrapper = new LambdaQueryWrapper<>();
        if (StringUtils.hasText(targetType)) {
            wrapper.eq(SysDataAuthorization::getTargetType, targetType);
        }
        if (targetId != null) {
            wrapper.eq(SysDataAuthorization::getTargetId, targetId);
        }
        wrapper.orderByDesc(SysDataAuthorization::getUpdatedAt);
        List<SysDataAuthorization> records = dataAuthMapper.selectList(wrapper);
        if (records.isEmpty()) {
            return List.of();
        }
        // 批量查询关联名称
        Map<String, String> groupNameMap = loadGroupNameMap(records);
        Map<Long, String> roleNameMap = loadRoleNameMap(records);
        Map<Long, String> deptNameMap = loadDeptNameMap(records);

        return records.stream().map(entity -> {
            DataAuthorizationVO vo = DataAuthorizationVO.from(entity);
            vo.setGroupName(groupNameMap.getOrDefault(entity.getGroupCode(), entity.getGroupCode()));
            if ("role".equals(entity.getTargetType())) {
                vo.setTargetName(roleNameMap.getOrDefault(entity.getTargetId(), "角色#" + entity.getTargetId()));
            } else if ("department".equals(entity.getTargetType())) {
                vo.setTargetName(deptNameMap.getOrDefault(entity.getTargetId(), "部门#" + entity.getTargetId()));
            }
            return vo;
        }).toList();
    }

    @Override
    public DataAuthorizationVO create(DataAuthorizationRequest request) {
        // 唯一性校验（包含逻辑删除记录，避免唯一键冲突）
        SysDataAuthorization existing = findByUniqueKey(request.getTargetType(), request.getTargetId(), request.getGroupCode());
        if (existing != null) {
            if (existing.getDeleted() != null && existing.getDeleted() == 1) {
                // 已逻辑删除，恢复并更新
                restoreRecord(existing, request.getStatus(), operatorResolver.currentOperatorName());
                dataScopeService.evictAll();
                log.info("恢复已删除的数据授权#{}: {}#{} → {}", existing.getId(), request.getTargetType(), request.getTargetId(), request.getGroupCode());
                return enrichSingle(existing);
            }
            throw new BusinessException("該授權對象已存在相同的商家數據授權");
        }
        SysDataAuthorization entity = new SysDataAuthorization();
        entity.setTargetType(request.getTargetType());
        entity.setTargetId(request.getTargetId());
        entity.setGroupCode(request.getGroupCode());
        entity.setStatus(request.getStatus() != null ? request.getStatus() : 1);
        String operator = operatorResolver.currentOperatorName();
        entity.setCreatedBy(operator);
        entity.setUpdatedBy(operator);
        dataAuthMapper.insert(entity);
        dataScopeService.evictAll();
        log.info("新增数据授权: {}#{} → {}", request.getTargetType(), request.getTargetId(), request.getGroupCode());
        return enrichSingle(entity);
    }

    @Override
    public DataAuthorizationVO update(Long id, DataAuthorizationRequest request) {
        SysDataAuthorization entity = dataAuthMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("數據授權記錄不存在");
        }
        // 唯一性校验(排除自身)
        Long existCount = dataAuthMapper.selectCount(
                new LambdaQueryWrapper<SysDataAuthorization>()
                        .eq(SysDataAuthorization::getTargetType, request.getTargetType())
                        .eq(SysDataAuthorization::getTargetId, request.getTargetId())
                        .eq(SysDataAuthorization::getGroupCode, request.getGroupCode())
                        .ne(SysDataAuthorization::getId, id));
        if (existCount > 0) {
            throw new BusinessException("該授權對象已存在相同的商家數據授權");
        }
        entity.setTargetType(request.getTargetType());
        entity.setTargetId(request.getTargetId());
        entity.setGroupCode(request.getGroupCode());
        if (request.getStatus() != null) {
            entity.setStatus(request.getStatus());
        }
        entity.setUpdatedBy(operatorResolver.currentOperatorName());
        dataAuthMapper.updateById(entity);
        // 集团被改写后，旧集团下的门店行会变成「不属于任何已授权集团」的孤儿，必须清掉
        pruneOrphanStores(entity.getTargetType(), entity.getTargetId());
        dataScopeService.evictAll();
        log.info("更新数据授权#{}: {}#{} → {}", id, request.getTargetType(), request.getTargetId(), request.getGroupCode());
        return enrichSingle(entity);
    }

    @Override
    public void delete(Long id) {
        SysDataAuthorization entity = dataAuthMapper.selectById(id);
        if (entity == null) {
            throw new BusinessException("數據授權記錄不存在");
        }
        dataAuthMapper.deleteById(id);
        pruneOrphanStores(entity.getTargetType(), entity.getTargetId());
        dataScopeService.evictAll();
        log.info("删除数据授权#{}: {}#{} → {}", id, entity.getTargetType(), entity.getTargetId(), entity.getGroupCode());
    }

    /* ==================== 批量操作 ==================== */

    @Override
    public List<DataAuthorizationVO> batchCreate(BatchDataAuthorizationRequest request) {
        String operator = operatorResolver.currentOperatorName();
        int status = request.getStatus() != null ? request.getStatus() : 1;

        List<DataAuthorizationVO> created = new ArrayList<>();
        for (String groupCode : request.getGroupCodes()) {
            // 检查包含逻辑删除记录的完整唯一性
            SysDataAuthorization existing = findByUniqueKey(request.getTargetType(), request.getTargetId(), groupCode);
            if (existing != null) {
                if (existing.getDeleted() != null && existing.getDeleted() == 1) {
                    // 已逻辑删除，恢复并更新
                    restoreRecord(existing, status, operator);
                    created.add(enrichSingle(existing));
                } else {
                    // 活跃记录，跳过
                    log.debug("批量创建跳过已存在: {}#{} → {}", request.getTargetType(), request.getTargetId(), groupCode);
                }
                continue;
            }
            SysDataAuthorization entity = new SysDataAuthorization();
            entity.setTargetType(request.getTargetType());
            entity.setTargetId(request.getTargetId());
            entity.setGroupCode(groupCode);
            entity.setStatus(status);
            entity.setCreatedBy(operator);
            entity.setUpdatedBy(operator);
            dataAuthMapper.insert(entity);
            created.add(enrichSingle(entity));
        }

        if (!created.isEmpty()) {
            dataScopeService.evictAll();
            log.info("批量新增数据授权: {}#{} → {} 条",
                    request.getTargetType(), request.getTargetId(), created.size());
        }
        return created;
    }

    @Override
    public void batchDelete(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return;
        }
        List<SysDataAuthorization> targets = dataAuthMapper.selectBatchIds(ids);
        int deleted = dataAuthMapper.deleteBatchIds(ids);
        // 集团授权撤销后必须级联清理门店行：门店行非空时只认门店，残留行等于绕过集团撤销继续生效
        Set<TargetKey> keys = new LinkedHashSet<>();
        for (SysDataAuthorization entity : targets) {
            keys.add(new TargetKey(entity.getTargetType(), entity.getTargetId()));
        }
        for (TargetKey key : keys) {
            pruneOrphanStores(key.type(), key.id());
        }
        dataScopeService.evictAll();
        log.info("批量删除数据授权: {} 条, ids={}", deleted, ids);
    }

    /* ==================== 门店粒度 ==================== */

    @Override
    public List<DataAuthorizationStoreVO> listStores(String targetType, Long targetId) {
        LambdaQueryWrapper<SysDataAuthorizationStore> wrapper = new LambdaQueryWrapper<>();
        if (StringUtils.hasText(targetType)) {
            wrapper.eq(SysDataAuthorizationStore::getTargetType, targetType);
        }
        if (targetId != null) {
            wrapper.eq(SysDataAuthorizationStore::getTargetId, targetId);
        }
        wrapper.orderByDesc(SysDataAuthorizationStore::getUpdatedAt);
        List<SysDataAuthorizationStore> records = storeAuthMapper.selectList(wrapper);
        if (records.isEmpty()) {
            return List.of();
        }
        Map<String, StoreMeta> storeMetaMap = loadStoreMeta(
                records.stream().map(SysDataAuthorizationStore::getStoreCode).distinct().toList());
        Map<Long, String> roleNameMap = loadTargetNames("role",
                records.stream().filter(r -> "role".equals(r.getTargetType()))
                        .map(SysDataAuthorizationStore::getTargetId).distinct().toList());
        Map<Long, String> deptNameMap = loadTargetNames("department",
                records.stream().filter(r -> "department".equals(r.getTargetType()))
                        .map(SysDataAuthorizationStore::getTargetId).distinct().toList());

        return records.stream().map(entity -> {
            DataAuthorizationStoreVO vo = DataAuthorizationStoreVO.from(entity);
            StoreMeta meta = storeMetaMap.get(entity.getStoreCode());
            if (meta != null) {
                vo.setStoreName(meta.storeName());
                vo.setGroupCode(meta.groupCode());
                vo.setGroupName(meta.groupName());
            }
            if ("role".equals(entity.getTargetType())) {
                vo.setTargetName(roleNameMap.getOrDefault(entity.getTargetId(), "角色#" + entity.getTargetId()));
            } else if ("department".equals(entity.getTargetType())) {
                vo.setTargetName(deptNameMap.getOrDefault(entity.getTargetId(), "部门#" + entity.getTargetId()));
            }
            return vo;
        }).toList();
    }

    @Override
    public List<DataAuthorizationStoreVO> batchCreateStores(BatchDataAuthorizationStoreRequest request) {
        String targetType = request.getTargetType();
        Long targetId = request.getTargetId();
        Set<String> authorizedGroups = loadAuthorizedGroupCodes(targetType, targetId);
        if (authorizedGroups.isEmpty()) {
            throw new BusinessException(422, "請先為該授權對象配置商家集團，再授權門店");
        }
        List<String> storeCodes = request.getStoreCodes().stream()
                .filter(StringUtils::hasText).map(String::trim).distinct().toList();
        Map<String, StoreMeta> storeMetaMap = loadStoreMeta(storeCodes);
        String operator = operatorResolver.currentOperatorName();
        int status = request.getStatus() != null ? request.getStatus() : 1;

        List<DataAuthorizationStoreVO> created = new ArrayList<>();
        for (String storeCode : storeCodes) {
            StoreMeta meta = storeMetaMap.get(storeCode);
            if (meta == null) {
                throw new BusinessException(422, "門店不存在或已刪除：" + storeCode);
            }
            if (meta.groupCode() == null || !authorizedGroups.contains(meta.groupCode())) {
                throw new BusinessException(422, "門店「" + storeCode + "」不屬於該授權對象已授權的集團");
            }
            SysDataAuthorizationStore existing = findStoreByUniqueKey(targetType, targetId, storeCode);
            if (existing != null) {
                if (existing.getDeleted() != null && existing.getDeleted() == 1) {
                    restoreStoreRecord(existing, status, operator);
                    created.add(enrichStoreSingle(existing, meta));
                } else {
                    log.debug("批量创建门店授权跳过已存在: {}#{} → {}", targetType, targetId, storeCode);
                }
                continue;
            }
            SysDataAuthorizationStore entity = new SysDataAuthorizationStore();
            entity.setTargetType(targetType);
            entity.setTargetId(targetId);
            entity.setStoreCode(storeCode);
            entity.setStatus(status);
            entity.setCreatedBy(operator);
            entity.setUpdatedBy(operator);
            storeAuthMapper.insert(entity);
            created.add(enrichStoreSingle(entity, meta));
        }

        if (!created.isEmpty()) {
            dataScopeService.evictAll();
            log.info("批量新增门店授权: {}#{} → {} 条", targetType, targetId, created.size());
        }
        return created;
    }

    @Override
    public void batchDeleteStores(List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return;
        }
        int deleted = storeAuthMapper.deleteBatchIds(ids);
        dataScopeService.evictAll();
        log.info("批量删除门店授权: {} 条, ids={}", deleted, ids);
    }

    @Override
    public List<Map<String, Object>> storeOptions(List<String> groupCodes) {
        if (groupCodes == null || groupCodes.isEmpty()) {
            return List.of();
        }
        List<String> codes = groupCodes.stream().filter(StringUtils::hasText).map(String::trim).distinct().toList();
        if (codes.isEmpty()) {
            return List.of();
        }
        String marks = codes.stream().map(code -> "?").collect(Collectors.joining(","));
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT s.store_code, s.store_name, g.group_code, g.group_name FROM biz_store s "
                        + "JOIN biz_merchant_group g ON g.id = s.group_id AND g.deleted = 0 "
                        + "WHERE s.deleted = 0 AND g.group_code IN (" + marks + ") ORDER BY g.group_code, s.id",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("storeCode", rs.getString("store_code"));
                    map.put("storeName", rs.getString("store_name"));
                    map.put("groupCode", rs.getString("group_code"));
                    map.put("groupName", rs.getString("group_name"));
                    result.add(map);
                },
                codes.toArray());
        return result;
    }

    /**
     * 集团授权撤销/改写后，清理该对象下已不属于任何授权集团的门店行。
     * <p>不做这一步，残留门店行会按「门店非空 → 只认门店」继续生效，等于绕过集团撤销。
     */
    private void pruneOrphanStores(String targetType, Long targetId) {
        List<SysDataAuthorizationStore> stores = storeAuthMapper.selectList(
                new LambdaQueryWrapper<SysDataAuthorizationStore>()
                        .eq(SysDataAuthorizationStore::getTargetType, targetType)
                        .eq(SysDataAuthorizationStore::getTargetId, targetId));
        if (stores.isEmpty()) {
            return;
        }
        Set<String> groups = loadAuthorizedGroupCodes(targetType, targetId);
        Map<String, StoreMeta> metaMap = loadStoreMeta(
                stores.stream().map(SysDataAuthorizationStore::getStoreCode).distinct().toList());
        List<Long> orphanIds = stores.stream()
                .filter(store -> {
                    StoreMeta meta = metaMap.get(store.getStoreCode());
                    return meta == null || meta.groupCode() == null || !groups.contains(meta.groupCode());
                })
                .map(SysDataAuthorizationStore::getId)
                .toList();
        if (!orphanIds.isEmpty()) {
            storeAuthMapper.deleteBatchIds(orphanIds);
            log.info("集团授权变更后级联清理门店授权 {} 条: {}#{}", orphanIds.size(), targetType, targetId);
        }
    }

    /** 该授权对象当前启用中的集团编码集合 */
    private Set<String> loadAuthorizedGroupCodes(String targetType, Long targetId) {
        List<String> codes = jdbcTemplate.queryForList(
                "SELECT group_code FROM sys_data_authorization "
                        + "WHERE target_type = ? AND target_id = ? AND status = 1 AND deleted = 0",
                String.class, targetType, targetId);
        return new LinkedHashSet<>(codes);
    }

    /** 门店编码 → 名称与所属集团（含逻辑删除过滤） */
    private Map<String, StoreMeta> loadStoreMeta(List<String> storeCodes) {
        if (storeCodes == null || storeCodes.isEmpty()) {
            return Map.of();
        }
        String marks = storeCodes.stream().map(code -> "?").collect(Collectors.joining(","));
        Map<String, StoreMeta> result = new HashMap<>();
        jdbcTemplate.query(
                "SELECT s.store_code, s.store_name, g.group_code, g.group_name FROM biz_store s "
                        + "LEFT JOIN biz_merchant_group g ON g.id = s.group_id AND g.deleted = 0 "
                        + "WHERE s.deleted = 0 AND s.store_code IN (" + marks + ")",
                rs -> {
                    result.put(rs.getString("store_code"), new StoreMeta(
                            rs.getString("store_name"), rs.getString("group_code"), rs.getString("group_name")));
                },
                storeCodes.toArray());
        return result;
    }

    /** 查找唯一键匹配的门店授权记录（包含逻辑删除记录，绕过 @TableLogic 过滤） */
    private SysDataAuthorizationStore findStoreByUniqueKey(String targetType, Long targetId, String storeCode) {
        List<SysDataAuthorizationStore> records = jdbcTemplate.query(
                "SELECT id, target_type, target_id, store_code, status, created_by, updated_by, deleted, created_at, updated_at "
                        + "FROM sys_data_authorization_store "
                        + "WHERE target_type = ? AND target_id = ? AND store_code = ? LIMIT 1",
                (rs, rowNum) -> {
                    SysDataAuthorizationStore e = new SysDataAuthorizationStore();
                    e.setId(rs.getLong("id"));
                    e.setTargetType(rs.getString("target_type"));
                    e.setTargetId(rs.getLong("target_id"));
                    e.setStoreCode(rs.getString("store_code"));
                    e.setStatus(rs.getInt("status"));
                    e.setCreatedBy(rs.getString("created_by"));
                    e.setUpdatedBy(rs.getString("updated_by"));
                    e.setDeleted(rs.getInt("deleted"));
                    return e;
                },
                targetType, targetId, storeCode);
        return records.isEmpty() ? null : records.get(0);
    }

    /** 恢复逻辑删除的门店授权记录 */
    private void restoreStoreRecord(SysDataAuthorizationStore entity, Integer status, String operator) {
        jdbcTemplate.update(
                "UPDATE sys_data_authorization_store SET deleted = 0, status = ?, updated_by = ?, updated_at = NOW() WHERE id = ?",
                status != null ? status : 1, operator, entity.getId());
        entity.setDeleted(0);
        entity.setStatus(status != null ? status : 1);
        entity.setUpdatedBy(operator);
    }

    private DataAuthorizationStoreVO enrichStoreSingle(SysDataAuthorizationStore entity, StoreMeta meta) {
        DataAuthorizationStoreVO vo = DataAuthorizationStoreVO.from(entity);
        if (meta != null) {
            vo.setStoreName(meta.storeName());
            vo.setGroupCode(meta.groupCode());
            vo.setGroupName(meta.groupName());
        }
        Map<Long, String> names = loadTargetNames(entity.getTargetType(), List.of(entity.getTargetId()));
        vo.setTargetName(names.get(entity.getTargetId()));
        return vo;
    }

    /** 授权对象名称（角色走 sys_role，部门走部门服务） */
    private Map<Long, String> loadTargetNames(String targetType, List<Long> ids) {
        if (ids == null || ids.isEmpty()) {
            return Map.of();
        }
        if ("role".equals(targetType)) {
            return roleMapper.selectBatchIds(ids).stream()
                    .collect(Collectors.toMap(SysRole::getId, SysRole::getName, (a, b) -> a));
        }
        if ("department".equals(targetType)) {
            return departmentService.list().stream().filter(d -> ids.contains(d.getId()))
                    .collect(Collectors.toMap(DepartmentVO::getId, DepartmentVO::getName, (a, b) -> a));
        }
        return Map.of();
    }

    /** 门店展示元信息 */
    private record StoreMeta(String storeName, String groupCode, String groupName) {
    }

    /** 授权对象复合键（级联清理用） */
    private record TargetKey(String type, Long id) {
    }

    /* ==================== 内部方法 ==================== */

    /** 查找唯一键匹配的记录（包含逻辑删除记录，绕过 @TableLogic 过滤） */
    private SysDataAuthorization findByUniqueKey(String targetType, Long targetId, String groupCode) {
        List<SysDataAuthorization> records = jdbcTemplate.query(
                "SELECT id, target_type, target_id, group_code, status, created_by, updated_by, deleted, created_at, updated_at " +
                "FROM sys_data_authorization WHERE target_type = ? AND target_id = ? AND group_code = ? LIMIT 1",
                (rs, rowNum) -> {
                    SysDataAuthorization e = new SysDataAuthorization();
                    e.setId(rs.getLong("id"));
                    e.setTargetType(rs.getString("target_type"));
                    e.setTargetId(rs.getLong("target_id"));
                    e.setGroupCode(rs.getString("group_code"));
                    e.setStatus(rs.getInt("status"));
                    e.setCreatedBy(rs.getString("created_by"));
                    e.setUpdatedBy(rs.getString("updated_by"));
                    e.setDeleted(rs.getInt("deleted"));
                    return e;
                },
                targetType, targetId, groupCode);
        return records.isEmpty() ? null : records.get(0);
    }

    /** 恢复逻辑删除的记录 */
    private void restoreRecord(SysDataAuthorization entity, Integer status, String operator) {
        jdbcTemplate.update(
                "UPDATE sys_data_authorization SET deleted = 0, status = ?, updated_by = ?, updated_at = NOW() WHERE id = ?",
                status != null ? status : 1, operator, entity.getId());
        entity.setDeleted(0);
        entity.setStatus(status != null ? status : 1);
        entity.setUpdatedBy(operator);
    }

    private DataAuthorizationVO enrichSingle(SysDataAuthorization entity) {
        DataAuthorizationVO vo = DataAuthorizationVO.from(entity);
        // 查商家名称
        BizMerchantGroup group = merchantGroupMapper.selectOne(
                new LambdaQueryWrapper<BizMerchantGroup>()
                        .eq(BizMerchantGroup::getGroupCode, entity.getGroupCode())
                        .last("LIMIT 1"));
        if (group != null) {
            vo.setGroupName(group.getGroupName());
        }
        // 查角色/部门名称
        if ("role".equals(entity.getTargetType())) {
            SysRole role = roleMapper.selectById(entity.getTargetId());
            if (role != null) vo.setTargetName(role.getName());
        } else if ("department".equals(entity.getTargetType())) {
            List<DepartmentVO> depts = departmentService.list();
            depts.stream().filter(d -> d.getId().equals(entity.getTargetId()))
                    .findFirst().ifPresent(d -> vo.setTargetName(d.getName()));
        }
        return vo;
    }

    private Map<String, String> loadGroupNameMap(List<SysDataAuthorization> records) {
        List<String> codes = records.stream()
                .map(SysDataAuthorization::getGroupCode).distinct().toList();
        if (codes.isEmpty()) return Map.of();
        List<BizMerchantGroup> groups = merchantGroupMapper.selectList(
                new LambdaQueryWrapper<BizMerchantGroup>().in(BizMerchantGroup::getGroupCode, codes));
        return groups.stream().collect(Collectors.toMap(
                BizMerchantGroup::getGroupCode, BizMerchantGroup::getGroupName, (a, b) -> a));
    }

    private Map<Long, String> loadRoleNameMap(List<SysDataAuthorization> records) {
        List<Long> roleIds = records.stream()
                .filter(r -> "role".equals(r.getTargetType()))
                .map(SysDataAuthorization::getTargetId).distinct().toList();
        if (roleIds.isEmpty()) return Map.of();
        List<SysRole> roles = roleMapper.selectBatchIds(roleIds);
        return roles.stream().collect(Collectors.toMap(SysRole::getId, SysRole::getName, (a, b) -> a));
    }

    private Map<Long, String> loadDeptNameMap(List<SysDataAuthorization> records) {
        List<Long> deptIds = records.stream()
                .filter(r -> "department".equals(r.getTargetType()))
                .map(SysDataAuthorization::getTargetId).distinct().toList();
        if (deptIds.isEmpty()) return Map.of();
        List<DepartmentVO> depts = departmentService.list();
        return depts.stream().filter(d -> deptIds.contains(d.getId()))
                .collect(Collectors.toMap(DepartmentVO::getId, DepartmentVO::getName, (a, b) -> a));
    }

    /* ==================== 下拉选项查询 ==================== */

    @Override
    public List<Map<String, Object>> roleOptions() {
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT r.id, r.name, "
                        + "(SELECT COUNT(*) FROM sys_user u WHERE u.deleted = 0 "
                        + "AND u.function_roles IS NOT NULL "
                        + "AND JSON_CONTAINS(u.function_roles, JSON_ARRAY(r.id))) AS user_count "
                        + "FROM sys_role r WHERE r.deleted = 0 AND r.status = 1 "
                        + "ORDER BY r.id",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("id", rs.getLong("id"));
                    map.put("name", rs.getString("name"));
                    map.put("userCount", rs.getLong("user_count"));
                    result.add(map);
                });
        return result;
    }

    @Override
    public List<Map<String, Object>> departmentOptions() {
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT d.id, d.name, d.name_en, d.parent_id, d.status, "
                        + "(SELECT COUNT(*) FROM sys_user u WHERE u.department_id = d.id AND u.deleted = 0) AS user_count "
                        + "FROM sys_department d WHERE d.deleted = 0 ORDER BY d.sort, d.id",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("id", rs.getLong("id"));
                    map.put("name", rs.getString("name"));
                    map.put("nameEn", rs.getString("name_en"));
                    map.put("parentId", rs.getObject("parent_id") != null ? rs.getLong("parent_id") : null);
                    map.put("status", rs.getInt("status"));
                    map.put("userCount", rs.getLong("user_count"));
                    result.add(map);
                });
        return result;
    }

    @Override
    public List<Map<String, Object>> merchantGroupOptions() {
        List<Map<String, Object>> result = new ArrayList<>();
        jdbcTemplate.query(
                "SELECT group_code, group_name FROM biz_merchant_group WHERE deleted = 0 ORDER BY group_code",
                rs -> {
                    Map<String, Object> map = new HashMap<>();
                    map.put("groupCode", rs.getString("group_code"));
                    map.put("groupName", rs.getString("group_name"));
                    result.add(map);
                });
        return result;
    }

    /* ==================== 诊断 ==================== */

    @Override
    public List<Map<String, Object>> diagnose() {
        List<Map<String, Object>> result = new ArrayList<>();

        // 0. 版本标识
        Map<String, Object> version = new HashMap<>();
        version.put("check", "version");
        version.put("build", "20260811-v3-batchFix");
        version.put("timestamp", System.currentTimeMillis());
        result.add(version);

        // 1. 检查关键表是否存在
        checkTable(result, "sys_department");
        checkTable(result, "sys_data_authorization");
        checkTable(result, "biz_merchant_group");
        checkTable(result, "sys_role");
        checkTable(result, "sys_user");

        // 2. 检查关键字段
        checkColumn(result, "sys_department", "name_en");
        checkColumn(result, "sys_department", "deleted");
        checkColumn(result, "sys_user", "function_roles");
        checkColumn(result, "sys_user", "department_id");
        checkColumn(result, "sys_data_authorization", "group_code");

        // 3. 逐个测试实际查询
        testQuery(result, "roleOptions", "SELECT r.id, r.name, (SELECT COUNT(*) FROM sys_user u WHERE u.deleted = 0 AND u.function_roles IS NOT NULL AND JSON_CONTAINS(u.function_roles, JSON_ARRAY(r.id))) AS user_count FROM sys_role r WHERE r.deleted = 0 AND r.status = 1 ORDER BY r.id");
        testQuery(result, "departmentOptions", "SELECT d.id, d.name, d.name_en, d.parent_id, d.status, (SELECT COUNT(*) FROM sys_user u WHERE u.department_id = d.id AND u.deleted = 0) AS user_count FROM sys_department d WHERE d.deleted = 0 ORDER BY d.sort, d.id");
        testQuery(result, "merchantGroupOptions", "SELECT group_code, group_name FROM biz_merchant_group WHERE deleted = 0 ORDER BY group_code");
        testQuery(result, "list", "SELECT id, target_type, target_id, group_code, status FROM sys_data_authorization WHERE deleted = 0 LIMIT 1");

        // 4. 测试批量操作相关
        testBatchCreateSteps(result);

        return result;
    }

    private void testBatchCreateSteps(List<Map<String, Object>> result) {
        // 4a. 测试 selectList with IN clause
        try {
            LambdaQueryWrapper<SysDataAuthorization> wrapper = new LambdaQueryWrapper<SysDataAuthorization>()
                    .eq(SysDataAuthorization::getTargetType, "role")
                    .in(SysDataAuthorization::getGroupCode, List.of("TEST_NONEXISTENT"));
            dataAuthMapper.selectList(wrapper);
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:selectListWithIn");
            item.put("ok", true);
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:selectListWithIn");
            item.put("ok", false);
            item.put("error", e.getMessage());
            result.add(item);
        }
        // 4b. 测试 insert
        try {
            SysDataAuthorization testEntity = new SysDataAuthorization();
            testEntity.setTargetType("role");
            testEntity.setTargetId(99999L);
            testEntity.setGroupCode("TEST_DIAG");
            testEntity.setStatus(1);
            testEntity.setCreatedBy("diag");
            testEntity.setUpdatedBy("diag");
            dataAuthMapper.insert(testEntity);
            // 清理测试数据
            if (testEntity.getId() != null) {
                dataAuthMapper.deleteById(testEntity.getId());
            }
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:insert");
            item.put("ok", true);
            item.put("generatedId", testEntity.getId());
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:insert");
            item.put("ok", false);
            item.put("error", e.getMessage());
            result.add(item);
        }
        // 4c. 测试 operatorResolver
        try {
            String op = operatorResolver.currentOperatorName();
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:operatorResolver");
            item.put("ok", true);
            item.put("operator", op);
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:operatorResolver");
            item.put("ok", false);
            item.put("error", e.getMessage());
            result.add(item);
        }
        // 4d. 测试 deleteBatchIds
        try {
            dataAuthMapper.deleteBatchIds(List.of(99999L));
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:deleteBatchIds");
            item.put("ok", true);
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "batchStep:deleteBatchIds");
            item.put("ok", false);
            item.put("error", e.getMessage());
            result.add(item);
        }
    }

    private void checkTable(List<Map<String, Object>> result, String tableName) {
        try {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?",
                    Integer.class, tableName);
            Map<String, Object> item = new HashMap<>();
            item.put("check", "table:" + tableName);
            item.put("exists", count != null && count > 0);
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "table:" + tableName);
            item.put("error", e.getMessage());
            result.add(item);
        }
    }

    private void checkColumn(List<Map<String, Object>> result, String tableName, String columnName) {
        try {
            Integer count = jdbcTemplate.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
                    Integer.class, tableName, columnName);
            Map<String, Object> item = new HashMap<>();
            item.put("check", "column:" + tableName + "." + columnName);
            item.put("exists", count != null && count > 0);
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "column:" + tableName + "." + columnName);
            item.put("error", e.getMessage());
            result.add(item);
        }
    }

    private void testQuery(List<Map<String, Object>> result, String name, String sql) {
        try {
            List<Map<String, Object>> rows = jdbcTemplate.queryForList(sql);
            Map<String, Object> item = new HashMap<>();
            item.put("check", "query:" + name);
            item.put("ok", true);
            item.put("rowCount", rows.size());
            result.add(item);
        } catch (Exception e) {
            Map<String, Object> item = new HashMap<>();
            item.put("check", "query:" + name);
            item.put("ok", false);
            item.put("error", e.getMessage());
            result.add(item);
        }
    }
}
