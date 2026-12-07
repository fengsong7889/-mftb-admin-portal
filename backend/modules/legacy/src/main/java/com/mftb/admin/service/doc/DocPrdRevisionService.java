/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.DraftSave;
import com.mftb.admin.dto.DocPrdBookDTO.StatusChange;
import com.mftb.admin.dto.DocPrdBookDTO.VersionDetail;
import com.mftb.admin.dto.DocPrdRevisionDTO.Comparison;
import com.mftb.admin.dto.DocPrdRevisionDTO.ContentSave;
import com.mftb.admin.dto.DocPrdRevisionDTO.Detail;
import com.mftb.admin.dto.DocPrdRevisionDTO.Meta;
import com.mftb.admin.dto.DocPrdRevisionDTO.Page;
import com.mftb.admin.dto.DocPrdRevisionDTO.Restore;
import com.mftb.admin.dto.DocPrdRevisionDTO.Stats;
import com.mftb.admin.dto.DocPrdRevisionDTO.WriteResult;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.read;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.hash;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.snapshot;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.decorate;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.view;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.changes;
import static com.mftb.admin.service.doc.DocPrdRevisionContent.stats;

/** 草稿零修订，首次发布 r0，发布后所有有效保存/还原原子追加，历史只读。 */
@Service
@RequiredArgsConstructor
public class DocPrdRevisionService {
    public static final int DRAFT=1, PUBLISHED=2, ARCHIVED=3;
    public static final int PUBLISH=1, SAVE=2, RESTORE=3, LEGACY=4;
    private static final Map<Integer, String> STATES = Map.of(DRAFT,"draft",PUBLISHED,"published",ARCHIVED,"archived");
    private static final Stats ZERO = new Stats(0,0,0,0,0);
    private static final String META = "id,revision_no,previous_no,action,restored_from_no,actor_name,emp_id,created_at,stats_json,note";
    private final DocPrdBookStore store;
    private final DocNativeAccess access;
    private final DocPrdAssetService assets;
    private final ObjectMapper mapper;

    private SysUser editor() {
        access.menu("doc-prd-library", "view");
        access.menu("doc-prd-library", "edit");
        access.human();
        return access.user();
    }

    @Transactional(readOnly=true)
    public Page page(String key, int page, int size, Integer upper, String keyword, Integer action, LocalDate start, LocalDate end) {
        editor();
        VersionRow version = store.versionByKey(key);
        if (page < 1 || size < 1 || size > 100 || (keyword != null && keyword.length() > 100)
                || (action != null && !Set.of(PUBLISH,SAVE,RESTORE,LEGACY).contains(action))
                || (start != null && end != null && start.isAfter(end))) throw badRequest();
        Integer current = currentNo(version.id());
        int limit = current == null ? -1 : current;
        int ceiling = upper == null ? limit : Math.min(upper, limit);
        if (ceiling < -1) throw badRequest();
        StringBuilder where = new StringBuilder(" WHERE version_id=? AND revision_no<=?");
        List<Object> args = new ArrayList<>(List.of(version.id(), ceiling));
        if (keyword != null && !keyword.isBlank()) {
            where.append(" AND (LOCATE(?,actor_name)>0 OR LOCATE(?,emp_id)>0 OR LOCATE(?,note)>0)");
            args.add(keyword.trim()); args.add(keyword.trim()); args.add(keyword.trim());
        }
        if (action != null) { where.append(" AND action=?"); args.add(action); }
        if (start != null) { where.append(" AND created_at>=?"); args.add(start.atStartOfDay()); }
        if (end != null) { where.append(" AND created_at<?"); args.add(end.plusDays(1).atStartOfDay()); }
        Long total = store.jdbc().queryForObject("SELECT COUNT(*) FROM doc_prd_revision" + where, Long.class, args.toArray());
        args.add(size); args.add((long)(page-1)*size);
        List<Meta> rows = store.jdbc().query("SELECT " + META + " FROM doc_prd_revision" + where
                + " ORDER BY revision_no DESC LIMIT ? OFFSET ?", (rs,i) -> meta(rs), args.toArray());
        return new Page(total == null ? 0 : total, ceiling, current, version.rowVersion(), STATES.get(version.status()), rows);
    }

