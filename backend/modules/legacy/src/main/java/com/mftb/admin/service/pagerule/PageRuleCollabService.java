/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.pagerule;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * 页面级规则说明的协作能力：划线批注（点赞 / 回复 / 解决）、阅读进度、浏览记录。
 *
 * <p><b>权限口径</b>：批注是「看得到就能参与」的协作功能，因此批注读写都只要求
 * 该页面的读权限（由 {@link PageRuleAccess#canRead} 统一裁决：有归属菜单按菜单 view，
 * 无归属菜单回落到平台权限点 page-rule-note:view）；删除与标记已解决额外允许
 * {@code page-rule-note:edit} 持有者（与文档库口径一致：作者本人或管理者）。
 * 归属菜单一律由 pageKey 反查后落库，不信任前端。
 *
 * <p>进度与浏览是纯体验数据，写失败不应打断阅读 —— 但仍做权限校验，避免无权限者借接口写脏数据。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PageRuleCollabService {

    private static final int VIEW_DEDUP_SECONDS = 300;

    private final JdbcTemplate jdbc;
    private final PageRuleStore store;
    private final OperatorResolver operators;
    private final PermissionService permissions;
    private final ObjectMapper mapper;

    public record ReplyView(long id, String author, String text, String createdAt, boolean isAuthor) {}

    public record AnnotationView(long id, JsonNode segments, String quote, String comment, String author,
                                 String createdAt, List<String> likes, boolean liked,
                                 List<ReplyView> replies, boolean resolved, int stateVersion) {}

    public record ViewRecord(String name, String empId, String viewedAt) {}

    public record ViewPage(int total, List<ViewRecord> records) {}

    /* ────────────────── 批注 ────────────────── */

    public List<AnnotationView> listAnnotations(String pageKey) {
        PageRuleStore.NoteRow note = requireReadable(pageKey);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id,segments_json,quote,content,author_name,created_at,resolved,state_version "
                        + "FROM page_rule_annotation WHERE note_id=? ORDER BY id", note.id());
        SysUser user = requireUser();
        List<AnnotationView> result = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            long id = ((Number) row.get("id")).longValue();
            result.add(new AnnotationView(id, readJson(String.valueOf(row.get("segments_json"))),
                    (String) row.get("quote"), (String) row.get("content"), (String) row.get("author_name"),
                    PageRuleStore.formatTs(((java.sql.Timestamp) row.get("created_at")).toLocalDateTime()),
                    likesOf(id), likedBy(id, user.getId()), repliesOf(id),
                    ((Number) row.get("resolved")).intValue() == 1, ((Number) row.get("state_version")).intValue()));
        }
        return result;
    }

    @Transactional
    public AnnotationView createAnnotation(String pageKey, JsonNode segments, String quote, String comment) {
        PageRuleStore.NoteRow note = requireReadable(pageKey);
        SysUser user = requireUser();
        if (segments == null || !segments.isArray() || segments.isEmpty()) {
            throw new BusinessException(400, "批注必須錨定到正文內容");
        }
        if (comment == null || comment.isBlank()) throw new BusinessException(400, "請寫下你的批注");
        if (comment.length() > 4000) throw new BusinessException(400, "批注內容過長");
        String author = user.getName() == null ? user.getUsername() : user.getName();
        jdbc.update("INSERT INTO page_rule_annotation (note_id,segments_json,quote,content,author_user_id,author_name) "
                        + "VALUES (?,?,?,?,?,?)",
                note.id(), writeJson(segments), quote == null ? "" : quote, comment.trim(), user.getId(), author);
        Long id = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
        if (id == null) throw new IllegalStateException("批注建档失敗：未取得主鍵");
        return listAnnotations(pageKey).stream().filter(item -> item.id() == id).findFirst()
                .orElseThrow(() -> new IllegalStateException("批注建档後讀取失敗"));
    }

    @Transactional
    public void deleteAnnotation(long annotationId) {
        SysUser user = requireUser();
        Map<String, Object> row = requireAnnotation(annotationId);
        if (!isOwner(row, user) && !canEdit(user)) {
            throw new BusinessException(403, "僅作者本人或管理者可刪除批注");
        }
        // 点赞与回复随外键 CASCADE 一并删除
        jdbc.update("DELETE FROM page_rule_annotation WHERE id=?", annotationId);
    }

    /** 点赞 / 取消：服务端 toggle，重复提交幂等 */
    @Transactional
    public boolean toggleLike(long annotationId) {
        SysUser user = requireUser();
        requireReadableByNoteId(annotationId);
        Integer exists = jdbc.queryForObject(
                "SELECT COUNT(*) FROM page_rule_annotation_like WHERE annotation_id=? AND user_id=?",
                Integer.class, annotationId, user.getId());
        if (exists != null && exists > 0) {
            jdbc.update("DELETE FROM page_rule_annotation_like WHERE annotation_id=? AND user_id=?", annotationId, user.getId());
            return false;
        }
        jdbc.update("INSERT INTO page_rule_annotation_like (annotation_id,user_id,user_name) VALUES (?,?,?)",
                annotationId, user.getId(), user.getName() == null ? user.getUsername() : user.getName());
        return true;
    }

    @Transactional
    public void reply(long annotationId, String text) {
        SysUser user = requireUser();
        PageRuleStore.NoteRow note = requireReadableByNoteId(annotationId);
        if (text == null || text.isBlank()) throw new BusinessException(400, "請填寫回覆內容");
        if (text.length() > 2000) throw new BusinessException(400, "回覆內容過長");
        // 是否「规则说明作者」由服务端比对，绝不信任前端传值
        boolean isAuthor = user.getName() != null && user.getName().equals(note.updatedBy());
        jdbc.update("INSERT INTO page_rule_annotation_reply (annotation_id,user_id,user_name,content,is_author) "
                        + "VALUES (?,?,?,?,?)",
                annotationId, user.getId(), user.getName() == null ? user.getUsername() : user.getName(),
                text.trim(), isAuthor ? 1 : 0);
    }

    /** 解决 / 重开：作者本人或管理者，带并发版本防旧请求覆盖 */
    @Transactional
    public void resolve(long annotationId, boolean resolved, int stateVersion) {
        SysUser user = requireUser();
        Map<String, Object> row = requireAnnotation(annotationId);
        if (!isOwner(row, user) && !canEdit(user)) {
            throw new BusinessException(403, "僅作者本人或管理者可變更批注狀態");
        }
        int updated = jdbc.update(
                "UPDATE page_rule_annotation SET resolved=?, state_version=state_version+1 WHERE id=? AND state_version=?",
                resolved ? 1 : 0, annotationId, stateVersion);
        if (updated == 0) throw new BusinessException(409, "批注狀態已被他人更新，請重新載入");
    }

    /* ────────────────── 阅读进度 ────────────────── */

    @Transactional
    public void saveProgress(String pageKey, int pageIndex, Integer totalPages, String anchorJson, String contentRevision) {
        PageRuleStore.NoteRow note = requireReadable(pageKey);
        SysUser user = requireUser();
        if (pageIndex < 0) throw new BusinessException(400, "頁碼非法");
        double percent = totalPages == null || totalPages <= 0 ? 0
                : Math.min(100, Math.round((pageIndex + 1) * 1000.0 / totalPages) / 10.0);
        // 百分比由服务端按页序推算，不接受前端传值
        jdbc.update("INSERT INTO page_rule_reading_progress (user_id,note_id,page_index,total_pages,percent,anchor_json,content_revision) "
                        + "VALUES (?,?,?,?,?,?,?) "
                        + "ON DUPLICATE KEY UPDATE page_index=VALUES(page_index), total_pages=VALUES(total_pages), "
                        + "percent=VALUES(percent), anchor_json=VALUES(anchor_json), content_revision=VALUES(content_revision)",
                user.getId(), note.id(), pageIndex, totalPages, percent,
                anchorJson == null ? null : anchorJson.substring(0, Math.min(anchorJson.length(), 2000)),
                contentRevision);
    }

    /* ────────────────── 浏览记录 ────────────────── */

    /** 记录一次浏览：服务端 5 分钟窗口去重，返回累计次数 */
    @Transactional
    public int recordView(String pageKey) {
        PageRuleStore.NoteRow note = requireReadable(pageKey);
        SysUser user = requireUser();
        Integer recent = jdbc.queryForObject(
                "SELECT COUNT(*) FROM page_rule_view WHERE note_id=? AND user_id=? "
                        + "AND viewed_at >= DATE_SUB(NOW(), INTERVAL ? SECOND)",
                Integer.class, note.id(), user.getId(), VIEW_DEDUP_SECONDS);
        if (recent == null || recent == 0) {
            jdbc.update("INSERT INTO page_rule_view (note_id,user_id,user_name,emp_id) VALUES (?,?,?,?)",
                    note.id(), user.getId(), user.getName() == null ? user.getUsername() : user.getName(),
                    user.getEmpId() == null ? "" : user.getEmpId());
        }
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM page_rule_view WHERE note_id=?", Integer.class, note.id());
        return total == null ? 0 : total;
    }

    public ViewPage views(String pageKey, int page, int pageSize) {
        PageRuleStore.NoteRow note = requireReadable(pageKey);
        int safePage = Math.max(1, page);
        int safeSize = Math.min(100, Math.max(1, pageSize));
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM page_rule_view WHERE note_id=?", Integer.class, note.id());
        List<ViewRecord> records = jdbc.query(
                "SELECT user_name,emp_id,viewed_at FROM page_rule_view WHERE note_id=? "
                        + "ORDER BY viewed_at DESC, id DESC LIMIT ? OFFSET ?",
                (rs, i) -> new ViewRecord(rs.getString("user_name"), rs.getString("emp_id"),
                        PageRuleStore.formatTs(rs.getTimestamp("viewed_at").toLocalDateTime())),
                note.id(), safeSize, (safePage - 1) * safeSize);
        return new ViewPage(total == null ? 0 : total, records);
    }

    /* ────────────────── 内部 ────────────────── */

    private SysUser requireUser() {
        SysUser user = operators.currentUser();
        if (user == null) throw new BusinessException(401, "請先登入");
        return user;
    }

    private boolean canEdit(SysUser user) {
        return permissions.hasPermission(user, PageRuleService.EDIT_MENU_KEY, PageRuleService.EDIT_ACTION);
    }

    /** 读权限：规则说明存在 + 持有归属菜单 view */
    private PageRuleStore.NoteRow requireReadable(String pageKey) {
        SysUser user = requireUser();
        PageRuleStore.NoteRow note = store.findByPageKey(pageKey);
        if (note == null) throw new BusinessException(404, "該頁面尚未填寫規則說明");
        if (!PageRuleAccess.canRead(permissions, user, note.menuKey())) {
            throw new BusinessException(403, "無權查看該頁面的規則說明");
        }
        return note;
    }

    private PageRuleStore.NoteRow requireReadableByNoteId(long annotationId) {
        Long noteId = jdbc.queryForObject("SELECT note_id FROM page_rule_annotation WHERE id=?", Long.class, annotationId);
        if (noteId == null) throw new BusinessException(404, "批注不存在");
        String pageKey = jdbc.queryForObject("SELECT page_key FROM page_rule_note WHERE id=?", String.class, noteId);
        if (pageKey == null) throw new BusinessException(404, "批注所屬規則說明不存在");
        return requireReadable(pageKey);
    }

    private Map<String, Object> requireAnnotation(long annotationId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id,author_user_id,state_version FROM page_rule_annotation WHERE id=?", annotationId);
        if (rows.isEmpty()) throw new BusinessException(404, "批注不存在");
        return rows.get(0);
    }

    private boolean isOwner(Map<String, Object> row, SysUser user) {
        Object owner = row.get("author_user_id");
        return owner instanceof Number number && number.longValue() == user.getId();
    }

    private List<String> likesOf(long annotationId) {
        return jdbc.queryForList("SELECT user_name FROM page_rule_annotation_like WHERE annotation_id=? ORDER BY created_at",
                String.class, annotationId);
    }

    private boolean likedBy(long annotationId, Long userId) {
        Integer count = jdbc.queryForObject(
                "SELECT COUNT(*) FROM page_rule_annotation_like WHERE annotation_id=? AND user_id=?",
                Integer.class, annotationId, userId);
        return count != null && count > 0;
    }

    private List<ReplyView> repliesOf(long annotationId) {
        return jdbc.query(
                "SELECT id,user_name,content,is_author,created_at FROM page_rule_annotation_reply "
                        + "WHERE annotation_id=? ORDER BY id",
                (rs, i) -> new ReplyView(rs.getLong("id"), rs.getString("user_name"), rs.getString("content"),
                        PageRuleStore.formatTs(rs.getTimestamp("created_at").toLocalDateTime()),
                        rs.getInt("is_author") == 1),
                annotationId);
    }

    private String writeJson(JsonNode node) {
        try {
            return mapper.writeValueAsString(node);
        } catch (Exception e) {
            throw new BusinessException(400, "批注錨點序列化失敗");
        }
    }

    private JsonNode readJson(String json) {
        try {
            return mapper.readTree(json == null ? "[]" : json);
        } catch (Exception e) {
            log.warn("批注锚点解析失败，返回空数组", e);
            return mapper.createArrayNode();
        }
    }
}
