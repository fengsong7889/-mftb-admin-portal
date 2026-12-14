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

    /**
     * 生成商家员工令牌（批次6 第二步 S3b）。
     * <p>subject 是登录账号而非平台用户名：两套账号表互不相通，靠 domain 声明区分令牌域，
     * 平台过滤器见到商家令牌必须直接放行给商家过滤器，不能拿去查 sys_user。
     */
    public String generateMerchantToken(Long accountId, String loginAccount, Long roleId, Long groupId) {
        Date now = new Date();
        Date expireDate = new Date(now.getTime() + expiration);
        return Jwts.builder()
                .subject(loginAccount)
                .claim("accountId", accountId)
                .claim("roleId", roleId)
                .claim("groupId", groupId)
                .claim(DOMAIN_CLAIM, DOMAIN_MERCHANT)
                .issuedAt(now)
                .expiration(expireDate)
                .signWith(secretKey)
                .compact();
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
}
