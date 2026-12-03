/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.mapper;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.MybatisSqlSessionFactoryBuilder;
import org.apache.ibatis.datasource.unpooled.UnpooledDataSource;
import org.apache.ibatis.mapping.Environment;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.transaction.jdbc.JdbcTransactionFactory;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

/** 容量窗口与快照边界的真实 SQL 回归：H2 MySQL 模式，不依赖远程开发库。 */
class CpmWorklogCapacityMapperTest {

    private SqlSession session;
    private CpmItemMapper itemMapper;
    private CpmItemUpdateMapper updateMapper;

    @BeforeEach
    void setUp() throws Exception {
        UnpooledDataSource ds = new UnpooledDataSource("org.h2.Driver",
                "jdbc:h2:mem:cpm_capacity_" + UUID.randomUUID() + ";MODE=MySQL;DB_CLOSE_DELAY=-1", "sa", "");
        MybatisConfiguration cfg = new MybatisConfiguration();
        cfg.setMapUnderscoreToCamelCase(true);
        cfg.setEnvironment(new Environment("test", new JdbcTransactionFactory(), ds));
        cfg.addMapper(CpmItemMapper.class);
        cfg.addMapper(CpmItemUpdateMapper.class);
        session = new MybatisSqlSessionFactoryBuilder().build(cfg).openSession(true);
        itemMapper = session.getMapper(CpmItemMapper.class);
        updateMapper = session.getMapper(CpmItemUpdateMapper.class);
        try (var st = session.getConnection().createStatement()) {
            st.execute("""
                    CREATE TABLE biz_cpm_item (
                      id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL, deleted TINYINT NOT NULL DEFAULT 0,
                      title VARCHAR(200), status VARCHAR(16), progress INT, updated_at DATE,
                      plan_start DATE, plan_end DATE, work_date DATE, note_text TEXT,
                      plan_type VARCHAR(16), follow_up TINYINT, group_id BIGINT
                    )
                    """);
            st.execute("""
                    CREATE TABLE biz_cpm_item_update (
                      id BIGINT PRIMARY KEY, item_id BIGINT NOT NULL, update_date DATE NOT NULL,
                      progress INT, status VARCHAR(16), note VARCHAR(500), created_by VARCHAR(64), created_at TIMESTAMP
                    )
                    """);
        }
    }

    @AfterEach
    void tearDown() {
        if (session != null) session.close();
    }

    @Test
    @DisplayName("默认全部档保留活动任务与近 12 个月关闭任务，排除更早完成记录")
    void defaultWindowKeepsActiveAndRecentClosedOnly() {
        LocalDate windowStart = LocalDate.of(2025, 11, 27);
        insertItem(1L, 7L, "doing", 50, LocalDate.of(2024, 1, 1), LocalDate.of(2024, 1, 2));
        insertItem(2L, 7L, "done", 100, LocalDate.of(2026, 11, 1), LocalDate.of(2026, 10, 1));
        insertItem(3L, 7L, "done", 100, LocalDate.of(2024, 1, 1), LocalDate.of(2023, 12, 1));
        insertItem(4L, 7L, "cancelled", 50, LocalDate.of(2026, 11, 20), LocalDate.of(2026, 11, 10));

        List<Long> ids = itemMapper.listLedgerWindow(7L, windowStart, null, null, null,
                null, null, null, null, 100).stream().map(item -> item.getId()).toList();

        assertThat(ids).containsExactlyInAnyOrder(1L, 2L, 4L);
        assertThat(itemMapper.countLedgerWindow(7L, windowStart, null, null, null,
                null, null, null, null)).isEqualTo(3);
        assertThat(itemMapper.listLedgerArchive(7L, windowStart, null, null,
                null, null, null, null, 100).stream().map(item -> item.getId()).toList())
                .containsExactly(3L);
        assertThat(itemMapper.countLedgerArchive(7L, windowStart, null,
                null, null, null)).isEqualTo(1);
    }

