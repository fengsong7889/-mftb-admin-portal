package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.dto.SessionCheckResult;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.CaptchaService;
import com.mftb.admin.service.DepartmentService;
import com.mftb.admin.service.LoginLogService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.service.RoleService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.util.JwtUtil;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.LocalDateTime;
import java.util.Collection;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * AuthServiceImpl.checkSession 关键分支单测（Round 5 · 统一登出）。
 * <p>覆盖新增的 "active_token 为空 → SESSION_REVOKED" 判定，
 * 与已有的 force_logout / account_disabled / session_conflict / idle_timeout 分支互斥。
 */
class AuthServiceImplSessionTest {

    private SysUserMapper sysUserMapper;
    private SysConfigService sysConfigService;
    private AuthServiceImpl service;

    @BeforeEach
    void setUp() {
        sysUserMapper = mock(SysUserMapper.class);
        sysConfigService = mock(SysConfigService.class);
        service = new AuthServiceImpl(
                sysUserMapper,
                mock(PasswordEncoder.class),
                mock(JwtUtil.class),
                mock(RoleService.class),
                mock(DepartmentService.class),
                mock(LoginLogService.class),
                sysConfigService,
                mock(CaptchaService.class),
                mock(PermissionService.class));
        // 默认给一个足够长的空闲窗口，避免用例被空闲超时分支截胡
        org.mockito.Mockito.lenient().when(sysConfigService.getSessionIdleTimeoutMs()).thenReturn(3_600_000L);
    }

    @Test
    @DisplayName("activeToken=null → checkSession 返回 SESSION_REVOKED")
    void nullActiveTokenYieldsRevoked() {
        SysUser user = activeUser();
        user.setActiveToken(null);

        SessionCheckResult result = service.checkSession("any-token", "MF00001", user);

        assertFalse(result.isPassed());
        assertEquals(401, result.getCode());
        assertEquals("SESSION_REVOKED", result.getData().get("reason"));
    }

    @Test
    @DisplayName("activeToken 存在但与本次携带 token 不一致 → SESSION_CONFLICT（旧行为保留）")
    void conflictingActiveTokenYieldsSessionConflict() {
        SysUser user = activeUser();
        user.setActiveToken("current-token-on-server");

        SessionCheckResult result = service.checkSession("stale-token-on-client", "MF00001", user);

        assertFalse(result.isPassed());
        assertEquals("SESSION_CONFLICT", result.getData().get("reason"));
    }

    @Test
    @DisplayName("activeToken 与携带 token 一致 + 未空闲 → 通过")
    void matchingActiveTokenPasses() {
        SysUser user = activeUser();
        user.setActiveToken("the-token");
        user.setLastActiveAt(LocalDateTime.now());

        SessionCheckResult result = service.checkSession("the-token", "MF00001", user);

        assertTrue(result.isPassed());
    }

    /*
     * 会话续期（2026-12-19）：续期不改写 active_token，续期令牌靠 sid 声明认亲。
     * 下面用真实 JwtUtil 签发/解析，锁定两件事：同一会话续出的令牌放行；句柄一变（新登录/登出）立即失效。
     */

    @Test
    @DisplayName("续期令牌与会话句柄同源 → 通过（含链式续期），不会被判成顶下线")
    void renewedTokenOfCurrentSessionPasses() {
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String login = jwt.generateToken(1L, "MF00001");
        SysUser user = activeUser();
        user.setActiveToken(login);

        assertTrue(real.checkSession(jwt.renewToken(login), "MF00001", user).isPassed());
        assertTrue(real.checkSession(jwt.renewToken(jwt.renewToken(login)), "MF00001", user).isPassed());
    }

    @Test
    @DisplayName("新登录换了会话句柄 → 旧会话续出来的令牌判 SESSION_CONFLICT")
    void renewedTokenOfReplacedSessionConflicts() {
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String renewedOld = jwt.renewToken(jwt.generateToken(1L, "MF00001"));
        // 同一秒内同参数会签出同一串，换个有效期确保新登录是另一枚令牌
        ReflectionTestUtils.setField(jwt, "expiration", 7_200_000L);
        SysUser user = activeUser();
        user.setActiveToken(jwt.generateToken(1L, "MF00001"));

        SessionCheckResult result = real.checkSession(renewedOld, "MF00001", user);

        assertFalse(result.isPassed());
        assertEquals("SESSION_CONFLICT", result.getData().get("reason"));
    }

    @Test
    @DisplayName("会话已撤销（登出 / 强制下线）→ 续期令牌同样 SESSION_REVOKED")
    void renewedTokenOfRevokedSessionIsRevoked() {
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String renewed = jwt.renewToken(jwt.generateToken(1L, "MF00001"));
        SysUser user = activeUser();
        user.setActiveToken(null);

        SessionCheckResult result = real.checkSession(renewed, "MF00001", user);

        assertFalse(result.isPassed());
        assertEquals("SESSION_REVOKED", result.getData().get("reason"));
    }

