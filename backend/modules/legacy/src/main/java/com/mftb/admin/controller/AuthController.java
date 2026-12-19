package com.mftb.admin.controller;

import com.mftb.admin.common.Result;
import com.mftb.admin.common.ResultCode;
import com.mftb.admin.dto.AvatarUpdateRequest;
import com.mftb.admin.dto.AvatarUrlDTO;
import com.mftb.admin.dto.ChangePasswordRequest;
import com.mftb.admin.dto.LoginRequest;
import com.mftb.admin.dto.LoginResponse;
import com.mftb.admin.dto.SessionCheckResult;
import com.mftb.admin.dto.UserInfoVO;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.AuthService;
import com.mftb.admin.service.CaptchaService;
import com.mftb.admin.service.LoginLogService;
import com.mftb.admin.util.FileValidator;
import com.mftb.admin.util.JwtUtil;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 认证接口
 */
@Slf4j
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
public class AuthController {

    private final AuthService authService;
    private final LoginLogService loginLogService;
    private final JwtUtil jwtUtil;
    private final CaptchaService captchaService;

    /** 活跃时间更新节流间隔（毫秒），与 JwtAuthenticationFilter 保持一致 5 分钟 */
    private static final long UPDATE_THROTTLE_MS = 5 * 60 * 1000L;
    /** 每个用户上次更新 last_active_at 的时间戳（内存节流） */
    private final ConcurrentHashMap<String, Long> checkLastUpdateMap = new ConcurrentHashMap<>();

    /** 登录 */
    @PostMapping("/login")
    public Result<LoginResponse> login(@Valid @RequestBody LoginRequest request, HttpServletRequest httpRequest) {
        return Result.success("登錄成功", authService.login(request, httpRequest));
    }

    /**
     * 商家端 APP 登录（平台员工）。
     * <p>与 {@link #login} 同一套账号、口令与安全门槛，区别只在会话通道：
     * 令牌写 {@code sys_user.active_app_token}，不覆盖后台的 {@code active_token}，
     * 因此后台系统与商家端 APP 可以同时在线（2026-12-15 用户定版）。
     */
    @PostMapping("/app-login")
    public Result<LoginResponse> appLogin(@Valid @RequestBody LoginRequest request, HttpServletRequest httpRequest) {
        return Result.success("登錄成功", authService.loginForApp(request, httpRequest));
    }

    /** 签发滑块安全验证 Token（5 分钟有效，一次性使用，登录时随 captchaToken 提交） */
    @GetMapping("/captcha")
    public Result<Map<String, Object>> issueCaptchaToken() {
        return Result.success(Map.of(
                "token", captchaService.issueToken(),
                "expireSeconds", 300));
    }

    /** 登出 */
    @PostMapping("/logout")
    public Result<Void> logout(HttpServletRequest request) {
        // 提取 username + token，同时完成：
        //  1. 服务端撤销会话（清 active_token，旧 JWT 下次请求直接 401）
        //  2. 写登出日志（与旧行为一致，不阻断主流程）
        String username = null;
        String presentingToken = resolveToken(request);
        try {
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            if (authentication != null && authentication.getName() != null
                    && !"anonymousUser".equals(authentication.getName())) {
                username = authentication.getName();
            }
        } catch (Exception ignore) { /* SecurityContext 不可用时回退 JWT 解析 */ }
        if (username == null && presentingToken != null) {
            username = jwtUtil.getUsername(presentingToken);
        }
        // 1. 服务端撤销：失败不阻断日志写入，也不影响前端本地登出
        boolean appToken = presentingToken != null && jwtUtil.isAppToken(presentingToken);
        if (username != null && presentingToken != null) {
            try {
                // 按令牌通道撤销：商家端 APP 令牌只清 active_app_token，后台已登录的会话不受影响
                if (appToken) {
                    authService.revokeAppToken(username, presentingToken);
                } else {
                    authService.revokeActiveToken(username, presentingToken);
                }
            } catch (Exception e) {
                log.warn("服务端撤销会话失败: {}", e.getMessage());
            }
        }
        // 2. 登出日志（同样按通道关闭记录：退出 APP 不能把后台那条在线记录标成主动退出）
        if (username != null) {
            try {
                loginLogService.recordLogout(username,
                        appToken ? LoginLogService.CHANNEL_APP : LoginLogService.CHANNEL_WEB);
            } catch (Exception e) {
                log.warn("记录登出日志失败: {}", e.getMessage());
            }
        }
        return Result.success();
    }

