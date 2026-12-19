package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.common.ResultCode;
import com.mftb.admin.dto.ChangePasswordRequest;
import com.mftb.admin.dto.LoginRequest;
import com.mftb.admin.dto.LoginResponse;
import com.mftb.admin.dto.MenuPermissionDTO;
import com.mftb.admin.dto.SessionCheckResult;
import com.mftb.admin.dto.UserInfoVO;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.AuthService;
import com.mftb.admin.service.CaptchaService;
import com.mftb.admin.service.DepartmentService;
import com.mftb.admin.service.LoginLogService;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.service.RoleService;
import com.mftb.admin.service.SysConfigService;
import com.mftb.admin.util.JwtUtil;
import com.mftb.admin.util.NetworkUtils;
import com.mftb.admin.util.PasswordPolicy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 认证服务实现
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AuthServiceImpl implements AuthService {

    private final SysUserMapper sysUserMapper;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final RoleService roleService;
    private final DepartmentService departmentService;
    private final LoginLogService loginLogService;
    private final SysConfigService sysConfigService;
    private final CaptchaService captchaService;
    private final PermissionService permissionService;

    /** 登录失败频率限制: 同一账号 15 分钟内最多 5 次失败 */
    private static final int MAX_LOGIN_ATTEMPTS = 5;
    private static final long LOCK_DURATION_MS = 15 * 60 * 1000L;
    /** 滑块验证码门槛: 连续失败达到此次数后，登录必须携带有效 captchaToken */
    private static final int CAPTCHA_THRESHOLD = 3;
    private final ConcurrentHashMap<String, LoginAttempt> loginAttemptMap = new ConcurrentHashMap<>();

    /** 改密失败记录（旧密码连续输错）：与登录锁定分开，避免输错旧密码直接把账号登录锁死 */
    private final ConcurrentHashMap<String, LoginAttempt> passwordAttemptMap = new ConcurrentHashMap<>();

    /** 登录失败记录 */
    private static final class LoginAttempt {
        final AtomicInteger count = new AtomicInteger(0);
        volatile long firstFailTime;
    }

    @Override
    public LoginResponse login(LoginRequest request, jakarta.servlet.http.HttpServletRequest httpRequest) {
        SysUser user = authenticate(request);
        // 生成 Token
        String token = jwtUtil.generateToken(user.getId(), user.getUsername());
        // 提取客户端 IP（兼容代理）
        String clientIp = NetworkUtils.getClientIp(httpRequest);
        // 保存活跃 Token + 初始化最后活跃时间（单设备登录 & 空闲超时检测用）
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getId, user.getId())
                        .set(SysUser::getActiveToken, token)
                        .set(SysUser::getActiveLoginIp, clientIp)
                        .set(SysUser::getLastActiveAt, LocalDateTime.now())
                        // 清除可能存在的强制下线标记
                        .set(SysUser::getForceLogoutOperator, null)
                        .set(SysUser::getForceLogoutEmpId, null)
                        .set(SysUser::getForceLogoutReason, null));
        recordLoginLog(user, httpRequest, LoginLogService.CHANNEL_WEB);
        return new LoginResponse(token, buildUserInfo(user));
    }

    @Override
    public LoginResponse loginForApp(LoginRequest request, jakarta.servlet.http.HttpServletRequest httpRequest) {
        SysUser user = authenticate(request);
        String token = jwtUtil.generateAppToken(user.getId(), user.getUsername());
        // 只写 APP 通道：active_token / active_login_ip 一律不动，后台已登录的会话不受影响
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getId, user.getId())
                        .set(SysUser::getActiveAppToken, token)
                        .set(SysUser::getLastActiveAt, LocalDateTime.now())
                        // 强制下线已同时清空两条通道的令牌（见 LoginLogServiceImpl），这里清标记不会复活旧令牌
                        .set(SysUser::getForceLogoutOperator, null)
                        .set(SysUser::getForceLogoutEmpId, null)
                        .set(SysUser::getForceLogoutReason, null));
        // 登录日志同样按通道记：APP 登录只顶掉 APP 的旧记录，不再把后台正在用的会话标成超时退出
        recordLoginLog(user, httpRequest, LoginLogService.CHANNEL_APP);
        return new LoginResponse(token, buildUserInfo(user));
    }

    /**
     * 账号口令校验：后台登录与商家端 APP 登录共用。
     * <p>失败计数、锁定、滑块门槛、账号状态一个都不能少——两条通道只是会话不同，
     * 认证强度不允许有第二套。
     */
    private SysUser authenticate(LoginRequest request) {
        // 登录频率限制校验（失败 5 次锁定 15 分钟）
        checkLoginRateLimit(request.getUsername());
        // 滑块验证码门槛（失败 3 次后必须先通过安全验证）
        checkCaptchaRequired(request.getUsername(), request.getCaptchaToken());

        // 查询用户
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, request.getUsername()));
        if (user == null) {
            recordLoginFailure(request.getUsername());
            throw new BusinessException(ResultCode.ACCOUNT_NOT_EXIST);
        }
        // 校验密码
        if (!passwordEncoder.matches(request.getPassword(), user.getPassword())) {
            recordLoginFailure(request.getUsername());
            throw new BusinessException(ResultCode.LOGIN_ERROR);
        }
        // 校验状态
        if (user.getStatus() != null && user.getStatus() == 0) {
            throw new BusinessException(ResultCode.ACCOUNT_DISABLED);
        }
        // 登录成功，清除失败记录
        loginAttemptMap.remove(request.getUsername());
        return user;
    }

    /** 记录登录日志：日志失败不影响登录流程 */
    private void recordLoginLog(SysUser user, jakarta.servlet.http.HttpServletRequest httpRequest, String channel) {
        try {
            loginLogService.recordLogin(user.getId(), user.getUsername(), user.getEmpId(),
                    user.getName(), user.getDepartmentId(), user.getDepartment(), channel, httpRequest);
        } catch (Exception e) {
            // 日志记录失败不影响登录流程
            log.warn("记录登录日志失败: {}", e.getMessage());
        }
    }

    @Override
    public UserInfoVO getCurrentUser(String username) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
        if (user == null) {
            throw new BusinessException(ResultCode.ACCOUNT_NOT_EXIST);
        }
        return buildUserInfo(user);
    }

    @Override
    public SessionCheckResult checkSession(String token, String username, SysUser user) {
        if (user == null) {
            user = sysUserMapper.selectOne(
                    new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
        }
        if (user == null) {
            return SessionCheckResult.fail(ResultCode.UNAUTHORIZED.getCode(), "账号不存在", null);
        }
        // 账号停用
        if (user.getStatus() != null && user.getStatus() == 0) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("reason", "ACCOUNT_DISABLED");
            return SessionCheckResult.fail(401, "您的账号已被停用，请联系管理员", data);
        }
        // 强制下线
        if (user.getForceLogoutOperator() != null) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("reason", "FORCE_LOGOUT");
            data.put("operatorName", user.getForceLogoutOperator());
            data.put("operatorEmpId", user.getForceLogoutEmpId());
            return SessionCheckResult.fail(401, "您的账号已被管理员强制下线", data);
        }
        // 单设备登录冲突（按令牌通道分别比对：后台 active_token / 商家端 APP active_app_token，
        // 两条通道互不影响，2026-12-15 用户定版后台与 APP 可同时在线）：
        //  - 通道令牌为空 → 服务端已撤销会话（logout / admin 强制下线后续），旧 JWT 不再允许存活
        //  - 通道令牌非空但与本次携带 token 不是同一会话 → 同通道其他设备顶下线
        //    「同一会话」= 就是登录那枚令牌，或由它滑动续期而来（见 JwtUtil#renewToken）；
        //    续期不改写通道令牌，所以并发中的旧请求、其他标签页不会被误判成顶下线
        boolean appChannel = jwtUtil.isAppToken(token);
        String channelToken = appChannel ? user.getActiveAppToken() : user.getActiveToken();
        if (channelToken == null) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("reason", "SESSION_REVOKED");
            return SessionCheckResult.fail(401, "登出已生效，请重新登录", data);
        }
        if (!token.equals(channelToken) && !jwtUtil.isRenewedFrom(token, channelToken)) {
            if ("account_disabled".equals(user.getForceLogoutReason())) {
                return SessionCheckResult.fail(ResultCode.ACCOUNT_DISABLED.getCode(), "账号已被停用", null);
            }
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("reason", "SESSION_CONFLICT");
            // APP 通道不记录登录 IP（两端分列），被顶下线时不展示来源，避免拿网页会话的 IP 误导
            data.put("loginIp", appChannel || user.getActiveLoginIp() == null ? "" : user.getActiveLoginIp());
            data.put("loginLocation", "");
            return SessionCheckResult.fail(401, "您的账号已在其他设备登录", data);
        }
        // 空闲超时（从 DB 动态读取管理员配置的值）
        if (user.getLastActiveAt() != null) {
            long idleMs = java.time.Duration.between(user.getLastActiveAt(), LocalDateTime.now()).toMillis();
            if (idleMs > sysConfigService.getSessionIdleTimeoutMs()) {
                return SessionCheckResult.fail(ResultCode.SESSION_IDLE_TIMEOUT.getCode(), "您已长时间未操作，会话已过期", null);
            }
        }
        return SessionCheckResult.ok();
    }

    /** 构建用户信息: 合并「绑定角色」与「所在部门」授权的菜单权限，同时下发可访问系统列表 */
    private UserInfoVO buildUserInfo(SysUser user) {
        UserInfoVO vo = UserInfoVO.from(user);
        List<MenuPermissionDTO> rolePerms = roleService.mergePermissions(vo.getFunctionRoleIds());
        List<MenuPermissionDTO> deptPerms = departmentService.permissionsOf(user.getDepartmentId());
        vo.setPermissions(mergePermissionLists(rolePerms, deptPerms));
        // 下发角色编码，供前端审批流程校验节点权限
        vo.setFunctionRoleCodes(roleService.codesOf(vo.getFunctionRoleIds()));
        // 下发可访问系统列表（供门户卡片与顶部切换器使用）
        vo.setAccessibleSystems(permissionService.listAccessibleSystems(user));
        return vo;
    }

    /** 按 menuKey 合并多个权限列表的操作集合 */
    @SafeVarargs
    private static List<MenuPermissionDTO> mergePermissionLists(List<MenuPermissionDTO>... lists) {
        Map<String, Set<String>> merged = new LinkedHashMap<>();
        for (List<MenuPermissionDTO> list : lists) {
            if (list == null) {
                continue;
            }
            for (MenuPermissionDTO perm : list) {
                merged.computeIfAbsent(perm.getMenuKey(), k -> new LinkedHashSet<>())
                        .addAll(perm.getActions() == null ? List.of() : perm.getActions());
            }
        }
        List<MenuPermissionDTO> result = new ArrayList<>();
        merged.forEach((menuKey, actions) -> {
            MenuPermissionDTO dto = new MenuPermissionDTO();
            dto.setMenuKey(menuKey);
            dto.setActions(new ArrayList<>(actions));
            result.add(dto);
        });
        return result;
    }

    /** 登录频率限制: 检查是否超过最大失败次数 */
    private void checkLoginRateLimit(String username) {
        LoginAttempt attempt = loginAttemptMap.get(username);
        if (attempt == null) {
            return;
        }
        long elapsed = System.currentTimeMillis() - attempt.firstFailTime;
        if (elapsed > LOCK_DURATION_MS) {
            // 超过锁定时间窗口，重置计数
            loginAttemptMap.remove(username);
            return;
        }
        if (attempt.count.get() >= MAX_LOGIN_ATTEMPTS) {
            long remainMinutes = (LOCK_DURATION_MS - elapsed) / 60000 + 1;
            throw new BusinessException("登錄失敗次數過多，賬號暫時鎖定，請 " + remainMinutes + " 分鐘後再試");
        }
    }

    /** 当前锁定窗口内的连续失败次数（窗口外视为 0） */
    private int currentFailCount(String username) {
        LoginAttempt attempt = loginAttemptMap.get(username);
        if (attempt == null) {
            return 0;
        }
        if (System.currentTimeMillis() - attempt.firstFailTime > LOCK_DURATION_MS) {
            return 0;
        }
        return attempt.count.get();
    }

    /** 失败次数达到阈值 → 强制要求有效的一次性滑块验证 Token */
    private void checkCaptchaRequired(String username, String captchaToken) {
        if (currentFailCount(username) < CAPTCHA_THRESHOLD) {
            return;
        }
        if (!captchaService.verifyAndConsume(captchaToken)) {
            throw new BusinessException(ResultCode.CAPTCHA_REQUIRED);
        }
    }

    /** 记录登录失败 */
    private void recordLoginFailure(String username) {
        loginAttemptMap.compute(username, (key, existing) -> {
            long now = System.currentTimeMillis();
            if (existing == null || (now - existing.firstFailTime) > LOCK_DURATION_MS) {
                LoginAttempt attempt = new LoginAttempt();
                attempt.firstFailTime = now;
                attempt.count.set(1);
                return attempt;
            }
            existing.count.incrementAndGet();
            return existing;
        });
        // 定期清理过期条目，防止内存泄漏
        if (loginAttemptMap.size() > 200) {
            long threshold = System.currentTimeMillis() - LOCK_DURATION_MS;
            loginAttemptMap.entrySet().removeIf(e -> e.getValue().firstFailTime < threshold);
        }
    }

    @Override
    public void revokeActiveToken(String username, String presentingToken) {
        if (username == null || username.isBlank() || presentingToken == null || presentingToken.isBlank()) {
            return;
        }
        // 原子写：仅当当前 active_token 仍是本次会话时清空，避免旧标签页延迟 logout 误新会话
        String sessionToken = resolveSessionToken(username, presentingToken, false);
        int affected = sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .eq(SysUser::getActiveToken, sessionToken)
                        .set(SysUser::getActiveToken, null)
                        .set(SysUser::getActiveLoginIp, null));
        if (affected == 0) {
            // 当前会话已被新登录顶替，或已被管理员强制下线：无需报错，保证幂等
            log.info("撤销会话未命中（可能已被新登录顶替）：username={}", username);
        } else {
            log.info("会话已在服务端撤销：username={}", username);
        }
    }

    @Override
    public void revokeAppToken(String username, String presentingToken) {
        if (username == null || username.isBlank() || presentingToken == null || presentingToken.isBlank()) {
            return;
        }
        // 原子写：仅当当前 active_app_token 仍是本次会话时清空，后台会话（active_token）不受影响
        String sessionToken = resolveSessionToken(username, presentingToken, true);
        int affected = sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .eq(SysUser::getActiveAppToken, sessionToken)
                        .set(SysUser::getActiveAppToken, null));
        if (affected == 0) {
            log.info("撤销商家端 APP 会话未命中（可能已被新登录顶替）：username={}", username);
        } else {
            log.info("商家端 APP 会话已在服务端撤销：username={}", username);
        }
    }

    /**
     * 把登出 / 改密时携带的令牌换算成会话句柄（写在 active_token / active_app_token 里的登录令牌）。
     * <p>续期后客户端拿的已不是登录那一枚，直接拿它去做原子比对永远不命中，登出会静默失效。
     * 不属于当前会话的令牌原样返回：后续比对不命中，保持「只撤销自己那次会话」的幂等语义。
     */
    private String resolveSessionToken(String username, String presentingToken, boolean appChannel) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .select(SysUser::getId, SysUser::getActiveToken, SysUser::getActiveAppToken));
        String stored = user == null ? null : (appChannel ? user.getActiveAppToken() : user.getActiveToken());
        return stored != null && jwtUtil.isRenewedFrom(presentingToken, stored) ? stored : presentingToken;
    }

    @Override
    public void throttleUpdateLastActive(String username, long throttleMs, ConcurrentHashMap<String, Long> cache) {
        long now = System.currentTimeMillis();
        Long lastUpdate = cache.get(username);
        if (lastUpdate == null || now - lastUpdate > throttleMs) {
            sysUserMapper.update(null,
                    new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                            .eq(SysUser::getUsername, username)
                            .set(SysUser::getLastActiveAt, LocalDateTime.now()));
            cache.put(username, now);
        }
        if (cache.size() > 500) {
            long threshold = now - throttleMs * 2;
            cache.entrySet().removeIf(e -> e.getValue() < threshold);
        }
    }

    @Override
    public void updateAvatar(String username, String avatar) {
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .set(SysUser::getAvatar, avatar));
    }

    @Override
    public void changePassword(String username, ChangePasswordRequest request, String presentingToken) {
        if (username == null || username.isBlank()) {
            throw new BusinessException(ResultCode.UNAUTHORIZED);
        }
        // 防暴力猜测旧密码：同一账号 15 分钟内最多 5 次失败
        checkPasswordChangeRateLimit(username);

        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
        if (user == null) {
            throw new BusinessException(ResultCode.ACCOUNT_NOT_EXIST);
        }
        if (!passwordEncoder.matches(request.getOldPassword(), user.getPassword())) {
            recordPasswordFailure(username);
            throw new BusinessException("當前密碼不正確，請重試或聯繫管理員重置密碼");
        }
        if (!request.getNewPassword().equals(request.getConfirmPassword())) {
            throw new BusinessException("兩次輸入的新密碼不一致");
        }
        // 先于强度策略判定：存量弱密码账号把新密码填成旧值时，提示应是最直接的“不能相同”
        if (passwordEncoder.matches(request.getNewPassword(), user.getPassword())) {
            throw new BusinessException("新密碼不能與當前密碼相同");
        }
        // 强度策略与前端清单同口径：绕过前端的提交同样拒收，违规项一次性全部返回
        List<String> violations = PasswordPolicy.violations(request.getNewPassword(), user);
        if (!violations.isEmpty()) {
            throw new BusinessException(PasswordPolicy.describe(violations));
        }

        // 只更新密码相关字段，不整实体回写，避免并发覆盖其他字段
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getId, user.getId())
                        .set(SysUser::getPassword, passwordEncoder.encode(request.getNewPassword()))
                        // 本人已设定新密码 → 解除「首次登录/被重置后强制改密」标记
                        .set(SysUser::getMustChangePassword, false)
                        // 改密后商家端 APP 的旧令牌一并失效：不能因为分通道就留一个改密前签发的入口
                        .set(SysUser::getActiveAppToken, null)
                        .set(SysUser::getUpdatedBy, username)
                        .set(SysUser::getUpdatedAt, LocalDateTime.now()));
        // 改密即失效：撤销本次会话，强制用新密码重新登录（其他标签页由会话轮询同步下线）
        revokeActiveToken(username, presentingToken);
        passwordAttemptMap.remove(username);
        log.info("用户修改登录密码成功，已撤销当前会话要求重新登录：username={}", username);
    }

    /** 改密频率限制校验（旧密码连续错 5 次锁定 15 分钟） */
    private void checkPasswordChangeRateLimit(String username) {
        LoginAttempt attempt = passwordAttemptMap.get(username);
        if (attempt == null) {
            return;
        }
        long elapsed = System.currentTimeMillis() - attempt.firstFailTime;
        if (elapsed > LOCK_DURATION_MS) {
            passwordAttemptMap.remove(username);
            return;
        }
        if (attempt.count.get() >= MAX_LOGIN_ATTEMPTS) {
            long remainMinutes = (LOCK_DURATION_MS - elapsed) / 60000 + 1;
            throw new BusinessException("當前密碼連續輸錯次數過多，請 " + remainMinutes + " 分鐘後再試，或聯繫管理員重置密碼");
        }
    }

    /** 记录一次改密失败（旧密码不正确） */
    private void recordPasswordFailure(String username) {
        passwordAttemptMap.compute(username, (key, existing) -> {
            long now = System.currentTimeMillis();
            if (existing == null || (now - existing.firstFailTime) > LOCK_DURATION_MS) {
                LoginAttempt attempt = new LoginAttempt();
                attempt.firstFailTime = now;
                attempt.count.set(1);
                return attempt;
            }
            existing.count.incrementAndGet();
            return existing;
        });
        if (passwordAttemptMap.size() > 200) {
            long threshold = System.currentTimeMillis() - LOCK_DURATION_MS;
            passwordAttemptMap.entrySet().removeIf(e -> e.getValue().firstFailTime < threshold);
        }
    }

    @Override
    public List<String> getQuickFavorites(String username) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .select(SysUser::getQuickFavorites));
        String json = user != null ? user.getQuickFavorites() : null;
        if (json == null || json.isBlank()) return List.of();
        try {
            return com.mftb.admin.util.JsonUtils.parseStringList(json);
        } catch (Exception e) {
            log.warn("解析 quick_favorites 失败: {}", e.getMessage());
            return List.of();
        }
    }

    @Override
    public void saveQuickFavorites(String username, String json) {
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .set(SysUser::getQuickFavorites, json));
    }

    /**
     * 企业门户「我的常用」：列为空表示该账号从未同步过，返回 null（而非空列表），
     * 前端据此保留本地缓存；「同步过且被清空」存的是 "[]"，会正常解析成空列表覆盖本地。
     * 解析失败同样返回 null 走本地兜底——坏掉的云端数据不该抹掉员工已有的收藏。
     */
    @Override
    public List<String> getPortalFavorites(String username) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .select(SysUser::getPortalFavorites));
        String json = user != null ? user.getPortalFavorites() : null;
        if (json == null || json.isBlank()) return null;
        try {
            return com.mftb.admin.util.JsonUtils.parseStringList(json);
        } catch (Exception e) {
            log.warn("解析 portal_favorites 失败: {}", e.getMessage());
            return null;
        }
    }

    @Override
    public void savePortalFavorites(String username, String json) {
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .set(SysUser::getPortalFavorites, json));
    }

    /**
     * AI 助手偏好设置：列为空表示该账号从未同步过，返回 null（而非空 JSON），
     * 前端据此保留本地缓存；「同步过且被清空」存的是 "{}"，会正常解析覆盖本地。
     */
    @Override
    public String getAiSettings(String username) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .select(SysUser::getAiSettings));
        return user != null ? user.getAiSettings() : null;
    }

    @Override
    public void saveAiSettings(String username, String json) {
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .set(SysUser::getAiSettings, json));
    }

    /**
     * 产研交付个人工作台布局：列为空表示该账号从未同步过，返回 null，
     * 前端据此保留本地缓存；「同步过且被清空」存的是 "{}"，会正常解析覆盖本地。
     */
    @Override
    public String getWorkbenchLayout(String username) {
        SysUser user = sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .select(SysUser::getWorkbenchLayout));
        return user != null ? user.getWorkbenchLayout() : null;
    }

    @Override
    public void saveWorkbenchLayout(String username, String json) {
        sysUserMapper.update(null,
                new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                        .eq(SysUser::getUsername, username)
                        .set(SysUser::getWorkbenchLayout, json));
    }

    @Override
    public void saveAvatarUrl(String username, String avatarUrl) {
        try {
            sysUserMapper.update(null,
                    new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                            .eq(SysUser::getUsername, username)
                            .set(SysUser::getAvatarUrl, avatarUrl));
            log.info("成功保存 avatar_url for user: {}", username);
        } catch (Exception e1) {
            log.warn("save avatar_url failed: {}, trying fallback to avatar field", e1.getMessage());
            try {
                sysUserMapper.update(null,
                        new com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper<SysUser>()
                                .eq(SysUser::getUsername, username)
                                .set(SysUser::getAvatar, avatarUrl));
                log.info("成功 fallback 保存到 avatar field for user: {}", username);
            } catch (Exception e2) {
                log.error("Fallback save also failed: {}", e2.getMessage());
                throw new BusinessException("保存頭像URL失敗: " + e2.getMessage());
            }
        }
    }

    @Override
    public String getAvatarUrl(String username) {
        try {
            SysUser user = sysUserMapper.selectOne(
                    new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
            if (user == null) return null;
            String avatarUrl = user.getAvatarUrl();
            if (avatarUrl != null && !avatarUrl.isEmpty()) return avatarUrl;
            String avatar = user.getAvatar();
            if (avatar != null && !avatar.isEmpty() &&
                    (avatar.startsWith("https://") || avatar.startsWith("data:"))) {
                return avatar;
            }
            return null;
        } catch (Exception e) {
            log.warn("获取 avatar_url 失败：{}", e.getMessage());
            return null;
        }
    }

    @Override
    public SysUser findByUsername(String username) {
        return sysUserMapper.selectOne(
                new LambdaQueryWrapper<SysUser>().eq(SysUser::getUsername, username));
    }
}
