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

import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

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
    @Autowired private JdbcTemplate jdbc;
    @Autowired private SysUserMapper users;
    private final ObjectMapper mapper = new ObjectMapper();

    private String marker;
    private String productCode;
    private String categoryCode;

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
                jdbc.update("DELETE FROM doc_prd_reading_progress WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_annotation WHERE version_id IN (" + in + ")", args);
                jdbc.update("DELETE FROM doc_prd_version WHERE product_id IN (" + placeholders(products) + ")",
                        products.toArray());
            }
            jdbc.update("DELETE FROM doc_prd_product WHERE code=?", productCode);
        }
        jdbc.update("DELETE FROM doc_prd_audit_event WHERE detail LIKE ?", "%" + marker + "%");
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

    /* ────────────────── 内部工具 ────────────────── */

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
