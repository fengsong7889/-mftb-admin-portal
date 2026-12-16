/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.RoleScopes;
import com.mftb.admin.dto.MerchantDataAuthRequest;
import com.mftb.admin.dto.MerchantDataAuthVO;
import com.mftb.admin.entity.SysRole;
import com.mftb.admin.mapper.SysRoleMapper;
import com.mftb.admin.service.impl.MerchantDataAuthServiceImpl;
import com.mftb.admin.util.OperatorResolver;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 商家数据授权（商家角色 → 集团 → 门店）的边界测试。
 * <p>钉住三条静默失败模式：
 * <ol>
 *   <li>非 role_scope=2 的角色在本入口一律 404，不暴露平台角色 ID 是否存在；</li>
 *   <li>门店必须属于所选集团——商家员工账号绑定集团，跨集团门店等于把别家门店授权出去；</li>
 *   <li>保存是整集合替换：必须先撤掉其它集团与全部旧门店，再按所选重建。</li>
 * </ol>
 */
class MerchantDataAuthServiceTest {

    private SysRoleMapper sysRoleMapper;
    private FakeJdbc jdbcTemplate;
    private DataScopeService dataScopeService;
    private MerchantDataAuthServiceImpl service;

    @BeforeEach
    void setUp() {
        sysRoleMapper = mock(SysRoleMapper.class);
        jdbcTemplate = new FakeJdbc();
        dataScopeService = mock(DataScopeService.class);
        OperatorResolver operatorResolver = mock(OperatorResolver.class);
        when(operatorResolver.currentOperatorName()).thenReturn("tester");
        service = new MerchantDataAuthServiceImpl(sysRoleMapper, jdbcTemplate, operatorResolver, dataScopeService);
    }

    private SysRole role(int scope, String code) {
        SysRole role = new SysRole();
        role.setId(7L);
        role.setName("集團運營");
        role.setRoleScope(scope);
        role.setCode(code);
        return role;
    }

    @Test
    @DisplayName("平台角色一律 404，且不得产生任何写操作")
    void saveRejectsPlatformRole() {
        when(sysRoleMapper.selectById(7L)).thenReturn(role(RoleScopes.PLATFORM, "platform_role"));

        MerchantDataAuthRequest request = new MerchantDataAuthRequest();
        request.setGroupCode("G1");
        request.setStoreCodes(List.of("S1"));

        BusinessException ex = assertThrows(BusinessException.class, () -> service.save(7L, request));
        assertEquals(404, ex.getCode());
        assertTrue(jdbcTemplate.updates.isEmpty(), "越权请求不得落库");
        verify(dataScopeService, never()).evictAll();
    }

    @Test
    @DisplayName("门店不属于所选集团时 422，且不得产生任何写操作")
    void saveRejectsStoreOutsideGroup() {
        when(sysRoleMapper.selectById(7L)).thenReturn(role(RoleScopes.MERCHANT_GROUP, "mg_role_1"));
        jdbcTemplate.storesInGroup = List.of("S1");

        MerchantDataAuthRequest request = new MerchantDataAuthRequest();
        request.setGroupCode("G1");
        request.setStoreCodes(List.of("S1", "S2"));

        BusinessException ex = assertThrows(BusinessException.class, () -> service.save(7L, request));
        assertEquals(422, ex.getCode());
        assertTrue(jdbcTemplate.updates.isEmpty(), "越权请求不得落库");
        verify(dataScopeService, never()).evictAll();
    }

    @Test
    @DisplayName("保存为整集合替换：撤其它集团 + 撤全部旧门店 + 按所选重建")
    void saveReplacesWholeSet() {
        when(sysRoleMapper.selectById(7L)).thenReturn(role(RoleScopes.MERCHANT_GROUP, "mg_role_1"));
        jdbcTemplate.storesInGroup = List.of("S1", "S2");

        MerchantDataAuthRequest request = new MerchantDataAuthRequest();
        request.setGroupCode("G1");
        request.setStoreCodes(List.of("S1"));

        MerchantDataAuthVO vo = service.save(7L, request);

        String joined = String.join("\n", jdbcTemplate.updates);
        assertTrue(joined.contains("UPDATE sys_data_authorization SET deleted = 1"),
                "必须撤掉该角色下其它集团");
        assertTrue(joined.contains("UPDATE sys_data_authorization_store SET deleted = 1"),
                "必须撤掉全部旧门店");
        assertTrue(joined.contains("INSERT INTO sys_data_authorization "), "所选集团必须落库");
        assertTrue(joined.contains("INSERT INTO sys_data_authorization_store "), "所选门店必须落库");
        verify(dataScopeService).evictAll();
        assertEquals(7L, vo.getRoleId());
    }

