package com.mftb.admin.service;

import com.mftb.admin.dto.LoginLogVO;
import com.mftb.admin.dto.PageResult;
import jakarta.servlet.http.HttpServletRequest;

import java.time.LocalDate;

/**
 * 员工登录日志服务
 */
public interface LoginLogService {

    /** 登录通道：后台网页（商家端 APP 继承门户会话时没有第二次登录，仍归这条通道） */
    String CHANNEL_WEB = "web";

    /** 登录通道：商家端 APP（平台员工走 /auth/app-login，令牌写 active_app_token） */
    String CHANNEL_APP = "app";

    /**
     * 记录登录日志。
     * <p>同一用户同一通道尚未关闭的旧记录会被标为超时退出；另一条通道的在线记录不受影响
     * （后台与商家端 APP 可同时在线，2026-12-15 用户定版）。
     *
     * @param channel {@link #CHANNEL_WEB} / {@link #CHANNEL_APP}，其他值按 web 处理
     */
    void recordLogin(Long userId, String username, String empId, String employeeName,
                     Long departmentId, String departmentName, String channel, HttpServletRequest request);

    /**
     * 记录主动退出：只关闭该用户在该通道上最近一条在线记录。
     *
     * @param channel {@link #CHANNEL_WEB} / {@link #CHANNEL_APP}，其他值按 web 处理
     */
    void recordLogout(String username, String channel);

    /**
     * 检测超时会话并标记
     */
    void markTimeoutSessions();

    /**
     * 分页查询登录日志
     */
    PageResult<LoginLogVO> list(long page, long size, String keyword, Long departmentId,
                                String status, LocalDate startDate, LocalDate endDate);

    /**
     * 强制下线指定用户（两条通道的会话与在线记录一并关闭）
     * @param loginLogId 登录日志 ID（在线记录）
     * @param operatorUsername 操作人用户名（由 Service 层查询详细信息）
     */
    void forceLogout(Long loginLogId, String operatorUsername);

    /**
     * 删除登录日志
     * @param id 登录日志 ID
     */
    void deleteById(Long id);
}
