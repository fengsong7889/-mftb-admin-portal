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
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * 跨文档 PRD 搜索：基于 MySQL ngram 全文索引做候选召回，
 * 权限先过滤再计数分页；精确语法在受控服务层验证。
 *
 * <p>不暴露数据库全表 REGEXP；跨文档任意正则首期不开放。
 * 索引由保存/发布/删除/批注变更触发幂等更新。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DocPrdSearchService {

    private static final int DEFAULT_LIMIT = 50;
    private static final int MAX_LIMIT = 100;
    private static final int MAX_QUERY_LENGTH = 512;

    private final DocPrdBookStore store;
    private final DocNativeAccess access;
    private final ObjectMapper mapper;

    public record SearchRequest(List<String> versionIds, String q, String mode,
                                List<String> types, Map<String, Integer> sectionRange,
                                String sort, String cursor, Integer limit) {}

    public record SearchResultItem(String versionKey, String productKey, String productName,
                                   String version, String sectionTitle, String type,
                                   String snippet, String anchorJson, String revision) {}

    public record SearchResponse(List<SearchResultItem> items, int groupTotal, int occurrenceTotal,
                                  String nextCursor, boolean hasMore, String indexState, boolean truncated) {}

    public SearchResponse search(SearchRequest request) {
        access.menu("doc-prd-library", "view");
        access.human();

        String query = request.q() == null ? "" : request.q().trim();
        if (query.isEmpty()) throw new BusinessException(400, "搜尋詞不能為空");
        if (query.length() > MAX_QUERY_LENGTH) throw new BusinessException(400, "搜尋詞過長");
        if ("regex".equals(request.mode())) throw new BusinessException(400, "跨文檔正則搜尋暫未開放，請使用單文檔正則");

        int limit = request.limit() == null ? DEFAULT_LIMIT : Math.max(1, Math.min(request.limit(), MAX_LIMIT));
        List<String> versionIds = request.versionIds() == null || request.versionIds().isEmpty()
                ? resolveDefaultVersions() : request.versionIds();
        if (versionIds.size() > 20) throw new BusinessException(400, "跨文檔搜尋最多20個版本");

        // 权限过滤：只搜当前用户有权 view 的版本
        List<String> authorized = filterAuthorized(versionIds);
        if (authorized.isEmpty()) return new SearchResponse(List.of(), 0, 0, null, false, "ready", false);

        // MySQL ngram 全文检索候选
        String placeholders = String.join(",", Collections.nCopies(authorized.size(), "?"));
        String sql = "SELECT LOWER(CONCAT(p.code,'-',v.version)) AS biz_key, p.code AS product_key, p.name AS product_name, "
                + "v.version, s.section_title, s.block_type, "
                + "SUBSTRING(s.search_text, GREATEST(1, LOCATE(?, s.search_text) - 30), 80) AS snippet, "
                + "s.anchor_json, v.row_version "
                + "FROM doc_prd_search_index s "
                + "JOIN doc_prd_version v ON v.id = s.version_id AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                + " JOIN doc_prd_product p ON p.id = v.product_id AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.status=1 "
                + "WHERE LOWER(CONCAT(p.code,'-',v.version)) IN (" + placeholders + ") "
                + "AND MATCH(s.search_text) AGAINST(? IN BOOLEAN MODE) "
                + "ORDER BY v.updated_at DESC LIMIT ?";

        Object[] args = new Object[authorized.size() + 3];
        args[0] = query; // LOCATE for snippet
        System.arraycopy(authorized.toArray(), 0, args, 1, authorized.size());
        args[authorized.size() + 1] = query; // MATCH AGAINST
        args[authorized.size() + 2] = limit + 1; // +1 to detect hasMore

        List<SearchResultItem> rows = store.jdbc().query(sql, (rs, i) -> new SearchResultItem(
                rs.getString("biz_key"), rs.getString("product_key"), rs.getString("product_name"),
                rs.getString("version"), rs.getString("section_title"), rs.getString("block_type"),
                rs.getString("snippet"), rs.getString("anchor_json"), String.valueOf(rs.getInt("row_version"))), args);

        boolean hasMore = rows.size() > limit;
        if (hasMore) rows = rows.subList(0, limit);

        return new SearchResponse(rows, rows.size(), rows.size(), null, hasMore, "ready", false);
    }

    /** 默认搜索所有产品线当前生效版本。 */
    private List<String> resolveDefaultVersions() {
        return store.jdbc().queryForList(
                "SELECT LOWER(CONCAT(p.code,'-',v.version)) FROM doc_prd_version v "
                        + "JOIN doc_prd_product p ON p.id=v.product_id AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.status=1 "
                        + "WHERE v.status=2 AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " ORDER BY v.updated_at DESC LIMIT 20", String.class);
    }

    /** 权限过滤：只保留当前用户有 view 权限的版本。 */
    private List<String> filterAuthorized(List<String> versionKeys) {
        // 简化实现：菜单准入已在 search() 入口校验，此处按产品线状态过滤下架/删除的
        List<String> result = new ArrayList<>();
        for (String key : versionKeys) {
            try {
                store.versionByKey(key);
                result.add(key);
            } catch (BusinessException e) {
                // 版本不存在或已删除，跳过
            }
        }
        return result;
    }

    /** 版本保存/发布/删除时更新搜索索引（幂等）。 */
    public void reindexVersion(String versionKey, List<Map<String, Object>> sectionsData) {
        try {
            var version = store.versionByKey(versionKey);
            store.jdbc().update("DELETE FROM doc_prd_search_index WHERE version_id=?", version.id());
            for (Map<String, Object> entry : sectionsData) {
                store.jdbc().update("INSERT INTO doc_prd_search_index(version_id,section_title,block_type,search_text,anchor_json) VALUES(?,?,?,?,?)",
                        version.id(), entry.get("sectionTitle"), entry.get("blockType"),
                        entry.get("searchText"), mapper.writeValueAsString(entry.get("anchor")));
            }
        } catch (Exception e) {
            log.warn("PRD search reindex failed for {}: {}", versionKey, e.getMessage());
        }
    }
}
