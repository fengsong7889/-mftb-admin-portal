/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.config.DocPrdReaderSchema;
import com.mftb.admin.dto.DocPrdBookDTO.ProgressSave;
import com.mftb.admin.dto.DocPrdBookDTO.AnnotationCreate;
import com.mftb.admin.dto.DocPrdBookDTO.CategorySave;
import com.mftb.admin.dto.DocPrdBookDTO.DraftSave;
import com.mftb.admin.dto.DocPrdBookDTO.ProductSave;
import com.mftb.admin.dto.DocPrdBookDTO.Segment;
import com.mftb.admin.dto.DocPrdBookDTO.VersionCreate;
import com.mftb.admin.dto.DocPrdBookDTO.VersionDetail;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.mapper.SysUserMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.imageio.ImageIO;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 需求文档库真实 MySQL 集成验收：只验 Mockito 证不了的东西——
 * CHECK / 唯一键 / 外键是否真的拦住、软删哨兵能否让同版本号重建、
 * 乐观锁与发布唯一性在并发下是否成立、划线偏移越界是否被拒。
 * <p>仅在注入 DB_URL 时运行；夹具带唯一标记，结束后物理清理本用例自己写的数据。
 */
@SpringBootTest
@EnabledIfEnvironmentVariable(named = "DB_URL", matches = ".+",
        disabledReason = "需要真实 MySQL；CI 无库时跳过")
class DocPrdBookIntegrationTest {

    @Autowired private DocPrdBookService book;
    @Autowired private DocPrdAnnotationService annotations;
    @Autowired private DocPrdFavoriteService favorites;
    @Autowired private DocPrdReadingService reading;
    @Autowired private DocPrdSearchService search;
    @Autowired private DocPrdBookStore store;
    @Autowired private DocPrdAssetService assets;
    @Autowired private DocObjectStorage storage;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private SysUserMapper users;
    private final ObjectMapper mapper = new ObjectMapper();

    private String marker;
    private String productCode;
    private String categoryCode;
    /** 本用例自己插入的资产行：断言失败也要清，否则测试库会堆垃圾 */
    private final List<Long> createdAssetIds = new java.util.ArrayList<>();
    /** 本用例真实上传的对象键：清理时同步删本地/对象存储文件 */
    private final List<String> createdAssetObjectKeys = new java.util.ArrayList<>();

    @BeforeEach void fixture() {
        SysUser admin = users.selectList(null).stream()
                .filter(u -> "admin".equals(u.getRole()) && Integer.valueOf(1).equals(u.getStatus())
                        && !Boolean.TRUE.equals(u.getMustChangePassword()))
                .findFirst().orElse(null);
        assertNotNull(admin, "测试库缺少可用的超级管理员账号");
        asUser(admin);
        marker = "PRDIT" + System.currentTimeMillis();
        // 分类名受产品约束限长 12 字（UI maxLength 同值），故只拿短后缀保 uniqueness
        String tag = String.valueOf(System.currentTimeMillis() % 100_000_000L);
        categoryCode = book.createCategory(new CategorySave("類" + tag, null)).code();
        productCode = book.createProduct(new ProductSave("集成產品線" + marker, "集成測試", categoryCode, null, null)).code();
    }

    @AfterEach void cleanup() {
        List<Long> products = jdbc.queryForList("SELECT id FROM doc_prd_product WHERE code=?", Long.class, productCode);
        if (!products.isEmpty()) {
            List<Long> versions = jdbc.queryForList(
                    "SELECT id FROM doc_prd_version WHERE product_id IN (" + placeholders(products) + ")",
                    Long.class, products.toArray());
            if (!versions.isEmpty()) {
                String in = placeholders(versions);
                Object[] args = versions.toArray();
                jdbc.update("DELETE FROM doc_prd_annotation_reply WHERE annotation_id IN "
                        + "(SELECT id FROM doc_prd_annotation WHERE version_id IN (" + in + "))", args);
                jdbc.update("DELETE FROM doc_prd_annotation_like WHERE annotation_id IN "
                        + "(SELECT id FROM doc_prd_annotation WHERE version_id IN (" + in + "))", args);
                jdbc.update("DELETE FROM doc_prd_bookmark WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_search_index WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_reading_progress WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_annotation WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_version WHERE product_id IN (" + placeholders(products) + ")",
                        products.toArray());
            }
            jdbc.update("DELETE FROM doc_prd_favorite WHERE product_id IN (" + placeholders(products) + ")", products.toArray());
            jdbc.update("DELETE FROM doc_prd_product WHERE code=?", productCode);
        }
        jdbc.update("DELETE FROM doc_prd_audit_event WHERE detail LIKE ?", "%" + marker + "%");
        // 资产行按自增 id 清（original_name 不一定带 marker，断言失败时也必须回收）
        for (String key : createdAssetObjectKeys) {
            try { storage.delete(key); } catch (RuntimeException ignored) { /* 已随引用删除则幂等忽略 */ }
        }
        if (!createdAssetIds.isEmpty()) {
            jdbc.update("DELETE FROM doc_prd_asset WHERE id IN (" + placeholders(createdAssetIds) + ")",
                    createdAssetIds.toArray());
        }
        jdbc.update("DELETE FROM doc_prd_asset WHERE original_name LIKE ?", marker + "%");
        jdbc.update("DELETE FROM doc_prd_category WHERE code=?", categoryCode);
        SecurityContextHolder.clearContext();
    }

