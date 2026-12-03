/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.cpm;

import com.mftb.admin.dto.CpmDto;
import com.mftb.admin.dto.CpmWorklogDto;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 历史周期状态快照的端到端验收（真实 MySQL）。
 *
 * <p>为什么 H2 那份 {@code CpmWorklogCapacityMapperTest} 不够：它只证明脚本能被
 * H2 的 MySQL 兼容模式跑通，证明不了 MySQL 8 真的接受「CASE 里嵌 EXISTS + 带 LIMIT 的标量子查询」
 * 这种写法，也证明不了筛选 SQL 与 Java 侧 {@code CpmProgressSnapshots.stateSnapshot}
 * 算出来的是同一个状态。而 CI 里没有数据库，这道 SQL 一旦写错，只有用户点开历史周期才会炸。
 *
 * <p>所以这里把两件事一起钉住：
 * <ol>
 *   <li>SQL 在真实 MySQL 上可执行（跑不通就是 BadSqlGrammar，用例直接红）；</li>
 *   <li><b>筛选口径与状态列口径必须一致</b>——按某档筛出来的每一行，其 {@code periodState}
 *       都必须等于该档。分叉的表现不是报错，而是「筛已完成却看到待办」，界面上一眼就能看见，
 *       但没有任何异常会替你记下来。</li>
 * </ol>
 *
 * <p>夹具走 Service 建条目（享受真实的校验与主表缓存），再用 JDBC 回填排期日与
 * 指定日期的流水——{@code writeProgress} 只会写「今天」，而本用例要的正是
 * 「期末之后才发生」的流水，只能直接落库。清理按 marker 收口，开发库是共享的。
 */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "DB_URL", matches = ".+",
        disabledReason = "需要真实 MySQL；CI 无库时跳过，避免把网络数据库依赖塞进流水线")
class CpmWorklogLedgerIntegrationTest {

    /** 台账筛选支持的全部档位（{@code ledgerStatusOrThrow} 的白名单）：逐档复查就按这份走。 */
    private static final Set<String> ALL_BUCKETS = Set.of("todo", "doing", "done", "cancelled", "plan");

    @Autowired
    private CpmItemService itemService;
    @Autowired
    private CpmWorklogService worklogService;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private SysUserMapper sysUserMapper;

    private Long operatorId;
    private String marker;
    private LocalDate periodStart;
    private LocalDate periodEnd;
    private LocalDate afterEnd;
    private final List<Long> itemIds = new ArrayList<>();

    @BeforeEach
    void seedOperator() {
        SysUser admin = sysUserMapper.selectById(1L);
        assertNotNull(admin, "开发库缺少 id=1 管理员，无法构造操作人");
        operatorId = admin.getId();
        marker = "CPM-LEDGER-" + System.currentTimeMillis() % 100000000L;
        // 必须是「上一周或更早」：区间止点不早于本周期起点时，服务端会当成当期视图取当前值
        LocalDate twoWeeksAgo = LocalDate.now().minusWeeks(2);
        periodStart = twoWeeksAgo.minusDays(twoWeeksAgo.getDayOfWeek().getValue() - 1L);
        periodEnd = periodStart.plusDays(6);
        afterEnd = periodEnd.plusDays(5);
        asUser();
    }

    @AfterEach
    void removeFixture() {
        if (!itemIds.isEmpty()) {
            String placeholders = String.join(",", itemIds.stream().map(x -> "?").toList());
            jdbc.update("DELETE FROM biz_cpm_item_update WHERE item_id IN (" + placeholders + ")", itemIds.toArray());
            jdbc.update("DELETE FROM biz_cpm_time_entry WHERE item_id IN (" + placeholders + ")", itemIds.toArray());
        }
        jdbc.update("DELETE FROM biz_cpm_item WHERE user_id = ? AND title LIKE ?", operatorId, marker + "%");
        SecurityContextHolder.clearContext();
    }

    /* ==================== 1. 期末之后的完成/取消不算进本周期 ==================== */

    @Test
    @DisplayName("历史周期按期末快照分档：期末之后才完成或取消的任务留在原档，状态列与筛选完全一致")
    void historicalBucketsFollowPeriodEndSnapshot() {
        // 1 期末 60% doing，期末之后才做到 100% → 本周期算「进行中」
        long doneAfterPeriod = seed("期末后才完成", "done", 100,
                new String[][]{{periodEnd.toString(), "60", "doing"}, {afterEnd.toString(), "100", "done"}});
        // 2 只有期末之后的流水（补记上周排期）→ 期末那天还没启动，算「待办」而不是当前的「已完成」
        long startedLater = seed("期末后才有流水", "done", 100,
                new String[][]{{afterEnd.toString(), "100", "done"}});
        // 3 完全无流水的存量条目 → 唯一允许回退主表当前值，算「已完成」
        long noTrail = seed("存量无流水", "done", 100, new String[][]{});
        // 4 期末之后才取消 → 本周期仍是「进行中」，不得漏进「已取消」
        long cancelledLater = seed("期末后才取消", "cancelled", 40,
                new String[][]{{periodEnd.toString(), "40", "doing"}, {afterEnd.toString(), "40", "cancelled"}});
        // 5 期末当天就是取消 → 只有「已取消」档能捞到
        long cancelledAtEnd = seed("期末已取消", "cancelled", 40,
                new String[][]{{periodEnd.toString(), "40", "cancelled"}});
        // 6 期内零更新、沿用期前最后一笔 → 与进度列的「往期快照」同口径
        long staleCarryOver = seed("沿用期前快照", "doing", 80,
                new String[][]{{periodStart.minusDays(3).toString(), "80", "doing"}});

        assertEquals(List.of(noTrail), bucket("done"));
        assertEquals(List.of(doneAfterPeriod, cancelledLater, staleCarryOver).stream().sorted().toList(),
                bucket("doing"));
        assertEquals(List.of(startedLater), bucket("todo"));
        assertEquals(List.of(cancelledAtEnd), bucket("cancelled"));
        // 带区间就是「只看已排期」，未排期档必然为空——这里没有未排期夹具，断的是别档误入
        assertEquals(List.of(), bucket("plan"));

        List<Long> all = bucket(null);
        assertEquals(6, all.size(), "六条夹具都应出现在不限档的台账里: " + all);
        assertEquals(6, tasks(worklogService.ledger(periodStart.toString(), periodEnd.toString(), null, "all", null, null))
                .stream().filter(this::isFixture).count(),
                "status=all 与不传 status 必须是同一口径，否则统计卡与列表会各说一套");
    }

