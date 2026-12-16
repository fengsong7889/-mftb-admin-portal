package com.mftb.admin.config;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.Result;
import com.mftb.admin.common.ResultCode;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.EnableAspectJAutoProxy;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.MediaType;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.configuration.AuthenticationConfiguration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;

/**
 * Spring Security 配置
 */
@Slf4j
@Configuration
@EnableAspectJAutoProxy
@EnableWebSecurity
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;
    private final ObjectMapper objectMapper;

    public SecurityConfig(@Lazy JwtAuthenticationFilter jwtAuthenticationFilter, ObjectMapper objectMapper) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
        this.objectMapper = objectMapper;
    }

    /**
     * CORS 默认白名单——本类内的单一真值源（{@code @Value} 默认串与空值回退共用它，
     * 并需与 {@code application.yml} 的 {@code cors.allowed-origins} 默认值保持一致）。
     * 历史上它在 yml、本类默认串与旧常量三处重复定义，逐次叠加后膨胀到 51 条、没人敢动。
     * <p>
     * 仅保留确实需要的入口：本仓前端 dev 固定用 3000（实测无任何页面直连 :8080，
     * 均经 Vite proxy 同源转发，不触发 CORS）；保留 5173 以防 Vite 默认端口直接联调；
     * 保留 GitHub Pages 域名，因为无法确认生产是否显式设了 {@code CORS_ALLOWED_ORIGINS}，
     * 删掉它会当场把线上前端锁在 403。
     * <p>
     * 已删除：本机开发端口 3001~3010 与两个内网 IP（写入公开仓库即泄露内部拓扑，且无使用证据）。
     * 新增来源一律走环境变量 {@code CORS_ALLOWED_ORIGINS}，不再往默认值里加。
     */
    private static final String DEFAULT_CORS_ORIGINS =
            "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,"
                    + "https://fengsong7889.github.io";

    /** CORS 允许的域名（逗号分隔），通过环境变量 CORS_ALLOWED_ORIGINS 注入；默认值复用上面的常量 */
    @Value("${cors.allowed-origins:" + DEFAULT_CORS_ORIGINS + "}")
    private String allowedOrigins;

    /** 白名单: 无需认证即可访问 */
    private static final String[] WHITE_LIST = {
            "/api/auth/login",
            "/api/auth/app-login",  // 商家端 APP 登录（平台员工；登录前没有令牌，与后台会话并存）
            "/api/merchant-auth/login",  // 商家员工登录（登录前没有令牌；总开关 merchant.auth.enabled 默认关闭）
            "/api/auth/logout",
            "/api/auth/captcha",  // 滑块安全验证 Token 签发（登录前调用）
            // 商家端 APP 免登入驻申请：白名单只解决「没有 JWT 也能访问」，不等于放行；
            // 入口自带的 IP 限流 + 一次性安全验证 Token + 业务幂等才是防线（见 MerchantApplyController）
            "/api/merchant-apply",
            "/api/auth/check",  // 前端轮询会话状态（内部自行校验 Token）
            "/api/sign-page/**",  // 钉钉签署页（内部凭 HMAC 令牌校验身份）
            // 会议免登签到页（凭 HMAC 令牌校验身份，令牌绑人且会议结束 2 小时后失效）：
            // 服务层仍会查参会人表判定归属，白名单只解决"没有 JWT 也能访问"，不等于放行
            "/api/meeting/checkin-page/**",
            // 会议纪要免登查看页（钉钉卡片直达）：令牌绑「纪要 + 批次 + 令牌版本 + 到期」，
            // 服务层仍要复核批次归属与版本是否已作废；输出不含手机号与凭据
            "/api/meeting/minutes-page/**",
            "/api/public/meeting-minutes",
            "/api/public/meeting-minutes/**",
            // 会议详情免登查看页（钉钉邀约卡片直达）：令牌绑「会议 + 到期」，HMAC 验签，
            // 服务层仍要查会议单；输出不含参会人名单、手机号与投递明细
            "/api/public/meeting-view",
            "/api/public/meeting-view/**",
            // 进度日报看板开放页（钉钉通知直达）：令牌绑快照范围 + 有效期，HMAC 验签，
            // 服务层仍要查快照表；白名单只解决「没有 JWT 也能访问」，不等于放行
            "/api/public/rdm-daily-view",
            "/api/public/rdm-daily-view/**",
            // 需求文档库图片的签名只读通道：<img src> 带不了 Authorization 头，所以免 JWT 可达，
            // 但服务层强制校验绑「资产 id + 到期时间」的 HMAC 签名（不通过即 403）；
            // 白名单只解决“没有 JWT 也能访问”，不等于放行，与会议免登页、日报开放页同一口径
            "/api/doc/v3/prd/assets/*/signed",
            "/api/health/live",   // 存活探针（匿名，不依赖数据库）
            "/api/health/ready",  // 就绪探针（匿名，迁移/结构校验未通过时返回 503）
            "/error"
    };

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http, @Lazy com.mftb.admin.service.doc.DocIntegrationGrantService docGrants,
                                        com.mftb.admin.config.MerchantAuthenticationFilter merchantAuthenticationFilter) throws Exception {
        http
                // 关闭 CSRF (前后端分离, 使用 JWT)
                .csrf(AbstractHttpConfigurer::disable)
                // 启用 CORS
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                // 无状态会话
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                // 请求授权
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(WHITE_LIST).permitAll()
                        .anyRequest().authenticated())
                // 未认证处理：返回 401 JSON
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) -> {
                            response.setStatus(401);
                            response.setContentType(MediaType.APPLICATION_JSON_VALUE);
                            response.setCharacterEncoding(StandardCharsets.UTF_8.name());
                            Result<Void> result = Result.error(ResultCode.UNAUTHORIZED);
                            response.getWriter().write(objectMapper.writeValueAsString(result));
                        }))
                // 注册 JWT 过滤器
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                // 商家令牌过滤器与平台过滤器同为前置：平台过滤器遇到商家令牌会直接放行，由这里接管
                .addFilterBefore(merchantAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                // Spring 按实际类登记过滤器顺序；JWT 为懒加载代理，不能用原始类作为后置锚点。
                .addFilterAfter(new DocIntegrationAuthenticationFilter(docGrants, objectMapper), jwtAuthenticationFilter.getClass());

        return http.build();
    }

    /** 密码加密器 */
    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    /** 认证管理器 */
    @Bean
    public AuthenticationManager authenticationManager(AuthenticationConfiguration config) throws Exception {
        return config.getAuthenticationManager();
    }

    /** CORS 访问控制配置（默认值真值源见 {@link #DEFAULT_CORS_ORIGINS}） */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        // 环境变量设置为空字符串时，@Value 占位符不会回退默认值（变量已存在）,
        // 解析结果为空列表导致所有带 Origin 头的请求被拒为 403 Invalid CORS request,
        // 因此此处对空值显式回退默认白名单
        List<String> origins = Arrays.stream(allowedOrigins.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
        if (origins.isEmpty()) {
            log.warn("cors.allowed-origins 解析后为空（环境变量 CORS_ALLOWED_ORIGINS 设为空值？），回退默认白名单");
            origins = Arrays.stream(DEFAULT_CORS_ORIGINS.split(","))
                    .map(String::trim)
                    .filter(s -> !s.isEmpty())
                    .toList();
        }
        config.setAllowedOrigins(origins);
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"));
        config.setAllowedHeaders(List.of("*"));
        config.setAllowCredentials(true);
        config.setMaxAge(3600L);
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