    /* ────────────────── 正文边界 ────────────────── */

    @Test void draftSaveRejectsOutOfBoundsAndInlineDataUrls() {
        VersionDetail created = book.createVersion(new VersionCreate(
                productCode, "V1.0.0", "集成正文", "首版", "feature", null, sections("正常段落")));
        assertEquals(1, book.version(created.id()).sections().size());

        // 图片写成 base64 内联：必须拒（否则正文无限膨胀 + 存储型 XSS 面）
        BusinessException dataUrl = assertThrows(BusinessException.class, () -> book.createVersion(
                new VersionCreate(productCode, "V1.0.1", "内联图", "", "patch", null,
                        json("""
                                [{"id":"s","title":"T","caption":"","blocks":[{"id":"b","type":"image","text":"data:image/png;base64,AAA"}]}]
                                """))));
        assertEquals(400, dataUrl.getCode());

        // 格式区间越界：批注锚点会永久错位，必须拒
        BusinessException range = assertThrows(BusinessException.class, () -> book.saveDraft(created.id(),
                new DraftSave("集成正文", json("""
                        [{"id":"s","title":"T","caption":"","blocks":[{"id":"b","type":"p","text":"abc","formats":[{"start":0,"end":99,"bold":true}]}]}]
                        """), created.rowVersion())));
        assertEquals(400, range.getCode());

        // 块 id 重复：diff 与批注都以块 id 为主键，重复即歧义
        BusinessException dup = assertThrows(BusinessException.class, () -> book.createVersion(
                new VersionCreate(productCode, "V1.0.2", "重复块", "", "patch", null, json("""
                        [{"id":"s1","title":"T","caption":"","blocks":[{"id":"b","type":"p","text":"一"},{"id":"b","type":"p","text":"二"}]}]
                        """))));
        assertEquals(400, dup.getCode());

        // 双重编码（客户端把数组当字符串上送）：服务层会拆回数组，不能静默当成空正文
        VersionDetail unwrapped = book.createVersion(new VersionCreate(
                productCode, "V1.0.3", "双重编码", "", "patch", null,
                mapper.getNodeFactory().textNode("[{\"id\":\"s\",\"title\":\"T\",\"caption\":\"\",\"blocks\":[]}]")));
        assertEquals(1, unwrapped.sections().size());
        assertEquals(0, unwrapped.sections().get(0).path("blocks").size());

        // 真正非法的结构（对象而不是数组）：必须拒，而不是当成空章节把正文洗掉
        BusinessException objectPayload = assertThrows(BusinessException.class, () -> book.createVersion(
                new VersionCreate(productCode, "V1.0.4", "非数组", "", "patch", null,
                        json("{\"sections\":[]}"))));
        assertEquals(400, objectPayload.getCode());
    }

    /* ────────────────── 并发与状态机 ────────────────── */

