/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.constant.BuiltinAccounts;
import com.mftb.admin.constant.CpmConstants;
import com.mftb.admin.dto.CpmWorklogDto;
import com.mftb.admin.entity.CpmItem;
import com.mftb.admin.entity.CpmWorklogGroup;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.CpmItemMapper;
import com.mftb.admin.mapper.CpmItemUpdateMapper;
import com.mftb.admin.mapper.CpmWorkCalendarMapper;
import com.mftb.admin.mapper.CpmWorklogGroupMapper;
import com.mftb.admin.mapper.SysUserMapper;
import com.mftb.admin.service.HrAssignmentQuery;
import com.mftb.admin.service.MeetingActionSource;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 管理者员工工作台账：目标在职校验、按目标用户读取与只读边界。 */
class CpmTeamWorklogTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 30);

    @BeforeAll
    static void initTableMetadata() {
        if (TableInfoHelper.getTableInfo(SysUser.class) == null) {
            TableInfoHelper.initTableInfo(new MapperBuilderAssistant(new MybatisConfiguration(), ""), SysUser.class);
        }
    }

    @Test
    @DisplayName("管理者台账按目标员工读取，且不触发会议取消对账写库")
    void employeeLedgerReadsTargetWithoutReconciliation() {
        CpmWorklogGroupMapper groupMapper = mock(CpmWorklogGroupMapper.class);
        CpmItemMapper itemMapper = mock(CpmItemMapper.class);
        CpmItemUpdateMapper updateMapper = mock(CpmItemUpdateMapper.class);
        CpmWorkCalendarMapper calendarMapper = mock(CpmWorkCalendarMapper.class);
        CpmWorkdays workdays = mock(CpmWorkdays.class);
        CpmAccessGuard guard = mock(CpmAccessGuard.class);
        CpmPeriods periods = mock(CpmPeriods.class);
        MeetingActionSource meetingActions = mock(MeetingActionSource.class);
        CpmEmployeeDirectory directory = mock(CpmEmployeeDirectory.class);
        CpmWorklogService service = new CpmWorklogService(groupMapper, itemMapper, updateMapper,
                calendarMapper, workdays, guard, periods, meetingActions, directory, mock(CpmRdmSyncService.class));

        SysUser manager = user(9L, "manager", "管理者");
        SysUser owner = user(7L, "owner", "員工");
        when(guard.currentUser()).thenReturn(manager);
        when(directory.requireActive(7L)).thenReturn(owner);
        when(periods.today()).thenReturn(TODAY);
        when(workdays.load(eq(7L), any(), any())).thenReturn(new CpmWorkdays.Ledger(Map.of()));
        when(itemMapper.listLedgerWindow(eq(7L), any(), any(), any(), any(), any(), any(), any(), any(),
                eq(CpmConstants.WORKLOG_LEDGER_MAX + 1))).thenReturn(List.of(item(1L, "目標任務", 7L)));
        when(itemMapper.countLedgerWindow(eq(7L), any(), any(), any(), any(), any(), any(), any(), any()))
                .thenReturn(1);
        when(groupMapper.listMine(7L)).thenReturn(List.of(group(1L, "目標工作項", 7L)));

        CpmWorklogDto.LedgerVO vo = service.employeeLedger(7L, null, null, null, null, null, null);

        assertThat(vo.getGroups()).hasSize(1);
        assertThat(vo.getGroups().get(0).getTasks().get(0).getTitle()).isEqualTo("目標任務");
        verify(itemMapper).listLedgerWindow(eq(7L), any(), any(), any(), any(), any(), any(), any(), any(),
                eq(CpmConstants.WORKLOG_LEDGER_MAX + 1));
        verify(itemMapper, never()).listBySource(anyLong(), eq(CpmConstants.SOURCE_MEETING));
    }

    @Test
    @DisplayName("目标员工非在职或不存在时直接拒绝，不落入台账查询")
    void employeeLedgerRejectsInactiveTarget() {
        CpmEmployeeDirectory directory = mock(CpmEmployeeDirectory.class);
        when(directory.requireActive(7L)).thenThrow(new BusinessException("所選員工不存在或非在職狀態"));

        CpmWorklogService guarded = new CpmWorklogService(mock(CpmWorklogGroupMapper.class),
                mock(CpmItemMapper.class), mock(CpmItemUpdateMapper.class), mock(CpmWorkCalendarMapper.class),
                mock(CpmWorkdays.class), mock(CpmAccessGuard.class), mock(CpmPeriods.class),
                mock(MeetingActionSource.class), directory, mock(CpmRdmSyncService.class));

        assertThatThrownBy(() -> guarded.employeeLedger(7L, null, null, null, null, null, null))
                .isInstanceOf(BusinessException.class)
                .hasMessage("所選員工不存在或非在職狀態");
    }

    @Test
    @DisplayName("员工候选只保留在职账号，系统账号与离职账号不进入下拉")
    void directorySearchKeepsOnlyActiveEmployees() {
        SysUserMapper userMapper = mock(SysUserMapper.class);
        HrAssignmentQuery assignmentQuery = mock(HrAssignmentQuery.class);
        CpmEmployeeDirectory directory = new CpmEmployeeDirectory(userMapper, assignmentQuery);
        SysUser active = user(1L, "active", "在職員工");
        SysUser resigned = user(2L, "resigned", "離職員工");
        SysUser system = user(3L, BuiltinAccounts.ADMIN_USERNAME, "系統管理員");
        when(userMapper.selectList(any())).thenReturn(List.of(active, resigned, system));
        when(assignmentQuery.employmentStatusOf(anyCollection(), any())).thenReturn(Map.of(
                1L, HrAssignmentQuery.STATUS_ACTIVE,
                2L, HrAssignmentQuery.STATUS_RESIGNED,
                3L, HrAssignmentQuery.STATUS_ACTIVE));

        List<CpmWorklogDto.EmployeeOptionVO> rows = directory.search("");

        assertThat(rows).extracting(CpmWorklogDto.EmployeeOptionVO::getId).containsExactly(1L);
    }

    private static SysUser user(long id, String username, String name) {
        SysUser user = new SysUser();
        user.setId(id);
        user.setUsername(username);
        user.setName(name);
        user.setEmpId("MF" + id);
        user.setStatus(1);
        user.setDeleted(0);
        return user;
    }

    private static CpmWorklogGroup group(long id, String title, long userId) {
        CpmWorklogGroup group = new CpmWorklogGroup();
        group.setId(id);
        group.setTitle(title);
        group.setUserId(userId);
        group.setHue(0);
        group.setSortOrder(1);
        return group;
    }

    private static CpmItem item(long id, String title, long userId) {
        CpmItem item = new CpmItem();
        item.setId(id);
        item.setTitle(title);
        item.setUserId(userId);
        item.setGroupId(1L);
        item.setProgress(50);
        item.setPlanStart(TODAY.minusDays(1));
        item.setPlanEnd(TODAY.plusDays(1));
        item.setStatus(CpmConstants.STATUS_DOING);
        item.setPlanType(CpmConstants.PLAN_TYPE_PLANNED);
        item.setFollowUp(0);
        item.setBlocked(0);
        item.setDeleted(0);
        return item;
    }
}
