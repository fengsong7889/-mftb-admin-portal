/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantRoleGrantDTO;
import com.mftb.admin.dto.MerchantRoleRequest;
import com.mftb.admin.dto.MerchantRoleVO;
import com.mftb.admin.entity.SysRole;
import com.mftb.admin.entity.SysRoleMenu;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.mapper.SysRoleMenuMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.impl.MerchantRoleServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 集團權限复用 sys_role 的作用域与提权边界（批次 1 切片 F）。
 * <p>这些失败模式都是静默的：作用域判错会让商家侧管理员改到平台角色；菜单/动作白名单判错
 * 会让一个商家中台入口发出跨系统能力。所以钉住：
 * <ol>
 *   <li>非 role_scope=2 的角色（含内置 admin）在本入口一律 404，不暴露存在性差异；</li>
 *   <li>授权菜单必须属于商家侧可授系统白名单（2026-12-14 起只有 seller），动作必须落在该菜单可授集合内；</li>
 *   <li>新建角色写死「僅本人 + 不进自助目录 + 自动生成 code」，不接受前端指定平台治理项；</li>
 *   <li>只覆盖本角色的商家中台区段授权，跨系统授权行不动；</li>
 *   <li>列表的关联人数按 sys_user.function_roles 解析，授权按当前菜单表反查。</li>
 * </ol>
 */
class MerchantRoleServiceTest {

    private SysRoleMapper sysRoleMapper;
    private SysRoleMenuMapper sysRoleMenuMapper;
    private SysUserMapper sysUserMapper;
    private JdbcTemplate jdbcTemplate;
    private OperatorResolver operatorResolver;
    private PermissionService permissionService;
    private PermissionAuditService permissionAuditService;
    private MerchantRoleServiceImpl service;

    /** 商家側可授菜单白名单：menuKey → menuId */
    private final Map<String, Long> merchantMenus = new LinkedHashMap<>();
    /** menuKey → 可授动作 JSON（sys_menu.actions） */
    private final Map<String, String> menuActions = new LinkedHashMap<>();
    /** menuKey → 归属系统（merchant / seller），服务层据此只补实授到的系统准入 */
    private final Map<String, String> menuSystems = new LinkedHashMap<>();