    /** 获取当前登录用户信息 */
    @GetMapping("/info")
    public Result<UserInfoVO> info() {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || authentication.getName() == null) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        return Result.success(authService.getCurrentUser(authentication.getName()));
    }

    /**
     * 轻量级会话状态检查（供前端轮询）
     * 复用 AuthService.checkSession 公共校验逻辑
     */
    @GetMapping("/check")
    public Result<?> check(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        String token = header.substring(7);
        if (!jwtUtil.validateToken(token)) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        String username = jwtUtil.getUsername(token);
        SessionCheckResult check = authService.checkSession(token, username, null);
        if (!check.isPassed()) {
            return check.getData() != null
                    ? new Result<>(check.getCode(), check.getMessage(), check.getData())
                    : Result.error(check.getCode(), check.getMessage());
        }
        // 会话正常 → 节流更新 last_active_at（前端轮询也代表用户在线）
        throttleUpdateLastActive(username);
        return Result.success();
    }

    /**
     * 会话续期（滑动过期）：令牌固定有效期到点不再一刀切踢人，持续操作的用户由前端在后半段寿命里换发新令牌。
     * <p>能走到这里说明 {@code JwtAuthenticationFilter} 已完成全部会话校验（停用 / 强制下线 / 单设备 / 空闲超时 /
     * 强制改密），这里只为同一会话换发令牌、不改写 active_token：空闲超时仍由 last_active_at 裁决，
     * 续期救不回一个已经空闲超时的会话。
     * <p>只服务平台令牌：认证主体必须是平台过滤器写入的 {@link SysUser}（商家令牌、集成凭据一律拒绝，fail-closed）。
     */
    @PostMapping("/renew")
    public Result<Map<String, String>> renew(HttpServletRequest request) {
        String token = resolveToken(request);
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (token == null || authentication == null || !(authentication.getDetails() instanceof SysUser user)
                || jwtUtil.isMerchantToken(token) || !user.getUsername().equals(jwtUtil.getUsername(token))) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        String renewed = jwtUtil.renewToken(token);
        log.info("会话令牌已续期: username={}, channel={}", user.getUsername(),
                jwtUtil.isAppToken(token) ? LoginLogService.CHANNEL_APP : LoginLogService.CHANNEL_WEB);
        return Result.success(Map.of("token", renewed));
    }

    /**
     * 节流更新用户最后活跃时间:
     * 同一用户每 5 分钟最多更新一次数据库，与 JwtAuthenticationFilter 逻辑一致。
     * 前端 /api/auth/check 轮询跳过了 Filter，需在此处补充更新。
     */
    private void throttleUpdateLastActive(String username) {
        authService.throttleUpdateLastActive(username, UPDATE_THROTTLE_MS, checkLastUpdateMap);
    }

    /* ────────────── 账号安全 ────────────── */

    /**
     * 修改登录密码（本人）。
     * <p>服务端已撤销当前会话，前端成功后必须跳登录页用新密码重新登录。
     */
    @PostMapping("/password")
    public Result<Void> changePassword(@Valid @RequestBody ChangePasswordRequest request, HttpServletRequest httpRequest) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        authService.changePassword(username, request, resolveToken(httpRequest));
        return Result.success("密碼已修改，請使用新密碼重新登錄", null);
    }

    /* ────────────── 头像管理 ────────────── */

    /** 更新当前用户头像 */
    @PutMapping("/avatar")
    public Result<Void> updateAvatar(@Valid @RequestBody AvatarUpdateRequest request) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        authService.updateAvatar(username, request.getAvatar());
        return Result.success();
    }

    /** 上传头像图片，返回 Base64 Data URL */
    @PostMapping("/avatar/upload")
    public Result<Map<String, String>> uploadAvatar(@RequestParam("file") MultipartFile file) {
        if (file.isEmpty()) {
            return Result.error("文件不能為空");
        }
        String contentType = file.getContentType();
        if (contentType == null || !contentType.startsWith("image/")) {
            return Result.error("僅支持上傳圖片文件");
        }
        if (file.getSize() > 2 * 1024 * 1024) {
            return Result.error("文件大小不能超過 2MB");
        }
        // Magic bytes 校验：防止伪造 Content-Type 的恶意文件
        String magicError = FileValidator.validateImageMagicBytes(file);
        if (magicError != null) {
            return Result.error(magicError);
        }
        try {
            byte[] bytes = file.getBytes();
            String base64 = Base64.getEncoder().encodeToString(bytes);
            String dataUrl = "data:" + contentType + ";base64," + base64;
            return Result.success(Map.of("base64", dataUrl));
        } catch (IOException e) {
            log.error("头像上传失败: {}", e.getMessage());
            return Result.error("頭像上傳失敗");
        }
    }

    /* ────────────── 快捷入口收藏 ────────────── */

    /** 获取当前用户快捷入口 */
    @GetMapping("/quick-favorites")
    public Result<List<String>> getQuickFavorites() {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        return Result.success(authService.getQuickFavorites(username));
    }

    /** 保存当前用户快捷入口 */
    @PutMapping("/quick-favorites")
    public Result<Void> saveQuickFavorites(@RequestBody List<String> keys) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        String json = keys != null && !keys.isEmpty() ? toJson(keys) : null;
        authService.saveQuickFavorites(username, json);
        return Result.success();
    }

    /* ────────────── 企业门户「我的常用」收藏 ────────────── */

    /**
     * 门户常用系统编码：系统编码是有限集合，100 条远大于当前接入量，
     * 只为挡住恶意超大请求体，不构成用户可感知的功能上限。
     */
    private static final int PORTAL_FAVORITES_MAX = 100;

    /** 系统编码白名单形状（sys_system.code 的取值形态），不信任前端传来的任意字符串 */
    private static final java.util.regex.Pattern PORTAL_CODE_PATTERN =
            java.util.regex.Pattern.compile("^[A-Za-z0-9_-]{1,64}$");

    /**
     * 获取当前用户企业门户常用系统。
     * 从未同步过时 data 为 null（Jackson non_null 会省略该字段），前端据此回退本地缓存；
     * 同步过且已清空则返回空数组，覆盖本地缓存。
     */
    @GetMapping("/portal-favorites")
    public Result<List<String>> getPortalFavorites() {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        return Result.success(authService.getPortalFavorites(username));
    }

    /** 保存当前用户企业门户常用系统：整份覆盖，只允许改自己的列表（username 取自 JWT，不接受前端传入） */
    @PutMapping("/portal-favorites")
    public Result<Void> savePortalFavorites(@RequestBody List<String> codes) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        List<String> cleaned = normalizePortalFavorites(codes);
        if (cleaned == null) return Result.error("收藏列表格式不正確");
        authService.savePortalFavorites(username, cleaned.isEmpty() ? "[]" : toJson(cleaned));
        return Result.success();
    }

    /**
     * 清洗收藏列表：条数上限、编码形状白名单、去重保序。
     *
     * @return 合法结果；入参非法时返回 {@code null} 交由调用方直接拒绝
     */
    private List<String> normalizePortalFavorites(List<String> codes) {
        if (codes == null || codes.isEmpty()) return List.of();
        if (codes.size() > PORTAL_FAVORITES_MAX) return null;
        List<String> result = new java.util.ArrayList<>(codes.size());
        for (String code : codes) {
            if (code == null || !PORTAL_CODE_PATTERN.matcher(code).matches()) return null;
            if (!result.contains(code)) result.add(code);
        }
        return result;
    }

    /* ────────────── AI 助手偏好设置 ────────────── */

    /** AI 设置 JSON 体最大长度（10KB，远大于当前 4 个字段，只为挡恶意超大请求） */
    private static final int AI_SETTINGS_MAX_LEN = 10 * 1024;

    /** AI 设置合法字段白名单 */
    private static final java.util.Set<String> AI_SETTINGS_ALLOWED_KEYS = java.util.Set.of(
            "engineMode", "contextWindow", "thinkingEnabled", "thinkingDepth");

    /**
     * 获取当前用户 AI 助手偏好设置。
     * 从未同步过时 data 为 null（Jackson non_null 会省略该字段），前端据此回退本地缓存；
     * 同步过且已清空则返回空对象，覆盖本地缓存。
     */
    @GetMapping("/ai-settings")
    public Result<Object> getAiSettings() {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        String json = authService.getAiSettings(username);
        if (json == null || json.isBlank()) {
            // 返回 null，Jackson non_null 会省略 data 字段，前端据此判断「从未同步过」
            return Result.success(null);
        }
        try {
            Object parsed = com.fasterxml.jackson.databind.json.JsonMapper.builder().build()
                    .readValue(json, Object.class);
            return Result.success(parsed);
        } catch (Exception e) {
            log.warn("解析 ai_settings 失败: {}", e.getMessage());
            return Result.success(null);
        }
    }

    /** 保存当前用户 AI 助手偏好设置（整份覆盖，只允许改自己的设置——username 取自 JWT） */
    @SuppressWarnings("unchecked")
    @PutMapping("/ai-settings")
    public Result<Void> saveAiSettings(@RequestBody Object body) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        if (!(body instanceof java.util.Map)) {
            return Result.error("設置格式不正確");
        }
        java.util.Map<String, Object> raw = (java.util.Map<String, Object>) body;
        // 字段白名单过滤 + 基本校验
        java.util.Map<String, Object> cleaned = new java.util.LinkedHashMap<>();
        for (java.util.Map.Entry<String, Object> entry : raw.entrySet()) {
            String key = entry.getKey();
            if (!AI_SETTINGS_ALLOWED_KEYS.contains(key)) continue;
            Object val = entry.getValue();
            if (!isValidAiSettingValue(key, val)) {
                return Result.error("設置值不正確: " + key);
            }
            cleaned.put(key, val);
        }
        String json = toJsonMap(cleaned);
        if (json.length() > AI_SETTINGS_MAX_LEN) {
            return Result.error("設置數據過大");
        }
        authService.saveAiSettings(username, json);
        return Result.success();
    }

    /** 校验单个 AI 设置值的类型和范围 */
    private boolean isValidAiSettingValue(String key, Object value) {
        if (value == null) return true; // null 表示重置为默认
        return switch (key) {
            case "engineMode" -> value instanceof String s
                    && (s.equals("auto") || s.equals("primary") || s.equals("off-peak"));
            case "contextWindow" -> value == null
                    || value instanceof Number n && n.longValue() > 0 && n.longValue() <= 10_000_000;
            case "thinkingEnabled" -> value instanceof Boolean;
            case "thinkingDepth" -> value instanceof String s
                    && (s.equals("low") || s.equals("medium") || s.equals("high")
                    || s.equals("xhigh") || s.equals("max"));
            default -> false;
        };
    }

    private String toJsonMap(java.util.Map<String, Object> map) {
        try {
            return com.fasterxml.jackson.databind.json.JsonMapper.builder().build()
                    .writeValueAsString(map);
        } catch (Exception e) {
            throw new RuntimeException("JSON 序列化失败", e);
        }
    }

    /* ────────────── 产研交付个人工作台布局 ────────────── */

    /** 工作台布局 JSON 体最大长度（10KB，区块列表有限，远大于实际需求） */
    private static final int WORKBENCH_LAYOUT_MAX_LEN = 10 * 1024;

    /**
     * 获取当前用户产研交付个人工作台布局偏好。
     * 从未同步过时 data 为 null（Jackson non_null 会省略该字段），前端据此回退 localStorage。
     */
    @GetMapping("/workbench-layout")
    public Result<Object> getWorkbenchLayout() {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        String json = authService.getWorkbenchLayout(username);
        if (json == null || json.isBlank()) {
            return Result.success(null);
        }
        try {
            Object parsed = com.fasterxml.jackson.databind.json.JsonMapper.builder().build()
                    .readValue(json, Object.class);
            return Result.success(parsed);
        } catch (Exception e) {
            log.warn("解析 workbench_layout 失败: {}", e.getMessage());
            return Result.success(null);
        }
    }

    /** 保存当前用户产研交付个人工作台布局偏好（整份覆盖，username 取自 JWT） */
    @PutMapping("/workbench-layout")
    public Result<Void> saveWorkbenchLayout(@RequestBody Object body) {
        String username = currentUsername();
        if (username == null) return Result.error(ResultCode.UNAUTHORIZED);
        if (!(body instanceof java.util.Map)) {
            return Result.error("布局格式不正确");
        }
        String json;
        try {
            json = com.fasterxml.jackson.databind.json.JsonMapper.builder().build()
                    .writeValueAsString(body);
        } catch (Exception e) {
            return Result.error("布局序列化失败");
        }
        if (json.length() > WORKBENCH_LAYOUT_MAX_LEN) {
            return Result.error("布局数据过大");
        }
        authService.saveWorkbenchLayout(username, json);
        return Result.success();
    }

    /**
     * 保存用户选中的在线头像 URL（IconFont 等外部 URL）
     * @param request
     */
    @PutMapping("/avatar-url")
    public Result<Void> saveAvatarUrl(@RequestBody AvatarUrlDTO dto, HttpServletRequest httpRequest) {
        String avatarUrl = dto.getAvatarUrl();
        if (avatarUrl == null || avatarUrl.isBlank()) {
            return Result.error("頭像URL不能為空");
        }
        // 安全校验: 仅允许 http/https 协议，禁止 javascript:/file://data: 等危险协议
        String trimmed = avatarUrl.trim();
        if (trimmed.length() > 500) {
            return Result.error("頭像URL長度超出限制");
        }
        if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
            return Result.error("頭像URL僅支持 http/https 協議");
        }
        String username = currentUsername();
        if (username == null) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        try {
            authService.saveAvatarUrl(username, trimmed);
            return Result.success();
        } catch (Exception e) {
            log.error("保存头像URL失败: {}", e.getMessage());
            return Result.error("保存頭像URL失敗，請稍後重試");
        }
    }

    /**
     * 获取用户已保存的在线头像 URL
     */
    @GetMapping("/avatar-url")
    public Result<String> getAvatarUrl(HttpServletRequest httpRequest) {
        String username = currentUsername();
        if (username == null) {
            return Result.error(ResultCode.UNAUTHORIZED);
        }
        String avatarUrl = authService.getAvatarUrl(username);
        return Result.success(avatarUrl);
    }

    private String currentUsername() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return (auth != null && auth.getName() != null && !"anonymousUser".equals(auth.getName()))
                ? auth.getName() : null;
    }

    /** 从 Authorization 头解析当前 JWT（撤销会话需精确匹配 active_token） */
    private String resolveToken(HttpServletRequest request) {
        String header = request.getHeader("Authorization");
        return (header != null && header.startsWith("Bearer ")) ? header.substring(7) : null;
    }

    private String toJson(List<String> keys) {
        return com.mftb.admin.util.JsonUtils.toJson(keys);
    }
}
