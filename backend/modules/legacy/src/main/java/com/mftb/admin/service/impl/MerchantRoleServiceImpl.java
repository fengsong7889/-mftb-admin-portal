/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.OrgDataScope;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.DateTimeFormats;
import com.mftb.admin.dto.MerchantRoleGrantDTO;
import com.mftb.admin.dto.MerchantRoleRequest;
import com.mftb.admin.dto.MerchantRoleVO;
import com.mftb.admin.entity.SysRole;
import com.mftb.admin.entity.SysRoleMenu;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.mapper.SysRoleMenuMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.MerchantRoleService;
import com.mftb.admin.service.PermissionAuditService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.JsonUtils;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 集團權限服务实现（復用 sys_role，作用域 role_scope=2）
 * <p>两道边界：
 * ① 可读可写的角色必须 scope=2，内置 admin 与平台角色一律拒于本入口之外；
 * ② 可授权菜单必须属于商家侧可授系统白名单（{@link RoleScopes#MERCHANT_GRANTABLE_SYSTEMS}），
 *    动作必须落在该菜单 {@code sys_menu.actions} 集合内——本入口因此不具备提权能力。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class MerchantRoleServiceImpl implements MerchantRoleService {

    /** 状态：1=啓用 0=停用（与 sys_role.status 同口径） */
    private static final int STATUS_ENABLED = 1;
    private static final int STATUS_DISABLED = 0;

    /** 内置超级管理员角色编码，任何入口都不得经角色管理改写 */
    private static final String BUILTIN_ADMIN_ROLE_CODE = "admin";

    /** 菜单未回填 actions 时允许的动作下限：只给查看，不给写 */
    private static final Set<String> FALLBACK_ACTIONS = Set.of("view");

    private final SysRoleMapper sysRoleMapper;
    private final SysRoleMenuMapper sysRoleMenuMapper;
    private final SysUserMapper sysUserMapper;
    private final JdbcTemplate jdbcTemplate;
    private final OperatorResolver operatorResolver;
    private final PermissionService permissionService;
    private final PermissionAuditService permissionAuditService;

    @Override
    public List<MerchantRoleVO> list(String keyword) {
        LambdaQueryWrapper<SysRole> wrapper = new LambdaQueryWrapper<SysRole>()
                .eq(SysRole::getRoleScope, RoleScopes.MERCHANT_GROUP)
                .orderByAsc(SysRole::getId);
        if (StringUtils.hasText(keyword)) {
            wrapper.like(SysRole::getName, keyword.trim());
        }
        List<SysRole> roles = sysRoleMapper.selectList(wrapper);
        if (roles.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> userCounts = countUsersByRole(
                roles.stream().map(SysRole::getId).collect(Collectors.toSet()));
        Map<Long, List<MerchantRoleVO.AuthMenu>> authMap = loadMerchantAuth(
                roles.stream().map(SysRole::getId).collect(Collectors.toSet()));
        return roles.stream().map(role -> {
            MerchantRoleVO vo = toVO(role);
            vo.setUserCount(userCounts.getOrDefault(role.getId(), 0L));
            vo.setAuthMenus(authMap.getOrDefault(role.getId(), List.of()));
            return vo;
        }).toList();
    }

    @Override
    public MerchantRoleVO get(Long id) {
        SysRole role = requireScopedRole(id);
        MerchantRoleVO vo = toVO(role);
        vo.setUserCount(countUsersByRole(Set.of(role.getId())).getOrDefault(role.getId(), 0L));
        vo.setAuthMenus(loadMerchantAuth(Set.of(role.getId())).getOrDefault(role.getId(), List.of()));
        return vo;
    }

    @Override
    @Transactional
    public MerchantRoleVO create(MerchantRoleRequest request) {
        List<MerchantRoleGrantDTO> grants = validateGrants(request.getGrants());
        assertNameUnique(request.getName(), null);

        SysRole role = new SysRole();
        role.setName(request.getName().trim());
        // code 上有唯一约束，沿用平台侧「前缀 + 时间戳」的生成方式，不接受前端指定
        role.setCode("mg_role_" + System.currentTimeMillis());
        role.setDescription(trimToNull(request.getDescription()));
        role.setRoleScope(RoleScopes.MERCHANT_GROUP);
        role.setDataScope(OrgDataScope.SELF);
        role.setSelfServiceRequestable(0);
        role.setStatus(normalizeStatus(request.getStatus()));
        role.setUpdatedBy(operatorResolver.currentOperatorName());
        sysRoleMapper.insert(role);

        replaceMerchantAuth(role.getId(), grants);
        grantScopedSystemAccess(role.getId(), grants);
        permissionAuditService.record(PermissionAuditService.TARGET_ROLE, role.getId(), role.getName(),
                "merchant", PermissionAuditService.CHANGE_GRANT, null, grants);
        permissionService.evictAll();
        return get(role.getId());
    }

    @Override
    @Transactional
    public MerchantRoleVO update(Long id, MerchantRoleRequest request) {
        SysRole role = requireScopedRole(id);
        List<MerchantRoleGrantDTO> grants = validateGrants(request.getGrants());
        assertNameUnique(request.getName(), id);

        List<MerchantRoleVO.AuthMenu> before =
                loadMerchantAuth(Set.of(id)).getOrDefault(id, List.of());
        role.setName(request.getName().trim());
        role.setDescription(trimToNull(request.getDescription()));
        role.setStatus(normalizeStatus(request.getStatus()));
        role.setUpdatedBy(operatorResolver.currentOperatorName());
        sysRoleMapper.updateById(role);

        replaceMerchantAuth(id, grants);
        grantScopedSystemAccess(id, grants);
        permissionAuditService.record(PermissionAuditService.TARGET_ROLE, id, role.getName(),
                "merchant", PermissionAuditService.CHANGE_UPDATE, before, grants);
        permissionService.evictAll();
        return get(id);
    }

    @Override
    @Transactional
    public MerchantRoleVO updateStatus(Long id, Integer status) {
        SysRole role = requireScopedRole(id);
        int target = normalizeStatus(status);
        Integer oldStatus = role.getStatus();
        if (oldStatus != null && oldStatus == target) {
            return get(id);
        }
        role.setStatus(target);
        role.setUpdatedBy(operatorResolver.currentOperatorName());
        sysRoleMapper.updateById(role);
        permissionAuditService.record(PermissionAuditService.TARGET_ROLE, id, role.getName(),
                "merchant", target == STATUS_DISABLED ? PermissionAuditService.CHANGE_DELETE
                        : PermissionAuditService.CHANGE_UPDATE,
                Map.of("status", oldStatus == null ? STATUS_ENABLED : oldStatus),
                Map.of("status", target));
        permissionService.evictAll();
        return get(id);
    }

    /**
     * 保存角色的菜单授权（商家授权中心的唯一写入口）。
     * <p>与 update() 分开：拆锚点后「改角色名字」与「改他能看哪些菜单」是两个不同权限，
     * 合在一个接口里会让只该改名字的账号顺手改掉权限面。
     */
    @Override
    @Transactional
    public MerchantRoleVO saveGrants(Long id, List<MerchantRoleGrantDTO> grants) {
        SysRole role = requireScopedRole(id);
        List<MerchantRoleVO.AuthMenu> before =
                loadMerchantAuth(Set.of(id)).getOrDefault(id, List.of());
        List<MerchantRoleGrantDTO> normalized = validateGrants(grants);

        replaceMerchantAuth(id, normalized);
        grantScopedSystemAccess(id, normalized);
        role.setUpdatedBy(operatorResolver.currentOperatorName());
        sysRoleMapper.updateById(role);
        permissionAuditService.record(PermissionAuditService.TARGET_ROLE, id, role.getName(),
                "merchant", PermissionAuditService.CHANGE_GRANT, before, normalized);
        permissionService.evictAll();
        return get(id);
    }

    /**
     * 授权中心的角色下拉：只取启用中的集團側角色基本信息，不含授权明细。
     * <p>不复用 list()：list() 会连带算关联人数与授权行，授权中心只需要 id + 名称。
     */
    @Override
    public List<MerchantRoleVO> options() {
        return sysRoleMapper.selectList(new LambdaQueryWrapper<SysRole>()
                        .eq(SysRole::getRoleScope, RoleScopes.MERCHANT_GROUP)
                        .eq(SysRole::getStatus, STATUS_ENABLED)
                        .orderByAsc(SysRole::getId))
                .stream().map(MerchantRoleServiceImpl::toVO).collect(Collectors.toList());
    }

    /** 作用域校验：不是集團側角色就当不存在，避免用 403/404 差异探测平台角色 ID */
    private SysRole requireScopedRole(Long id) {
        if (id == null) {
            throw new BusinessException(404, "角色不存在");
        }
        SysRole role = sysRoleMapper.selectById(id);
        if (role == null || role.getRoleScope() == null || role.getRoleScope() != RoleScopes.MERCHANT_GROUP) {
            throw new BusinessException(404, "角色不存在");
        }
        if (BUILTIN_ADMIN_ROLE_CODE.equalsIgnoreCase(role.getCode())) {
            throw new BusinessException(422, "內置超級管理員角色不可在此入口操作");
        }
        return role;
    }

    /**
     * 校验并归一化授权：菜单必须在商家侧可授系统白名单内，动作必须在该菜单可授集合内。
     * <p>菜单 ID 一律从 sys_menu 实查，绝不复用平台侧「查不到就建占位菜单」的路径——
     * 那会让一个商家侧入口具备凭空造平台菜单的能力。
     * <p>批次6 第二步拆锚点后，空授权不再是错误：角色管理页只建角色基本信息，
     * 「能进哪些系统、看哪些菜单」到商家授权中心配。旧口径把两者绑在一起，
     * 导致建一个角色必须先勾一堆菜单，与平台侧的角色管理/授权中心分工不一致。
     */
    private List<MerchantRoleGrantDTO> validateGrants(List<MerchantRoleGrantDTO> grants) {
        if (grants == null || grants.isEmpty()) {
            return List.of();
        }
        Map<String, MerchantMenu> menuByKey = loadMerchantMenus();
        List<MerchantRoleGrantDTO> normalized = new ArrayList<>();
        Set<String> seenKeys = new LinkedHashSet<>();
        for (MerchantRoleGrantDTO grant : grants) {
            if (grant == null || !StringUtils.hasText(grant.getMenuKey())) {
                throw new BusinessException(422, "授權菜單不能為空");
            }
            String menuKey = grant.getMenuKey().trim();
            if (!seenKeys.add(menuKey)) {
                throw new BusinessException(422, "授權菜單重複：" + menuKey);
            }
            MerchantMenu menu = menuByKey.get(menuKey);
            if (menu == null) {
                throw new BusinessException(422, "該菜單不在商家側可授系統範圍：" + menuKey);
            }
            // 白名单的第二道校验：SQL 已经按 system_code IN (...) 取数，但这条边界不能只靠 SQL——
            // 一旦查询条件被改宽或换成别的取数路径，商家侧就能授到平台菜单。Java 侧再判一次，
            // 宁报 422 也不放行。
            if (menu.systemCode == null || !RoleScopes.MERCHANT_GRANTABLE_SYSTEMS.contains(menu.systemCode)) {
                throw new BusinessException(422, "該菜單所屬系統不在商家側可授範圍：" + menuKey);
            }
            List<String> requested = grant.getActions() == null ? List.of() : grant.getActions();
            Set<String> allowed = menu.actions.isEmpty() ? FALLBACK_ACTIONS : menu.actions;
            List<String> actions = requested.stream().filter(StringUtils::hasText)
                    .map(s -> s.trim()).distinct().collect(Collectors.toList());
            if (actions.isEmpty()) {
                // 只勾菜单不勾动作时按「查看」落库，与授权中心默认勾 view 的口径一致
                actions = List.of("view");
            }
            for (String action : actions) {
                if (!allowed.contains(action)) {
                    throw new BusinessException(422, "動作「" + action + "」不在菜單「" + menu.name + "」的可授範圍");
                }
            }
            MerchantRoleGrantDTO item = new MerchantRoleGrantDTO();
            item.setMenuKey(menuKey);
            item.setActions(actions);
            normalized.add(item);
        }
        return normalized;
    }

    /** 商家侧可授菜单白名单（含每个菜单的可授动作集），范围由 {@link RoleScopes#MERCHANT_GRANTABLE_SYSTEMS} 定义 */
    private Map<String, MerchantMenu> loadMerchantMenus() {
        Map<String, MerchantMenu> result = new LinkedHashMap<>();
        List<String> systems = new ArrayList<>(RoleScopes.MERCHANT_GRANTABLE_SYSTEMS);
        String placeholders = systems.stream().map(s -> "?").collect(Collectors.joining(","));
        jdbcTemplate.query(
                "SELECT id, menu_key, name, actions, system_code FROM sys_menu WHERE system_code IN ("
                        + placeholders + ") AND deleted = 0 ORDER BY system_code, id",
                rs -> {
                    MerchantMenu menu = new MerchantMenu();
                    menu.id = rs.getLong("id");
                    menu.name = rs.getString("name");
                    menu.systemCode = rs.getString("system_code");
                    List<String> actions = JsonUtils.parseStringList(rs.getString("actions"));
                    menu.actions = actions == null ? Set.of() : new LinkedHashSet<>(actions);
                    result.put(rs.getString("menu_key"), menu);
                },
                systems.toArray());
        return result;
    }

    /** 只覆盖本角色在「商家侧可授系统」内的授权行，白名单外系统（平台/广告/财务等）一律不动 */
    private void replaceMerchantAuth(Long roleId, List<MerchantRoleGrantDTO> grants) {
        Map<String, MerchantMenu> menuByKey = loadMerchantMenus();
        if (!menuByKey.isEmpty()) {
            sysRoleMenuMapper.delete(new LambdaQueryWrapper<SysRoleMenu>()
                    .eq(SysRoleMenu::getRoleId, roleId)
                    .in(SysRoleMenu::getMenuId, menuByKey.values().stream().map(m -> m.id).toList()));
        }
        for (MerchantRoleGrantDTO grant : grants) {
            MerchantMenu menu = menuByKey.get(grant.getMenuKey());
            if (menu == null) {
                continue;
            }
            SysRoleMenu relation = new SysRoleMenu();
            relation.setRoleId(roleId);
            relation.setMenuId(menu.id);
            relation.setActions(JsonUtils.toJson(grant.getActions()));
            sysRoleMenuMapper.insert(relation);
        }
    }

    /**
     * 按本次实际授到的菜单反推系统准入。
     * <p>不再无条件写 merchant：只授了店鋪經營菜单的角色不应拿到商家中台准入，
     * 那会把「能进哪个系统」与「被授了什么」解耦，变成一个隐式提权。
     * sys_role_system 只做 INSERT IGNORE，不删既有行（移除准入属授权中心的职责）。
     */
    private void grantScopedSystemAccess(Long roleId, List<MerchantRoleGrantDTO> grants) {
        Map<String, MerchantMenu> menuByKey = loadMerchantMenus();
        Set<String> systems = grants.stream()
                .map(grant -> menuByKey.get(grant.getMenuKey()))
                .filter(menu -> menu != null && StringUtils.hasText(menu.systemCode))
                .map(menu -> menu.systemCode)
                .collect(Collectors.toCollection(java.util.LinkedHashSet::new));
        for (String systemCode : systems) {
            jdbcTemplate.update("INSERT IGNORE INTO sys_role_system (role_id, system_code) VALUES (?, ?)",
                    roleId, systemCode);
        }
    }

    /** 已授权明细（限商家侧可授系统），按系统 + 菜单 ID 升序保证重放稳定 */
    private Map<Long, List<MerchantRoleVO.AuthMenu>> loadMerchantAuth(Set<Long> roleIds) {
        if (roleIds.isEmpty()) {
            return Map.of();
        }
        String placeholders = roleIds.stream().map(id -> "?").collect(Collectors.joining(","));
        String systemPlaceholders = RoleScopes.MERCHANT_GRANTABLE_SYSTEMS.stream()
                .map(s -> "?").collect(Collectors.joining(","));
        Map<Long, List<MerchantRoleVO.AuthMenu>> result = new LinkedHashMap<>();
        List<Object> args = new ArrayList<>();
        args.addAll(roleIds);
        args.addAll(RoleScopes.MERCHANT_GRANTABLE_SYSTEMS);
        jdbcTemplate.query(
                "SELECT rm.role_id, m.id, m.menu_key, m.name, rm.actions, m.system_code "
                        + "FROM sys_role_menu rm JOIN sys_menu m ON m.id = rm.menu_id "
                        + "WHERE rm.role_id IN (" + placeholders + ") AND m.system_code IN (" + systemPlaceholders + ") "
                        + "AND m.deleted = 0 "
                        + "ORDER BY rm.role_id, m.system_code, m.id",
                rs -> {
                    MerchantRoleVO.AuthMenu auth = new MerchantRoleVO.AuthMenu();
                    auth.setMenuKey(rs.getString("menu_key"));
                    auth.setMenuName(rs.getString("name"));
                    auth.setSystemCode(rs.getString("system_code"));
                    List<String> actions = JsonUtils.parseStringList(rs.getString("actions"));
                    auth.setActions(actions == null ? List.of("view") : actions);
                    result.computeIfAbsent(rs.getLong("role_id"), key -> new ArrayList<>()).add(auth);
                },
                args.toArray());
        return result;
    }

    /** 关联人数：sys_user.function_roles 是 JSON 数组，沿用平台侧的解析口径而不是拼 SQL LIKE */
    private Map<Long, Long> countUsersByRole(Set<Long> roleIds) {
        Map<Long, Long> counts = new LinkedHashMap<>();
        List<SysUser> users = sysUserMapper.selectList(
                new LambdaQueryWrapper<SysUser>().select(SysUser::getFunctionRoles));
        for (SysUser user : users) {
            // MyBatis 对「本次只选的那一列全为 NULL」的行会返回 null（function_roles 为空的账号），
            // 不跳过就会 NPE 整页 500（前端只看到「系統繁忙」）
            if (user == null) {
                continue;
            }
            for (Long roleId : JsonUtils.parseLongList(user.getFunctionRoles())) {
                if (roleIds.contains(roleId)) {
                    counts.merge(roleId, 1L, Long::sum);
                }
            }
        }
        return counts;
    }

    private void assertNameUnique(String name, Long excludeId) {
        if (!StringUtils.hasText(name)) {
            throw new BusinessException(422, "角色名稱不能為空");
        }
        LambdaQueryWrapper<SysRole> wrapper = new LambdaQueryWrapper<SysRole>()
                .eq(SysRole::getName, name.trim());
        if (excludeId != null) {
            wrapper.ne(SysRole::getId, excludeId);
        }
        Long same = sysRoleMapper.selectCount(wrapper);
        if (same != null && same > 0) {
            throw new BusinessException(422, "角色名稱已存在：" + name.trim());
        }
    }

    private static int normalizeStatus(Integer status) {
        if (status == null) {
            return STATUS_ENABLED;
        }
        if (status != STATUS_ENABLED && status != STATUS_DISABLED) {
            throw new BusinessException(422, "狀態僅支持 1=啓用、0=停用");
        }
        return status;
    }

    private static String trimToNull(String text) {
        return StringUtils.hasText(text) ? text.trim() : null;
    }

    private static MerchantRoleVO toVO(SysRole role) {
        MerchantRoleVO vo = new MerchantRoleVO();
        vo.setId(role.getId());
        vo.setName(role.getName());
        vo.setCode(role.getCode());
        vo.setDescription(role.getDescription());
        vo.setStatus(role.getStatus());
        vo.setCreatedAt(DateTimeFormats.of(role.getCreatedAt()));
        vo.setAuthMenus(List.of());
        return vo;
    }

    /** 商家中台菜单的可授动作快照 */
    private static final class MerchantMenu {
        private long id;
        private String name;
        /** 菜单归属系统（白名单内）：用于只按实际授到的系统补准入 */
        private String systemCode;
        private Set<String> actions = Set.of();
    }
}