    /** LambdaQueryWrapper.select()/列名解析会立即查 TableInfo，没有缓存会直接报错 */
    @BeforeAll
    static void initTableInfo() {
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, SysRole.class);
        TableInfoHelper.initTableInfo(assistant, SysRoleMenu.class);
        TableInfoHelper.initTableInfo(assistant, SysUser.class);
    }

    @BeforeEach
    void setUp() {
        sysRoleMapper = mock(SysRoleMapper.class);
        sysRoleMenuMapper = mock(SysRoleMenuMapper.class);
        sysUserMapper = mock(SysUserMapper.class);
        jdbcTemplate = mock(JdbcTemplate.class);
        operatorResolver = mock(OperatorResolver.class);
        permissionService = mock(PermissionService.class);
        permissionAuditService = mock(PermissionAuditService.class);
        when(operatorResolver.currentOperatorName()).thenReturn("運營主管");
        service = new MerchantRoleServiceImpl(sysRoleMapper, sysRoleMenuMapper, sysUserMapper,
                jdbcTemplate, operatorResolver, permissionService, permissionAuditService);

        // 可授面（批次6 第二步）：外賣到家 + 店鋪經營
        merchantMenus.put("delivery-store-list", 11L);
        merchantMenus.put("delivery-order-list", 12L);
        merchantMenus.put("delivery-product-list", 13L);
        menuActions.put("delivery-store-list", "[\"view\",\"export\"]");
        menuActions.put("delivery-order-list", "[\"view\",\"export\"]");
        menuActions.put("delivery-product-list", "[\"view\",\"create\",\"edit\",\"shelf\",\"delete\"]");
        // 商家中台已移出可授面：故意喂进来，证明 Java 侧第二道校验会拒（而不是只靠 SQL 过滤）
        merchantMenus.put("store-info-list", 31L);
        menuActions.put("store-info-list", "[\"view\",\"edit\",\"export\"]");
        // 批次6：店鋪經營系统进入可授白名单，四个页面菜单有真实动作集（与迁移回填一致）
        merchantMenus.put("promotion-sales-config", 21L);
        merchantMenus.put("promotion-report-overview", 22L);
        menuActions.put("promotion-sales-config", "[\"view\",\"create\",\"edit\",\"delete\",\"export\"]");
        menuActions.put("promotion-report-overview", "[\"view\",\"export\"]");
        merchantMenus.forEach((key, id) -> menuSystems.put(key, id >= 31L ? "merchant" : (id >= 21L ? "seller" : "delivery")));
        stubMerchantMenuQuery();
    }

    /** sys_menu 的菜单白名单查询走 RowCallbackHandler，需要自己把行喂进去 */
    private void stubMerchantMenuQuery() {
        doAnswer(invocation -> {
            RowCallbackHandler handler = invocation.getArgument(1);
            for (Map.Entry<String, Long> entry : merchantMenus.entrySet()) {
                feedMenuRow(handler, entry.getValue(), entry.getKey(), entry.getKey() + "名",
                        menuActions.get(entry.getKey()), menuSystems.get(entry.getKey()));
            }
            return null;
        }).when(jdbcTemplate).query(anyString(), any(RowCallbackHandler.class), any(Object[].class));
    }

    private static void feedMenuRow(RowCallbackHandler handler, long id, String menuKey, String name, String actions,
                                    String systemCode)
            throws SQLException {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong("id")).thenReturn(id);
        when(rs.getString("menu_key")).thenReturn(menuKey);
        when(rs.getString("name")).thenReturn(name);
        when(rs.getString("actions")).thenReturn(actions);
        when(rs.getString("system_code")).thenReturn(systemCode);
        handler.processRow(rs);
    }

    private static SysRole scopedRole(long id, String code) {
        SysRole role = new SysRole();
        role.setId(id);
        role.setName("集團運營主管");
        role.setCode(code);
        role.setRoleScope(2);
        role.setStatus(1);
        role.setCreatedAt(LocalDateTime.of(2026, 12, 1, 10, 0, 0));
        return role;
    }

    private static MerchantRoleGrantDTO grant(String menuKey, List<String> actions) {
        MerchantRoleGrantDTO item = new MerchantRoleGrantDTO();
        item.setMenuKey(menuKey);
        item.setActions(actions);
        return item;
    }

    private static MerchantRoleRequest request(String menuKey, List<String> actions) {
        MerchantRoleRequest request = new MerchantRoleRequest();
        request.setName("門店店长");
        request.setDescription("僅維護門店基礎信息");
        MerchantRoleGrantDTO grant = new MerchantRoleGrantDTO();
        grant.setMenuKey(menuKey);
        grant.setActions(actions);
        request.setGrants(List.of(grant));
        return request;
    }

    @Test
    @DisplayName("新建角色写死集团作用域、仅本人数据范围、不进自助目录，并补商家中台准入")
    void createPinsPlatformFieldsAndMerchantAccess() {
        doAnswer(invocation -> {
            SysRole role = invocation.getArgument(0);
            role.setId(9L);
            return 1;
        }).when(sysRoleMapper).insert(any(SysRole.class));
        when(sysRoleMapper.selectById(9L)).thenReturn(scopedRole(9L, "mg_role_1"));

        service.create(request("promotion-sales-config", List.of("view", "create", "export")));

        ArgumentCaptor<SysRole> captor = ArgumentCaptor.forClass(SysRole.class);
        verify(sysRoleMapper).insert(captor.capture());
        SysRole inserted = captor.getValue();
        assertEquals(2, inserted.getRoleScope());
        assertEquals(1, inserted.getDataScope());
        assertEquals(0, inserted.getSelfServiceRequestable());
        assertTrue(inserted.getCode().startsWith("mg_role_"));
        assertEquals("運營主管", inserted.getUpdatedBy());
        verify(jdbcTemplate, atLeastOnce()).update(contains("INSERT IGNORE INTO sys_role_system"), any(), eq("seller"));
        verify(permissionService).evictAll();
    }

    @Test
    @DisplayName("授权动作超出该菜单可授集合时拒绝，且不写任何授权行")
    void createRejectsActionOutsideMenuScope() {
        // promotion-report-overview 只有 view/export
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(request("promotion-report-overview", List.of("view", "edit"))));

        assertEquals(422, error.getCode());
        verify(sysRoleMapper, never()).insert(any(SysRole.class));
        verify(sysRoleMenuMapper, never()).insert(any(SysRoleMenu.class));
    }

    @Test
    @DisplayName("非白名单系统菜单仍拒（平台侧菜单不能从商家入口发出）")
    void createRejectsMenuOutsideMerchantSystem() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(request("role-management", List.of("view"))));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("role-management"), error.getMessage());
    }

    /**
     * 2026-12-14 用户定版：员工账号只登录店鋪經營，外賣/團購/超市移出可授面。
     * <p>夹具仍把 delivery 菜单喂进来（模拟 SQL 条件被改宽），服务层必须拒。
     */
    @Test
    @DisplayName("外賣菜单已移出可授面：即使被查询带出也必须拒")
    void createRejectsDeliveryMenuAfterScopeNarrowed() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(request("delivery-store-list", List.of("view", "export"))));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("delivery-store-list"), error.getMessage());
        verify(sysRoleMapper, never()).insert(any(SysRole.class));
        verify(sysRoleMenuMapper, never()).insert(any(SysRoleMenu.class));
    }

    /**
     * 批次6 第一步：集团角色终于能授到店鋪經營菜单。
     * <p>这一条钉的是“商家登录后能用”：可授面只到 merchant 时，本入口发出的授权
     * 与商家实际要用的系统不相交，角色建完也用不了。
     */
    @Test
    @DisplayName("店鋪經營菜单可授，并按实授系统只补 seller 准入")
    void createAcceptsSellerMenuAndGrantsOnlySellerAccess() {
        doAnswer(invocation -> {
            SysRole role = invocation.getArgument(0);
            role.setId(12L);
            return 1;
        }).when(sysRoleMapper).insert(any(SysRole.class));
        when(sysRoleMapper.selectById(12L)).thenReturn(scopedRole(12L, "mg_role_2"));

        service.create(request("promotion-sales-config", List.of("view", "create", "export")));

        verify(sysRoleMenuMapper).insert(any(SysRoleMenu.class));
        verify(jdbcTemplate, atLeastOnce()).update(contains("INSERT IGNORE INTO sys_role_system"), any(), eq("seller"));
        // 只授了 seller 菜单就不应顺手拿到 merchant 系统准入（否则「能进哪个系统」与「被授了什么」解耦）
        verify(jdbcTemplate, never()).update(contains("INSERT IGNORE INTO sys_role_system"), any(), eq("delivery"));
    }

    @Test
    @DisplayName("seller 菜单动作越界同样拒绝")
    void createRejectsSellerActionOutsideScope() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(request("promotion-report-overview", List.of("view", "delete"))));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("delete"), error.getMessage());
        verify(sysRoleMapper, never()).insert(any(SysRole.class));
    }

    /**
     * 批次6 第二步：商家中台移出可授面。
     * <p>这条用例的价值在于：夹具**故意**把 merchant 菜单喂了进来（模拟 SQL 条件被改宽），
     * 服务层仍必须拒——白名单不能只靠 SQL 的 system_code IN (...) 兜底。
     */
    @Test
    @DisplayName("商家中台菜单即使被查询带出也必须拒（白名单的 Java 侧第二道校验）")
    void createRejectsMerchantSystemMenuEvenIfQueryReturnsIt() {
        BusinessException error = assertThrows(BusinessException.class,
                () -> service.create(request("store-info-list", List.of("view", "edit"))));

        assertEquals(422, error.getCode());
        assertTrue(error.getMessage().contains("store-info-list"), error.getMessage());
        verify(sysRoleMapper, never()).insert(any(SysRole.class));
        verify(sysRoleMenuMapper, never()).insert(any(SysRoleMenu.class));
    }

    /**
     * S2 拆锚点后的两条新语义。
     * <p>拆分的唯一目的就是让「改角色名字」与「改能看哪些菜单」是两个不同权限，
     * 所以必须钉住：空授权不再报错（角色管理建角色时不该强制勾菜单），
     * 而 saveGrants 会写授权、按实授系统补准入、记审计并清权限缓存。
     */
    @Test
    @DisplayName("角色管理建角色可以不勾授权，不再报「默認授權不能為空」")
    void createAllowsEmptyGrants() {
        doAnswer(invocation -> {
            SysRole role = invocation.getArgument(0);
            role.setId(15L);
            return 1;
        }).when(sysRoleMapper).insert(any(SysRole.class));
        when(sysRoleMapper.selectById(15L)).thenReturn(scopedRole(15L, "mg_role_3"));
        MerchantRoleRequest request = new MerchantRoleRequest();
        request.setName("暫未授權角色");
        request.setGrants(List.of());

        service.create(request);

        verify(sysRoleMapper).insert(any(SysRole.class));
        // 没勾授权就不该写任何授权行，也不该凭空补系统准入
        verify(sysRoleMenuMapper, never()).insert(any(SysRoleMenu.class));
        verify(jdbcTemplate, never()).update(contains("INSERT IGNORE INTO sys_role_system"), any(), any());
    }

    @Test
    @DisplayName("授权中心保存授权：写菜单、按实授系统补准入、记审计并清权限缓存")
    void saveGrantsWritesScopedGrantsAndAudits() {
        when(sysRoleMapper.selectById(9L)).thenReturn(scopedRole(9L, "mg_role_1"));

        service.saveGrants(9L, List.of(grant("promotion-sales-config", List.of("view", "create", "export"))));

        verify(sysRoleMenuMapper).insert(any(SysRoleMenu.class));
        verify(jdbcTemplate, atLeastOnce()).update(contains("INSERT IGNORE INTO sys_role_system"), any(), eq("seller"));
        verify(permissionAuditService).record(eq(PermissionAuditService.TARGET_ROLE), eq(9L), any(), eq("merchant"),
                eq(PermissionAuditService.CHANGE_GRANT), any(), any());
        verify(permissionService).evictAll();
    }

    @Test
    @DisplayName("授权中心也碰不到平台角色：非集團側角色一律 404")
    void saveGrantsRejectsPlatformRole() {
        SysRole platformRole = scopedRole(3L, "ops_manager");
        platformRole.setRoleScope(1);
        when(sysRoleMapper.selectById(3L)).thenReturn(platformRole);

        assertEquals(404, assertThrows(BusinessException.class,
                () -> service.saveGrants(3L, List.of(grant("promotion-sales-config", List.of("view"))))).getCode());
        verify(sysRoleMenuMapper, never()).insert(any(SysRoleMenu.class));
    }

    @Test
    @DisplayName("重复勾选同一菜单直接拒绝，避免后写覆盖前写")
    void createRejectsDuplicateMenuKey() {
        MerchantRoleRequest request = new MerchantRoleRequest();
        request.setName("重複角色");
        MerchantRoleGrantDTO first = new MerchantRoleGrantDTO();
        first.setMenuKey("promotion-sales-config");
        first.setActions(List.of("view"));
        MerchantRoleGrantDTO second = new MerchantRoleGrantDTO();
        second.setMenuKey("promotion-sales-config");
        second.setActions(List.of("edit"));
        request.setGrants(List.of(first, second));

        assertEquals(422, assertThrows(BusinessException.class, () -> service.create(request)).getCode());
    }

    @Test
    @DisplayName("平台角色与不存在的角色都回 404：本入口不暴露平台角色的存在性")
    void platformRoleIsInvisibleToThisEntry() {
        SysRole platformRole = scopedRole(3L, "FIN_BIZ_APPROVER");
        platformRole.setRoleScope(1);
        when(sysRoleMapper.selectById(3L)).thenReturn(platformRole);
        when(sysRoleMapper.selectById(404L)).thenReturn(null);

        assertEquals(404, assertThrows(BusinessException.class, () -> service.get(3L)).getCode());
        assertEquals(404, assertThrows(BusinessException.class, () -> service.updateStatus(3L, 0)).getCode());
        assertEquals(404, assertThrows(BusinessException.class, () -> service.get(404L)).getCode());
        verify(sysRoleMapper, never()).updateById(any(SysRole.class));
    }

    @Test
    @DisplayName("编辑只覆盖可授区段授权，其它系统的 sys_role_menu 行不动")
    void updateDeletesOnlyMerchantMenuRows() {
        when(sysRoleMapper.selectById(9L)).thenReturn(scopedRole(9L, "mg_role_1"));

        service.update(9L, request("promotion-sales-config", List.of("view")));

        ArgumentCaptor<LambdaQueryWrapper<SysRoleMenu>> captor = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(sysRoleMenuMapper).delete(captor.capture());
        String sqlSegment = captor.getValue().getSqlSegment();
        // 条件里必须带 menuId IN（限定可授范围内的菜单），否则就是跨系统全量清空
        assertTrue(sqlSegment.contains("menu_id IN"), sqlSegment);
        verify(sysRoleMenuMapper).insert(any(SysRoleMenu.class));
    }

    @Test
    @DisplayName("停用写状态与操作人；重复停用不再更新，审计按 DELETE 记录")
    void disableRecordsOperatorAndSkipsNoop() {
        when(sysRoleMapper.selectById(9L)).thenReturn(scopedRole(9L, "mg_role_1"));

        service.updateStatus(9L, 0);

        ArgumentCaptor<SysRole> captor = ArgumentCaptor.forClass(SysRole.class);
        verify(sysRoleMapper).updateById(captor.capture());
        assertEquals(0, captor.getValue().getStatus());
        assertEquals("運營主管", captor.getValue().getUpdatedBy());
        verify(permissionAuditService).record(anyString(), any(), anyString(), anyString(),
                org.mockito.ArgumentMatchers.eq(PermissionAuditService.CHANGE_DELETE), any(), any());

        // 已停用再停一次：不再落库（总数仍为 1 次）
        SysRole disabled = scopedRole(9L, "mg_role_1");
        disabled.setStatus(0);
        when(sysRoleMapper.selectById(9L)).thenReturn(disabled);
        service.updateStatus(9L, 0);
        verify(sysRoleMapper, times(1)).updateById(any(SysRole.class));
    }

    @Test
    @DisplayName("非法状态值被拒绝，不会把 2 之类的值写进 sys_role.status")
    void invalidStatusIsRejected() {
        when(sysRoleMapper.selectById(9L)).thenReturn(scopedRole(9L, "mg_role_1"));

        assertEquals(422, assertThrows(BusinessException.class, () -> service.updateStatus(9L, 2)).getCode());
        verify(sysRoleMapper, never()).updateById(any(SysRole.class));
    }

    @Test
    @DisplayName("列表解析关联人数与授权明细，且只回集團側角色")
    void listResolvesUserCountAndAuthMenus() {
        SysRole role = scopedRole(9L, "mg_role_1");
        when(sysRoleMapper.selectList(any())).thenReturn(List.of(role));
        SysUser bound = new SysUser();
        bound.setFunctionRoles("[9,10]");
        SysUser other = new SysUser();
        other.setFunctionRoles("[10]");
        when(sysUserMapper.selectList(any())).thenReturn(List.of(bound, other));
        doAnswer(invocation -> {
            RowCallbackHandler handler = invocation.getArgument(1);
            feedAuthRow(handler, 9L, "store-info-list", "門店基礎信息管理", "[\"view\",\"edit\"]");
            return null;
        }).when(jdbcTemplate).query(anyString(), any(RowCallbackHandler.class), any(Object[].class));

        List<MerchantRoleVO> result = service.list(null);

        assertEquals(1, result.size());
        MerchantRoleVO vo = result.get(0);
        assertEquals(1L, vo.getUserCount());
        assertEquals(1, vo.getAuthMenus().size());
        assertEquals("store-info-list", vo.getAuthMenus().get(0).getMenuKey());
        assertEquals(List.of("view", "edit"), vo.getAuthMenus().get(0).getActions());
        assertEquals("2026-12-01 10:00:00", vo.getCreatedAt());
    }

    private static void feedAuthRow(RowCallbackHandler handler, long roleId, String menuKey, String name, String actions)
            throws SQLException {
        ResultSet rs = mock(ResultSet.class);
        when(rs.getLong("role_id")).thenReturn(roleId);
        when(rs.getString("menu_key")).thenReturn(menuKey);
        when(rs.getString("name")).thenReturn(name);
        when(rs.getString("actions")).thenReturn(actions);
        handler.processRow(rs);
    }
}