    /**
     * li 块的块级标记（listKind）：ol/ul 必须原样存活过规范化（阅读页据此还原编号/圆点）；
     * 非法值拒；非 li 块丢弃该字段——标记是块类型属性，不是通用字段。
     */
    @Test void listBlockKindSurvivesNormalizationAndRejectsIllegalValues() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V4.0.0", "列表標記", "", "feature", null, json("""
                        [{"id":"s","title":"T","caption":"","blocks":[
                          {"id":"o1","type":"li","text":"甲","listKind":"ol"},
                          {"id":"o2","type":"li","text":"乙","listKind":"ol"},
                          {"id":"u1","type":"li","text":"丙"},
                          {"id":"p1","type":"p","text":"丁","listKind":"ol"}]}]
                        """)));
        var blocks = v.sections().get(0).path("blocks");
        assertEquals("ol", blocks.get(0).path("listKind").asText());
        assertEquals("ol", blocks.get(1).path("listKind").asText());
        // 缺省不写字段（阅读页按 ul 渲染）；非 li 块丢弃块级标记
        assertEquals("", blocks.get(2).path("listKind").asText());
        assertEquals("", blocks.get(3).path("listKind").asText());

        BusinessException bad = assertThrows(BusinessException.class, () -> book.saveDraft(v.id(),
                new DraftSave("非法標記", json("""
                        [{"id":"s","title":"T","caption":"","blocks":[{"id":"o1","type":"li","text":"甲","listKind":"decimal"}]}]
                        """), v.rowVersion())));
        assertEquals(400, bad.getCode());
    }

    @Test void draftSaveUsesOptimisticLockAndPublishedSnapshotIsImmutable() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V2.0.0", "并发正文", "", "feature", null, sections("初版内容")));
        // 携带过期 rowVersion 必须 409（真实并发下后写者不能静默覆盖前者）
        BusinessException stale = assertThrows(BusinessException.class,
                () -> book.saveDraft(v.id(), new DraftSave("旧写入", sections("第二段"), 999)));
        assertEquals(409, stale.getCode());

        VersionDetail saved = book.saveDraft(v.id(), new DraftSave("新标题", sections("第二段"), v.rowVersion()));
        assertEquals(v.rowVersion() + 1, saved.rowVersion());

        book.changeStatus(v.id(), "published");
        BusinessException immutable = assertThrows(BusinessException.class,
                () -> book.saveDraft(v.id(), new DraftSave("想改已发布", sections("x"), saved.rowVersion())));
        assertEquals(409, immutable.getCode());
    }

    @Test void publishKeepsSingleEffectiveVersionPerProduct() {
        VersionDetail a = book.createVersion(new VersionCreate(
                productCode, "V3.0.0", "甲版", "", "feature", null, sections("甲")));
        VersionDetail b = book.createVersion(new VersionCreate(
                productCode, "V3.1.0", "乙版", "", "feature", null, sections("乙")));
        book.changeStatus(a.id(), "published");
        book.changeStatus(b.id(), "published");
        long published = jdbc.queryForObject(
                "SELECT COUNT(*) FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                        + "WHERE p.code=? AND v.status=2 AND v.deleted_at='1970-01-01 00:00:00'",
                Long.class, productCode);
        assertEquals(1, published, "同一产品线必须只有一个生效版本");
    }

    @Test void concurrentPublishYieldsExactlyOneEffectiveVersion() throws Exception {
        VersionDetail a = book.createVersion(new VersionCreate(
                productCode, "V4.0.0", "并发甲", "", "feature", null, sections("甲")));
        VersionDetail b = book.createVersion(new VersionCreate(
                productCode, "V4.1.0", "并发乙", "", "feature", null, sections("乙")));
        List<String> results = runConcurrently(6, index -> {
            try {
                book.changeStatus(index % 2 == 0 ? a.id() : b.id(), "published");
                return "ok";
            } catch (Exception e) {
                return e.getClass().getSimpleName() + ":" + (e instanceof BusinessException be ? be.getCode() : "");
            }
        });
        assertTrue(results.stream().allMatch("ok"::equals), "并发发布不应抛出: " + results);
        long published = jdbc.queryForObject(
                "SELECT COUNT(*) FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                        + "WHERE p.code=? AND v.status=2 AND v.deleted_at='1970-01-01 00:00:00'",
                Long.class, productCode);
        assertEquals(1, published, "并发写入后仍必须只有一个生效版本");
    }

    /* ────────────────── 字典占用与软删哨兵 ────────────────── */

    @Test void categoryDeletionIsBlockedWhileOccupiedAndDbForeignKeyBacksIt() {
        BusinessException occupied = assertThrows(BusinessException.class, () -> book.deleteCategory(categoryCode));
        assertEquals(409, occupied.getCode());
        // 服务层之外，数据库层也必须拦住直接改字典导致的悬挂归类
        Long categoryId = jdbc.queryForObject("SELECT id FROM doc_prd_category WHERE code=?", Long.class, categoryCode);
        assertThrows(DataIntegrityViolationException.class,
                () -> jdbc.update("DELETE FROM doc_prd_category WHERE id=?", categoryId));
    }

    @Test void softDeletedVersionNumberCanBeReused() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V5.0.0", "将被删除", "", "feature", null, sections("x")));
        book.deleteVersion(v.id());
        // 唯一键含 deleted_at 哨兵：已删行不再占位，同号可重建（纯 UNIQUE 会永久占位）
        VersionDetail again = assertDoesNotThrow(() -> book.createVersion(new VersionCreate(
                productCode, "V5.0.0", "重建同号", "", "feature", null, sections("y"))));
        assertEquals("重建同号", again.title());
    }

    /* ────────────────── 批注锚点与点赞幂等 ────────────────── */

    @Test void annotationSegmentsMustLandOnRealBlocksAndLikeToggleIsIdempotent() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V6.0.0", "批注宿主", "", "feature", null, sections("這是一段可劃選的文字")));
        BusinessException bogus = assertThrows(BusinessException.class, () -> annotations.create(v.id(),
                new AnnotationCreate(List.of(new Segment("不存在塊", 0, 2)), "x", "锚点不存在的批注")));
        assertEquals(400, bogus.getCode());

        var created = annotations.create(v.id(), new AnnotationCreate(
                List.of(new Segment("b", 0, 3)), "這是一段", "合法批注"));
        assertNotNull(created);
        // 作者必须来自 JWT 身分而不是前端传值（AnnotationCreate 本就没有 author 字段）
        String authorName = jdbc.queryForObject("SELECT author_name FROM doc_prd_annotation WHERE id=?",
                String.class, created.id());
        assertNotNull(authorName);
        assertFalse(authorName.isBlank(), "批注作者应取自登录身分");

        boolean first = annotations.toggleLike(created.id());
        boolean second = annotations.toggleLike(created.id());
        assertTrue(first);
        assertTrue(!second);
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_annotation_like WHERE annotation_id=?",
                Integer.class, created.id()));
    }

    /**
     * 资产「库里有行、盘上无文件」必须被识别为不可恢复（410）。
     * <p>生产事故形态：本地对象存储落在容器可写层，镜像滚动洗掉文件后，
     * storage.open 的 IllegalStateException 会被全局处理器包成 HTTP 200 + JSON，
     * 前端 {@code <img>} 只报 net::ERR_* 看不到任何状态码——本用例钉住不能再退回到那个形态。
     */
    @Test void assetWithMissingFileIsReportedAsGoneNotSilentlyBroken() {
        long uid = ((SysUser) SecurityContextHolder.getContext().getAuthentication().getDetails()).getId();
        String sha = HexFormat.of().formatHex(sha256("PRDIT-missing-file-" + marker));
        String objectKey = "prd/" + sha + ".png";
        // sha256 列有唯一键，所以用内容杂凑回取 id（INSERT ... LAST_INSERT_ID 不能走 queryForObject）
        jdbc.update("INSERT INTO doc_prd_asset(sha256,object_key,original_name,mime,size_bytes,source,status,storage_provider,uploaded_by) "
                        + "VALUES(?,?,?,?,?,2,1,'local',?)",
                sha, objectKey, "missing.png", "image/png", 1234L, uid);
        Long id = jdbc.queryForObject("SELECT id FROM doc_prd_asset WHERE sha256=?", Long.class, sha);
        assertNotNull(id);
        createdAssetIds.add(id);

        BusinessException grant = assertThrows(BusinessException.class, () -> assets.grant(id));
        assertEquals(410, grant.getCode());
        assertTrue(grant.getMessage().contains("已遺失"), "文案要能让前端区分「已丢」与「暂时取不到」: " + grant.getMessage());
        assertThrows(BusinessException.class, () -> assets.openAuthenticated(id));
    }

    @Test void reuploadOfMissingDeduplicatedAssetRestoresObjectAndProvider() throws Exception {
        byte[] bytes = pngBytes();
        String sha = HexFormat.of().formatHex(sha256(bytes));
        String objectKey = "prd/" + sha + ".png";
        long uid = ((SysUser) SecurityContextHolder.getContext().getAuthentication().getDetails()).getId();
        // 模拟切 OSS 前的历史行：数据库还在，但当前存储里没有对象，provider 也仍是旧值。
        jdbc.update("INSERT INTO doc_prd_asset(sha256,object_key,original_name,mime,size_bytes,source,status,storage_provider,uploaded_by) "
                        + "VALUES(?,?,?,?,?,2,1,'s3',?)",
                sha, objectKey, marker + "-missing.png", "image/png", bytes.length, uid);
        Long id = jdbc.queryForObject("SELECT id FROM doc_prd_asset WHERE sha256=?", Long.class, sha);
        assertNotNull(id);
        createdAssetIds.add(id);
        assertThrows(BusinessException.class, () -> assets.grant(id));

        try {
            var uploaded = assets.upload(marker + "-missing.png", "image/png", bytes.length,
                    new ByteArrayInputStream(bytes), 2);
            assertEquals(id, uploaded.id(), "重传同一张图必须复用原 id，正文引用才不会断");
            assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_asset WHERE sha256=?", Integer.class, sha));
            assertEquals(bytes.length, storage.size(objectKey), "重传必须把遗失对象补回当前存储");
            assertEquals(storage.provider(), jdbc.queryForObject(
                    "SELECT storage_provider FROM doc_prd_asset WHERE id=?", String.class, id),
                    "旧 provider 行必须纠正为当前存储");
            assertDoesNotThrow(() -> assets.grant(id));
        } finally {
            storage.delete(objectKey);
        }
    }

    @Test void canonicalAssetFieldsOverrideStaleLegacyNumbersAndAllowClear() {
        var normalized = DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","figureImage":"asset:6","figureAsset":2,
                  "blocks":[{"id":"b","type":"image","text":"asset:7","assetId":3,"width":100}]}]
                """), true);
        var stored = json(normalized.json());
        assertEquals(6, stored.get(0).path("figureAsset").asLong(), "新配图必须压过残留的旧数字");
        assertEquals(7, stored.get(0).path("blocks").get(0).path("assetId").asLong(),
                "新正文配图必须压过残留的旧数字");
        assertEquals(Set.of(6L, 7L), normalized.assetIds());

        var cleared = DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","figureImage":"","figureAsset":2,"blocks":[]}]
                """), true);
        assertFalse(json(cleared.json()).get(0).has("figureAsset"), "清空展示字段不能被旧数字复活");
    }

    @Test void mathBlockKeepsLatexAndRejectsDirtyFields() {
        var normalized = DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","blocks":[
                  {"id":"m1","type":"math","text":"E = m c^2"},
                  {"id":"m2","type":"math","text":"x","mathDisplay":false}]}]
                """), true);
        var blocks = json(normalized.json()).get(0).path("blocks");
        assertEquals("math", blocks.get(0).path("type").asText());
        assertEquals("E = m c^2", blocks.get(0).path("text").asText());
        assertFalse(blocks.get(0).has("formats"), "公式块不得回填行内格式空锚点");
        assertFalse(blocks.get(1).path("mathDisplay").asBoolean(true), "mathDisplay=false 必须原样持久化");
        assertThrows(BusinessException.class, () -> DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","blocks":[{"id":"m","type":"math","text":"x","rows":[]}]}]
                """), true), "脏字段必须显式拒绝，不允许阅读页与编辑页各解读一套");
    }

    @Test void inlineFormatsSupportItalicAndUtf16Offsets() {
        // italic 与 bold/underline 同口径持久化（统一编辑器新增的行内格式）
        var normalized = DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","blocks":[
                  {"id":"b","type":"p","text":"abcd","formats":[{"start":0,"end":2,"italic":true}]}]}]
                """), true);
        var fmt = json(normalized.json()).get(0).path("blocks").get(0).path("formats").get(0);
        assertTrue(fmt.path("italic").asBoolean(), "italic 必须原样持久化");

        // UTF-16 偏移："a😀" 的 String.length()=3（emoji 占 2 个 code unit），codePointCount=2。
        // 合法区间 [0,3) 在旧 codePointCount 口径下会因 end>2 被误拒；修正后必须通过。
        var emoji = DocPrdSections.normalize(json("""
                [{"id":"s","title":"T","caption":"","blocks":[
                  {"id":"b","type":"p","text":"a\\ud83d\\ude00","formats":[{"start":0,"end":3,"bold":true}]}]}]
                """), true);
        var eFmt = json(emoji.json()).get(0).path("blocks").get(0).path("formats").get(0);
        assertEquals(0, eFmt.path("start").asInt());
        assertEquals(3, eFmt.path("end").asInt(), "偏移按 UTF-16 code unit 计，emoji 区间不得被误拒");
    }

    @Test void apiDecorationDoesNotLeakLegacyNumericAssetFields() {
        long figureId = insertAssetRow("figure.png");
        long blockId = insertAssetRow("block.png");
        VersionDetail created = book.createVersion(new VersionCreate(
                productCode, "V7.0.0", "资产字段契约", "", "feature", null,
                json("""
                        [{"id":"s","title":"T","caption":"","figureImage":"asset:%d",
                          "blocks":[{"id":"b","type":"image","text":"asset:%d","width":100}]}]
                        """.formatted(figureId, blockId))));
        var section = book.version(created.id()).sections().get(0);
        assertEquals("asset:" + figureId, section.path("figureImage").asText());
        assertFalse(section.has("figureAsset"), "API 不应把内部 figureAsset 混回前端状态");
        var block = section.path("blocks").get(0);
        assertEquals("asset:" + blockId, block.path("text").asText());
        assertFalse(block.has("assetId"), "API 不应把内部 assetId 混回前端状态");
    }

    private long insertAssetRow(String fileName) {
        long uid = ((SysUser) SecurityContextHolder.getContext().getAuthentication().getDetails()).getId();
        String sha = HexFormat.of().formatHex(sha256(marker + fileName + System.nanoTime()));
        String objectKey = "prd/" + sha + ".png";
        jdbc.update("INSERT INTO doc_prd_asset(sha256,object_key,original_name,mime,size_bytes,source,status,storage_provider,uploaded_by) "
                        + "VALUES(?,?,?,?,?,2,1,'local',?)",
                sha, objectKey, marker + "-" + fileName, "image/png", 1234L, uid);
        long id = jdbc.queryForObject("SELECT id FROM doc_prd_asset WHERE sha256=?", Long.class, sha);
        createdAssetIds.add(id);
        return id;
    }

    @Test void deletingOnlyReferenceRemovesAssetRowAndObject() throws Exception {
        TestAsset asset = uploadAsset("delete-only.png");
        VersionDetail created = book.createVersion(new VersionCreate(
                productCode, "V8.0.0", "删除唯一引用", "", "feature", null,
                figureSections(asset.id())));
        book.saveDraft(created.id(), new DraftSave("删除唯一引用",
                json("[{\"id\":\"s\",\"title\":\"T\",\"caption\":\"\",\"blocks\":[]}]"), created.rowVersion()));
        assertAssetGone(asset);
    }

    @Test void replacingImageKeepsOldAssetReferencedByAnotherVersion() throws Exception {
        TestAsset oldAsset = uploadAsset("old-shared.png");
        TestAsset replacement = uploadAsset("replacement.png");
        VersionDetail base = book.createVersion(new VersionCreate(
                productCode, "V8.1.0", "共享旧图", "", "feature", null, figureSections(oldAsset.id())));
        VersionDetail draft = book.createVersion(new VersionCreate(
                productCode, "V8.2.0", "替换草稿", "", "patch", base.id(), sections("x")));
        book.saveDraft(draft.id(), new DraftSave("替换草稿", figureSections(replacement.id()), draft.rowVersion()));
        assertAssetPresent(oldAsset);
        assertAssetPresent(replacement);
    }

    @Test void sharedAssetDeletedOnlyAfterLastVersionReferenceRemoved() throws Exception {
        TestAsset shared = uploadAsset("shared-last-ref.png");
        VersionDetail first = book.createVersion(new VersionCreate(
                productCode, "V8.3.0", "共享一", "", "feature", null, figureSections(shared.id())));
        VersionDetail second = book.createVersion(new VersionCreate(
                productCode, "V8.4.0", "共享二", "", "feature", null, figureSections(shared.id())));
        book.deleteVersion(first.id());
        assertAssetPresent(shared);
        book.deleteVersion(second.id());
        assertAssetGone(shared);
    }

    @Test void createVersionRejectsMissingAssetReference() {
        BusinessException error = assertThrows(BusinessException.class, () -> book.createVersion(new VersionCreate(
                productCode, "V8.5.0", "伪造引用", "", "feature", null, figureSections(999999999L))));
        assertEquals(400, error.getCode());
    }

    private TestAsset uploadAsset(String fileName) throws Exception {
        byte[] bytes = pngBytes(fileName.hashCode());
        var uploaded = assets.upload(fileName, "image/png", bytes.length, new ByteArrayInputStream(bytes), 2);
        String objectKey = "prd/" + HexFormat.of().formatHex(sha256(bytes)) + ".png";
        createdAssetIds.add(uploaded.id());
        createdAssetObjectKeys.add(objectKey);
        return new TestAsset(uploaded.id(), objectKey, bytes);
    }

    private com.fasterxml.jackson.databind.JsonNode figureSections(long assetId) {
        return json("""
                [{"id":"s","title":"T","caption":"","figureImage":"asset:%d","blocks":[]}]
                """.formatted(assetId));
    }

    private void assertAssetPresent(TestAsset asset) {
        assertEquals(1, jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_asset WHERE id=?", Integer.class, asset.id()));
        assertEquals(asset.bytes().length, storage.size(asset.objectKey()));
    }

    private void assertAssetGone(TestAsset asset) {
        assertEquals(0, jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_asset WHERE id=?", Integer.class, asset.id()));
        assertThrows(RuntimeException.class, () -> storage.size(asset.objectKey()));
    }

    private record TestAsset(long id, String objectKey, byte[] bytes) {}

    @Test void readerMigrationReplaysWithoutOverwritingUserData() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V9.0.0", "阅读工具", "", "feature", null, sections("中文搜尋測試")));
        String anchor = "{\"sectionId\":\"s\",\"blockId\":\"b\"}";
        long bookmark = favorites.addBookmark(v.id(), anchor, "测试书签");
        favorites.toggleFavorite(productCode);
        reading.saveProgress(v.id(), new ProgressSave(2, 10, anchor, "revision-1"));
        DocPrdReaderSchema.migrate(jdbc);
        DocPrdReaderSchema.verify(jdbc);
        DocPrdReaderSchema.migrate(jdbc);
        DocPrdReaderSchema.verify(jdbc);
        assertEquals(anchor, favorites.listBookmarks(v.id()).get(0).get("anchorJson"));
        assertTrue(favorites.listFavorites().stream().anyMatch(f -> productCode.equals(f.get("productKey"))));
        var progress = reading.recent(20).stream().filter(p -> p.versionId().equals(v.id())).findFirst().orElseThrow();
        assertEquals(anchor, progress.anchorJson());
        assertEquals("revision-1", progress.contentRevision());
        assertEquals(2, progress.pageIndex());
        // 即使猜到书签主键，另一个用户也不能读取或删除。
        var other = org.mockito.Mockito.mock(DocNativeAccess.class);
        org.mockito.Mockito.when(other.actor()).thenReturn(-1L);
        var isolated = new DocPrdFavoriteService(store, other);
        assertTrue(isolated.listBookmarks(v.id()).isEmpty());
        assertEquals(404, assertThrows(BusinessException.class, () -> isolated.deleteBookmark(bookmark)).getCode());
        favorites.deleteBookmark(bookmark);
        assertTrue(favorites.listBookmarks(v.id()).isEmpty());
        favorites.toggleFavorite(productCode);
        assertFalse(favorites.listFavorites().stream().anyMatch(f -> productCode.equals(f.get("productKey"))));
        reading.saveProgress(v.id(), new ProgressSave(3, 10, null, null));
        assertEquals(3, reading.recent(20).stream().filter(p -> p.versionId().equals(v.id())).findFirst().orElseThrow().pageIndex());
    }

    @Test void annotationResolutionRoundTripsAndRejectsStaleOrUnauthorizedUpdates() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V9.1.0", "批注状态", "", "feature", null, sections("批注正文")));
        var ann = annotations.create(v.id(), new AnnotationCreate(List.of(new Segment("b", 0, 2)), "批注", "待解决"));
        annotations.resolve(ann.id(), true, 0);
        var resolved = annotations.list(v.id()).get(0);
        assertTrue(resolved.resolved());
        assertEquals(1, resolved.stateVersion());
        assertEquals(409, assertThrows(BusinessException.class, () -> annotations.resolve(ann.id(), false, 0)).getCode());
        annotations.resolve(ann.id(), false, resolved.stateVersion());
        assertFalse(annotations.list(v.id()).get(0).resolved());
        assertEquals(2, annotations.list(v.id()).get(0).stateVersion());
        var other = org.mockito.Mockito.mock(DocNativeAccess.class);
        SysUser outsider = new SysUser();
        outsider.setId(-1L);
        org.mockito.Mockito.when(other.user()).thenReturn(outsider);
        var isolated = new DocPrdAnnotationService(store, other, mapper);
        assertEquals(403, assertThrows(BusinessException.class, () -> isolated.resolve(ann.id(), true, 2)).getCode());
        assertEquals(2, annotations.list(v.id()).get(0).stateVersion());
    }

    @Test void ngramIndexSupportsParameterizedChineseSearch() {
        VersionDetail v = book.createVersion(new VersionCreate(
                productCode, "V9.2.0", "索引测试", "", "feature", null, sections("中文搜尋測試")));
        search.reindexVersion(v.id(), List.of(java.util.Map.of(
                "sectionTitle", "测试章节", "blockType", "p", "searchText", "中文搜尋測試",
                "anchor", java.util.Map.of("sectionId", "s", "blockId", "b"))));
        var result = search.search(new DocPrdSearchService.SearchRequest(
                List.of(v.id()), "搜尋", "text", null, null, null, null, 10));
        assertEquals(1, result.items().size());
        assertEquals(v.id(), result.items().get(0).versionKey());
        assertTrue(result.items().get(0).anchorJson().contains("sectionId"));
    }

    /* ────────────────── 内部工具 ────────────────── */

    private static byte[] pngBytes() throws Exception {
        return pngBytes(0);
    }

    private static byte[] pngBytes(int rgb) throws Exception {
        var image = new BufferedImage(2, 3, BufferedImage.TYPE_INT_RGB);
        image.setRGB(0, 0, rgb);
        var out = new ByteArrayOutputStream();
        assertTrue(ImageIO.write(image, "png", out));
        return out.toByteArray();
    }

    private static byte[] sha256(String text) {
        return sha256(text.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] sha256(byte[] bytes) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(bytes);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private java.util.List<String> runConcurrently(int threads, java.util.function.IntFunction<String> task) throws Exception {
        // 工作线程拿不到 ThreadLocal 的登录态，必须显式把当前认证带进去，否则服务层按未认证 401 拒掉
        var carried = SecurityContextHolder.getContext().getAuthentication();
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch ready = new CountDownLatch(threads);
        CountDownLatch go = new CountDownLatch(1);
        java.util.List<String> out = new java.util.ArrayList<>();
        try {
            var futures = new java.util.ArrayList<java.util.concurrent.Future<String>>();
            for (int i = 0; i < threads; i++) {
                int index = i;
                futures.add(pool.submit(() -> {
                    SecurityContextHolder.getContext().setAuthentication(carried);
                    try {
                        ready.countDown();
                        go.await(10, TimeUnit.SECONDS);
                        return task.apply(index);
                    } finally {
                        SecurityContextHolder.clearContext();
                    }
                }));
            }
            assertTrue(ready.await(10, TimeUnit.SECONDS));
            go.countDown();
            for (var future : futures) out.add(future.get(30, TimeUnit.SECONDS));
            return out;
        } finally {
            pool.shutdownNow();
        }
    }

    /** 把 JSON 文本解析成节点：valueToTree(String) 会得 TextNode（等于上送一个字符串而不是数组） */
    private com.fasterxml.jackson.databind.JsonNode json(String raw) {
        try {
            return mapper.readTree(raw);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private java.util.List<com.fasterxml.jackson.databind.JsonNode> parseSections(String text) {
        try {
            var root = mapper.readTree("""
                    [{"id":"s","title":"產品概述","caption":"圖","blocks":[{"id":"b","type":"p","text":"%s"}]}]
                    """.formatted(text.replace("\"", "\\\"")));
            return java.util.stream.StreamSupport.stream(root.spliterator(), false).toList();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private com.fasterxml.jackson.databind.JsonNode sections(String text) {
        return mapper.valueToTree(parseSections(text));
    }

    private static String placeholders(List<Long> ids) {
        return String.join(",", ids.stream().map(id -> "?").toList());
    }

    private void asUser(SysUser user) {
        var auth = new UsernamePasswordAuthenticationToken(user.getUsername(), null,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        auth.setDetails(user);
        SecurityContextHolder.getContext().setAuthentication(auth);
    }
}
