/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.util.StreamUtils;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.HashMap;
import java.util.Map;

/**
 * 需求文档库建档种子：把构建期导出的 {@code doc-prd-book-seed.json} 落进空库。
 *
 * <p>幂等按「行」判定而不是「表是否为空」：一次失败的重启可能已经插入了分类与产品线，
 * 若用表级判断就会把剩下的版本永远漏种。逐行 NOT EXISTS 让任何中断点都能安全重放。
 * <p>资源缺失或解析失败必须抛出，不得吞异常继续——吞掉会让 applyOnce 误记成功、
 * 下次启动不再重试，最终表现为一套「建了表但没有示例数据」的空壳环境。
 */
@Slf4j
public final class DocPrdBookSeed {

    public static final String RESOURCE = "doc-prd-book-seed.json";
    private static final DateTimeFormatter TS = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");
    private static final Map<String, Integer> STATUS = Map.of("draft", 1, "published", 2, "archived", 3);
    private static final Map<String, Integer> ACCENT = Map.of("brand", 1, "info", 2, "purple", 3, "success", 4);
    private static final ObjectMapper MAPPER = new ObjectMapper();

    private DocPrdBookSeed() {}

    public static void migrate(JdbcTemplate jdbc) {
        JsonNode root = read();
        Map<String, Long> categories = new HashMap<>();
        Map<String, Long> products = new HashMap<>();
        Map<String, Long> versions = new HashMap<>();

        int sort = 10;
        for (JsonNode node : root.path("categories")) {
            String code = node.path("code").asText("");
            String name = node.path("name").asText("");
            if (code.isEmpty() || name.isEmpty()) continue;
            if (exists(jdbc, "SELECT COUNT(*) FROM doc_prd_category WHERE code=?", code)) continue;
            jdbc.update("INSERT INTO doc_prd_category(code,name,sort_order,builtin,created_by,updated_by) "
                    + "VALUES(?,?,?,1,'system','system')", code, name, sort);
            sort += 10;
        }
        jdbc.query("SELECT code,id FROM doc_prd_category", rs -> {
            categories.put(rs.getString("code"), rs.getLong("id"));
        });

        int productSort = 10;
        for (JsonNode node : root.path("products")) {
            String code = node.path("code").asText("");
            if (code.isEmpty()) continue;
            if (exists(jdbc, "SELECT COUNT(*) FROM doc_prd_product WHERE code=?", code)) {
                productSort += 10;
                continue;
            }
            String category = node.path("category").asText("other");
            jdbc.update("INSERT INTO doc_prd_product(code,name,en_name,description,accent,custom_color,category_id,"
                            + "builtin,status,sort_order,created_by,updated_by) VALUES(?,?,?,?,?,?,?,1,1,?,'system','system')",
                    code, node.path("name").asText(""), node.path("enName").asText(""), node.path("desc").asText(""),
                    ACCENT.getOrDefault(node.path("accent").asText("brand"), 1),
                    node.path("customColor").isNull() ? null : node.path("customColor").asText(),
                    categories.get(category), productSort);
            productSort += 10;
        }
        jdbc.query("SELECT code,id FROM doc_prd_product", rs -> {
            products.put(rs.getString("code"), rs.getLong("id"));
        });

        for (JsonNode node : root.path("versions")) {
            Long productId = products.get(node.path("productCode").asText(""));
            String version = node.path("version").asText("");
            if (productId == null || version.isEmpty()) continue;
            if (exists(jdbc, "SELECT COUNT(*) FROM doc_prd_version WHERE product_id=? AND version=?", productId, version)) {
                continue;
            }
            int status = STATUS.getOrDefault(node.path("status").asText("draft"), 1);
            Timestamp published = parse(node.path("publishedAt").asText(null));
            Timestamp created = parse(node.path("createdAt").asText(null));
            try {
                jdbc.update("INSERT INTO doc_prd_version(product_id,version,title,summary,change_kind,status,"
                                + "author_name,published_at,created_at,content_json,created_by,updated_by) "
                                + "VALUES(?,?,?,?,?,?,?,?,?,?, 'system','system')",
                        productId, version, node.path("title").asText(""), node.path("summary").asText(""),
                        node.path("changeKind").asText("feature"), status, node.path("authorName").asText(""),
                        published, created == null ? Timestamp.valueOf(LocalDateTime.now()) : created,
                        MAPPER.writeValueAsString(node.path("sections")));
            } catch (Exception e) {
                throw new IllegalStateException("需求文檔庫建档种子写入失败: " + version, e);
            }
        }
        jdbc.query("SELECT v.id,LOWER(CONCAT(p.code,'-',v.version)) AS biz_key FROM doc_prd_version v "
                + "JOIN doc_prd_product p ON p.id=v.product_id", rs -> {
            versions.put(rs.getString("biz_key"), rs.getLong("id"));
        });

        for (JsonNode node : root.path("annotations")) {
            Long versionId = versions.get(node.path("versionKey").asText("").toLowerCase());
            if (versionId == null) continue;
            String comment = node.path("comment").asText("");
            if (comment.isEmpty()) continue;
            if (exists(jdbc, "SELECT COUNT(*) FROM doc_prd_annotation WHERE version_id=? AND content=?",
                    versionId, comment)) {
                continue;
            }
            Timestamp created = parse(node.path("createdAt").asText(null));
            try {
                jdbc.update("INSERT INTO doc_prd_annotation(version_id,segments_json,quote,content,author_name,created_at) "
                                + "VALUES(?,?,?,?,?,?)",
                        versionId, MAPPER.writeValueAsString(node.path("segments")),
                        node.path("quote").asText(""), comment, node.path("authorName").asText(""),
                        created == null ? Timestamp.valueOf(LocalDateTime.now()) : created);
            } catch (Exception e) {
                throw new IllegalStateException("需求文檔庫批注种子写入失败: " + comment.substring(0, Math.min(20, comment.length())), e);
            }
        }
    }

