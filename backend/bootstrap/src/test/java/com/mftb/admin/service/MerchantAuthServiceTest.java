/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.conditions.Wrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantLoginVO;
import com.mftb.admin.entity.BizMerchantAccount;
import com.mftb.admin.entity.BizMerchantAccountStore;
import com.mftb.admin.mapper.BizMerchantAccountMapper;
import com.mftb.admin.mapper.BizMerchantAccountStoreMapper;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.impl.MerchantAuthServiceImpl;
import com.mftb.admin.util.JwtUtil;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentMatchers;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** 商家员工登录边界（S3b）：总开关、口令、冻结、角色作用域。 */
@ExtendWith(MockitoExtension.class)
class MerchantAuthServiceTest {

    @Mock
    private BizMerchantAccountMapper accountMapper;
    @Mock
    private BizMerchantAccountStoreMapper accountStoreMapper;
    @Mock
    private JdbcTemplate jdbcTemplate;
    @Mock
    private PasswordEncoder passwordEncoder;
    @Mock
    private JwtUtil jwtUtil;

    @InjectMocks
    private MerchantAuthServiceImpl service;

    private static BizMerchantAccount account(long id, int status) {
        BizMerchantAccount account = new BizMerchantAccount();
        account.setId(id);
        account.setLoginAccount("mg_user");
        account.setName("張三");
        account.setPasswordHash("hash");
        account.setGroupId(3L);
        account.setRoleId(9L);
        account.setStatus(status);
        return account;
    }

    private static BizMerchantAccountStore relation(long storeId) {
        BizMerchantAccountStore relation = new BizMerchantAccountStore();
        relation.setStoreId(storeId);
        return relation;
    }

    @Test
    @DisplayName("总开关关闭时一律拒绝：机制先就绪，数据范围落地前不开")
    void loginRejectedWhenDisabled() {
        ReflectionTestUtils.setField(service, "enabled", false);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.login("mg_user", "pw"));

        assertEquals(403, ex.getCode());
        verifyNoInteractions(accountMapper);
    }

    @Test
    @DisplayName("账号不存在与口令错误返回同一句话，避免被用来探测账号是否存在")
    void unknownAccountAndWrongPasswordShareMessage() {
        ReflectionTestUtils.setField(service, "enabled", true);
        when(accountMapper.selectOne(ArgumentMatchers.<Wrapper<BizMerchantAccount>>any())).thenReturn(null);

        BusinessException unknown = assertThrows(BusinessException.class, () -> service.login("nobody", "pw"));
        assertEquals(401, unknown.getCode());

        when(accountMapper.selectOne(ArgumentMatchers.<Wrapper<BizMerchantAccount>>any()))
                .thenReturn(account(7L, 1));
        when(passwordEncoder.matches("bad", "hash")).thenReturn(false);

        BusinessException wrong = assertThrows(BusinessException.class, () -> service.login("mg_user", "bad"));
        assertEquals(401, wrong.getCode());
        assertEquals(unknown.getMessage(), wrong.getMessage());
    }

    @Test
    @DisplayName("冻结登录的账号登不进来")
    void frozenAccountRejected() {
        ReflectionTestUtils.setField(service, "enabled", true);
        when(accountMapper.selectOne(ArgumentMatchers.<Wrapper<BizMerchantAccount>>any()))
                .thenReturn(account(7L, 2));
        when(passwordEncoder.matches("pw", "hash")).thenReturn(true);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.login("mg_user", "pw"));

        assertEquals(403, ex.getCode());
    }

    @Test
    @DisplayName("角色被停用或不再是集團側角色时拒绝登录，不拿着失效的授权面进来")
    void nonMerchantRoleRejected() {
        ReflectionTestUtils.setField(service, "enabled", true);
        when(accountMapper.selectOne(ArgumentMatchers.<Wrapper<BizMerchantAccount>>any()))
                .thenReturn(account(7L, 1));
        when(passwordEncoder.matches("pw", "hash")).thenReturn(true);
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(1);

        BusinessException ex = assertThrows(BusinessException.class, () -> service.login("mg_user", "pw"));

        assertEquals(403, ex.getCode());
    }

    @Test
    @DisplayName("登录成功：签发商家域令牌、记录登录时间、带出门店关联")
    void loginIssuesMerchantToken() {
        ReflectionTestUtils.setField(service, "enabled", true);
        BizMerchantAccount account = account(7L, 1);
        when(accountMapper.selectOne(ArgumentMatchers.<Wrapper<BizMerchantAccount>>any())).thenReturn(account);
        when(passwordEncoder.matches("pw", "hash")).thenReturn(true);
        when(jdbcTemplate.queryForObject(anyString(), eq(Integer.class), any(Object[].class))).thenReturn(2);
        when(jwtUtil.generateMerchantToken(7L, "mg_user", 9L, 3L, null)).thenReturn("merchant-token");
        when(accountStoreMapper.selectList(ArgumentMatchers.<Wrapper<BizMerchantAccountStore>>any()))
                .thenReturn(List.of(relation(11L), relation(12L)));

        MerchantLoginVO vo = service.login("mg_user", "pw");

        assertEquals("merchant-token", vo.getToken());
        assertEquals(List.of(11L, 12L), vo.getStoreIds());
        assertNotNull(account.getLastLoginAt());
        verify(accountMapper).updateById(any(BizMerchantAccount.class));
    }

    @Test
    @DisplayName("复核主体：冻结或已删除的账号返回 null，冻结不等令牌过期")
    void loadPrincipalRejectsFrozenOrMissing() {
        when(accountMapper.selectById(7L)).thenReturn(account(7L, 2));
        assertNull(service.loadPrincipal(7L, null));

        when(accountMapper.selectById(8L)).thenReturn(account(8L, 1));
        when(accountStoreMapper.selectList(ArgumentMatchers.<Wrapper<BizMerchantAccountStore>>any()))
                .thenReturn(List.of(relation(11L)));
        when(jdbcTemplate.queryForObject(anyString(), eq(String.class), any(Object[].class))).thenReturn("G001");

        MerchantPrincipal principal = service.loadPrincipal(8L, null);
        assertEquals(8L, principal.accountId());
        assertEquals(List.of(11L), principal.storeIds());
        assertEquals("G001", principal.groupCode());
        // 关联门店查不到编码与品牌时两个列表都为空：范围校验据此拒绝，而不是退化成全部可见
        assertEquals(List.of(), principal.storeCodes());
        assertEquals(List.of(), principal.brands());
    }

    @Test
    @DisplayName("令牌版本不匹配一律按已失效：改密前签发的令牌不能继续用")
    void loadPrincipalRejectsStaleTokenVersion() {
        BizMerchantAccount account = account(9L, 1);
        account.setTokenVersion(3);
        when(accountMapper.selectById(9L)).thenReturn(account);

        // 旧版本令牌、以及加列之前根本没有 tv 声明的令牌（按 0 比对），都不能过关
        assertNull(service.loadPrincipal(9L, 2));
        assertNull(service.loadPrincipal(9L, null));

        // 版本对得上才重建得出主体
        when(accountStoreMapper.selectList(ArgumentMatchers.<Wrapper<BizMerchantAccountStore>>any()))
                .thenReturn(List.of(relation(11L)));
        when(jdbcTemplate.queryForObject(anyString(), eq(String.class), any(Object[].class))).thenReturn("G001");
        assertNotNull(service.loadPrincipal(9L, 3));
    }
}
