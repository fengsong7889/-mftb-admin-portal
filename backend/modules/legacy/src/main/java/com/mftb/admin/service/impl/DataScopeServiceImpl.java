package com.mftb.admin.service.impl;

import com.mftb.admin.entity.SysRole;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.security.MerchantDataScope;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.DataScopeService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * 数据范围服务实现
 * <p>
 * 解析当前用户可见的商家集团编码集合, 来源:
 * 功能角色授权(sys_data_authorization.target_type='role')
 * ∪ 部门授权(sys_data_authorization.target_type='department')
 * <p>
 * 超管(sys_user.role=admin 或 functionRoles 绑定 sys_admin 角色) 返回 null 不限制;
 * 无授权返回空集合(严格模式).
 * 结果按用户缓存 5 分钟.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DataScopeServiceImpl implements DataScopeService {

    /** 系统内置超管标识: sys_role.code 字段值（与 sys_role 种子数据对齐） */
    private static final String SUPER_ADMIN_ROLE_CODE = "admin";

    /** 缓存 TTL: 5 分钟 */
    private static final long CACHE_TTL_MS = 5 * 60 * 1000L;

    private final JdbcTemplate jdbcTemplate;
    private final OperatorResolver operatorResolver;
    private final SysRoleMapper sysRoleMapper;

    /** userId -> 缓存 */
    private final ConcurrentHashMap<Long, ScopeCache> cacheMap = new ConcurrentHashMap<>();

    private record ScopeCache(Set<String> groupCodes, List<Long> storeIds, long expireAt) {
    }

    @Override
    public Set<String> resolveAuthorizedGroupCodes() {
        // 商家会话：数据范围就是自己所属集团。门店级收敛由 MerchantDataScope 在入口处强制；
        // 这里不认商家主体的话，服务层的平台数据权限校验会把商家自己的集团也判成越权
        // （推广金余额、下单链路都走这个方法）
        MerchantPrincipal merchant = MerchantDataScope.current();
        if (merchant != null) {
            return merchant.groupCode() == null ? Set.of() : Set.of(merchant.groupCode());
        }
        SysUser user = operatorResolver.currentUser();
        if (user == null) {
            return Set.of();
        }
        // 超管直通（sys_user.role=admin 或 functionRoles 绑定 sys_admin 角色）返回 null 表示不限制
        if (isSuperAdmin(user)) {
            return null;
        }
        return cached(user).groupCodes();
    }

    @Override
    public List<Long> resolveAuthorizedStoreIds() {
        MerchantPrincipal merchant = MerchantDataScope.current();
        if (merchant != null) {
            // 商家会话：账号关联门店；关联为空即「无任何门店」，绝不退化成全部可见
            return merchant.storeIds() == null ? List.of() : List.copyOf(merchant.storeIds());
        }
        SysUser user = operatorResolver.currentUser();
        if (user == null) {
            return List.of();
        }
        if (isSuperAdmin(user)) {
            return null;
        }
        return cached(user).storeIds();
    }

    /** 读缓存（未命中或已过期则重算） */
    private ScopeCache cached(SysUser user) {
        return cacheMap.compute(user.getId(), (id, existing) -> {
            if (existing != null && existing.expireAt() > System.currentTimeMillis()) {
                return existing;
            }
            return load(user);
        });
    }

    /**
     * 超管判定：sys_user.role=admin，或 functionRoles 绑定 sys_admin 角色。
     * 与 PermissionServiceImpl 的超管判定逻辑保持一致。
     */
    private boolean isSuperAdmin(SysUser user) {
        if ("admin".equalsIgnoreCase(user.getRole())) {
            return true;
        }
        List<Long> roleIds = JsonUtils.parseLongList(user.getFunctionRoles());
        if (roleIds.isEmpty()) {
            return false;
        }
        List<SysRole> roles = sysRoleMapper.selectList(
                new com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper<SysRole>()
                        .in(SysRole::getId, roleIds)
                        .eq(SysRole::getStatus, 1));
        return roles.stream().anyMatch(r -> SUPER_ADMIN_ROLE_CODE.equals(r.getCode()));
    }

    @Override
    public void evictAll() {
        cacheMap.clear();
        log.info("数据范围缓存已清空");
    }

    /** 加载用户的数据范围: 角色授权 ∪ 部门授权（集团维度 + 门店维度） */
    private ScopeCache load(SysUser user) {
        Set<String> groupCodes = new HashSet<>();
        Set<String> storeCodes = new LinkedHashSet<>();
        List<Long> roleIds = JsonUtils.parseLongList(user.getFunctionRoles());

        // 1. 角色授权（集团 + 门店）
        if (!roleIds.isEmpty()) {
            String inClause = roleIds.stream().map(String::valueOf).collect(Collectors.joining(","));
            List<String> roleGroups = jdbcTemplate.queryForList(
                    "SELECT DISTINCT group_code FROM sys_data_authorization "
                            + "WHERE target_type = 'role' AND target_id IN (" + inClause + ") "
                            + "AND status = 1 AND deleted = 0",
                    String.class);
            groupCodes.addAll(roleGroups);
            storeCodes.addAll(jdbcTemplate.queryForList(
                    "SELECT DISTINCT store_code FROM sys_data_authorization_store "
                            + "WHERE target_type = 'role' AND target_id IN (" + inClause + ") "
                            + "AND status = 1 AND deleted = 0",
                    String.class));
        }

        // 2. 部门授权（集团 + 门店）
        if (user.getDepartmentId() != null) {
            List<String> deptGroups = jdbcTemplate.queryForList(
                    "SELECT DISTINCT group_code FROM sys_data_authorization "
                            + "WHERE target_type = 'department' AND target_id = ? "
                            + "AND status = 1 AND deleted = 0",
                    String.class,
                    user.getDepartmentId());
            groupCodes.addAll(deptGroups);
            storeCodes.addAll(jdbcTemplate.queryForList(
                    "SELECT DISTINCT store_code FROM sys_data_authorization_store "
                            + "WHERE target_type = 'department' AND target_id = ? "
                            + "AND status = 1 AND deleted = 0",
                    String.class,
                    user.getDepartmentId()));
        }

        return new ScopeCache(groupCodes, resolveStoreIds(storeCodes, groupCodes),
                System.currentTimeMillis() + CACHE_TTL_MS);
    }

    /**
     * 门店维度收敛：门店授权非空时只认门店（收窄，忽略集团授权）；
     * 为空时回退到已授权集团下的全部门店（保持存量行为不变）。
     */
    private List<Long> resolveStoreIds(Set<String> storeCodes, Set<String> groupCodes) {
        if (!storeCodes.isEmpty()) {
            String marks = storeCodes.stream().map(code -> "?").collect(Collectors.joining(","));
            return jdbcTemplate.queryForList(
                    "SELECT id FROM biz_store WHERE deleted = 0 AND store_code IN (" + marks + ")",
                    Long.class, storeCodes.toArray());
        }
        if (groupCodes.isEmpty()) {
            return List.of();
        }
        String marks = groupCodes.stream().map(code -> "?").collect(Collectors.joining(","));
        return jdbcTemplate.queryForList(
                "SELECT s.id FROM biz_store s JOIN biz_merchant_group g ON g.id = s.group_id "
                        + "WHERE s.deleted = 0 AND g.deleted = 0 AND g.group_code IN (" + marks + ")",
                Long.class, groupCodes.toArray());
    }
}
