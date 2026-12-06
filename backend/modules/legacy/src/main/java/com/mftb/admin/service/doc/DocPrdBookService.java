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
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.Category;
import com.mftb.admin.dto.DocPrdBookDTO.CategorySave;
import com.mftb.admin.dto.DocPrdBookDTO.DraftSave;
import com.mftb.admin.dto.DocPrdBookDTO.Product;
import com.mftb.admin.dto.DocPrdBookDTO.ProductSave;
import com.mftb.admin.dto.DocPrdBookDTO.VersionCreate;
import com.mftb.admin.dto.DocPrdBookDTO.VersionDetail;
import com.mftb.admin.dto.DocPrdBookDTO.VersionMeta;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.doc.DocPrdBookStore.VersionRow;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * 需求文档库（书架式 PRD）：分類頁簽字典 / 產品線 / 版本與正文。
 *
 * <p>鉴权口径：读 {@code doc-prd-library:view}、写 {@code doc-prd-library:edit} 且必须是真人
 * （集成令牌只允许写文档草稿，不参与需求文档库）；服务层校验优先于注解，注解不替代资源归属判断。
 * <p>不可变快照：{@code status != 草稿} 的版本拒改正文；发布同产品其余生效版本在同事务内归档，
 * 保证「一个产品线只有一个已發布」的读侧假设成立。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DocPrdBookService {

    private static final int STATUS_DRAFT = 1;
    private static final int STATUS_PUBLISHED = 2;
    private static final int STATUS_ARCHIVED = 3;
    private static final Map<String, Integer> STATUS_CODES =
            Map.of("draft", STATUS_DRAFT, "published", STATUS_PUBLISHED, "archived", STATUS_ARCHIVED);
    private static final Map<Integer, String> STATUS_NAMES =
            Map.of(STATUS_DRAFT, "draft", STATUS_PUBLISHED, "published", STATUS_ARCHIVED, "archived");
    private static final Map<String, Integer> ACCENT_CODES =
            Map.of("brand", 1, "info", 2, "purple", 3, "success", 4);
    private static final Map<Integer, String> ACCENT_NAMES =
            Map.of(1, "brand", 2, "info", 3, "purple", 4, "success");
    private static final Set<String> CHANGE_KINDS = Set.of("arch", "ui", "feature", "rule", "patch", "bugfix");
    /** 兜底分类：与前端 UNCATEGORIZED_KEY 同值，入库表现为 category_id NULL。 */
    private static final String UNCATEGORIZED = "other";

    private final DocPrdBookStore store;
    private final DocNativeAccess access;
    private final DocPrdAssetService assets;
    private final ObjectMapper mapper;

    /* ────────────────── 分類頁簽字典 ────────────────── */

    public List<Category> categories() {
        access.menu("doc-prd-library", "view");
        return store.jdbc().query(
                "SELECT c.code,c.name,c.sort_order,c.builtin,"
                        + "(SELECT COUNT(*) FROM doc_prd_product p WHERE p.category_id=c.id AND p.deleted_at="
                        + DocPrdBookStore.NOT_DELETED + " AND p.status=1) AS product_count "
                        + "FROM doc_prd_category c WHERE c.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " ORDER BY c.sort_order,c.id",
                (rs, i) -> new Category(rs.getString("code"), rs.getString("name"), rs.getInt("sort_order"),
                        rs.getInt("builtin") == 1, rs.getInt("product_count")));
    }

    @Transactional
    public Category createCategory(CategorySave body) {
        SysUser user = writable();
        String name = requireName(body.name());
        String code = newCode("c-");
        int sort = body.sortOrder() != null ? body.sortOrder() : nextSort();
        try {
            long id = store.insert("INSERT INTO doc_prd_category(code,name,sort_order,builtin,created_by,updated_by) "
                            + "VALUES(?,?,?,?,?,?)",
                    code, name, sort, 0, userOf(user), userOf(user));
            store.audit("category", id, user, "CREATE", "新增分類頁簽 " + name);
            return new Category(code, name, sort, false, 0);
        } catch (DuplicateKeyException e) {
            throw new BusinessException(409, "頁簽名稱已存在: " + name);
        }
    }

    @Transactional
    public Category updateCategory(String code, CategorySave body) {
        SysUser user = writable();
        String name = requireName(body.name());
        long id = store.categoryIdByCode(code);
        try {
            int updated = store.jdbc().update("UPDATE doc_prd_category SET name=?,updated_by=? "
                            + "WHERE id=? AND deleted_at=" + DocPrdBookStore.NOT_DELETED,
                    name, userOf(user), id);
            if (updated == 0) throw new BusinessException(404, "分類不存在");
            store.audit("category", id, user, "RENAME", code + " → " + name);
            return new Category(code, name, body.sortOrder() == null ? 0 : body.sortOrder(), false, 0);
        } catch (DuplicateKeyException e) {
            throw new BusinessException(409, "頁簽名稱已存在: " + name);
        }
    }

    /** 删除分类：仍有产品线归属时拒绝——前端据此提示先迁移，DB 侧另有 RESTRICT 外键兜底。 */
    @Transactional
    public void deleteCategory(String code) {
        SysUser user = writable();
        long id = store.categoryIdByCode(code);
        Integer occupied = store.jdbc().queryForObject(
                "SELECT COUNT(*) FROM doc_prd_product WHERE category_id=? AND deleted_at=" + DocPrdBookStore.NOT_DELETED,
                Integer.class, id);
        if (occupied != null && occupied > 0) {
            throw new BusinessException(409, "分類仍有 " + occupied + " 條產品線歸屬，請先遷移後再刪除");
        }
        store.jdbc().update("UPDATE doc_prd_category SET deleted_at=CURRENT_TIMESTAMP,updated_by=? WHERE id=?",
                userOf(user), id);
        store.audit("category", id, user, "DELETE", "刪除分類頁簽 " + code);
    }

    /* ────────────────── 產品線 ────────────────── */

    /** @param includeRemoved 书架「恢復內置需求」安全网需要看到已下架的内置产品线 */
    public List<Product> products(boolean includeRemoved) {
        access.menu("doc-prd-library", "view");
        StringBuilder sql = new StringBuilder(
                "SELECT p.code,p.name,p.en_name,p.description,p.accent,p.custom_color,p.builtin,p.status,"
                        + "c.code AS category_code,"
                        + "(SELECT COUNT(*) FROM doc_prd_version v WHERE v.product_id=p.id AND v.deleted_at="
                        + DocPrdBookStore.NOT_DELETED + ") AS version_count,"
                        + "(SELECT MAX(v.version) FROM doc_prd_version v WHERE v.product_id=p.id AND v.deleted_at="
                        + DocPrdBookStore.NOT_DELETED + ") AS latest_version,p.updated_at "
                        + "FROM doc_prd_product p LEFT JOIN doc_prd_category c ON c.id=p.category_id WHERE 1=1");
        if (!includeRemoved) sql.append(" AND p.status=1");
        sql.append(" AND p.deleted_at=").append(DocPrdBookStore.NOT_DELETED).append(" ORDER BY p.sort_order,p.id");
        return store.jdbc().query(sql.toString(), (rs, i) -> new Product(
                rs.getString("code"), rs.getString("name"), rs.getString("en_name"), rs.getString("description"),
                ACCENT_NAMES.getOrDefault(rs.getInt("accent"), "brand"), rs.getString("custom_color"),
                rs.getString("category_code") == null ? UNCATEGORIZED : rs.getString("category_code"),
                rs.getInt("builtin") == 1, rs.getInt("version_count"), rs.getString("latest_version"),
                DocPrdBookStore.formatTs(rs.getTimestamp("updated_at").toLocalDateTime())));
    }

    @Transactional
    public Product createProduct(ProductSave body) {
        SysUser user = writable();
        String name = body.name().trim();
        if (name.isEmpty()) throw new BusinessException(400, "產品線名稱不能為空");
        String code = newCode("p-");
        long id = store.insert("INSERT INTO doc_prd_product(code,name,en_name,description,accent,custom_color,"
                        + "category_id,builtin,status,sort_order,created_by,updated_by) "
                        + "VALUES(?,?,?,?,?,?,?,0,1,?,?,?)",
                code, name, "PRODUCT LINE", blankTo(body.desc(), "自定義產品線"),
                accentCode(body.accent()), colorOf(body), categoryIdOrNull(body.category()),
                nextProductSort(), userOf(user), userOf(user));
        store.audit("product", id, user, "CREATE", "新增產品線 " + name);
        return productOf(code);
    }

    @Transactional
    public Product updateProduct(String code, ProductSave body) {
        SysUser user = writable();
        long id = store.productIdByCode(code);
        List<String> sets = new ArrayList<>();
        List<Object> args = new ArrayList<>();
        if (StringUtils.hasText(body.name())) {
            sets.add("name=?");
            args.add(body.name().trim());
        }
        if (body.desc() != null) {
            sets.add("description=?");
            args.add(blankTo(body.desc(), "自定義產品線"));
        }
        if (body.accent() != null) {
            sets.add("accent=?");
            args.add(accentCode(body.accent()));
        }
        if (body.colorHex() != null) {
            sets.add("custom_color=?");
            args.add(validColor(body.colorHex()));
        }
        if (body.category() != null) {
            sets.add("category_id=?");
            args.add(categoryIdOrNull(body.category()));
        }
        if (sets.isEmpty()) return productOf(code);
        sets.add("updated_by=?");
        args.add(userOf(user));
        args.add(id);
        store.jdbc().update("UPDATE doc_prd_product SET " + String.join(",", sets) + " WHERE id=?", args.toArray());
        store.audit("product", id, user, "UPDATE", "編輯產品線 " + code);
        return productOf(code);
    }

    /**
     * 下架产品线：内置只置 status=0（可恢复），自定义同时打软删哨兵。
     * <p>版本与批注**不动**：读路径统一按产品线 status=1 过滤，下架即不可达；
     * 拿硬删来表达“隐藏”会让「恢復內置需求」无法把版本快照与批注带回来。
     */
    @Transactional
    public void deleteProduct(String code) {
        SysUser user = writable();
        long id = store.productIdByCode(code);
        Boolean builtin = store.jdbc().queryForObject(
                "SELECT builtin FROM doc_prd_product WHERE id=?", Boolean.class, id);
        if (Boolean.TRUE.equals(builtin)) {
            store.jdbc().update("UPDATE doc_prd_product SET status=0,updated_by=? WHERE id=?", userOf(user), id);
        } else {
            store.jdbc().update("UPDATE doc_prd_product SET status=0,deleted_at=CURRENT_TIMESTAMP,updated_by=? WHERE id=?",
                    userOf(user), id);
        }
        Integer versions = store.jdbc().queryForObject(
                "SELECT COUNT(*) FROM doc_prd_version WHERE product_id=? AND deleted_at=" + DocPrdBookStore.NOT_DELETED,
                Integer.class, id);
        store.audit("product", id, user, "DELETE", "下架產品線 " + code + "，隱藏版本 " + (versions == null ? 0 : versions) + " 個");
    }

    @Transactional
    public Product restoreProduct(String code) {
        SysUser user = writable();
        List<Long> ids = store.jdbc().queryForList(
                "SELECT id FROM doc_prd_product WHERE code=? AND builtin=1", Long.class, code);
        if (ids.isEmpty()) throw new BusinessException(404, "內置產品線不存在");
        long id = ids.get(0);
        if (store.jdbc().queryForObject("SELECT COUNT(*) FROM doc_prd_product WHERE id=? AND deleted_at="
                        + DocPrdBookStore.NOT_DELETED, Integer.class, id) == 0) {
            throw new BusinessException(409, "該產品線已從庫中移除，無法恢復");
        }
        store.jdbc().update("UPDATE doc_prd_product SET status=1,updated_by=? WHERE id=?", userOf(user), id);
        store.audit("product", id, user, "RESTORE", "恢復內置產品線 " + code);
        return productOf(code);
    }

    /* ────────────────── 版本 ────────────────── */

    /** 列表只回元数据：正文是整棵章节树，跟着列表回传会把书架打成秒级响应。 */
    public List<VersionMeta> versions(String productCode) {
        access.menu("doc-prd-library", "view");
        long productId = store.productIdByCode(productCode);
        return store.jdbc().query(
                "SELECT v.id,LOWER(CONCAT(p.code,'-',v.version)) AS biz_key,p.code,v.version,v.title,v.summary,"
                        + "v.change_kind,v.status,v.author_name,v.published_at,v.created_at,v.row_version,"
                        + "JSON_LENGTH(v.content_json) AS section_count "
                        + "FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                        + "WHERE v.product_id=? AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED
                        + " ORDER BY v.id DESC",
                (rs, i) -> new VersionMeta(rs.getString("biz_key"), rs.getLong("id"), rs.getString("code"),
                        rs.getString("version"), rs.getString("title"), rs.getString("summary"),
                        rs.getString("change_kind"), STATUS_NAMES.getOrDefault(rs.getInt("status"), "draft"),
                        rs.getString("author_name"), DocPrdBookStore.formatTs(rs.getTimestamp("created_at").toLocalDateTime()),
                        DocPrdBookStore.formatTs(rs.getTimestamp("published_at") == null
                                ? null : rs.getTimestamp("published_at").toLocalDateTime()),
                        rs.getInt("section_count"), rs.getInt("row_version")),
                productId);
    }

    public VersionDetail version(String key) {
        access.menu("doc-prd-library", "view");
        return detail(store.versionByKey(key));
    }

    @Transactional
    public VersionDetail createVersion(VersionCreate body) {
        SysUser user = writable();
        long productId = store.productIdByCode(body.productKey());
        String version = body.version().trim().toUpperCase(Locale.ROOT);
        if (!version.matches("^V\\d+\\.\\d+\\.\\d+$")) {
            throw new BusinessException(400, "版本號格式應為 V1.0.0");
        }
        if (!CHANGE_KINDS.contains(body.changeKind())) throw new BusinessException(400, "變更類型不合法");
        String sectionsJson;
        VersionRow base = StringUtils.hasText(body.baseId()) ? store.versionByKey(body.baseId()) : null;
        if (base != null && base.productId() != productId) throw new BusinessException(400, "基線版本不屬於該產品線");
        sectionsJson = base != null ? base.contentJson() : null;
        if (base == null) sectionsJson = write(body.sections());
        // 继承基线时同样重走校验：基线可能来自更早的版本口径，落库前必须满足当前约束
        DocPrdSections.Normalized normalized = DocPrdSections.normalize(read(sectionsJson), false);
        String title = body.title().trim();
        guardSecrets(normalized.json(), title, body.summary());
        assets.assertExist(normalized.assetIds());
        try {
            long id = store.insert("INSERT INTO doc_prd_version(product_id,version,title,summary,change_kind,status,"
                            + "base_version_id,author_user_id,author_name,content_json,created_by,updated_by) "
                            + "VALUES(?,?,?,?,?,1,?,?,?,?,?,?)",
                    productId, version, title, blankTo(body.summary(), ""), body.changeKind(),
                    base == null ? null : base.id(),
                    user.getId(), DocPrdBookStore.name(user), normalized.json(), userOf(user), userOf(user));
            assets.attach(normalized.assetIds(), user);
            store.audit("version", id, user, "CREATE", version + " of " + body.productKey());
            return detail(store.versionById(id));
        } catch (DuplicateKeyException e) {
            throw new BusinessException(409, "版本號 " + version + " 已存在");
        }
    }

    /** 草稿保存：仅草稿可覆盖，rowVersion 不一致拒绝，避免两人同改一份草稿互相覆盖。 */
    @Transactional
    public VersionDetail saveDraft(String key, DraftSave body) {
        SysUser user = writable();
        VersionRow row = store.versionByKey(key);
        if (row.status() != STATUS_DRAFT) throw new BusinessException(409, "已發布/歸檔快照不可變，請新建版本後編輯");
        if (body.rowVersion() != null && body.rowVersion() != row.rowVersion()) {
            throw new BusinessException(409, "草稿已被他人修改，請重新載入後再保存");
        }
        Set<Long> previousAssets = DocPrdSections.collectAssetIds(read(row.contentJson()));
        DocPrdSections.Normalized normalized = DocPrdSections.normalize(body.sections(), true);
        guardSecrets(normalized.json(), body.title(), row.summary());
        // 正文里引用的资产必须真实存在：拒凭空编造的 assetId（否则阅读侧出现破图且无从追溯）
        assets.assertExist(normalized.assetIds());
        // 批注锚点保护 + 版本行锁：与批注创建串行化，覆盖「编辑期间新建批注」的并发；
        // 已锚定块被改字/拆合/删除则阻止原地保存（纯格式调整与搬移放行）。
        store.jdbc().queryForList("SELECT id FROM doc_prd_version WHERE id=? FOR UPDATE", Long.class, row.id());
        guardAnnotationAnchors(row.id(), read(row.contentJson()), read(normalized.json()));
        int updated = store.jdbc().update("UPDATE doc_prd_version SET title=?,content_json=?,"
                        + "row_version=row_version+1,updated_by=? WHERE id=? AND row_version=?",
                body.title().trim(), normalized.json(), userOf(user), row.id(),
                body.rowVersion() == null ? row.rowVersion() : body.rowVersion());
        if (updated == 0) throw new BusinessException(409, "草稿已被他人修改，請重新載入後再保存");
        assets.attach(normalized.assetIds(), user);
        Set<Long> removedAssets = new LinkedHashSet<>(previousAssets);
        removedAssets.removeAll(normalized.assetIds());
        assets.deleteUnreferenced(removedAssets, user);
        store.audit("version", row.id(), user, "SAVE_DRAFT",
                "章節 " + normalized.sectionCount() + " 節, 資產 " + normalized.assetIds().size() + " 張");
        return detail(store.versionById(row.id()));
    }

    /**
     * 状态流转：发布 / 归档 / 恢复草稿。
     * <p>发布在同一事务里把同产品其余「已發布」版本归档——读侧（书架默认版本、
     * 继续阅读）依赖「最多一个生效版本」这一不变式，不能靠前端自觉。
     */
    @Transactional
    public VersionDetail changeStatus(String key, String status) {
        SysUser user = writable();
        Integer code = STATUS_CODES.get(status);
        if (code == null) throw new BusinessException(400, "狀態只能是 draft/published/archived");
        VersionRow row = store.versionByKey(key);
        if (code == STATUS_PUBLISHED) {
            // 先锁住产品线行再改状态：两个版本并发发布时，各自“把其他已发布版本归档”都看不到对方
            // 尚未提交的新状态（写偏斜），结果同产品线留下两个生效版本——集成测试实测重现过。
            store.jdbc().queryForList(
                    "SELECT id FROM doc_prd_product WHERE id=? FOR UPDATE", Long.class, row.productId());
            DocPrdSections.Normalized normalized = DocPrdSections.normalize(read(row.contentJson()), false);
            if (normalized.sectionCount() == 0) throw new BusinessException(400, "正文為空，不能發布");
            store.jdbc().update("UPDATE doc_prd_version SET status=?,updated_by=? WHERE product_id=? AND status=? "
                            + "AND id<>? AND deleted_at=" + DocPrdBookStore.NOT_DELETED,
                    STATUS_ARCHIVED, userOf(user), row.productId(), STATUS_PUBLISHED, row.id());
        }
        store.jdbc().update("UPDATE doc_prd_version SET status=?,published_at=CASE WHEN ?=? THEN CURRENT_TIMESTAMP "
                        + "ELSE published_at END,row_version=row_version+1,updated_by=? WHERE id=?",
                code, code, STATUS_PUBLISHED, userOf(user), row.id());
        store.audit("version", row.id(), user, "STATUS_" + status.toUpperCase(Locale.ROOT), row.version());
        return detail(store.versionById(row.id()));
    }

    @Transactional
    public void deleteVersion(String key) {
        SysUser user = writable();
        VersionRow row = store.versionByKey(key);
        Set<Long> assetIds = DocPrdSections.collectAssetIds(read(row.contentJson()));
        purgeVersions(List.of(row.id()), userOf(user));
        store.jdbc().update("UPDATE doc_prd_version SET deleted_at=CURRENT_TIMESTAMP,updated_by=? WHERE id=?",
                userOf(user), row.id());
        assets.deleteUnreferenced(assetIds, user);
        store.audit("version", row.id(), user, "DELETE", row.productCode() + " " + row.version());
    }

    /* ────────────────── 内部 ────────────────── */

    private SysUser writable() {
        access.menu("doc-prd-library", "edit");
        access.human();
        return access.user();
    }

    /**
     * 凭据外泄拦截：需求文档会截图贴入后台界面、也会粘贴连接串示例，一旦入库就是向
     * 所有持有查看权的人扩散。只拒写入并报类型，不把命中内容回显到错误信息里。
     */
    private static void guardSecrets(String sectionsJson, String title, String summary) {
        if (DocContentValidation.looksLikeCredential(sectionsJson)
                || DocContentValidation.looksLikeCredential(title)
                || DocContentValidation.looksLikeCredential(summary)) {
            throw new BusinessException(400, "正文或標題疑似包含憑據/私鑰，請移除敏感值後再保存");
        }
    }

    /**
     * 批注锚点保护：本版本已被划线批注锚定的块，若被改字/拆合/删除（text 变化或块消失），
     * 阻止原地保存——批注按 [blockId, 字符偏移) 锚定，文本一改偏移即失效且不可逆沉淀进快照。
     * 纯格式调整与块搬移（text 不变）放行；调用方须先锁版本行以与批注创建串行化。
     */
    private void guardAnnotationAnchors(long versionId, JsonNode oldSections, JsonNode newSections) {
        List<String> segJsons = store.jdbc().queryForList(
                "SELECT segments_json FROM doc_prd_annotation WHERE version_id=?", String.class, versionId);
        if (segJsons.isEmpty()) return;
        Set<String> annotated = new LinkedHashSet<>();
        for (String sj : segJsons) {
            try {
                for (JsonNode seg : mapper.readTree(sj)) {
                    String bid = seg.path("blockId").asText("");
                    if (!bid.isEmpty()) annotated.add(bid);
                }
            } catch (Exception ignore) {
                // 损坏的 segments 不阻断保存（读取侧另行容错）
            }
        }
        if (annotated.isEmpty()) return;
        Map<String, String> oldText = blockTexts(oldSections);
        Map<String, String> newText = blockTexts(newSections);
        for (String bid : annotated) {
            String nt = newText.get(bid);
            if (nt == null || !nt.equals(oldText.get(bid))) {
                throw new BusinessException(409,
                        "本版本已有劃線批註錨定的內容被修改或刪除；為保留批註，請回閱讀頁「編輯」按變更類型另建新草稿後再修改");
            }
        }
    }

    /** 正文所有块的 id → text 映射（table/image 的 text 语义为空串，不影响批注锚点判定）。 */
    private Map<String, String> blockTexts(JsonNode sections) {
        Map<String, String> map = new java.util.HashMap<>();
        if (sections == null || !sections.isArray()) return map;
        for (JsonNode section : sections) {
            JsonNode blocks = section.get("blocks");
            if (blocks == null || !blocks.isArray()) continue;
            for (JsonNode block : blocks) {
                map.put(block.path("id").asText(""), block.path("text").asText(""));
            }
        }
        return map;
    }

    /** 版本删除的连带清理：批注（点赞/回复由外键级联）与阅读态物理删，正文快照只软删留痕。 */
    private void purgeVersions(List<Long> versionIds, String operator) {
        if (versionIds.isEmpty()) return;
        String placeholders = String.join(",", versionIds.stream().map(id -> "?").toList());
        Object[] args = versionIds.toArray();
        store.jdbc().update("DELETE FROM doc_prd_annotation WHERE version_id IN (" + placeholders + ")", args);
        store.jdbc().update("DELETE FROM doc_prd_reading_progress WHERE version_id IN (" + placeholders + ")", args);
        log.debug("需求文檔庫版本清理: {} 個版本, by={}", versionIds.size(), operator);
    }

    private VersionDetail detail(VersionRow row) {
        JsonNode sections = decorate(read(row.contentJson()));
        return new VersionDetail(row.key(), row.id(), row.productCode(), row.version(), row.title(), row.summary(),
                row.changeKind(), STATUS_NAMES.getOrDefault(row.status(), "draft"), row.authorName(),
                DocPrdBookStore.formatTs(row.createdAt()), DocPrdBookStore.formatTs(row.publishedAt()),
                row.baseVersionId() == null ? null : store.versionById(row.baseVersionId()).key(),
                row.rowVersion(), sections);
    }

    /** 出参装饰：把 figureAsset / assetId 还原成前端既有字段口径（figureImage / text = asset:{id}）。 */
    private JsonNode decorate(JsonNode sections) {
        if (!sections.isArray()) return sections;
        for (JsonNode section : sections) {
            if (section instanceof ObjectNode object && object.hasNonNull("figureAsset")) {
                object.put("figureImage", "asset:" + object.get("figureAsset").asLong());
                // figureAsset 是入库内部字段；不能再和展示字段一起回传，否则前端更新 figureImage 后
                // 会把旧数字原样存回来，保存时覆盖新图（经典双字段真值冲突）。
                object.remove("figureAsset");
            }
            JsonNode blocks = section.get("blocks");
            if (blocks == null || !blocks.isArray()) continue;
            for (JsonNode block : blocks) {
                if (block instanceof ObjectNode object && object.hasNonNull("assetId")) {
                    object.put("text", "asset:" + object.get("assetId").asLong());
                    object.remove("assetId");
                }
            }
        }
        return sections;
    }

    private JsonNode read(String json) {
        if (!StringUtils.hasText(json)) return mapper.createArrayNode();
        JsonNode node;
        try {
            node = mapper.readTree(json);
        } catch (Exception e) {
            throw new BusinessException(500, "正文資料已損壞，請聯繫管理員");
        }
        // 双重编码（客户端把数组当字符串上送）再解一层；仍不是数组就拒，
        // 静默当成空章节等于把用户的正文清空，而且调用方看到的是「保存成功」
        if (node.isTextual()) {
            try {
                node = mapper.readTree(node.asText());
            } catch (Exception e) {
                throw new BusinessException(400, "正文格式錯誤：sections 必須是數組");
            }
        }
        if (!node.isArray()) throw new BusinessException(400, "正文格式錯誤：sections 必須是數組");
        return node;
    }

    private Product productOf(String code) {
        List<Product> rows = store.jdbc().query(
                "SELECT p.code,p.name,p.en_name,p.description,p.accent,p.custom_color,p.builtin,"
                        + "c.code AS category_code,p.updated_at FROM doc_prd_product p "
                        + "LEFT JOIN doc_prd_category c ON c.id=p.category_id "
                        + "WHERE p.code=? AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED,
                (rs, i) -> new Product(rs.getString("code"), rs.getString("name"), rs.getString("en_name"),
                        rs.getString("description"), ACCENT_NAMES.getOrDefault(rs.getInt("accent"), "brand"),
                        rs.getString("custom_color"),
                        rs.getString("category_code") == null ? UNCATEGORIZED : rs.getString("category_code"),
                        rs.getInt("builtin") == 1, 0, null,
                        DocPrdBookStore.formatTs(rs.getTimestamp("updated_at").toLocalDateTime())),
                code);
        if (rows.isEmpty()) throw new BusinessException(404, "產品線不存在或已下架");
        return rows.get(0);
    }

    private String requireName(String raw) {
        String name = raw == null ? "" : raw.trim();
        if (name.isEmpty()) throw new BusinessException(400, "頁簽名稱不能為空");
        if (name.length() > 12) throw new BusinessException(400, "頁簽名稱過長（上限 12 字）");
        if (UNCATEGORIZED.equalsIgnoreCase(name)) throw new BusinessException(400, "「other」為系統兜底分類，不可佔用");
        return name;
    }

    private int nextSort() {
        Integer max = store.jdbc().queryForObject(
                "SELECT COALESCE(MAX(sort_order),0) FROM doc_prd_category WHERE deleted_at="
                        + DocPrdBookStore.NOT_DELETED, Integer.class);
        return (max == null ? 0 : max) + 10;
    }

    private int nextProductSort() {
        Integer max = store.jdbc().queryForObject(
                "SELECT COALESCE(MAX(sort_order),0) FROM doc_prd_product WHERE deleted_at="
                        + DocPrdBookStore.NOT_DELETED, Integer.class);
        return (max == null ? 0 : max) + 10;
    }

    private Long categoryIdOrNull(String code) {
        if (!StringUtils.hasText(code) || UNCATEGORIZED.equalsIgnoreCase(code.trim())) return null;
        return store.categoryIdByCode(code.trim());
    }

    private int accentCode(String accent) {
        return ACCENT_CODES.getOrDefault(accent == null ? "brand" : accent.trim(), 1);
    }

    private String colorOf(ProductSave body) {
        return validColor(body.colorHex());
    }

    private String validColor(String hex) {
        if (!StringUtils.hasText(hex)) return null;
        String value = hex.trim();
        if (!value.matches("^#[0-9a-fA-F]{6}$")) throw new BusinessException(400, "封面色僅支援 #RRGGBB");
        return value;
    }

    private static String blankTo(String value, String fallback) {
        return StringUtils.hasText(value) ? value.trim() : fallback;
    }

    private static String userOf(SysUser user) {
        return DocPrdBookStore.name(user);
    }

    /** 稳定业务键：产品线/分类编码由服务端生成，前端不得指定，避免抢占内置键。 */
    private static String newCode(String prefix) {
        return prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 10).toLowerCase(Locale.ROOT);
    }

    private String write(JsonNode sections) {
        if (sections == null || sections.isNull()) return "[]";
        try {
            return mapper.writeValueAsString(sections);
        } catch (Exception e) {
            throw new BusinessException(400, "章節樹格式錯誤");
        }
    }
}