    @Test
    @DisplayName("显式历史区间不再叠加默认 12 个月窗口，老完成记录按排期相交返回")
    void explicitHistoricalRangeDoesNotApplyDefaultWindow() {
        LocalDate from = LocalDate.of(2024, 1, 1);
        LocalDate to = LocalDate.of(2024, 1, 31);
        insertItem(1L, 7L, "done", 100, LocalDate.of(2024, 1, 1), LocalDate.of(2024, 1, 10));
        insertItem(2L, 7L, "done", 100, LocalDate.of(2024, 2, 1), LocalDate.of(2024, 2, 2));

        List<Long> ids = itemMapper.listLedgerWindow(7L, LocalDate.of(2025, 11, 27), from, to, to,
                null, null, null, null, 100).stream().map(item -> item.getId()).toList();

        assertThat(ids).containsExactly(1L);
        assertThat(itemMapper.countLedgerWindow(7L, LocalDate.of(2025, 11, 27), from, to, to,
                null, null, null, null)).isEqualTo(1);
    }

    /**
     * 带区间的状态筛选必须读周期期末快照，不能拿主表当前值判档。
     *
     * <p>这组用例同时钉住三种回退：期末之后才完成（1）、只有期末之后的流水（2）、
     * 完全无流水的存量条目（3）。第 2 种最容易写错——直接
     * {@code COALESCE(子查询, progress)} 会把“期末那天还没启动”也算成当前的 100%，
     * 于是筛“已完成”捣出一个状态列写着“待办”的行（与进度列的 notStarted 口径分叉）。
     */
    @Test
    @DisplayName("历史区间状态筛选读周期期末快照，期末之后的完成/取消不算进本周期")
    void statusFilterFollowsPeriodEndSnapshotInsteadOfLiveValue() {
        LocalDate from = LocalDate.of(2026, 1, 5);
        LocalDate to = LocalDate.of(2026, 1, 9);
        // 1: 期末 60% doing，期末之后才做到 100% —— 本周期应记「进行中」
        insertItem(1L, 7L, "done", 100, LocalDate.of(2026, 1, 20), from, to);
        insertUpdate(101L, 1L, to, 60, "doing");
        insertUpdate(102L, 1L, LocalDate.of(2026, 1, 20), 100, "done");
        // 2: 只有期末之后的流水（补记上周排期的任务）—— 期末尚未启动，只能算「待办」
        insertItem(2L, 7L, "done", 100, LocalDate.of(2026, 1, 20), from, to);
        insertUpdate(201L, 2L, LocalDate.of(2026, 1, 20), 100, "done");
        // 3: 完全没有流水的存量条目 —— 唯一允许回退主表当前值的情形
        insertItem(3L, 7L, "done", 100, LocalDate.of(2026, 1, 20), from, to);
        // 4: 期末之后才取消 —— 本周期仍是「进行中」，不得进「已取消」
        insertItem(4L, 7L, "cancelled", 40, LocalDate.of(2026, 1, 20), from, to);
        insertUpdate(401L, 4L, to, 40, "doing");
        insertUpdate(402L, 4L, LocalDate.of(2026, 1, 20), 40, "cancelled");
        // 5: 期末当天就是取消 —— 只有「已取消」档能捞到
        insertItem(5L, 7L, "cancelled", 40, LocalDate.of(2026, 1, 20), from, to);
        insertUpdate(501L, 5L, to, 40, "cancelled");
        // 6: 期内零更新，沿用期前最后一笔 —— 与进度列的「往期快照」同口径
        insertItem(6L, 7L, "doing", 80, LocalDate.of(2026, 1, 2), from, to);
        insertUpdate(601L, 6L, LocalDate.of(2026, 1, 2), 80, "doing");
        // 7: 未排期条目在带区间时整体不可见（区间语义就是「只看已排期」），
        //     所以「计划中」档在历史区间里必然为空，这里一并钉住
        insertItem(7L, 7L, "doing", 50, LocalDate.of(2026, 1, 20), null, null);

        assertThat(idsWithStatus(from, to, to, "done")).containsExactly(3L);
        assertThat(idsWithStatus(from, to, to, "doing")).containsExactlyInAnyOrder(1L, 4L, 6L);
        assertThat(idsWithStatus(from, to, to, "todo")).containsExactly(2L);
        assertThat(idsWithStatus(from, to, to, "cancelled")).containsExactly(5L);
        assertThat(idsWithStatus(from, to, to, "plan")).isEmpty();
        assertThat(idsWithStatus(from, to, to, null)).containsExactlyInAnyOrder(1L, 2L, 3L, 4L, 5L, 6L);
        // 总数必须与列表同一口径：否则界面会念出「已载入 3 / 当前口径 1」这种自相矛盾的数字
        assertThat(countWithStatus(from, to, to, "doing")).isEqualTo(3);
        assertThat(countWithStatus(from, to, to, "done")).isEqualTo(1);
        assertThat(countWithStatus(from, to, to, null)).isEqualTo(6);
    }

