/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.Annotation;
import com.mftb.admin.dto.DocPrdBookDTO.AnnotationCreate;
import com.mftb.admin.dto.DocPrdBookDTO.Reply;
import com.mftb.admin.dto.DocPrdBookDTO.ReplyCreate;
import com.mftb.admin.dto.DocPrdBookDTO.Segment;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 划线批注：锚点、评论、点赞、回复。
 *
 * <p>核心校验：segments 里的每个偏移都必须落在该版本真实存在的文本块上且不超过块长度。
 * 批注是「按字符偏移锚定」的位置敏感数据，写进去一个越界偏移，阅读页的切分就会把
 * &lt;mark&gt; 打在错误的位置上，且随着版本快照一起永久固化——所以校验放在创建侧而不是渲染侧兜。
 * <p>删除权限：作者本人可删自己的批注；持有 edit 的人可清理任意批注（文档下线/合规处置场景）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DocPrdAnnotationService {

    private static final int MAX_SEGMENTS = 64;

    private final DocPrdBookStore store;
    private final DocNativeAccess access;
    private final ObjectMapper mapper;

    public List<Annotation> list(String versionKey) {
        access.menu("doc-prd-library", "view");
        VersionRow version = store.versionByKey(versionKey);
        long me = access.actor();
        List<Holder> holders = store.jdbc().query(
                "SELECT a.id,a.segments_json,a.quote,a.content,a.author_name,a.created_at,a.resolved,a.state_version,"
                        + "(SELECT COUNT(*) FROM doc_prd_annotation_like l WHERE l.annotation_id=a.id) AS like_count,"
                        + "EXISTS(SELECT 1 FROM doc_prd_annotation_like l WHERE l.annotation_id=a.id AND l.user_id=?) AS liked "
                        + "FROM doc_prd_annotation a WHERE a.version_id=? ORDER BY a.id",
                (rs, i) -> new Holder(rs.getLong("id"), rs.getString("segments_json"), rs.getString("quote"),
                        rs.getString("content"), rs.getString("author_name"),
                        DocPrdBookStore.formatTs(rs.getTimestamp("created_at").toLocalDateTime()),
                        rs.getInt("like_count"), rs.getInt("liked") == 1,
                        rs.getInt("resolved") == 1, rs.getInt("state_version")),
                me, version.id());
        if (holders.isEmpty()) return List.of();
        Map<Long, List<String>> likes = new HashMap<>();
        Map<Long, List<Reply>> replies = new HashMap<>();
        String ids = String.join(",", holders.stream().map(h -> "?").toList());
        Object[] args = holders.stream().map(h -> h.id).toArray();
        store.jdbc().query("SELECT annotation_id,user_name FROM doc_prd_annotation_like WHERE annotation_id IN ("
                        + ids + ") ORDER BY annotation_id,created_at",
                rs -> {
                    likes.computeIfAbsent(rs.getLong("annotation_id"), k -> new ArrayList<>())
                            .add(rs.getString("user_name"));
                },
                args);
        store.jdbc().query("SELECT r.id,r.annotation_id,r.user_name,r.content,r.created_at,r.is_author "
                        + "FROM doc_prd_annotation_reply r WHERE r.annotation_id IN (" + ids + ") ORDER BY r.annotation_id,r.id",
                rs -> {
                    replies.computeIfAbsent(rs.getLong("annotation_id"), k -> new ArrayList<>())
                            .add(new Reply(rs.getLong("id"), rs.getString("user_name"), rs.getString("content"),
                                    DocPrdBookStore.formatTs(rs.getTimestamp("created_at").toLocalDateTime()),
                                    rs.getInt("is_author") == 1));
                },
                args);
        List<Annotation> out = new ArrayList<>();
        for (Holder h : holders) {
            out.add(new Annotation(h.id, version.key(), readSegments(h.segmentsJson), h.quote, h.content,
                    h.author, h.createdAt, likes.getOrDefault(h.id, List.of()), h.liked, h.likeCount,
                    replies.getOrDefault(h.id, List.of()), h.resolved, h.stateVersion));
        }
        return out;
    }

    @Transactional
    public Annotation create(String versionKey, AnnotationCreate body) {
        SysUser user = writable();
        VersionRow version = store.versionByKey(versionKey);
        // 锁版本行：与草稿保存（同样锁版本行并校验批注锚点）串行化，避免「保存改字」与「新建批注」交错
        store.jdbc().queryForList("SELECT id FROM doc_prd_version WHERE id=? FOR UPDATE", Long.class, version.id());
        List<Segment> segments = validateSegments(version, body.segments());
        String quote = clamp(body.quote(), 1000);
        String comment = body.comment().trim();
        if (comment.isEmpty()) throw new BusinessException(400, "批注內容不能為空");
        try {
            long id = store.insert("INSERT INTO doc_prd_annotation(version_id,segments_json,quote,content,"
                            + "author_user_id,author_name) VALUES(?,?,?,?,?,?)",
                    version.id(), writeSegments(segments), quote, comment, user.getId(), DocPrdBookStore.name(user));
            store.audit("annotation", id, user, "CREATE", "版本 " + version.version() + " 劃線 " + segments.size() + " 段");
            return new Annotation(id, version.key(), segments, quote, comment, DocPrdBookStore.name(user),
                    DocPrdBookStore.formatTs(LocalDateTime.now()), List.of(), false, 0, List.of(), false, 0);
        } catch (org.springframework.dao.DataIntegrityViolationException e) {
            // 段数/长度由 DB CHECK 兜底，这里翻成人话而不是 500
            throw new BusinessException(400, "批注內容過長或劃線段數過多");
        }
    }

    @Transactional
    public void delete(long annotationId) {
        SysUser user = access.user();
        access.menu("doc-prd-library", "view");
        access.human();
        Owner owner = requireOwner(annotationId);
        boolean manager = access.hasMenu("doc-prd-library", "edit");
        if (!manager && (owner.userId() == null || owner.userId() != user.getId())) DocNativeAccess.deny();
        store.jdbc().update("DELETE FROM doc_prd_annotation WHERE id=?", annotationId);
        store.audit("annotation", annotationId, user, "DELETE", manager ? "管理清理" : "作者自刪");
    }

    /** 点赞是服务端 toggle：重复提交天然幂等，不依赖前端「先判断再点」。 */
    @Transactional
    public boolean toggleLike(long annotationId) {
        access.menu("doc-prd-library", "view");
        access.human();
        SysUser user = access.user();
        requireOwner(annotationId);
        int removed = store.jdbc().update("DELETE FROM doc_prd_annotation_like WHERE annotation_id=? AND user_id=?",
                annotationId, user.getId());
        if (removed == 0) {
            store.jdbc().update("INSERT INTO doc_prd_annotation_like(annotation_id,user_id,user_name) VALUES(?,?,?)",
                    annotationId, user.getId(), DocPrdBookStore.name(user));
        }
        return removed == 0;
    }

    @Transactional
    public Reply reply(long annotationId, ReplyCreate body) {
        access.menu("doc-prd-library", "view");
        access.human();
        SysUser user = access.user();
        Owner owner = requireOwner(annotationId);
        String text = body.text().trim();
        if (text.isEmpty()) throw new BusinessException(400, "回覆內容不能為空");
        if (text.length() > 2000) throw new BusinessException(400, "回覆內容過長（上限 2000 字）");
        // isAuthor 由服务端比对版本作者，前端传什么都不作数
        boolean isAuthor = owner.versionAuthorUserId() != null && owner.versionAuthorUserId() == user.getId();
        long id = store.insert("INSERT INTO doc_prd_annotation_reply(annotation_id,user_id,user_name,content,is_author) "
                        + "VALUES(?,?,?,?,?)",
                annotationId, user.getId(), DocPrdBookStore.name(user), text, isAuthor ? 1 : 0);
        return new Reply(id, DocPrdBookStore.name(user), text,
                DocPrdBookStore.formatTs(LocalDateTime.now()), isAuthor);
    }

    /* ────────────────── 内部 ────────────────── */

    /** 解决/重开批注：文档作者或 edit 权限者可执行；显式 PUT 状态而非 toggle。 */
    @Transactional
    public void resolve(long annotationId, boolean resolved, int expectedVersion) {
        access.menu("doc-prd-library", "view");
        access.human();
        SysUser user = access.user();
        Owner owner = requireOwner(annotationId);
        boolean manager = access.hasMenu("doc-prd-library", "edit");
        boolean versionAuthor = owner.versionAuthorUserId() != null && owner.versionAuthorUserId().equals(user.getId());
        if (!manager && !versionAuthor) DocNativeAccess.deny();
        int rows = store.jdbc().update("UPDATE doc_prd_annotation SET resolved=?, resolved_by=?, resolved_at=NOW(), state_version=state_version+1 "
                        + "WHERE id=? AND state_version=?", resolved ? 1 : 0, user.getId(), annotationId, expectedVersion);
        if (rows == 0) throw new BusinessException(409, "批注状态已变更，请重新载入后重试");
        store.audit("annotation", annotationId, user, resolved ? "RESOLVE" : "REOPEN", resolved ? "标记已解决" : "重新开启");
    }

    private SysUser writable() {
        access.menu("doc-prd-library", "edit");
        access.human();
        return access.user();
    }

    private Owner requireOwner(long annotationId) {
        List<Owner> rows = store.jdbc().query(
                "SELECT a.id,a.author_user_id,v.author_user_id AS version_author_user_id FROM doc_prd_annotation a "
                        + "JOIN doc_prd_version v ON v.id=a.version_id AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " WHERE a.id=?",
                (rs, i) -> new Owner(rs.getLong("id"),
                        rs.getObject("author_user_id") == null ? null : rs.getLong("author_user_id"),
                        rs.getObject("version_author_user_id") == null ? null : rs.getLong("version_author_user_id")),
                annotationId);
        if (rows.isEmpty()) throw new BusinessException(404, "批注不存在");
        return rows.get(0);
    }

    /** 逐段核对到该版本的真实块文本上：块必须存在、必须是文本块、偏移必须落在长度内。 */
    private List<Segment> validateSegments(VersionRow version, List<Segment> input) {
        if (input == null || input.isEmpty()) throw new BusinessException(400, "缺少劃線區間");
        if (input.size() > MAX_SEGMENTS) throw new BusinessException(400, "劃線段數過多（上限 " + MAX_SEGMENTS + " 段）");
        Map<String, String> texts = blockTexts(version);
        List<Segment> out = new ArrayList<>();
        for (Segment segment : input) {
            if (segment == null) throw new BusinessException(400, "劃線區間格式錯誤");
            String blockId = segment.blockId();
            if (blockId == null || blockId.isBlank() || blockId.length() > 64) {
                throw new BusinessException(400, "劃線目標塊編號不合法");
            }
            String text = texts.get(blockId);
            if (text == null) throw new BusinessException(400, "劃線目標段落不存在或已被刪除");
            if (segment.start() < 0 || segment.end() <= segment.start() || segment.end() > text.length()) {
                throw new BusinessException(400, "劃線區間超出正文長度");
            }
            out.add(new Segment(blockId, segment.start(), segment.end()));
        }
        return out;
    }

    private Map<String, String> blockTexts(VersionRow version) {
        Map<String, String> texts = new HashMap<>();
        try {
            JsonNode sections = mapper.readTree(version.contentJson() == null ? "[]" : version.contentJson());
            for (JsonNode section : sections) {
                JsonNode blocks = section.get("blocks");
                if (blocks == null || !blocks.isArray()) continue;
                for (JsonNode block : blocks) {
                    String type = block.path("type").asText("");
                    // 表格与图片没有可划选的纯文本口径
                    if ("table".equals(type) || "image".equals(type)) continue;
                    texts.put(block.path("id").asText(""), block.path("text").asText(""));
                }
            }
        } catch (Exception e) {
            throw new BusinessException(500, "正文資料已損壞，請聯繫管理員");
        }
        return texts;
    }

    private String writeSegments(List<Segment> segments) {
        try {
            return mapper.writeValueAsString(segments);
        } catch (Exception e) {
            throw new BusinessException(500, "批注寫入失敗");
        }
    }

    private List<Segment> readSegments(String json) {
        try {
            List<Segment> out = new ArrayList<>();
            for (JsonNode node : mapper.readTree(json)) {
                out.add(new Segment(node.path("blockId").asText(""), node.path("start").asInt(), node.path("end").asInt()));
            }
            return out;
        } catch (Exception e) {
            return List.of();
        }
    }

    private static String clamp(String value, int max) {
        if (value == null) return "";
        return value.length() <= max ? value : value.substring(0, max);
    }

    private record Holder(long id, String segmentsJson, String quote, String content, String author,
                          String createdAt, int likeCount, boolean liked, boolean resolved, int stateVersion) {}

    /** versionAuthorUserId 由 SQL 第二列提供（别名区分，避免与批注作者同名列冲突）。 */
    private record Owner(long id, Long userId, Long versionAuthorUserId) {}
}