    @Test
    @DisplayName("读取返回集团、门店、员工人数与最后更新信息")
    void getReturnsCurrentAuth() {
        when(sysRoleMapper.selectById(7L)).thenReturn(role(RoleScopes.MERCHANT_GROUP, "mg_role_1"));

        Map<String, Object> groupRow = new LinkedHashMap<>();
        groupRow.put("target_id", 7L);
        groupRow.put("group_code", "G1");
        groupRow.put("group_name", "集團一");
        groupRow.put("updated_by", "tester");
        groupRow.put("updated_at", Timestamp.valueOf(LocalDateTime.of(2026, 12, 15, 10, 0, 0)));
        jdbcTemplate.groupRows = List.of(groupRow);

        Map<String, Object> storeRow = new LinkedHashMap<>();
        storeRow.put("target_id", 7L);
        storeRow.put("store_code", "S1");
        storeRow.put("store_name", "門店一");
        storeRow.put("updated_by", "tester");
        storeRow.put("updated_at", Timestamp.valueOf(LocalDateTime.of(2026, 12, 15, 11, 30, 0)));
        jdbcTemplate.storeRows = List.of(storeRow);

        Map<String, Object> accountRow = new LinkedHashMap<>();
        accountRow.put("role_id", 7L);
        accountRow.put("cnt", 3L);
        jdbcTemplate.accountRows = List.of(accountRow);

        MerchantDataAuthVO vo = service.get(7L);

        assertEquals(List.of("G1"), vo.getGroupCodes());
        assertEquals(List.of("集團一"), vo.getGroupNames());
        assertEquals(List.of("S1"), vo.getStoreCodes());
        assertEquals(List.of("門店一"), vo.getStoreNames());
        assertEquals(3, vo.getUserCount());
        assertEquals("tester", vo.getUpdatedBy());
        // 最后更新时间取集团行与门店行里较新的那条
        assertEquals("2026-12-15 11:30:00", vo.getUpdatedAt());
    }

    /** 只实现本服务用到的那几个 JdbcTemplate 方法，按 SQL 片段分流返回桩数据 */
    private static final class FakeJdbc extends JdbcTemplate {

        private final List<String> updates = new ArrayList<>();
        private int groupCount = 1;
        private List<String> storesInGroup = List.of();
        private List<Map<String, Object>> groupRows = List.of();
        private List<Map<String, Object>> storeRows = List.of();
        private List<Map<String, Object>> accountRows = List.of();

        @Override
        public <T> T queryForObject(String sql, Class<T> requiredType, Object... args) {
            if (sql.contains("COUNT(*) FROM biz_merchant_group")) {
                return requiredType.cast(groupCount);
            }
            return null;
        }

        @Override
        @SuppressWarnings("unchecked")
        public <T> List<T> queryForList(String sql, Class<T> elementType, Object... args) {
            if (sql.contains("FROM biz_store s")) {
                return (List<T>) storesInGroup;
            }
            // upsert 前的唯一键查询：返回空表示走 INSERT
            return List.of();
        }

        @Override
        public List<Map<String, Object>> queryForList(String sql, Object... args) {
            if (sql.contains("FROM sys_data_authorization_store s")) {
                return storeRows;
            }
            if (sql.contains("FROM sys_data_authorization a")) {
                return groupRows;
            }
            if (sql.contains("FROM biz_merchant_account")) {
                return accountRows;
            }
            return List.of();
        }

        @Override
        public int update(String sql, Object... args) {
            updates.add(sql);
            return 1;
        }
    }
}