    /**
     * 快照止点为空时，筛选必须跟着退回当前值。
     *
     * <p>这不是凑分支：{@code CpmProgressSnapshots.select} 在区间止点晚于业务今天时给的就是
     * live（不能算出一个尚未发生的状态）。若 SQL 继续按 {@code rangeTo} 取快照，
     * 查「本周至下周」时就会出现「列上写着已完成、筛档算进行中」。
     */
    @Test
    @DisplayName("快照止点为空时筛选退回当前值，与进度列的 live 口径一致")
    void nullSnapshotPointFallsBackToLiveValue() {
        LocalDate from = LocalDate.of(2026, 11, 30);
        LocalDate to = LocalDate.of(2026, 12, 6);
        insertItem(1L, 7L, "done", 100, LocalDate.of(2026, 11, 27), LocalDate.of(2026, 11, 30), to);
        insertUpdate(301L, 1L, LocalDate.of(2026, 11, 20), 40, "doing");

        // 服务层判定期末尚未发生→ snapshotTo=null → 按当前值分档
        assertThat(idsWithStatus(from, to, null, "done")).containsExactly(1L);
        assertThat(idsWithStatus(from, to, null, "doing")).isEmpty();
        // 同一区间一旦按快照止点算，它就回到「进行中」——两边的分界只能由服务层定
        assertThat(idsWithStatus(from, to, LocalDate.of(2026, 11, 26), "done")).isEmpty();
        assertThat(idsWithStatus(from, to, LocalDate.of(2026, 11, 26), "doing")).containsExactly(1L);
    }

    @Test
    @DisplayName("归档游标按日期 + id 续读，不重复也不遗漏")
    void archiveCursorDoesNotRepeatOrSkipRows() {
        LocalDate windowStart = LocalDate.of(2025, 11, 27);
        LocalDate date = LocalDate.of(2025, 1, 1);
        insertItem(1L, 7L, "done", 100, LocalDate.of(2024, 1, 1), date);
        insertItem(2L, 7L, "done", 100, LocalDate.of(2024, 1, 1), date);
        insertItem(3L, 7L, "done", 100, LocalDate.of(2024, 1, 1), date);

        var first = itemMapper.listLedgerArchive(7L, windowStart, null, null,
                null, null, null, null, 2);
        var second = itemMapper.listLedgerArchive(7L, windowStart, date, first.get(1).getId(),
                null, null, null, null, 2);

        assertThat(first).extracting(item -> item.getId()).containsExactly(3L, 2L);
        assertThat(second).extracting(item -> item.getId()).containsExactly(1L);
    }