    @Test
    @DisplayName("续期令牌救不回已空闲超时的会话：空闲裁决仍看 last_active_at")
    void renewedTokenStillHitsIdleTimeout() {
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String login = jwt.generateToken(1L, "MF00001");
        SysUser user = activeUser();
        user.setActiveToken(login);
        user.setLastActiveAt(LocalDateTime.now().minusHours(2));

        SessionCheckResult result = real.checkSession(jwt.renewToken(login), "MF00001", user);

        assertFalse(result.isPassed());
        assertEquals(1004, result.getCode());
    }

    @Test
    @DisplayName("APP 通道续期令牌只认 active_app_token：后台会话被撤销不影响 APP，反之亦然")
    void renewedTokensFollowTheirOwnChannel() {
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String webLogin = jwt.generateToken(1L, "MF00001");
        String appLogin = jwt.generateAppToken(1L, "MF00001");
        SysUser user = activeUser();
        user.setActiveToken(null);
        user.setActiveAppToken(appLogin);

        assertTrue(real.checkSession(jwt.renewToken(appLogin), "MF00001", user).isPassed());
        assertEquals("SESSION_REVOKED", real.checkSession(jwt.renewToken(webLogin), "MF00001", user)
                .getData().get("reason"));
    }

    @Test
    @DisplayName("登出携带续期令牌：原子撤销按会话句柄（登录令牌）比对，不拿续期令牌原文去比")
    void revokeWithRenewedTokenTargetsSessionHandle() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), SysUser.class);
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String login = jwt.generateToken(1L, "MF00001");
        String renewed = jwt.renewToken(login);
        SysUser stored = activeUser();
        stored.setActiveToken(login);
        when(sysUserMapper.selectOne(any())).thenReturn(stored);
        when(sysUserMapper.update(isNull(), any())).thenReturn(1);

        real.revokeActiveToken("MF00001", renewed);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaUpdateWrapper<SysUser>> captor = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(sysUserMapper).update(isNull(), captor.capture());
        Collection<Object> params = whereParams(captor.getValue());
        assertTrue(params.contains(login), "必须按登录令牌（会话句柄）做原子比对");
        assertFalse(params.contains(renewed), "拿续期令牌原文比对永远不命中，登出会静默失效");
    }

    @Test
    @DisplayName("登出携带其他会话的令牌：不换算成当前句柄，旧标签页延迟登出不会误伤新会话")
    void revokeWithForeignSessionTokenDoesNotTouchCurrentSession() {
        TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), SysUser.class);
        JwtUtil jwt = realJwt();
        AuthServiceImpl real = serviceWith(jwt);
        String renewedOld = jwt.renewToken(jwt.generateToken(1L, "MF00001"));
        ReflectionTestUtils.setField(jwt, "expiration", 7_200_000L);
        String currentLogin = jwt.generateToken(1L, "MF00001");
        SysUser stored = activeUser();
        stored.setActiveToken(currentLogin);
        when(sysUserMapper.selectOne(any())).thenReturn(stored);

        real.revokeActiveToken("MF00001", renewedOld);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaUpdateWrapper<SysUser>> captor = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(sysUserMapper).update(isNull(), captor.capture());
        Collection<Object> params = whereParams(captor.getValue());
        assertTrue(params.contains(renewedOld), "不属于当前会话的令牌按原文比对（必然不命中）");
        assertFalse(params.contains(currentLogin), "不属于当前会话的令牌不能撤掉新会话");
    }

    /** eq 条件的参数要在生成 SQL 片段时才登记，先取一次片段再读，否则读到的是空表、断言会假绿 */
    private static Collection<Object> whereParams(LambdaUpdateWrapper<SysUser> wrapper) {
        wrapper.getSqlSegment();
        return wrapper.getParamNameValuePairs().values();
    }

    private AuthServiceImpl serviceWith(JwtUtil jwtUtil) {
        return new AuthServiceImpl(
                sysUserMapper,
                mock(PasswordEncoder.class),
                jwtUtil,
                mock(RoleService.class),
                mock(DepartmentService.class),
                mock(LoginLogService.class),
                sysConfigService,
                mock(CaptchaService.class),
                mock(PermissionService.class));
    }

    private static JwtUtil realJwt() {
        JwtUtil jwtUtil = new JwtUtil();
        ReflectionTestUtils.setField(jwtUtil, "secret", "unit-test-secret-key-must-be-at-least-32-bytes");
        ReflectionTestUtils.setField(jwtUtil, "expiration", 3_600_000L);
        jwtUtil.init();
        return jwtUtil;
    }

    private SysUser activeUser() {
        SysUser user = new SysUser();
        user.setId(1L);
        user.setUsername("MF00001");
        user.setStatus(1);
        user.setLastActiveAt(LocalDateTime.now());
        return user;
    }
}
