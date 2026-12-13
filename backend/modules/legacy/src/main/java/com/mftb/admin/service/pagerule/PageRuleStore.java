/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.pagerule;

import com.mftb.admin.entity.SysUser;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.jdbc.support.KeyHolder;
import org.springframework.stereotype.Repository;

import java.sql.PreparedStatement;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 页面级规则说明主表的存取层。
 *
 * <p>刻意不与文档中心共用任何 Store：表、SQL、权限锚点全部独立，
 * 避免文档中心改结构时把规则说明一起拖下水。
 */
@Repository
@RequiredArgsConstructor
public class PageRuleStore {

    private static final String SOFT_DELETE_SENTINEL = "1970-01-01 00:00:00";

    private final JdbcTemplate jdbc;

    public record NoteRow(long id, String pageKey, String menuKey, String title, String summary,
                          String contentJson, int status, int rowVersion, String updatedBy,
                          LocalDateTime updatedAt) {}

    /** 读生效中的规则说明；不存在返回 null（由服务层决定是 404 还是新建） */
    public NoteRow findByPageKey(String pageKey) {
        List<NoteRow> rows = jdbc.query(
                "SELECT id,page_key,menu_key,title,summary,content_json,status,row_version,updated_by,updated_at "
                        + "FROM page_rule_note WHERE page_key=? AND status=1 AND deleted_at=?",
                (rs, i) -> new NoteRow(rs.getLong("id"), rs.getString("page_key"), rs.getString("menu_key"),
                        rs.getString("title"), rs.getString("summary"), rs.getString("content_json"),
                        rs.getInt("status"), rs.getInt("row_version"), rs.getString("updated_by"),
                        rs.getTimestamp("updated_at").toLocalDateTime()),
                pageKey, SOFT_DELETE_SENTINEL);
        return rows.isEmpty() ? null : rows.get(0);
    }

    public long insert(String pageKey, String menuKey, String title, String summary, String contentJson, String actor) {
        KeyHolder holder = new GeneratedKeyHolder();
        jdbc.update(connection -> {
            PreparedStatement ps = connection.prepareStatement(
                    "INSERT INTO page_rule_note (page_key,menu_key,title,summary,content_json,created_by,updated_by) "
                            + "VALUES (?,?,?,?,?,?,?)", Statement.RETURN_GENERATED_KEYS);
            ps.setString(1, pageKey);
            ps.setString(2, menuKey);
            ps.setString(3, title);
            ps.setString(4, summary);
            ps.setString(5, contentJson);
            ps.setString(6, actor);
            ps.setString(7, actor);
            return ps;
        }, holder);
        Number key = holder.getKey();
        if (key == null) throw new IllegalStateException("規則說明建檔失敗：未取得主鍵");
        return key.longValue();
    }

    /**
     * 乐观锁更新：rowVersion 不匹配时返回 0，由服务层转 409。
     * 不做「先查再改」的两步判断，避免并发下互相覆盖。
     */
    public int update(long id, String title, String summary, String contentJson, String actor, int expectedRowVersion) {
        return jdbc.update(
                "UPDATE page_rule_note SET title=?,summary=?,content_json=?,row_version=row_version+1,updated_by=? "
                        + "WHERE id=? AND row_version=? AND deleted_at=?",
                title, summary, contentJson, actor, id, expectedRowVersion, SOFT_DELETE_SENTINEL);
    }

    /** 追加式审计：只 INSERT，不 UPDATE/DELETE */
    public void audit(long noteId, String pageKey, SysUser actor, String action, String detail) {
        jdbc.update("INSERT INTO page_rule_audit (note_id,page_key,actor_user_id,actor_name,action,detail) "
                        + "VALUES (?,?,?,?,?,?)",
                noteId, pageKey, actor.getId(), actor.getName() == null ? actor.getUsername() : actor.getName(),
                action, detail);
    }

    /**
     * 由 pageKey 反查归属菜单，作为读权限的裁决锚点。
     *
     * <p>不能只按 sys_menu.path 匹配：本仓 316 个菜单里 206 个 path 为空
     * （ads 域 20 个菜单全部为 NULL），路由名只存在于 menu_key 与前端 pathToKey 的约定里。
     * 因此按「候选路由最长前缀」匹配：每个菜单的候选路由 = 显式 path 与 '/' + menu_key 两种形态，
     * pageKey 去掉 query 后取最长命中者。
     *
     * <p>用最长前缀而不是只比精确匹配，是为了让真正的子路径（/promotion-algorithm/list）
     * 归属到承载它的菜单 promotion-algorithm。/asset-loss 这类真实存在的菜单仍优先命中自己。
     *
     * <p>刻意不把 - / _ / . 当作归属边界：实测会误挂。反例是 /promotion-order-manage（銷售訂單）
     * 按连字符会被归到 promotion（推廣金管理，一个完全无关的财务菜单），把财务菜单的可见性
     * 当成广告订单规则的读权限。宁可让这类兄弟路由（/gift-add、/order-detail、/promotion-algorithm-add）
     * 解析不出锚点、由服务层回落到平台权限点 page-rule-note 裁决，也不能挂错菜单。
     *
     * <p>边界：只认 type 1/2（目录与菜单页）。按钮级权限点（type=3，如 page-rule-note 本身）
     * 不参与归属判定，免得把权限锚点当成页面归属菜单而绕过菜单可见性。
     */
    public String menuKeyOf(String pageKey) {
        if (pageKey == null || pageKey.isBlank()) return null;
        String path = pageKey.split("\\?")[0];
        if (path.isBlank() || "/".equals(path)) return null;
        String bestKey = null;
        int bestLen = 0;
        List<MenuRoute> rows = jdbc.query(
                "SELECT menu_key, path FROM sys_menu WHERE deleted=0 AND status=1 AND type IN (1,2)",
                (rs, i) -> new MenuRoute(rs.getString("menu_key"), rs.getString("path")));
        for (MenuRoute row : rows) {
            for (String route : candidateRoutes(row)) {
                if (route.length() <= bestLen || !owns(route, path)) continue;
                bestLen = route.length();
                bestKey = row.menuKey();
            }
        }
        return bestKey;
    }

    /** 菜单的候选路由形态：显式 path，以及与前端路由同名的「/ + menu_key」 */
    private static List<String> candidateRoutes(MenuRoute row) {
        List<String> routes = new ArrayList<>(2);
        if (row.path() != null && !row.path().isBlank()) routes.add(row.path());
        if (row.menuKey() != null && !row.menuKey().isBlank()) routes.add("/" + row.menuKey());
        return routes;
    }

    /** 归属判定：完全相等，或以 '/' 延续的真子路径（/promotion-algorithm/list） */
    private static boolean owns(String route, String path) {
        if (path.equals(route)) return true;
        return !route.endsWith("/") && path.startsWith(route + "/");
    }

    private record MenuRoute(String menuKey, String path) {}

    /** 最近更新时间文本：统一格式，避免前端各自格式化 */
    public static String formatTs(LocalDateTime time) {
        return time == null ? "" : time.toString().replace('T', ' ').substring(0, 16);
    }

    /** 仅用于测试与排障：确认表已就绪 */
    public boolean tableReady() {
        Long count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='page_rule_note'",
                Long.class);
        return count != null && count > 0;
    }

    /** 更新时间戳类型对齐（保留给后续扩展批量读取使用） */
    public Timestamp now() {
        return Timestamp.valueOf(LocalDateTime.now());
    }
}