    @Transactional(readOnly=true)
    public Detail detail(String key, int no) {
        editor();
        return detailOf(store.versionByKey(key).id(), no);
    }

    @Transactional(readOnly=true)
    public Comparison compare(String key, int from, int to) {
        editor();
        VersionRow row = store.versionByKey(key);
        Detail before = detailOf(row.id(), Math.min(from,to)), after = detailOf(row.id(), Math.max(from,to));
        var changes = changes(before.snapshot(), after.snapshot());
        return new Comparison(before, after, stats(changes), changes, row.rowVersion());
    }

    /** 还原预览始终拿当前正文作左边，不拿目标修订的前一条冒充影响范围。 */
    @Transactional(readOnly=true)
    public Comparison previewRestore(String key, int no) {
        editor();
        VersionRow row = store.versionByKey(key);
        Integer current = currentNo(row.id());
        if (current == null) throw new BusinessException(409, "草稿沒有可還原的修訂");
        Detail before = detailOf(row.id(), current), after = detailOf(row.id(), no);
        var changes = changes(before.snapshot(), after.snapshot());
        return new Comparison(before, after, stats(changes), changes, row.rowVersion());
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public WriteResult saveDraft(String key, DraftSave body) {
        SysUser user = editor();
        validateOperation(body.rowVersion(), body.operationId());
        VersionRow row = store.lockVersion(key);
        String fingerprint = fingerprint("draft", body);
        WriteResult replay = replay(row.id(), body.operationId(), fingerprint, user);
        if (replay != null) return replay;
        expected(row, body.rowVersion());
        if (row.status()!=DRAFT || row.publishedAt()!=null || currentNo(row.id())!=null)
            throw new BusinessException(409, "僅未發布草稿可使用草稿保存；已發布內容必須留痕保存");
        ObjectNode next = checkedSnapshot(body.title(), body.summary()==null ? row.summary() : body.summary(), body.sections(), "");
        boolean changed = !snapshotOf(row).equals(next);
        if (changed) updateContent(row, next, user);
        WriteResult result = result(row.id(), changed);
        receipt(row.id(), body.operationId(), fingerprint, result, user);
        return result;
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public WriteResult savePublished(String key, ContentSave body) {
        SysUser user = editor();
        validateOperation(body.expectedRowVersion(), body.operationId());
        VersionRow row = store.lockVersion(key);
        String fingerprint = fingerprint("content", body);
        WriteResult replay = replay(row.id(), body.operationId(), fingerprint, user);
        if (replay != null) return replay;
        expected(row, body.expectedRowVersion());
        requirePublished(row);
        ObjectNode next = checkedSnapshot(body.title(), body.summary(), body.sections(), body.note());
        WriteResult result = revise(row, next, SAVE, null, body.note(), user);
        receipt(row.id(), body.operationId(), fingerprint, result, user);
        return result;
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public WriteResult restore(String key, int no, Restore body) {
        SysUser user = editor();
        validateOperation(body.expectedRowVersion(), body.operationId());
        VersionRow row = store.lockVersion(key);
        String fingerprint = fingerprint("restore:"+no, body);
        WriteResult replay = replay(row.id(), body.operationId(), fingerprint, user);
        if (replay != null) return replay;
        expected(row, body.expectedRowVersion());
        requirePublished(row);
        Detail target = detailOf(row.id(), no);
        ObjectNode next = checkedSnapshot(target.snapshot().title(), target.snapshot().summary(), target.snapshot().sections(), body.reason());
        WriteResult result = revise(row, next, RESTORE, no, body.reason(), user);
        receipt(row.id(), body.operationId(), fingerprint, result, user);
        return result;
    }

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public WriteResult changeStatus(String key, StatusChange body) {
        SysUser user = editor();
        validateOperation(body.rowVersion(), body.operationId());
        Integer status = switch (body.status()==null ? "" : body.status()) {
            case "published" -> PUBLISHED; case "archived" -> ARCHIVED; case "draft" -> DRAFT; default -> null;
        };
        if (status == null) throw badRequest();
        VersionRow row = store.lockVersion(key);
        String fingerprint = fingerprint("status", body);
        WriteResult replay = replay(row.id(), body.operationId(), fingerprint, user);
        if (replay != null) return replay;
        expected(row, body.rowVersion());
        if (status==DRAFT && (row.status()!=DRAFT || row.publishedAt()!=null || currentNo(row.id())!=null))
            throw new BusinessException(409, "已發布或歸檔版本不可退回草稿，請在已發布狀態留痕修改");
        if (row.status()==DRAFT && row.publishedAt()!=null)
            throw new BusinessException(409, "此草稿存在歷史發布標記，請先由管理員核實狀態");
        if (row.status()==DRAFT && status==ARCHIVED) throw new BusinessException(409, "未發布草稿不可歸檔");
        boolean changed = row.status()!=status;
        if (changed && status==PUBLISHED) {
            ObjectNode current = checkedSnapshot(row.title(), row.summary(), read(row.contentJson()), "");
            if (currentNo(row.id())==null) append(row, current, row.status()==DRAFT ? PUBLISH : LEGACY, null, "", user);
            // 同产品线的自动归档也推进并发令牌，旧编辑页不能覆盖状态切换。
            List<Long> siblings = store.jdbc().queryForList("SELECT id FROM doc_prd_version WHERE product_id=? AND status=2 AND id<>? AND deleted_at="
                    + DocPrdBookStore.NOT_DELETED + " ORDER BY id FOR UPDATE", Long.class, row.productId(), row.id());
            for (Long id : siblings) {
                store.jdbc().update("UPDATE doc_prd_version SET status=3,row_version=row_version+1,updated_by=? WHERE id=?", DocPrdBookStore.name(user),id);
                store.audit("version",id,user,"STATUS_ARCHIVED","superseded by "+row.version());
            }
        }
        if (changed) {
            store.jdbc().update("UPDATE doc_prd_version SET status=?,published_at=CASE WHEN ?=2 AND published_at IS NULL THEN CURRENT_TIMESTAMP ELSE published_at END,"
                    + "row_version=row_version+1,updated_by=? WHERE id=? AND row_version=?", status,status,DocPrdBookStore.name(user),row.id(),row.rowVersion());
            store.audit("version",row.id(),user,"STATUS_"+body.status().toUpperCase(java.util.Locale.ROOT),row.version());
        }
        WriteResult result = result(row.id(), changed);
        receipt(row.id(), body.operationId(), fingerprint, result, user);
        return result;
    }

    private WriteResult revise(VersionRow row, ObjectNode next, int action, Integer restoredFrom, String note, SysUser user) {
        Set<Long> allAssets = new LinkedHashSet<>(DocPrdSections.collectAssetIds(read(row.contentJson())));
        allAssets.addAll(DocPrdSections.collectAssetIds(next.path("sections")));
        // 基线与新正文可能交叉引用同一组图片，先按ID一次性加锁，避免跨产品线互换图片死锁。
        assets.lockExisting(allAssets);
        // 旧数据只能以接入时的真实内容建基线，不能冒充原始发布时间的快照。
        if (currentNo(row.id())==null) append(row, snapshotOf(row), LEGACY, null, "", null);
        boolean changed = !snapshotOf(row).equals(next);
        if (changed) {
            updateContent(row,next,user);
            append(row,next,action,restoredFrom,note,user);
        }
        return result(row.id(),changed);
    }

    private void updateContent(VersionRow row, ObjectNode next, SysUser user) {
        Set<Long> currentAssets = DocPrdSections.collectAssetIds(read(row.contentJson()));
        Set<Long> nextAssets = DocPrdSections.collectAssetIds(next.path("sections"));
        // 先锁版本再锁资产，所有写入口与发布采用同一顺序。
        assets.assertExist(nextAssets);
        DocPrdBookService.guardAnnotationAnchors(store,mapper,row.id(),read(row.contentJson()),next.path("sections"));
        int updated = store.jdbc().update("UPDATE doc_prd_version SET title=?,summary=?,content_json=?,row_version=row_version+1,updated_by=? WHERE id=? AND row_version=?",
                next.path("title").asText(),next.path("summary").asText(),next.path("sections").toString(),DocPrdBookStore.name(user),row.id(),row.rowVersion());
        if (updated!=1) throw conflict();
        assets.attach(nextAssets,user);
        currentAssets.removeAll(nextAssets);
        assets.deleteUnreferenced(currentAssets,user);
        store.audit("version",row.id(),user,row.status()==DRAFT ? "SAVE_DRAFT" : "SAVE_REVISION","content updated");
    }

    private void append(VersionRow row, ObjectNode snapshot, int action, Integer restoredFrom, String note, SysUser user) {
        Integer previous = currentNo(row.id());
        int no = previous==null ? 0 : previous+1;
        Stats stats = previous==null ? ZERO : stats(changes(detailOf(row.id(),previous).snapshot(),view(snapshot)));
        Set<Long> ids = DocPrdSections.collectAssetIds(snapshot.path("sections"));
        assets.assertExist(ids);
        long id = store.insert("INSERT INTO doc_prd_revision(version_id,revision_no,previous_no,action,restored_from_no,schema_version,snapshot_json,content_hash,stats_json,note,actor_user_id,actor_name,emp_id,created_at) "
                        + "VALUES(?,?,?,?,?,1,?,?,?,?,?,?,?,UTC_TIMESTAMP(6))",row.id(),no,previous,action,restoredFrom,snapshot.toString(),hash(snapshot),write(stats),note==null ? "" : note,
                user==null ? null : user.getId(),user==null ? "system" : DocPrdBookStore.name(user),user==null || user.getEmpId()==null ? "" : user.getEmpId());
        for (long assetId : ids) store.jdbc().update("INSERT INTO doc_prd_revision_asset(revision_id,asset_id) VALUES(?,?)",id,assetId);
        if (previous==null) store.jdbc().update("INSERT INTO doc_prd_revision_head(version_id,current_no,baseline_no) VALUES(?,0,0)",row.id());
        else store.jdbc().update("UPDATE doc_prd_revision_head SET current_no=? WHERE version_id=?",no,row.id());
        store.audit("version",row.id(),user,"REVISION_"+action,"r"+no);
    }

    /** 启动迁移专用：不读取前端来源，不改当前正文和生命周期，只为曾发布版本建接入基线。 */
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public void backfillLegacy() {
        List<Long> ids = store.jdbc().queryForList("SELECT id FROM doc_prd_version WHERE deleted_at="+DocPrdBookStore.NOT_DELETED
                + " AND (status=2 OR (status=3 AND published_at IS NOT NULL)) AND id NOT IN (SELECT version_id FROM doc_prd_revision_head) ORDER BY product_id,id",Long.class);
        for (long id : ids) {
            Long product = store.jdbc().queryForObject("SELECT product_id FROM doc_prd_version WHERE id=?",Long.class,id);
            store.jdbc().queryForList("SELECT id FROM doc_prd_product WHERE id=? FOR UPDATE",Long.class,product);
            VersionRow row = store.migrationVersion(id);
            if (currentNo(id)==null && (row.status()==PUBLISHED || (row.status()==ARCHIVED && row.publishedAt()!=null)))
                append(row,snapshotOf(row),LEGACY,null,"",null);
        }
    }

    /** 调用者已经校验来源产品与编辑权限；新建草稿只记来源，不创建修订。 */
    JsonNode sourceSections(String key, int no) {
        editor();
        return detailOf(store.versionByKey(key).id(),no).snapshot().sections();
    }

    private Integer currentNo(long id) {
        List<Integer> rows = store.jdbc().queryForList("SELECT current_no FROM doc_prd_revision_head WHERE version_id=?",Integer.class,id);
        return rows.isEmpty() ? null : rows.get(0);
    }
    private Detail detailOf(long id, int no) {
        if (no<0) throw badRequest();
        List<Detail> rows = store.jdbc().query("SELECT "+META+",snapshot_json,content_hash FROM doc_prd_revision WHERE version_id=? AND revision_no=?",(rs,i) ->
                new Detail(meta(rs),view(read(rs.getString("snapshot_json"))),rs.getString("content_hash")),id,no);
        if (rows.isEmpty()) throw new BusinessException(404,"修訂不存在或無權讀取");
        return rows.get(0);
    }
    private Meta meta(ResultSet rs) throws SQLException {
        return new Meta(rs.getLong("id"),rs.getInt("revision_no"),rs.getObject("previous_no")==null ? null : rs.getInt("previous_no"),
                rs.getInt("action"),rs.getObject("restored_from_no")==null ? null : rs.getInt("restored_from_no"),rs.getString("actor_name"),rs.getString("emp_id"),
                rs.getTimestamp("created_at").toLocalDateTime().atOffset(ZoneOffset.UTC).toString(),parse(rs.getString("stats_json"),Stats.class),rs.getString("note"));
    }
    private WriteResult result(long id, boolean changed) {
        VersionRow row = store.versionById(id);
        VersionDetail version = new VersionDetail(row.key(),row.id(),row.productCode(),row.version(),row.title(),row.summary(),row.changeKind(),STATES.get(row.status()),row.authorName(),
                DocPrdBookStore.formatTs(row.createdAt()),DocPrdBookStore.formatTs(row.publishedAt()),null,row.rowVersion(),decorate(read(row.contentJson())));
        return new WriteResult(version,currentNo(id),changed);
    }
    private ObjectNode snapshotOf(VersionRow row) { return snapshot(row.title(),row.summary(),read(row.contentJson())); }
    private ObjectNode checkedSnapshot(String title, String summary, JsonNode sections, String note) {
        if (sections==null || !sections.isArray() || sections.isEmpty() || (note!=null && note.length()>200)) throw badRequest();
        ObjectNode next = snapshot(title,summary,sections);
        DocPrdBookService.guardSecrets(next.toString(),title,summary);
        if (DocContentValidation.looksLikeCredential(note)) throw new BusinessException(400,"修改說明疑似包含敏感憑據");
        return next;
    }
    private void requirePublished(VersionRow row) {
        if (row.status()!=PUBLISHED) throw new BusinessException(409,"僅已發布版本可留痕修改或還原；草稿請保存草稿，歸檔版本為只讀");
    }
    private void expected(VersionRow row,Integer expected) { if (expected==null || row.rowVersion()!=expected) throw conflict(); }
    private void validateOperation(Integer rowVersion,String operationId) {
        if (rowVersion==null || rowVersion<0 || operationId==null || !operationId.matches("[A-Za-z0-9_-]{16,64}")) throw badRequest();
    }
    private String fingerprint(String action,Object body) {
        ObjectNode node = mapper.valueToTree(body); node.put("_action",action); return hash(node);
    }
    private WriteResult replay(long id,String operationId,String fingerprint,SysUser user) {
        List<Map<String,Object>> rows = store.jdbc().queryForList("SELECT actor_user_id,request_hash,result_json FROM doc_prd_write_receipt WHERE version_id=? AND operation_id=?",id,operationId);
        if (rows.isEmpty()) return null;
        Map<String,Object> row=rows.get(0);
        if (((Number)row.get("actor_user_id")).longValue()!=user.getId() || !fingerprint.equals(row.get("request_hash")))
            throw new BusinessException(409,"操作識別碼已被其他請求使用");
        return parse(row.get("result_json").toString(),WriteResult.class);
    }
    private void receipt(long id,String operationId,String fingerprint,WriteResult result,SysUser user) {
        store.jdbc().update("INSERT INTO doc_prd_write_receipt(version_id,operation_id,actor_user_id,request_hash,result_json,created_at) VALUES(?,?,?,?,?,UTC_TIMESTAMP(6))",
                id,operationId,user.getId(),fingerprint,write(result));
    }
    private String write(Object value) { try { return mapper.writeValueAsString(value); } catch(Exception e) { throw new IllegalStateException("修訂資料序列化失敗",e); } }
    private <T> T parse(String json,Class<T> type) { try { return mapper.readValue(json,type); } catch(Exception e) { throw new IllegalStateException("修訂資料讀取失敗",e); } }
    private BusinessException conflict() { return new BusinessException(409,"文檔已變更，請保留目前編輯內容並重新載入後再操作"); }
    private BusinessException badRequest() { return new BusinessException(400,"修訂參數不合法，請重新載入後再操作"); }
}
