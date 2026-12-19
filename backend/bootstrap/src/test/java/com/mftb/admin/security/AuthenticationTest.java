package com.mftb.admin.security;

import com.mftb.admin.controller.AuthController;
import com.mftb.admin.dto.LoginResponse;
import com.mftb.admin.dto.SessionCheckResult;
import com.mftb.admin.entity.SysUser;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * R-24 安全测试: 认证层
 * <p>
 * 验证 JWT 认证机制的正确性: Token 签发/校验/过期/伪造/白名单路径/停用账号
 */
@WebMvcTest(AuthController.class)
@DisplayName("R-24: 认证安全测试")
class AuthenticationTest extends SecurityTestBase {

    @Nested
    @DisplayName("无 Token 访问受保护接口")
    class NoTokenTests {

        @Test
        @DisplayName("无 Token 访问 /api/auth/info → HTTP 401 未认证")
        void infoWithoutToken() throws Exception {
            mockMvc.perform(get("/api/auth/info"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }

        @Test
        @DisplayName("无 Token 访问 /api/auth/quick-favorites → HTTP 401 未认证")
        void favoritesWithoutToken() throws Exception {
            mockMvc.perform(get("/api/auth/quick-favorites"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }

        @Test
        @DisplayName("无 Token 读写 /api/auth/portal-favorites → HTTP 401 未认证")
        void portalFavoritesWithoutToken() throws Exception {
            mockMvc.perform(get("/api/auth/portal-favorites"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
            mockMvc.perform(put("/api/auth/portal-favorites")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("[\"finance\"]"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }
    }

    @Nested
    @DisplayName("伪造/无效 Token")
    class InvalidTokenTests {

        @Test
        @DisplayName("伪造 Token → HTTP 401 未认证")
        void fakeToken() throws Exception {
            mockMvc.perform(get("/api/auth/info")
                            .header("Authorization", "Bearer not-a-real-jwt-token"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }

        @Test
        @DisplayName("篡改 Token 签名 → HTTP 401 未认证")
        void tamperedToken() throws Exception {
            String realToken = tokenFor(adminUser);
            String tampered = realToken.substring(0, realToken.length() - 5) + "XXXXX";

            mockMvc.perform(get("/api/auth/info")
                            .header("Authorization", "Bearer " + tampered))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }

        @Test
        @DisplayName("空 Bearer Token → HTTP 401 未认证")
        void emptyBearer() throws Exception {
            mockMvc.perform(get("/api/auth/info")
                            .header("Authorization", "Bearer "))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value(401));
        }
    }

    @Nested
    @DisplayName("白名单路径无需认证")
    class WhitelistTests {

        @Test
        @DisplayName("POST /api/auth/login 无需 Token（白名单）")
        void loginWithoutToken() throws Exception {
            when(authService.login(any(), any())).thenReturn(
                    new LoginResponse(tokenFor(adminUser), null));

            mockMvc.perform(post("/api/auth/login")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"username\":\"admin\",\"password\":\"password\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200));
        }

        @Test
        @DisplayName("POST /api/auth/logout 无需 Token（白名单）")
        void logoutWithoutToken() throws Exception {
            mockMvc.perform(post("/api/auth/logout"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200));
        }
    }

    @Nested
    @DisplayName("正常认证")
    class ValidAuthTests {

        @Test
        @DisplayName("有效 Token 访问 /api/auth/info → code=200 正常")
        void infoWithValidToken() throws Exception {
            // checkSession 在 baseSetUp 中已 mock 为通过
            mockMvc.perform(authGet("/api/auth/info", adminUser))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200));
        }
    }

    @Nested
    @DisplayName("停用账号")
    class DisabledAccountTests {

        @Test
        @DisplayName("停用账号 Token 访问 /api/auth/check → code=1002 账号已停用")
        void disabledAccountCheck() throws Exception {
            SysUser disabledUser = new SysUser();
            disabledUser.setId(99L);
            disabledUser.setUsername("disabled_user");
            disabledUser.setRole("guest");
            disabledUser.setStatus(0);

            when(sysUserMapper.selectOne(any())).thenReturn(disabledUser);
            when(authService.checkSession(any(), eq("disabled_user"), any()))
                    .thenReturn(SessionCheckResult.fail(1002, "账号已被停用", null));

            mockMvc.perform(authGet("/api/auth/check", disabledUser))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(1002));
        }
    }

    @Nested
    @DisplayName("会话续期 /api/auth/renew（持续操作不再被 24h 固定有效期踢下线）")
    class RenewTests {

        @Test
        @DisplayName("无 Token → HTTP 401，不签发任何令牌")
        void renewWithoutToken() throws Exception {
            mockMvc.perform(post("/api/auth/renew"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.data.token").doesNotExist());
        }

        @Test
        @DisplayName("有效会话 → 换发同一会话的新令牌：主体不变，绑定原登录令牌")
        void renewIssuesTokenBoundToSession() throws Exception {
            String login = tokenFor(adminUser);
            String body = mockMvc.perform(post("/api/auth/renew").header("Authorization", "Bearer " + login))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200))
                    .andReturn().getResponse().getContentAsString();
            String renewed = JsonPath.read(body, "$.data.token");

            assertTrue(jwtUtil.validateToken(renewed));
            assertEquals(adminUser.getUsername(), jwtUtil.getUsername(renewed));
            assertTrue(jwtUtil.isRenewedFrom(renewed, login));
        }

        @Test
        @DisplayName("商家端 APP 通道令牌续期后仍走 APP 通道（不会串到后台会话）")
        void renewKeepsAppChannel() throws Exception {
            String appLogin = jwtUtil.generateAppToken(adminUser.getId(), adminUser.getUsername());
            String body = mockMvc.perform(post("/api/auth/renew").header("Authorization", "Bearer " + appLogin))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.code").value(200))
                    .andReturn().getResponse().getContentAsString();
            String renewed = JsonPath.read(body, "$.data.token");

            assertTrue(jwtUtil.isAppToken(renewed));
            assertTrue(jwtUtil.isRenewedFrom(renewed, appLogin));
        }

        @Test
        @DisplayName("会话校验未通过（如已被顶下线）→ 过滤器直接拒绝，续期接口不签发")
        void renewRejectedWhenSessionInvalid() throws Exception {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("reason", "SESSION_CONFLICT");
            when(authService.checkSession(any(), any(), any()))
                    .thenReturn(SessionCheckResult.fail(401, "您的账号已在其他设备登录", data));

            mockMvc.perform(authPost("/api/auth/renew", adminUser))
                    .andExpect(jsonPath("$.code").value(401))
                    .andExpect(jsonPath("$.data.reason").value("SESSION_CONFLICT"))
                    .andExpect(jsonPath("$.data.token").doesNotExist());
        }

        @Test
        @DisplayName("商家账号令牌 → 拒绝（商家令牌没有平台会话可续）")
        void merchantTokenRejected() throws Exception {
            String merchant = jwtUtil.generateMerchantToken(7L, "mg_user", 9L, 3L, 0);

            mockMvc.perform(post("/api/auth/renew").header("Authorization", "Bearer " + merchant))
                    .andExpect(status().is4xxClientError())
                    .andExpect(jsonPath("$.data.token").doesNotExist());
        }
    }
}
