/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocAdPrdDTO.Doc;
import com.mftb.admin.dto.DocAdPrdDTO.GenerateResult;
import com.mftb.admin.dto.DocAdPrdDTO.Page;
import com.mftb.admin.dto.DocAdPrdDTO.RuleChange;
import com.mftb.admin.dto.DocAdPrdDTO.SeedItem;
import com.mftb.admin.dto.DocAdPrdDTO.VersionMeta;
import com.mftb.admin.dto.DocAdPrdQuery;
import com.mftb.admin.entity.SysUser;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 需求文档库（广告 PRD）：一广告一文档 + 版本快照/变更记录 + 规则指纹检测。
 *
 * <p>核心口径：
 * <ul>
 *   <li>版本只增不删：手动编辑、规则同步、回滚都追加版本快照，回滚以历史内容生成新版本；</li>
 *   <li>同步不覆盖人工内容：sync 只对齐规则指纹并留痕，正文原样保留；</li>
 *   <li>并发防覆盖：保存回传 row_version，不一致直接拒绝（精度到次，不用秒级时间戳）。</li>
 * </ul>
 *
 * <p>规则指纹 v1 口径 = 该广告类型在 {@code biz_ad_algorithm} 的有效行集合
 * （id + updated_at 摘要）。定价/频控等配置的指纹扩展属后续项，检测文案如实标注「算法库配置」。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DocAdPrdService {
    /** 正文上限 8MB（MEDIUMTEXT 容量内，含 base64 截图） */
    private static final long MAX_CONTENT_BYTES = 8L * 1024 * 1024;
    private static final int MAX_SUMMARY = 500;
    private static final int MAX_SEED_BATCH = 50;
    private static final Pattern VERSION = Pattern.compile("^v(\\d+)\\.(\\d+)$");
    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final DocNativeStore store;
    private final DocNativeAccess access;

    /* ────────────────── 查询 ────────────────── */

    public Page list(DocAdPrdQuery query) {
        access.menu("doc-prd-library", "view");
        int safePage = Math.max(1, Math.min(query.getPage(), 100000));
        int safeSize = Math.max(1, Math.min(query.getSize(), 100));
        StringBuilder where = new StringBuilder(" FROM doc_ad_prd WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (StringUtils.hasText(query.getTitle())) {
            where.append(" AND (title LIKE ? OR ad_name LIKE ? OR doc_no LIKE ?)");
            String like = "%" + query.getTitle().trim() + "%";
            args.add(like);
            args.add(like);
            args.add(like);
        }
        if (query.getAdType() != null) {
            where.append(" AND ad_type=?");
            args.add(query.getAdType());
        }
        if (query.getSyncStatus() != null) {
            where.append(" AND sync_status=?");
            args.add(query.getSyncStatus());
        }
        // status 为 null 表示「全部」：归档文档必须仍可被筛出查看，不能静默藏掉。
        if (query.getStatus() != null) {
            where.append(" AND status=?");
            args.add(query.getStatus());
        }
        if (query.getUpdatedFrom() != null) {
            where.append(" AND updated_at >= ?");
            args.add(query.getUpdatedFrom().atStartOfDay());
        }
        if (query.getUpdatedTo() != null) {
            where.append(" AND updated_at <= ?");
            args.add(query.getUpdatedTo().atTime(LocalTime.MAX));
        }
        Long total = store.jdbc().queryForObject("SELECT COUNT(*)" + where, Long.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(safeSize);
        pageArgs.add((safePage - 1) * safeSize);
        // 列表不带 content/versions：正文含 base64 截图，整表回传会把列表拖垮
        List<Doc> rows = store.jdbc().query(
                "SELECT id,ad_type,ad_name,title,doc_no,biz_channels,purchasable,current_version,"
                        + "sync_status,sync_hint,status,row_version,created_by,updated_by,created_at,updated_at"
                        + where + " ORDER BY updated_at DESC,id DESC LIMIT ? OFFSET ?",
                (rs, i) -> new Doc(rs.getLong("id"), rs.getInt("ad_type"), rs.getString("ad_name"),
                        rs.getString("title"), rs.getString("doc_no"), splitChannels(rs.getString("biz_channels")),
                        rs.getInt("purchasable") == 1, rs.getString("current_version"),
                        rs.getInt("sync_status"), rs.getString("sync_hint"), rs.getInt("status"),
                        null, rs.getInt("row_version"), rs.getString("created_by"),
                        ts(rs.getTimestamp("created_at").toLocalDateTime()), rs.getString("updated_by"),
                        ts(rs.getTimestamp("updated_at").toLocalDateTime()), null),
                pageArgs.toArray());
        return new Page(rows, total == null ? 0 : total, safePage, safeSize);
    }

    public Doc detail(long id) {
        access.menu("doc-prd-library", "view");
        Doc doc = requireDoc(id);
        return withContentAndVersions(doc, id);
    }

    /** 历史版本正文（变更记录「查看」用）：只回该版快照，不回当前正文 */
    public String versionContent(long id, String version) {
        access.menu("doc-prd-library", "view");
        if (!StringUtils.hasText(version)) throw new BusinessException(400, "缺少版本號");
        List<String> rows = store.jdbc().queryForList(
                "SELECT content FROM doc_ad_prd_version WHERE prd_id=? AND version=?", String.class, id, version.trim());
        if (rows.isEmpty()) throw new BusinessException(404, "歷史版本不存在");
        return rows.get(0);
    }

    /* ────────────────── 写入 ────────────────── */

    /** 手动保存：校验并发版本 → 追加 manual 版本 → 更新正文 */
    @Transactional
    public Doc save(long id, String content, String summary, Integer rowVersion) {
        access.menu("doc-prd-library", "edit");
        access.human();
        SysUser user = access.user();
        Doc current = requireDoc(id);
        validateContent(content);
        if (!StringUtils.hasText(summary)) throw new BusinessException(400, "變更摘要必填（記入變更記錄）");
        if (summary.length() > MAX_SUMMARY) throw new BusinessException(400, "變更摘要過長（上限 " + MAX_SUMMARY + " 字）");
        if (rowVersion != null && !rowVersion.equals(current.rowVersion())) {
            throw new BusinessException(409, "文檔已被他人修改，請重新載入後再保存");
        }
        String next = nextVersion(current.currentVersion());
        String operator = operator(user);
        store.jdbc().update(
                "UPDATE doc_ad_prd SET content=?, current_version=?, row_version=row_version+1, updated_by=? WHERE id=?",
                content, next, operator, id);
        insertVersion(id, next, "manual", summary.trim(), operator, content);
        log.info("需求文档已保存: id={} version={} by={}", id, next, operator);
        return detail(id);
    }

    /** 归档/启用：状态变更同样留版本记录（正文不变），保证变更记录完整 */
    @Transactional
    public Doc updateStatus(long id, int status) {
        access.menu("doc-prd-library", "edit");
        access.human();
        if (status != 0 && status != 1) throw new BusinessException(400, "狀態只能是生效或歸檔");
        Doc current = withContentAndVersions(requireDoc(id), id);
        String summary = status == 0 ? "文檔歸檔：退出默認列表，歷史版本保留可查。" : "文檔啟用：恢復默認列表展示。";
        String next = nextVersion(current.currentVersion());
        String operator = operator(access.user());
        store.jdbc().update(
                "UPDATE doc_ad_prd SET status=?, current_version=?, row_version=row_version+1, updated_by=? WHERE id=?",
                status, next, operator, id);
        insertVersion(id, next, "manual", summary, operator, current.content());
        return detail(id);
    }

    /**
     * 检测规则变更：对每份文档计算当前算法配置指纹。
     * 首次检测（指纹为空）只落基线不标记，避免全库误报「待同步」。
     */
    @Transactional
    public List<RuleChange> detect() {
        access.menu("doc-prd-library", "edit");
        List<RuleChange> found = new ArrayList<>();
        for (Map<String, Object> row : store.jdbc().queryForList(
                "SELECT id,ad_type,ad_name,rule_fingerprint FROM doc_ad_prd")) {
            long id = ((Number) row.get("id")).longValue();
            int adType = ((Number) row.get("ad_type")).intValue();
            String adName = String.valueOf(row.get("ad_name"));
            String stored = row.get("rule_fingerprint") == null ? null : String.valueOf(row.get("rule_fingerprint"));
            String current = ruleFingerprint(adType);
            if (stored == null) {
                store.jdbc().update("UPDATE doc_ad_prd SET rule_fingerprint=? WHERE id=?", current, id);
                continue;
            }
            if (stored.equals(current)) continue;
            String hint = "算法庫配置有更新（配置指紋 " + stored.substring(0, 8) + " → " + current.substring(0, 8) + "），請核對業務規則章節後確認同步";
            // 只标记不动基线：基线由用户点「同步更新」时对齐（sync 落新指纹），
            // 检测本身可重复执行，结果幂等。
            store.jdbc().update(
                    "UPDATE doc_ad_prd SET sync_status=1, sync_hint=? WHERE id=?", hint, id);
            found.add(new RuleChange(adType, adName, List.of(hint)));
        }
        log.info("需求文档规则变更检测完成: 命中 {} 份", found.size());
        return found;
    }

    /** 同步更新：对齐规则基线并追加 sync 版本；正文原样保留，手动编辑不被覆盖 */
    @Transactional
    public Doc sync(long id) {
        access.menu("doc-prd-library", "edit");
        access.human();
        Doc current = withContentAndVersions(requireDoc(id), id);
        String fingerprint = ruleFingerprint(current.adType());
        String summary = current.syncHint() != null && StringUtils.hasText(current.syncHint())
                ? "同步規則變更：" + current.syncHint() + "。規則基線已對齊最新配置，手動編輯章節保留。"
                : "規則基線已與最新配置核對一致，正文無需變更。";
        String next = nextVersion(current.currentVersion());
        String operator = operator(access.user());
        store.jdbc().update(
                "UPDATE doc_ad_prd SET sync_status=0, sync_hint=NULL, rule_fingerprint=?, current_version=?, "
                        + "row_version=row_version+1, updated_by=? WHERE id=?",
                fingerprint, next, operator, id);
        insertVersion(id, next, "sync", summary, operator, current.content());
        log.info("需求文档规则同步: id={} version={} by={}", id, next, operator);
        return detail(id);
    }

    /** 回滚：以历史快照内容生成新版本，历史不删 */
    @Transactional
    public Doc rollback(long id, String version) {
        access.menu("doc-prd-library", "edit");
        access.human();
        Doc current = requireDoc(id);
        if (!StringUtils.hasText(version)) throw new BusinessException(400, "缺少目標版本");
        List<Map<String, Object>> rows = store.jdbc().queryForList(
                "SELECT content, created_at FROM doc_ad_prd_version WHERE prd_id=? AND version=?", id, version.trim());
        if (rows.isEmpty()) throw new BusinessException(404, "歷史版本不存在");
        String snapshot = String.valueOf(rows.get(0).get("content"));
        String next = nextVersion(current.currentVersion());
        String operator = operator(access.user());
        String summary = "回滾至 " + version.trim() + " 內容，回滾本身生成新版本。";
        store.jdbc().update(
                "UPDATE doc_ad_prd SET content=?, current_version=?, row_version=row_version+1, updated_by=? WHERE id=?",
                snapshot, next, operator, id);
        insertVersion(id, next, "rollback", summary, operator, snapshot);
        log.info("需求文档回滚: id={} target={} newVersion={} by={}", id, version, next, operator);
        return detail(id);
    }

    /**
     * 一键生成：为尚无文档的广告建档（幂等，ad_type 唯一键冲突即跳过）。
     * 正文由前端种子提供——文档版式真源在前端，后端负责存储、权限与审计。
     */
    @Transactional
    public GenerateResult generate(List<SeedItem> seeds) {
        access.menu("doc-prd-library", "edit");
        access.human();
        if (seeds == null || seeds.isEmpty()) throw new BusinessException(400, "缺少種子文檔");
        if (seeds.size() > MAX_SEED_BATCH) throw new BusinessException(400, "單次生成上限 " + MAX_SEED_BATCH + " 份");
        Integer existing = store.jdbc().queryForObject("SELECT COUNT(*) FROM doc_ad_prd", Integer.class);
        int before = existing == null ? 0 : existing;
        String operator = operator(access.user());
        int inserted = 0;
        for (SeedItem seed : seeds) {
            if (seed.adType() == null) throw new BusinessException(400, "種子缺少 adType");
            if (!StringUtils.hasText(seed.title()) || !StringUtils.hasText(seed.docNo())) {
                throw new BusinessException(400, "種子缺少標題或文檔編號: adType=" + seed.adType());
            }
            validateContent(seed.content());
            Integer dup = store.jdbc().queryForObject(
                    "SELECT COUNT(*) FROM doc_ad_prd WHERE ad_type=?", Integer.class, seed.adType());
            if (dup != null && dup > 0) continue;
            store.jdbc().update(
                    "INSERT INTO doc_ad_prd(ad_type,ad_name,title,doc_no,biz_channels,purchasable,current_version,"
                            + "sync_status,status,content,rule_fingerprint,created_by,updated_by) "
                            + "VALUES(?,?,?,?,?,?,'v1.0',0,1,?,?,?,?)",
                    seed.adType(), seed.adName(), seed.title().trim(), seed.docNo().trim(),
                    String.join(",", seed.bizChannels() == null ? List.of() : seed.bizChannels()),
                    Boolean.FALSE.equals(seed.purchasable()) ? 0 : 1,
                    seed.content(), ruleFingerprint(seed.adType()), operator, operator);
            Long newId = store.jdbc().queryForObject("SELECT id FROM doc_ad_prd WHERE ad_type=?", Long.class, seed.adType());
            insertVersion(newId, "v1.0", "init",
                    "初始生成：按現行算法庫/定價/購買契約生成概述、關聯菜單、業務規則、字段說明與驗收要點。",
                    operator, seed.content());
            inserted++;
        }
        log.info("需求文档一键生成: 提交 {} 份, 已存在 {} 份, 新建 {} 份, by={}", seeds.size(), before, inserted, operator);
        return new GenerateResult(seeds.size(), before, inserted);
    }

    /* ────────────────── 内部 ────────────────── */

    private Doc requireDoc(long id) {
        List<Doc> rows = store.jdbc().query(
                "SELECT id,ad_type,ad_name,title,doc_no,biz_channels,purchasable,current_version,"
                        + "sync_status,sync_hint,status,content,row_version,created_by,updated_by,created_at,updated_at "
                        + "FROM doc_ad_prd WHERE id=?",
                (rs, i) -> new Doc(rs.getLong("id"), rs.getInt("ad_type"), rs.getString("ad_name"),
                        rs.getString("title"), rs.getString("doc_no"), splitChannels(rs.getString("biz_channels")),
                        rs.getInt("purchasable") == 1, rs.getString("current_version"),
                        rs.getInt("sync_status"), rs.getString("sync_hint"), rs.getInt("status"),
                        rs.getString("content"), rs.getInt("row_version"), rs.getString("created_by"),
                        ts(rs.getTimestamp("created_at").toLocalDateTime()), rs.getString("updated_by"),
                        ts(rs.getTimestamp("updated_at").toLocalDateTime()), null),
                id);
        if (rows.isEmpty()) throw new BusinessException(404, "文檔不存在或已刪除");
        return rows.get(0);
    }

    private Doc withContentAndVersions(Doc doc, long id) {
        List<VersionMeta> versions = store.jdbc().query(
                "SELECT version,change_type,summary,changed_by,created_at FROM doc_ad_prd_version "
                        + "WHERE prd_id=? ORDER BY id DESC",
                (rs, i) -> new VersionMeta(rs.getString("version"), rs.getString("change_type"),
                        rs.getString("summary"), rs.getString("changed_by"),
                        ts(rs.getTimestamp("created_at").toLocalDateTime())),
                id);
        return new Doc(doc.id(), doc.adType(), doc.adName(), doc.title(), doc.docNo(), doc.bizChannels(),
                doc.purchasable(), doc.currentVersion(), doc.syncStatus(), doc.syncHint(), doc.status(),
                doc.content(), doc.rowVersion(), doc.author(), doc.createdAt(), doc.updatedBy(), doc.updatedAt(),
                versions);
    }

    private void insertVersion(long prdId, String version, String changeType, String summary,
                               String changedBy, String content) {
        store.jdbc().update(
                "INSERT INTO doc_ad_prd_version(prd_id,version,change_type,summary,changed_by,content) "
                        + "VALUES(?,?,?,?,?,?)",
                prdId, version, changeType, summary, changedBy, content);
    }

    /** 规则指纹：该广告类型算法库有效行的 id+updated_at 摘要（v1 口径，见类注释） */
    private String ruleFingerprint(int adType) {
        List<String> rows = store.jdbc().queryForList(
                "SELECT CONCAT(id, ':', IFNULL(updated_at, created_at)) FROM biz_ad_algorithm "
                        + "WHERE algo_type=? AND deleted=0 ORDER BY id", String.class, adType);
        return sha256(String.join("|", rows));
    }

    private static void validateContent(String content) {
        if (!StringUtils.hasText(content)) throw new BusinessException(400, "正文不能為空");
        if (content.getBytes(StandardCharsets.UTF_8).length > MAX_CONTENT_BYTES) {
            throw new BusinessException(400, "正文過大（上限 8MB），請壓縮截圖後再保存");
        }
    }

    private static String nextVersion(String current) {
        if (current == null) return "v1.0";
        var matcher = VERSION.matcher(current);
        if (!matcher.matches()) return "v1.0";
        return "v" + matcher.group(1) + "." + (Integer.parseInt(matcher.group(2)) + 1);
    }

    private static List<String> splitChannels(String raw) {
        if (!StringUtils.hasText(raw)) return List.of();
        return Arrays.stream(raw.split(",")).map(String::trim).filter(StringUtils::hasText).toList();
    }

    private static String ts(LocalDateTime time) {
        return time == null ? null : TS.format(time);
    }

    private static String operator(SysUser user) {
        if (user == null) return "system";
        return StringUtils.hasText(user.getName()) ? user.getName() : user.getUsername();
    }

    private static String sha256(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : digest) hex.append(String.format("%02x", b));
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }
}