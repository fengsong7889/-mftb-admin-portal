package com.mftb.admin.util;

import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.charset.StandardCharsets;
import java.util.Date;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * JwtUtil 单元测试（不依赖 Spring 容器，通过反射注入配置）
 */
class JwtUtilTest {

    private JwtUtil jwtUtil;

    @BeforeEach
    void setUp() {
        jwtUtil = new JwtUtil();
        // HMAC-SHA 至少需要 32 字节密钥
        ReflectionTestUtils.setField(jwtUtil, "secret", "unit-test-secret-key-must-be-at-least-32-bytes");
        ReflectionTestUtils.setField(jwtUtil, "expiration", 3600000L);
        jwtUtil.init();
    }

    @Test
    @DisplayName("生成 Token 后可解析出用户名与用户ID")
    void generateAndParse() {
        String token = jwtUtil.generateToken(88L, "MF00001");

        assertThat(jwtUtil.validateToken(token)).isTrue();
        assertThat(jwtUtil.getUsername(token)).isEqualTo("MF00001");
        assertThat(jwtUtil.getUserId(token)).isEqualTo(88L);
    }

    @Test
    @DisplayName("篡改/非法 Token 校验失败")
    void invalidToken() {
        String token = jwtUtil.generateToken(1L, "admin");

        assertThat(jwtUtil.validateToken("not-a-jwt")).isFalse();
        // 篡改签名部分
        assertThat(jwtUtil.validateToken(token + "x")).isFalse();
    }

    @Test
    @DisplayName("过期 Token 校验失败")
    void expiredToken() {
        ReflectionTestUtils.setField(jwtUtil, "expiration", -1000L);
        jwtUtil.init();
        String token = jwtUtil.generateToken(1L, "admin");

        assertThat(jwtUtil.validateToken(token)).isFalse();
    }

    /*
     * 会话续期（2026-12-19）：令牌固定 24h 到期会把持续操作的用户踢下线，改为同一会话换发新令牌。
     * 续期令牌必须始终绑在登录令牌（会话句柄）上：否则登出 / 新登录动了句柄，续出来的令牌还能活。
     */

    @Test
    @DisplayName("续期令牌继承主体与用户ID，并以登录令牌摘要绑定会话；链式续期仍指向登录令牌")
    void renewKeepsIdentityAndBindsToLoginSession() {
        String login = jwtUtil.generateToken(88L, "MF00001");
        String renewed = jwtUtil.renewToken(login);
        String renewedAgain = jwtUtil.renewToken(renewed);

        assertThat(jwtUtil.validateToken(renewed)).isTrue();
        assertThat(jwtUtil.getUsername(renewed)).isEqualTo("MF00001");
        assertThat(jwtUtil.getUserId(renewed)).isEqualTo(88L);
        assertThat(jwtUtil.isRenewedFrom(renewed, login)).isTrue();
        assertThat(jwtUtil.isRenewedFrom(renewedAgain, login)).isTrue();
        // sid 不指向上一枚续期令牌：否则会话句柄（active_token）里存的登录令牌就对不上了
        assertThat(jwtUtil.isRenewedFrom(renewedAgain, renewed)).isFalse();
        // 登录令牌本身不带 sid：原文相等比对由调用方（checkSession）负责
        assertThat(jwtUtil.isRenewedFrom(login, login)).isFalse();
    }

    @Test
    @DisplayName("另一次登录签发的令牌不是同一会话：句柄被新登录替换后，旧会话续出的令牌全部失配")
    void renewedTokenDoesNotMatchAnotherLogin() {
        String oldLogin = jwtUtil.generateToken(1L, "admin");
        String renewedOld = jwtUtil.renewToken(oldLogin);
        // 同一秒内同参数会签出同一串，换个有效期确保「新登录」是另一枚令牌
        ReflectionTestUtils.setField(jwtUtil, "expiration", 7_200_000L);
        String newLogin = jwtUtil.generateToken(1L, "admin");

        assertThat(newLogin).isNotEqualTo(oldLogin);
        assertThat(jwtUtil.isRenewedFrom(renewedOld, newLogin)).isFalse();
    }

    @Test
    @DisplayName("续期从换发那一刻重新计算有效期")
    void renewRefreshesExpiry() {
        ReflectionTestUtils.setField(jwtUtil, "expiration", 2_000L);
        String login = jwtUtil.generateToken(1L, "admin");
        ReflectionTestUtils.setField(jwtUtil, "expiration", 3_600_000L);
        String renewed = jwtUtil.renewToken(login);

        assertThat(jwtUtil.parseToken(renewed).getExpiration())
                .isAfter(jwtUtil.parseToken(login).getExpiration());
    }

    @Test
    @DisplayName("商家端 APP 通道令牌续期后仍是 APP 通道；后台令牌续期不会凭空变成 APP 通道")
    void renewKeepsChannel() {
        String appLogin = jwtUtil.generateAppToken(5L, "admin");
        String renewedApp = jwtUtil.renewToken(appLogin);
        String renewedWeb = jwtUtil.renewToken(jwtUtil.generateToken(5L, "admin"));

        assertThat(jwtUtil.isAppToken(renewedApp)).isTrue();
        assertThat(jwtUtil.isRenewedFrom(renewedApp, appLogin)).isTrue();
        assertThat(jwtUtil.isAppToken(renewedWeb)).isFalse();
    }

    @Test
    @DisplayName("商家账号令牌没有服务端会话句柄，拒绝续期")
    void merchantTokenCannotRenew() {
        String merchant = jwtUtil.generateMerchantToken(7L, "mg_user", 9L, 3L, 0);

        assertThatThrownBy(() -> jwtUtil.renewToken(merchant)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("伪造 / 非法令牌一律不算同一会话：别的密钥签出的 sid 再对也不认")
    void forgedOrGarbageIsNeverSameSession() {
        String login = jwtUtil.generateToken(1L, "admin");
        // 攻击者知道登录令牌就能算出 sid，但没有服务端密钥就签不出能过校验的续期令牌
        String forged = Jwts.builder()
                .subject("admin")
                .claim("userId", 1L)
                .claim(JwtUtil.SESSION_CLAIM, JwtUtil.sessionIdOf(login))
                .issuedAt(new Date())
                .expiration(new Date(System.currentTimeMillis() + 3_600_000L))
                .signWith(Keys.hmacShaKeyFor(
                        "another-secret-key-that-is-also-at-least-32-bytes".getBytes(StandardCharsets.UTF_8)))
                .compact();

        assertThat(jwtUtil.isRenewedFrom(forged, login)).isFalse();
        assertThat(jwtUtil.isRenewedFrom("not-a-jwt", login)).isFalse();
        assertThat(jwtUtil.isRenewedFrom(null, login)).isFalse();
        assertThat(jwtUtil.isRenewedFrom(jwtUtil.renewToken(login), null)).isFalse();
    }
}