    /* ==================== 2. 筛选集合与状态列不得分叉 ==================== */

    @Test
    @DisplayName("逐档复查：每档筛出的 id 集合必须等于不限档里 periodState 同档的集合（含开发库既有数据）")
    void filterBucketsMatchDisplayedStateSet() {
        seed("口径一致性夹具", "done", 100,
                new String[][]{{periodEnd.toString(), "55", "doing"}, {afterEnd.toString(), "100", "done"}});

        Map<String, Set<Long>> displayed = new LinkedHashMap<>();
        for (CpmWorklogDto.TaskVO task : ledger(null)) {
            String state = task.getPeriodState();
            assertNotNull(state, "状态列不得为空: " + task.getTitle());
            assertTrue(ALL_BUCKETS.contains(state),
                    "状态列出现了筛选没有的档: " + state + " (" + task.getTitle() + ")");
            displayed.computeIfAbsent(state, k -> new LinkedHashSet<>()).add(task.getId());
        }
        // 每个方向都要成：筛出来的恰好是显示该档的那些行。分叉不会报错，只会让用户
        // 看到「筛完少数据」或「筛已完成却列着待办」，所以只能由断言拦。
        for (String bucket : ALL_BUCKETS) {
            Set<Long> expected = displayed.getOrDefault(bucket, Set.of());
            Set<Long> actual = new LinkedHashSet<>(ledger(bucket).stream()
                    .map(CpmWorklogDto.TaskVO::getId).toList());
            assertEquals(expected, actual, "档「" + bucket + "」的筛选结果与状态列不一致（只算一次台账，避开远端库 N+1）");
        }
    }

    /** 本次历史区间下的一趟台账读取（拍平到子任务）。 */
    private List<CpmWorklogDto.TaskVO> ledger(String status) {
        return tasks(worklogService.ledger(periodStart.toString(), periodEnd.toString(), null, status, null, null));
    }

    /* ==================== 夹具辅助 ==================== */

    /** @return 条目 id；status 传 null 表示不限档 */
    private List<Long> bucket(String status) {
        return ledger(status).stream().filter(this::isFixture).map(CpmWorklogDto.TaskVO::getId).sorted().toList();
    }

    /** 台账把子任务挂在分组下（含一个未分组虚拟组），断言时拍平即可。 */
    private static List<CpmWorklogDto.TaskVO> tasks(CpmWorklogDto.LedgerVO vo) {
        return vo.getGroups().stream().flatMap(group -> group.getTasks().stream()).toList();
    }

    private boolean isFixture(CpmWorklogDto.TaskVO task) {
        return task.getTitle() != null && task.getTitle().startsWith(marker);
    }

    private long seed(String suffix, String liveStatus, int liveProgress, String[][] trail) {
        CpmDto.ItemForm form = new CpmDto.ItemForm();
        form.setTitle(marker + " " + suffix);
        form.setStatus("todo");
        form.setProgress(0);
        form.setWorkDate(periodStart.toString());
        form.setSourceType("manual");
        long id = itemService.create(form).getId();
        itemIds.add(id);
        jdbc.update("UPDATE biz_cpm_item SET plan_start = ?, plan_end = ?, status = ?, progress = ? WHERE id = ?",
                periodStart, periodEnd, liveStatus, liveProgress, id);
        // Service.create 会随事务落一笔 work_date 当天的首流水（日视图「活跃」口径需要它），
        // 而本用例要精确控制流水落在期末之前还是之后——不先清掉，「无流水存量条目」也会多出一笔。
        jdbc.update("DELETE FROM biz_cpm_item_update WHERE item_id = ?", id);
        for (String[] row : trail) {
            jdbc.update("INSERT INTO biz_cpm_item_update (item_id, update_date, progress, status, note, created_by) "
                            + "VALUES (?, ?, ?, ?, ?, ?)",
                    id, LocalDate.parse(row[0]), Integer.parseInt(row[1]), row[2], "台账快照验收", marker);
        }
        return id;
    }

    private void asUser() {
        SysUser admin = sysUserMapper.selectById(operatorId);
        assertNotNull(admin, "开发库缺少操作人记录");
        var auth = new UsernamePasswordAuthenticationToken(
                admin.getUsername(), null, List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        auth.setDetails(admin);
        SecurityContextHolder.getContext().setAuthentication(auth);
    }
}