    /** 后置校验：种子条目数与实际行数对齐，缺任何一类都判定未就绪（不记成功版本，下次启动重试）。 */
    public static void verify(JdbcTemplate jdbc) {
        JsonNode root = read();
        require(jdbc, "doc_prd_category", root.path("categories").size());
        require(jdbc, "doc_prd_product", root.path("products").size());
        require(jdbc, "doc_prd_version", root.path("versions").size());
        Integer annotations = jdbc.queryForObject("SELECT COUNT(*) FROM doc_prd_annotation", Integer.class);
        int expected = root.path("annotations").size();
        if (annotations == null || annotations < expected) {
            throw new IllegalStateException("需求文檔庫批注种子未就绪: 實際 " + annotations + "，期望 >= " + expected);
        }
    }

    private static JsonNode read() {
        ClassPathResource resource = new ClassPathResource(RESOURCE);
        if (!resource.exists()) {
            throw new IllegalStateException("找不到需求文檔庫建档种子资源: " + RESOURCE);
        }
        try (InputStream in = resource.getInputStream()) {
            return MAPPER.readTree(StreamUtils.copyToString(in, StandardCharsets.UTF_8));
        } catch (IOException e) {
            throw new IllegalStateException("需求文檔庫建档种子解析失败", e);
        }
    }

    private static boolean exists(JdbcTemplate jdbc, String sql, Object... args) {
        Integer count = jdbc.queryForObject(sql, Integer.class, args);
        return count != null && count > 0;
    }

    private static void require(JdbcTemplate jdbc, String table, int expected) {
        Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM " + table, Integer.class);
        if (count == null || count < expected) {
            throw new IllegalStateException("需求文檔庫种子未就绪: " + table + " 實際 " + count + "，期望 >= " + expected);
        }
    }

    private static Timestamp parse(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Timestamp.valueOf(LocalDateTime.parse(raw.trim(), TS));
        } catch (Exception e) {
            log.warn("建档种子时间格式无法解析，按当前时间落库: {}", raw);
            return null;
        }
    }
}
