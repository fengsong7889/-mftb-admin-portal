/**
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.mftb.admin.security.MerchantPathGuard;
import com.mftb.admin.security.MerchantPrincipal;
import com.mftb.admin.service.MerchantAuthService;
import com.mftb.admin.util.JwtUtil;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * 商家令牌鉴权过滤器（批次6 第二步 S3b）。
 * <p>只处理带 {@code domain=merchant} 声明的令牌，其余请求原样放行给平台过滤器。
 * <p>四道检查的顺序是有意的：开关 → 路径白名单 → 账号状态 → 写主体。
 * 开关关闭时连令牌本身都拒，避免「令牌已发出、开关后来关了却仍然有效」。
 * <p>冻结登录必须立即生效：每请求按账号 id 复核状态，而不是信任令牌里的快照。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class MerchantAuthenticationFilter extends OncePerRequestFilter {

    private static final String HEADER = "Authorization";
    private static final String PREFIX = "Bearer ";

    /**
     * 依赖用 ObjectProvider 注入：@WebMvcTest 切片会扫描 Filter 但不提供业务 Service，
     * 强依赖会让整片上下文起不来。缺依赖时一律拒绝商家令牌（保守方向），不影响平台用例。
     */
    private final ObjectProvider<JwtUtil> jwtUtilProvider;
    private final ObjectProvider<MerchantAuthService> merchantAuthServiceProvider;

    @Value("${merchant.auth.enabled:false}")
    private boolean enabled;

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String token = resolveToken(request);
        JwtUtil jwtUtil = jwtUtilProvider.getIfAvailable();
        if (token == null || jwtUtil == null || !jwtUtil.isMerchantToken(token)) {
            chain.doFilter(request, response);
            return;
        }
        if (!enabled) {
            writeJson(response, 403, "商家登錄尚未開放");
            return;
        }
        if (!MerchantPathGuard.isAllowed(request.getRequestURI())) {
            log.warn("商家令牌越界访问被拒: {}", request.getRequestURI());
            writeJson(response, 403, "商家帳號無權訪問該接口");
            return;
        }
        MerchantAuthService merchantAuthService = merchantAuthServiceProvider.getIfAvailable();
        if (merchantAuthService == null) {
            writeJson(response, 403, "商家登錄尚未開放");
            return;
        }
        MerchantPrincipal principal;
        try {
            principal = merchantAuthService.loadPrincipal(jwtUtil.getMerchantAccountId(token),
                    jwtUtil.getMerchantTokenVersion(token));
        } catch (Exception ex) {
            log.warn("商家令牌复核失败: {}", ex.getMessage());
            principal = null;
        }
        if (principal == null) {
            writeJson(response, 401, "登錄已失效或帳號已被凍結");
            return;
        }
        UsernamePasswordAuthenticationToken authentication = new UsernamePasswordAuthenticationToken(
                principal.loginAccount(), null, List.of(new SimpleGrantedAuthority("ROLE_MERCHANT")));
        authentication.setDetails(principal);
        SecurityContextHolder.getContext().setAuthentication(authentication);
        chain.doFilter(request, response);
    }

    private String resolveToken(HttpServletRequest request) {
        String bearer = request.getHeader(HEADER);
        if (StringUtils.hasText(bearer) && bearer.startsWith(PREFIX)) {
            return bearer.substring(PREFIX.length());
        }
        return null;
    }

    private void writeJson(HttpServletResponse response, int status, String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.getWriter().write("{\"code\":" + status + ",\"message\":\"" + message + "\"}");
    }
}
