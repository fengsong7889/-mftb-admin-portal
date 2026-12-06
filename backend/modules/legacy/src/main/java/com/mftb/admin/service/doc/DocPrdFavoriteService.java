/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Map;

/**
 * 阅读收藏与书签：按人×产品线收藏，按人×版本×锚点书签。
 *
 * <p>收藏是产品线级（进入生效版本），书签是版本+锚点级。
 * 两者都不授予任何权限——打开收藏/书签仍需通过正常的 view 权限校验。
 */
@Service
@RequiredArgsConstructor
public class DocPrdFavoriteService {

    private final DocPrdBookStore store;
    private final DocNativeAccess access;

    /** 当前用户的收藏产品线列表（含最新可读版本 key）。 */
    public List<Map<String, Object>> listFavorites() {
        access.menu("doc-prd-library", "view");
        return store.jdbc().query(
                "SELECT f.product_id, p.code AS product_key, p.name AS product_name, "
                        + "LOWER(CONCAT(p.code,'-',v.version)) AS latest_version_key "
                        + "FROM doc_prd_favorite f "
                        + "JOIN doc_prd_product p ON p.id=f.product_id AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.status=1 "
                        + "LEFT JOIN doc_prd_version v ON v.product_id=p.id AND v.status=2 AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " WHERE f.user_id=? ORDER BY f.created_at DESC",
                (rs, i) -> Map.of(
                        "productKey", rs.getString("product_key"),
                        "productName", rs.getString("product_name"),
                        "latestVersionKey", rs.getString("latest_version_key") == null ? "" : rs.getString("latest_version_key")),
                access.actor());
    }

    @Transactional
    public void toggleFavorite(String productKey) {
        access.menu("doc-prd-library", "view");
        access.human();
        long productId = store.productIdByCode(productKey);
        long userId = access.actor();
        int removed = store.jdbc().update("DELETE FROM doc_prd_favorite WHERE user_id=? AND product_id=?", userId, productId);
        if (removed == 0) {
            store.jdbc().update("INSERT INTO doc_prd_favorite(user_id,product_id) VALUES(?,?)", userId, productId);
        }
    }

    /** 当前用户在指定版本下的书签列表。 */
    public List<Map<String, Object>> listBookmarks(String versionKey) {
        access.menu("doc-prd-library", "view");
        VersionRow version = store.versionByKey(versionKey);
        return store.jdbc().query(
                "SELECT id, anchor_json, label, created_at FROM doc_prd_bookmark "
                        + "WHERE user_id=? AND version_id=? ORDER BY created_at DESC LIMIT 100",
                (rs, i) -> Map.of(
                        "id", rs.getLong("id"),
                        "anchorJson", rs.getString("anchor_json"),
                        "label", rs.getString("label") == null ? "" : rs.getString("label"),
                        "createdAt", DocPrdBookStore.formatTs(rs.getTimestamp("created_at").toLocalDateTime())),
                access.actor(), version.id());
    }

    @Transactional
    public long addBookmark(String versionKey, String anchorJson, String label) {
        access.menu("doc-prd-library", "view");
        access.human();
        if (anchorJson == null || anchorJson.length() > 2000) throw new BusinessException(400, "錨點格式錯誤或過長");
        VersionRow version = store.versionByKey(versionKey);
        String safeLabel = label == null ? "" : label.length() > 200 ? label.substring(0, 200) : label;
        return store.insert("INSERT INTO doc_prd_bookmark(user_id,version_id,anchor_json,label) VALUES(?,?,?,?)",
                access.actor(), version.id(), anchorJson, safeLabel);
    }

    @Transactional
    public void deleteBookmark(long bookmarkId) {
        access.menu("doc-prd-library", "view");
        access.human();
        int removed = store.jdbc().update("DELETE FROM doc_prd_bookmark WHERE id=? AND user_id=?", bookmarkId, access.actor());
        if (removed == 0) throw new BusinessException(404, "書籤不存在");
    }
}
