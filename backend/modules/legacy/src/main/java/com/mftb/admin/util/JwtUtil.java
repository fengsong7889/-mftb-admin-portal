package com.mftb.admin.util;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;
import jakarta.annotation.PostConstruct;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

/**
 * JWT 工具类: 生成 / 解析 / 验证 Token
 */
@Slf4j
@Component
public class JwtUtil {

    @Value("${jwt.secret}")
    private String secret;

    @Value("${jwt.expiration}")
    private Long expiration;

    private SecretKey secretKey;

    @PostConstruct
    public void init() {
        if (secret == null || secret.length() < 32) {
            throw new IllegalStateException(
                    "JWT_SECRET 长度不足 32 字符，当前长度: " + (secret == null ? 0 : secret.length())
                    + "。请通过环境变量设置强密钥");
        }
        this.secretKey = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
    }

    /**
     * 生成 Token
     *
     * @param userId   用户ID
     * @param username 用户名
     * @return JWT Token
     */
    public String generateToken(Long userId, String username) {
        Date now = new Date();
        Date expireDate = new Date(now.getTime() + expiration);
        return Jwts.builder()
                .subject(username)
                .claim("userId", userId)
                .issuedAt(now)
                .expiration(expireDate)
                .signWith(secretKey)
                .compact();
    }

    /**
     * 解析 Token 获取 Claims
     */
    public Claims parseToken(String token) {
        return Jwts.parser()
                .verifyWith(secretKey)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }

    /**
     * 校验 Token 是否有效
     */
    public boolean validateToken(String token) {
        try {
            parseToken(token);
            return true;
        } catch (Exception e) {
            log.warn("JWT 校验失败: {}", e.getMessage());
            return false;
        }
    }

    /**
     * 从 Token 获取用户名
     */
    public String getUsername(String token) {
        return parseToken(token).getSubject();
    }

    /**
     * 从 Token 获取用户ID
     */
    public Long getUserId(String token) {
        return parseToken(token).get("userId", Long.class);
    }

    /** 令牌域声明：平台令牌不带该 claim，商家令牌固定为 {@link #DOMAIN_MERCHANT} */
    public static final String DOMAIN_CLAIM = "domain";
    public static final String DOMAIN_MERCHANT = "merchant";

    /** 商家令牌版本声明：对应 {@code biz_merchant_account.token_version}，改密即失效旧令牌 */
    public static final String TOKEN_VERSION_CLAIM = "tv";

    /**
     * 生成商家员工令牌（批次6 第二步 S3b）。
     * <p>subject 是登录账号而非平台用户名：两套账号表互不相通，靠 domain 声明区分令牌域，
     * 平台过滤器见到商家令牌必须直接放行给商家过滤器，不能拿去查 sys_user。
     *
     * @param tokenVersion 签发时的账号令牌版本；写入 {@code tv} 声明，与库里当前值不一致即视为改密前签发的旧令牌。
     *                     为 null 时按 0 处理（存量账号与加列前签发的令牌保持可用，不把在线商家踢下线）
     */
    public String generateMerchantToken(Long accountId, String loginAccount, Long roleId, Long groupId,
                                        Integer tokenVersion) {
        Date now = new Date();
        Date expireDate = new Date(now.getTime() + expiration);
        return Jwts.builder()
                .subject(loginAccount)
                .claim("accountId", accountId)
                .claim("roleId", roleId)
                .claim("groupId", groupId)
                .claim(DOMAIN_CLAIM, DOMAIN_MERCHANT)
                .claim(TOKEN_VERSION_CLAIM, tokenVersion == null ? 0 : tokenVersion)
                .issuedAt(now)
                .expiration(expireDate)
                .signWith(secretKey)
                .compact();
    }

    /**
     * 从商家令牌取令牌版本。
     * <p>缺声明一律按 0：加列之前签发的令牌本来就没有这个位，按初始版本比对，
     * 既不把在线商家踢下线，也不会让改密后的旧令牌重新可用（改密后库里已是 1）。
     */
    public Integer getMerchantTokenVersion(String token) {
        try {
            Number value = parseToken(token).get(TOKEN_VERSION_CLAIM, Number.class);
            return value == null ? 0 : value.intValue();
        } catch (Exception e) {
            return 0;
        }
    }

    /** 是否商家域令牌；解析失败一律按「不是」处理，交给平台过滤器按未登录处理 */
    public boolean isMerchantToken(String token) {
        try {
            return DOMAIN_MERCHANT.equals(parseToken(token).get(DOMAIN_CLAIM, String.class));
        } catch (Exception e) {
            return false;
        }
    }

    /** 从商家令牌取账号 id */
    public Long getMerchantAccountId(String token) {
        return parseToken(token).get("accountId", Long.class);
    }

    /**
     * 令牌通道声明：平台网页令牌不带该 claim，商家端 APP 内的平台员工令牌固定为 {@link #CHANNEL_APP}。
     * <p>为什么需要它：后台与商家端 APP 要能同时在线（2026-12-15 用户定版），
     * 服务端必须能从令牌本身判断这次请求走哪条会话通道，不能只看 subject（两端都是平台用户名）。
     */
    public static final String CHANNEL_CLAIM = "channel";
    public static final String CHANNEL_APP = "app";

    /**
     * 生成商家端 APP 内的平台员工令牌。
     * <p>账号体系与平台一致（subject 仍是平台用户名、userId 仍是 sys_user.id），
     * 权限判定也走平台那套；它与网页令牌的唯一区别是会话通道，
     * 服务端据此把它与 {@code sys_user.active_app_token} 比对，而不是 active_token。
     */
    public String generateAppToken(Long userId, String username) {
        Date now = new Date();
        Date expireDate = new Date(now.getTime() + expiration);
        return Jwts.builder()
                .subject(username)
                .claim("userId", userId)
                .claim(CHANNEL_CLAIM, CHANNEL_APP)
                .issuedAt(now)
                .expiration(expireDate)
                .signWith(secretKey)
                .compact();
    }

    /** 是否商家端 APP 通道令牌；解析失败一律按「不是」处理（交给平台过滤器按未登录处理） */
    public boolean isAppToken(String token) {
        try {
            return CHANNEL_APP.equals(parseToken(token).get(CHANNEL_CLAIM, String.class));
        } catch (Exception e) {
            return false;
        }
    }
}
