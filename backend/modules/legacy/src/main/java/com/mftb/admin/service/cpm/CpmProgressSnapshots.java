/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.mftb.admin.constant.CpmConstants;
import com.mftb.admin.dto.CpmWorklogDto;
import com.mftb.admin.entity.CpmItem;
import com.mftb.admin.entity.CpmItemUpdate;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;

/**
 * 进度流水快照的唯一计算入口：台账列、进度弹层与汇报聚合共用。
 *
 * <p>进度列显示「查询周期期末的落定值」，编辑永远改当前真实值。期末取
 * {@code min(rangeEnd, today)}，避免本周/未来周期算出一个尚未发生的数字。
 *
 * <p>回退规则按序命中：期内最后一笔；期内零更新则沿用期前最后一笔；
 * 期末前从未更新则为 0；完全无流水的存量条目取当前值；无区间取当前值。
 * 快照种类同时回传前端，Tooltip 与「往期快照」是否出现不必在前端重算一遍。
 */
public final class CpmProgressSnapshots {

    public static final String LIVE = "live";
    public static final String PERIOD = "period";
    public static final String STALE = "stale";
    public static final String NOT_STARTED = "notStarted";
    public static final String LEGACY = "legacy";
    public static final String FUTURE = "future";

    private CpmProgressSnapshots() {
    }

    public record Point(LocalDate at, int progress, String status) {
        public Point(LocalDate at, int progress) {
            this(at, progress, null);
        }
    }

    public record Snapshot(int value, String kind, LocalDate latestAt) {
    }

    public record StateSnapshot(String state, String kind, LocalDate at) {
    }

    private record Selection(int value, String status, String kind, LocalDate latestAt, LocalDate at) {
    }

    public static List<Point> ofHistory(List<CpmWorklogDto.HistoryVO> history) {
        List<Point> points = new ArrayList<>();
        if (history == null) {
            return points;
        }
        for (CpmWorklogDto.HistoryVO row : history) {
            if (row.getAt() != null && !row.getAt().isBlank()) {
                points.add(new Point(LocalDate.parse(row.getAt()), value(row.getProgress()), row.getStatus()));
            }
        }
        return points;
    }

    public static List<Point> ofUpdates(List<CpmItemUpdate> trail) {
        List<Point> points = new ArrayList<>();
        if (trail == null) {
            return points;
        }
        for (CpmItemUpdate row : trail) {
            if (row.getUpdateDate() != null) {
                points.add(new Point(row.getUpdateDate(), value(row.getProgress()), row.getStatus()));
            }
        }
        return points;
    }

    /** 某日时点进度：取不晚于该日的最后一笔；无流水存量按计划开始日兜底。 */
    public static int at(List<Point> points, CpmItem item, LocalDate date) {
        Point hit = latestAtOrBefore(points, date);
        if (hit != null) {
            return hit.progress();
        }
        if (!points.isEmpty()) {
            return 0;
        }
        if (item.getPlanStart() != null && date.isBefore(item.getPlanStart())) {
            return 0;
        }
        return value(item.getProgress());
    }

    /**
     * 查询周期快照。latestAt 是全部流水的最新日期，供前端判断「往期快照」是否冗余：
     * 最新一笔就在被查看周期内时不再重复展示快照卡。
     */
    public static Snapshot snapshot(List<Point> points, CpmItem item,
                                    LocalDate from, LocalDate to, LocalDate today) {
        Selection selection = select(points, item, from, to, today);
        return new Snapshot(selection.value(), selection.kind(), selection.latestAt());
    }

    /** 状态与进度必须命中同一笔流水；旧 Point 没有 status 时按该笔进度归一化。 */
    public static StateSnapshot stateSnapshot(List<Point> points, CpmItem item,
                                              LocalDate from, LocalDate to, LocalDate today) {
        Selection selection = select(points, item, from, to, today);
        return new StateSnapshot(displaySnapshotState(selection.status(), selection.value(), item.getPlanStart()),
                selection.kind(), selection.at());
    }

    private static String displaySnapshotState(String storedStatus, int progress, LocalDate currentStart) {
        if (CpmConstants.STATUS_CANCELLED.equals(storedStatus) || progress >= 100) {
            return CpmConstants.STATUS_CANCELLED.equals(storedStatus)
                    ? CpmConstants.STATUS_CANCELLED : CpmConstants.STATUS_DONE;
        }
        if (progress > 0) {
            return CpmConstants.STATUS_DOING;
        }
        if (CpmConstants.STATUS_TODO.equals(storedStatus)) {
            return CpmConstants.STATUS_TODO;
        }
        return currentStart == null ? "plan" : CpmConstants.STATUS_TODO;
    }

    /** 台账与汇报共用的展示状态：取消优先，其余由同一快照的进度与排期推导。 */
    public static String displayState(String storedStatus, Integer progress, LocalDate start) {
        if (CpmConstants.STATUS_CANCELLED.equals(storedStatus)) {
            return CpmConstants.STATUS_CANCELLED;
        }
        int value = progress == null ? 0 : progress;
        if (value >= 100) {
            return CpmConstants.STATUS_DONE;
        }
        if (start == null) {
            return "plan";
        }
        return value > 0 ? CpmConstants.STATUS_DOING : CpmConstants.STATUS_TODO;
    }

    private static Selection select(List<Point> points, CpmItem item,
                                    LocalDate from, LocalDate to, LocalDate today) {
        LocalDate latestAt = points.stream().map(Point::at).max(LocalDate::compareTo).orElse(null);
        if (to == null) {
            return new Selection(value(item.getProgress()), item.getStatus(), LIVE, latestAt, null);
        }
        if (to.isAfter(today)) {
            return new Selection(value(item.getProgress()), item.getStatus(), FUTURE, latestAt, null);
        }
        if (points.isEmpty()) {
            return new Selection(value(item.getProgress()), item.getStatus(), LEGACY, latestAt, null);
        }
        Point hit = latestAtOrBefore(points, to);
        if (hit == null) {
            return new Selection(0, null, NOT_STARTED, latestAt, null);
        }
        String kind = from != null && hit.at().isBefore(from) ? STALE : PERIOD;
        return new Selection(hit.progress(), hit.status(), kind, latestAt, hit.at());
    }

    private static Point latestAtOrBefore(List<Point> points, LocalDate date) {
        Point hit = null;
        for (Point point : points) {
            if (!point.at().isAfter(date) && (hit == null || !point.at().isBefore(hit.at()))) {
                hit = point;
            }
        }
        return hit;
    }

    private static int value(Integer value) {
        return value == null ? 0 : value;
    }
}
