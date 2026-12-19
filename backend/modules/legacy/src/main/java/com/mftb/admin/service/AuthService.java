package com.mftb.admin.service;

import com.mftb.admin.dto.ChangePasswordRequest;
import com.mftb.admin.dto.LoginRequest;
import com.mftb.admin.dto.LoginResponse;
import com.mftb.admin.dto.SessionCheckResult;
import com.mftb.admin.dto.UserInfoVO;
import com.mftb.admin.entity.SysUser;
import jakarta.servlet.http.HttpServletRequest;

import java.util.List;

/**
 * 认证服务
 */
public interface AuthService {

    /** 登录 */
    LoginResponse login(LoginRequest request, HttpServletRequest httpRequest);

    /**
     * 商家端 APP 登录（平台员工）。
     * <p>账号、口令、状态、失败锁定与滑块门槛与 {@link #login} 完全一致（共用同一套校验），
     * 区别只在会话通道：令牌写 {@code sys_user.active_app_token}，**不覆盖** {@code active_token}，
     * 因此后台系统与商家端 APP 可以同时在线、互不顶下线（2026-12-15 用户定版）。
     */
    LoginResponse loginForApp(LoginRequest request, HttpServletRequest httpRequest);

    /** 获取当前登录用户信息 */
    UserInfoVO getCurrentUser(String username);

    /** 会话状态校验（账号停用 / 强制下线 / 单设备冲突 / 空闲超时）
     * 供 JwtAuthenticationFilter 和 AuthController.check 共用
     *
     * @param token    当前请求的 JWT Token
     * @param username 登录账号
     * @param user     用户实体（Filter 已查询则传入，否则内部查询）
     */
    SessionCheckResult checkSession(String token, String username, SysUser user);

    /**
     * 服务端撤销会话（Round 5 · 统一登出）。
     * <p>仅当 {@code sys_user.active_token} 仍是 presentingToken 所属会话（就是它，或它由该会话滑动续期而来）时才写 NULL，
     * 避免旧标签页里的延迟 logout 误伤新登录刚拿到的新会话（新会话会先写 active_token）。
     * <p>撤销后旧 token 下次请求会命中 {@link #checkSession} 中新增的"active_token 为空 → 会话已失效" 分支，
     * 不再像旧实现那样允许已登出的 JWT 继续存活到自然过期；同一会话续期出来的令牌一并失效。
     */
    void revokeActiveToken(String username, String presentingToken);

    /**
     * 服务端撤销商家端 APP 会话。
     * <p>仅当 {@code sys_user.active_app_token} 仍是 presentingToken 所属会话时才写 NULL，
     * 与 {@link #revokeActiveToken} 同一口径：旧标签页延迟 logout 不会误伤新会话，后台会话也不受影响。
     */
    void revokeAppToken(String username, String presentingToken);

    /** 节流更新用户最后活跃时间 */
    void throttleUpdateLastActive(String username, long throttleMs, java.util.concurrent.ConcurrentHashMap<String, Long> cache);

    /** 更新用户头像 */
    void updateAvatar(String username, String avatar);

    /**
     * 本人修改登录密码。
     * <p>校验当前密码 + 两次输入一致 + 新旧不得相同；旧密码连续输错进入 15 分钟锁定，防暴力猜测。
     * <p>改密成功后立即撤销当前会话（active_token 置空），旧 Token 下次请求直接 401，
     * 其他标签页由会话轮询同步下线，必须用新密码重新登录。
     *
     * @param presentingToken 当前请求携带的 JWT，用于精确撤销本次会话
     */
    void changePassword(String username, ChangePasswordRequest request, String presentingToken);

    /** 获取用户快捷入口 */
    List<String> getQuickFavorites(String username);

    /** 保存用户快捷入口 */
    void saveQuickFavorites(String username, String json);

    /**
     * 获取用户企业门户「我的常用」系统编码列表。
     *
     * @return 从未同步过时返回 {@code null}（区别于「同步过且清空了」的空列表），
     *         前端据此决定是回退本地缓存还是照云端覆盖
     */
    List<String> getPortalFavorites(String username);

    /** 保存用户企业门户「我的常用」系统编码列表 */
    void savePortalFavorites(String username, String json);

    /**
     * 获取用户 AI 助手偏好设置。
     *
     * @return 从未同步过时返回 {@code null}（区别于「同步过且清空了」的空对象），
     *         前端据此决定是回退本地缓存还是照云端覆盖
     */
    String getAiSettings(String username);

    /** 保存用户 AI 助手偏好设置（整份覆盖） */
    void saveAiSettings(String username, String json);

    /**
     * 获取用户产研交付个人工作台布局偏好。
     *
     * @return 从未同步过时返回 {@code null}，前端据此回退 localStorage 缓存
     */
    String getWorkbenchLayout(String username);

    /** 保存用户产研交付个人工作台布局偏好（整份覆盖） */
    void saveWorkbenchLayout(String username, String json);

    /** 保存用户在线头像 URL（含 fallback） */
    void saveAvatarUrl(String username, String avatarUrl);

    /** 获取用户在线头像 URL（含 fallback） */
    String getAvatarUrl(String username);

    /** 根据用户名查询用户实体 */
    SysUser findByUsername(String username);
}
