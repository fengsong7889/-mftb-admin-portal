/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.entity.SysLoginLog;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysLoginLogMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.LoginLogService;
import com.mftb.admin.service.SysConfigService;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 登录日志按通道记账（2026-12-19 线上现象）。
 * <p>后台与商家端 APP 可同时在线，但旧实现任一端登录都把该用户全部在线记录标成「离线-超时退出」：
 * 16:59 在 APP 登录一次，后台那条正在用的会话就显示超时下线；17:01 回后台登录，又把 APP 那条标成超时。
 * 这里锁定：登录只关同通道旧记录、登出只关同通道最近一条、强制下线（两条通道令牌都会清）两条一起关。
 */
class LoginLogServiceImplChannelTest {

    private SysLoginLogMapper loginLogMapper;
    private SysUserMapper sysUserMapper;
    private LoginLogServiceImpl service;

    @BeforeEach
    void setUp() {
        // 单测里没有 mapper 扫描，Lambda 包装器解析方法引用要实体元数据
        MapperBuilderAssistant assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, SysLoginLog.class);
        TableInfoHelper.initTableInfo(assistant, SysUser.class);
        loginLogMapper = mock(SysLoginLogMapper.class);
        sysUserMapper = mock(SysUserMapper.class);
        service = new LoginLogServiceImpl(loginLogMapper, sysUserMapper, mock(SysConfigService.class));
    }

    @Test
    @DisplayName("APP 登录只把 APP 通道的旧在线记录标成超时，新记录落 app 通道")
    void appLoginOnlyClosesAppRecords() {
        service.recordLogin(32L, "admin", null, "系統管理員", null, null,
                LoginLogService.CHANNEL_APP, new MockHttpServletRequest());

        LambdaUpdateWrapper<SysLoginLog> closed = capturedLogUpdate();
        assertTrue(closed.getSqlSegment().contains("login_channel"),
                "关闭旧记录必须带通道条件，否则会把后台正在用的会话标成超时：" + closed.getSqlSegment());
        assertTrue(closed.getParamNameValuePairs().containsValue(LoginLogService.CHANNEL_APP));
        assertFalse(closed.getParamNameValuePairs().containsValue(LoginLogService.CHANNEL_WEB));

        ArgumentCaptor<SysLoginLog> inserted = ArgumentCaptor.forClass(SysLoginLog.class);
        verify(loginLogMapper).insert(inserted.capture());
        assertEquals(LoginLogService.CHANNEL_APP, inserted.getValue().getLoginChannel());
    }

    @Test
    @DisplayName("后台登录（含未传 / 未知通道值）一律按 web 通道记账")
    void webLoginDefaultsToWebChannel() {
        service.recordLogin(32L, "admin", null, "系統管理員", null, null, null, new MockHttpServletRequest());

        LambdaUpdateWrapper<SysLoginLog> closed = capturedLogUpdate();
        assertTrue(closed.getSqlSegment().contains("login_channel"), closed.getSqlSegment());
        assertTrue(closed.getParamNameValuePairs().containsValue(LoginLogService.CHANNEL_WEB));
        assertFalse(closed.getParamNameValuePairs().containsValue(LoginLogService.CHANNEL_APP));
        ArgumentCaptor<SysLoginLog> inserted = ArgumentCaptor.forClass(SysLoginLog.class);
        verify(loginLogMapper).insert(inserted.capture());
        assertEquals(LoginLogService.CHANNEL_WEB, inserted.getValue().getLoginChannel());
        assertEquals(LoginLogService.CHANNEL_WEB, LoginLogServiceImpl.normalizeChannel("WEB; DROP TABLE"));
    }

    @Test
    @DisplayName("退出 APP 只关 APP 通道最近一条在线记录，不把后台那条标成主动退出")
    void logoutClosesOnlySameChannel() {
        SysLoginLog online = new SysLoginLog();
        online.setId(9L);
        online.setLoginChannel(LoginLogService.CHANNEL_APP);
        when(loginLogMapper.selectOne(any())).thenReturn(online);

        service.recordLogout("admin", LoginLogService.CHANNEL_APP);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaQueryWrapper<SysLoginLog>> query = ArgumentCaptor.forClass(LambdaQueryWrapper.class);
        verify(loginLogMapper).selectOne(query.capture());
        assertTrue(query.getValue().getSqlSegment().contains("login_channel"), query.getValue().getSqlSegment());
        assertTrue(query.getValue().getParamNameValuePairs().containsValue(LoginLogService.CHANNEL_APP));
        verify(loginLogMapper).updateById(online);
        assertEquals("manual", online.getLogoutReason());
    }

    @Test
    @DisplayName("强制下线清空两条通道的令牌，该用户两条在线记录必须一起关闭")
    void forceLogoutClosesEveryOpenRecordOfTheUser() {
        SysUser operator = new SysUser();
        operator.setName("管理員");
        operator.setEmpId("MF00099");
        when(sysUserMapper.selectOne(any())).thenReturn(operator);
        SysLoginLog row = new SysLoginLog();
        row.setId(5L);
        row.setUserId(32L);
        row.setLoginChannel(LoginLogService.CHANNEL_WEB);
        when(loginLogMapper.selectById(5L)).thenReturn(row);

        service.forceLogout(5L, "operator");

        LambdaUpdateWrapper<SysLoginLog> closed = capturedLogUpdate();
        assertTrue(closed.getSqlSegment().contains("user_id"), closed.getSqlSegment());
        assertFalse(closed.getSqlSegment().contains("login_channel"),
                "强制下线不能只关被点的那条通道，否则另一条会留下「在线」的假记录：" + closed.getSqlSegment());
        assertTrue(closed.getParamNameValuePairs().containsValue("forced"));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaUpdateWrapper<SysUser>> user = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(sysUserMapper).update(isNull(), user.capture());
        String sqlSet = user.getValue().getSqlSet();
        assertTrue(sqlSet.contains("active_token") && sqlSet.contains("active_app_token"), sqlSet);
    }

    /** 取关闭旧记录的更新条件；eq 参数在生成 SQL 片段时才登记，先取一次片段，后面读参数才不会假绿/假红 */
    private LambdaUpdateWrapper<SysLoginLog> capturedLogUpdate() {
        @SuppressWarnings("unchecked")
        ArgumentCaptor<LambdaUpdateWrapper<SysLoginLog>> captor = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(loginLogMapper).update(isNull(), captor.capture());
        captor.getValue().getSqlSegment();
        return captor.getValue();
    }
}
