/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.BuiltinAccounts;
import com.mftb.admin.dto.CpmWorklogDto;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.HrAssignmentQuery;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * CPM 管理者台账的员工候选与目标校验。
 *
 * <p>不复用需要 employee-management 权限的通用员工列表：持有 cpm-team-worklog:view
 * 的管理者只需选择在职员工，不应因此获得整个人事模块的权限。候选只返回 id/name/empId，
 * 在职状态统一走 HR 的 as-of 派生口径，避免把账号启用误当成在职。
 */
@Service
@RequiredArgsConstructor
public class CpmEmployeeDirectory {

    private static final int OPTION_LIMIT = 30;

    private final SysUserMapper userMapper;
    private final HrAssignmentQuery assignmentQuery;

    /** 在职员工远程搜索；系统账号、停用账号和已离职员工都不进入候选。 */
    public List<CpmWorklogDto.EmployeeOptionVO> search(String keyword) {
        LambdaQueryWrapper<SysUser> wrapper = new LambdaQueryWrapper<SysUser>()
                .select(SysUser::getId, SysUser::getUsername, SysUser::getName,
                        SysUser::getEmpId, SysUser::getStatus)
                .eq(SysUser::getStatus, 1)
                .ne(SysUser::getUsername, BuiltinAccounts.ADMIN_USERNAME)
                .orderByAsc(SysUser::getEmpId);
        if (StringUtils.hasText(keyword)) {
            String kw = keyword.trim();
            wrapper.and(w -> w.like(SysUser::getName, kw)
                    .or().like(SysUser::getUsername, kw)
                    .or().like(SysUser::getEmpId, kw));
        }
        List<SysUser> users = userMapper.selectList(wrapper);
        if (users.isEmpty()) {
            return List.of();
        }
        Map<Long, String> statuses = assignmentQuery.employmentStatusOf(
                users.stream().map(SysUser::getId).toList(), LocalDate.now());
        return users.stream()
                .filter(user -> !BuiltinAccounts.isSystemAccount(user.getUsername()))
                .filter(user -> HrAssignmentQuery.STATUS_ACTIVE.equals(
                        statuses.getOrDefault(user.getId(), HrAssignmentQuery.STATUS_ACTIVE)))
                .limit(OPTION_LIMIT)
                .map(this::toOption)
                .toList();
    }

    /** 台账读取前的目标守卫：参数、账号状态、逻辑删除与在职状态必须同时成立。 */
    public SysUser requireActive(long userId) {
        if (userId <= 0) {
            throw new BusinessException("員工參數無效");
        }
        SysUser user = userMapper.selectById(userId);
        boolean active = user != null
                && Integer.valueOf(1).equals(user.getStatus())
                && Integer.valueOf(0).equals(user.getDeleted())
                && !BuiltinAccounts.isSystemAccount(user.getUsername())
                && HrAssignmentQuery.STATUS_ACTIVE.equals(
                        assignmentQuery.employmentStatusOf(userId, LocalDate.now()));
        if (!active) {
            throw new BusinessException("所選員工不存在或非在職狀態");
        }
        return user;
    }

    private CpmWorklogDto.EmployeeOptionVO toOption(SysUser user) {
        CpmWorklogDto.EmployeeOptionVO vo = new CpmWorklogDto.EmployeeOptionVO();
        vo.setId(user.getId());
        vo.setName(user.getName());
        vo.setEmpId(user.getEmpId());
        return vo;
    }
}
