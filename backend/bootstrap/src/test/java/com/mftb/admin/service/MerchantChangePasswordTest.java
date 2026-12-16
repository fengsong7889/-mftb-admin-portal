/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.MerchantChangePasswordRequest;
import com.mftb.admin.entity.BizMerchantAccount;
import com.mftb.admin.mapper.BizMerchantAccountMapper;
import com.mftb.admin.mapper.BizMerchantAccountStoreMapper;
import com.mftb.admin.service.impl.MerchantAuthServiceImpl;
import com.mftb.admin.util.JwtUtil;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 商家员工自助改密的边界（与平台改密同口径）。
 * <p>重点不在「能不能改」，而在四件事：旧口令必须命中、强度必须过平台同一套策略、
 * 旧口令连续输错要限流、改完必须让改密前签发的令牌失效。
 * 少任何一条，改密都会变成「看起来安全、实际没安全」。
 */
@ExtendWith(MockitoExtension.class)
class MerchantChangePasswordTest {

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

    private static final long ACCOUNT_ID = 7L;

    @BeforeEach
    void enableMerchantAuth() {
        ReflectionTestUtils.setField(service, "enabled", true);
        // 单测里没有 mapper 扫描，LambdaUpdateWrapper 解析方法引用时要实体元数据，不预先初始化会直接报错
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""),
                BizMerchantAccount.class);
    }

    private static BizMerchantAccount account() {
        BizMerchantAccount account = new BizMerchantAccount();
        account.setId(ACCOUNT_ID);
        account.setLoginAccount("mg_user");
        account.setName("張三");
        account.setPasswordHash("old-hash");
        account.setGroupId(3L);
        account.setRoleId(9L);
        account.setStatus(1);
        account.setTokenVersion(2);
        return account;
    }

    private static MerchantChangePasswordRequest request(String oldPwd, String newPwd, String confirm) {
        MerchantChangePasswordRequest request = new MerchantChangePasswordRequest();
        request.setOldPassword(oldPwd);
        request.setNewPassword(newPwd);
        request.setConfirmPassword(confirm);
        return request;
    }

    /** 满足策略的新口令：大小写+数字+长度 8 以上，且不含账号/姓名片段 */
    private static final String STRONG_NEW = "Xk7#29Qm";

    @Test
    @DisplayName("总开关关闭时拒绝改密：不把机制半开")
    void rejectsWhenDisabled() {
        ReflectionTestUtils.setField(service, "enabled", false);
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("pw", STRONG_NEW, STRONG_NEW)));
        assertEquals(403, ex.getCode());
        verify(accountMapper, never()).update(any(), any());
    }

    @Test
    @DisplayName("未登录主体一律拒绝：accountId 只认认证主体，不接受凭空传值")
    void rejectsAnonymous() {
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.changePassword(null, request("pw", STRONG_NEW, STRONG_NEW)));
        assertEquals(401, ex.getCode());
    }

    @Test
    @DisplayName("旧口令不正确：拒改且不落库，并给出可执行的下一步")
    void rejectsWrongOldPassword() {
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account());
        when(passwordEncoder.matches(eq("wrong"), eq("old-hash"))).thenReturn(false);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("wrong", STRONG_NEW, STRONG_NEW)));
        assertTrue(ex.getMessage().contains("當前密碼不正確"), ex.getMessage());
        verify(accountMapper, never()).update(any(), any());
    }

    @Test
    @DisplayName("旧口令连续错满 5 次后锁定：第 6 次连查库都不做")
    void locksAfterFiveFailures() {
        BizMerchantAccount account = account();
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account);
        when(passwordEncoder.matches(eq("wrong"), eq("old-hash"))).thenReturn(false);

        for (int i = 0; i < 5; i++) {
            assertThrows(BusinessException.class,
                    () -> service.changePassword(ACCOUNT_ID, request("wrong", STRONG_NEW, STRONG_NEW)));
        }
        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("wrong", STRONG_NEW, STRONG_NEW)));
        assertTrue(ex.getMessage().contains("連續輸錯次數過多"), ex.getMessage());
        // 锁定期内不再比对口令（selectById 只被前 5 次调用）
        verify(accountMapper, times(5)).selectById(ACCOUNT_ID);
    }

    @Test
    @DisplayName("两次输入不一致 / 新密码等于旧密码：各自拒收")
    void rejectsMismatchAndReuse() {
        BizMerchantAccount account = account();
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account);
        when(passwordEncoder.matches(eq("old"), eq("old-hash"))).thenReturn(true);

        BusinessException mismatch = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("old", STRONG_NEW, "Different1#")));
        assertTrue(mismatch.getMessage().contains("兩次輸入的新密碼不一致"), mismatch.getMessage());

        BusinessException same = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("old", "old", "old")));
        assertTrue(same.getMessage().contains("新密碼不能與當前密碼相同"), same.getMessage());
        verify(accountMapper, never()).update(any(), any());
    }

    @Test
    @DisplayName("弱口令与含本人账号的口令一律拒收（绕过前端也拒）")
    void rejectsWeakPassword() {
        BizMerchantAccount account = account();
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account);
        when(passwordEncoder.matches(eq("old"), eq("old-hash"))).thenReturn(true);

        BusinessException weak = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("old", "abcdefgh", "abcdefgh")));
        assertTrue(weak.getMessage().contains("新密碼不符合安全策略"), weak.getMessage());

        BusinessException personal = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("old", "mg_user@2026", "mg_user@2026")));
        assertTrue(personal.getMessage().contains("不能包含本人的賬號"), personal.getMessage());
        verify(accountMapper, never()).update(any(), any());
    }

    @Test
    @DisplayName("改密成功：写新散列并递增令牌版本，让旧令牌立刻失效")
    void successBumpsTokenVersion() {
        BizMerchantAccount account = account();
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account);
        when(passwordEncoder.matches(eq("old"), eq("old-hash"))).thenReturn(true);
        when(passwordEncoder.encode(STRONG_NEW)).thenReturn("new-hash");
        when(accountMapper.update(isNull(), any())).thenReturn(1);

        service.changePassword(ACCOUNT_ID, request("old", STRONG_NEW, STRONG_NEW));

        verify(passwordEncoder).encode(STRONG_NEW);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaUpdateWrapper<BizMerchantAccount>> captor =
                ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(accountMapper).update(isNull(), captor.capture());
        String sqlSet = captor.getValue().getSqlSet();
        // 只断言“调了 update”等于没断言：令牌版本没写进去的话，改密后旧令牌照样能用
        assertTrue(sqlSet.contains("token_version"), "未递增令牌版本：" + sqlSet);
        assertTrue(sqlSet.contains("password_hash"), "未写入新散列：" + sqlSet);
    }

    @Test
    @DisplayName("更新没命中行数时不静默成功：宁可报错也不能让用户以为改成了")
    void rejectsSilentUpdateFailure() {
        BizMerchantAccount account = account();
        when(accountMapper.selectById(ACCOUNT_ID)).thenReturn(account);
        when(passwordEncoder.matches(eq("old"), eq("old-hash"))).thenReturn(true);
        when(passwordEncoder.encode(STRONG_NEW)).thenReturn("new-hash");
        when(accountMapper.update(isNull(), any())).thenReturn(0);

        BusinessException ex = assertThrows(BusinessException.class,
                () -> service.changePassword(ACCOUNT_ID, request("old", STRONG_NEW, STRONG_NEW)));
        assertTrue(ex.getMessage().contains("密碼修改失敗"), ex.getMessage());
    }
}