    @Test
    @DisplayName("快照边界查询只返回本人载入任务，且同日取 id 最大的一笔")
    void snapshotBoundaryRespectsOwnershipAndSameDayTieBreak() {
        insertItem(1L, 7L, "doing", 80, LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 25));
        insertItem(2L, 8L, "doing", 90, LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 25));
        insertUpdate(10L, 1L, LocalDate.of(2026, 11, 1), 20);
        insertUpdate(11L, 1L, LocalDate.of(2026, 11, 20), 60);
        insertUpdate(12L, 1L, LocalDate.of(2026, 11, 20), 70);
        insertUpdate(13L, 1L, LocalDate.of(2026, 11, 25), 80);
        insertUpdate(14L, 2L, LocalDate.of(2026, 11, 25), 90);

        var latest = updateMapper.listLatestPerItem(7L, List.of(1L), null);
        var atBoundary = updateMapper.listLatestPerItem(7L, List.of(1L), LocalDate.of(2026, 11, 20));

        assertThat(latest).singleElement().satisfies(row -> {
            assertThat(row.getId()).isEqualTo(13L);
            assertThat(row.getProgress()).isEqualTo(80);
        });
        assertThat(atBoundary).singleElement().satisfies(row -> {
            assertThat(row.getId()).isEqualTo(12L);
            assertThat(row.getProgress()).isEqualTo(70);
        });
    }

    private List<Long> idsWithStatus(LocalDate from, LocalDate to, LocalDate snapshotTo, String status) {
        return itemMapper.listLedgerWindow(7L, LocalDate.of(2025, 11, 27), from, to, snapshotTo,
                null, status, null, null, 100).stream().map(item -> item.getId()).toList();
    }

    private int countWithStatus(LocalDate from, LocalDate to, LocalDate snapshotTo, String status) {
        return itemMapper.countLedgerWindow(7L, LocalDate.of(2025, 11, 27), from, to, snapshotTo,
                null, status, null, null);
    }

    private void insertItem(long id, long userId, String status, int progress,
                            LocalDate updatedAt, LocalDate planStart) {
        insertItem(id, userId, status, progress, updatedAt, planStart, planStart);
    }

    private void insertItem(long id, long userId, String status, int progress,
                            LocalDate updatedAt, LocalDate planStart, LocalDate planEnd) {
        var sql = """
                INSERT INTO biz_cpm_item
                  (id,user_id,deleted,title,status,progress,updated_at,plan_start,plan_end,work_date,plan_type,follow_up)
                VALUES (?,?,0,?,?,?,?,?,?,?, 'planned',0)
                """;
        try (var ps = session.getConnection().prepareStatement(sql)) {
            ps.setLong(1, id);
            ps.setLong(2, userId);
            ps.setString(3, "item-" + id);
            ps.setString(4, status);
            ps.setInt(5, progress);
            ps.setDate(6, java.sql.Date.valueOf(updatedAt));
            setDate(ps, 7, planStart);
            setDate(ps, 8, planEnd);
            ps.setDate(9, java.sql.Date.valueOf(planStart == null ? updatedAt : planStart));
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static void setDate(java.sql.PreparedStatement ps, int index, LocalDate value) throws Exception {
        if (value == null) {
            ps.setNull(index, java.sql.Types.DATE);
        } else {
            ps.setDate(index, java.sql.Date.valueOf(value));
        }
    }

    private void insertUpdate(long id, long itemId, LocalDate date, int progress) {
        insertUpdate(id, itemId, date, progress, "doing");
    }

    private void insertUpdate(long id, long itemId, LocalDate date, int progress, String status) {
        try (var ps = session.getConnection().prepareStatement(
                "INSERT INTO biz_cpm_item_update (id,item_id,update_date,progress,status) VALUES (?,?,?,?,?)")) {
            ps.setLong(1, id);
            ps.setLong(2, itemId);
            ps.setDate(3, java.sql.Date.valueOf(date));
            ps.setInt(4, progress);
            ps.setString(5, status);
            ps.executeUpdate();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
