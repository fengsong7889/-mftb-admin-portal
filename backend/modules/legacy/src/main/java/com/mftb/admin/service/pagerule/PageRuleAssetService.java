/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.pagerule;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;

/**
 * 页面级规则说明的配图资产（内容寻址 + 本地存储）。
 *
 * <p><b>为什么内容寻址</b>：同一张截图被多次粘贴时只落一份，避免存储无限膨胀；
 * object_key 由哈希派生，<b>不接受使用者可控路径</b>，从根上堵住路径穿越。
 *
 * <p><b>为什么只提供带 JWT 的字节流通道</b>：免 JWT 的签名通道需要在 SecurityConfig 白名单里再开一个口子，
 * 而规则说明的配图量级远小于文档库，前端 {@code PrdImage} 在拿不到签名 URL 时会自动退回
 * 「带 JWT 拉 blob → objectURL」，功能完整且不扩大攻击面。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PageRuleAssetService {

    private static final Set<String> ALLOWED_MIME = Set.of("image/png", "image/jpeg", "image/webp");
    private static final long MAX_BYTES = 5L * 1024 * 1024;

    private final JdbcTemplate jdbc;
    private final OperatorResolver operators;
    private final PermissionService permissions;

    /** 资产落盘目录：默认项目本地 .local（已 gitignore），可用配置覆盖 */
    @Value("${page.rule.asset-dir:.local/page-rule-assets}")
    private String assetDir;

    public record Asset(long id, String mime, long sizeBytes, String objectKey) {}

    /** 上传原始字节体：仅 PNG/JPG/WEBP，≤5MB；同内容去重 */
    public Asset upload(String fileName, String contentType, long contentLength, InputStream body, int source) {
        SysUser user = requireEditor();
        String mime = contentType == null ? "" : contentType.split(";")[0].trim().toLowerCase();
        if (!ALLOWED_MIME.contains(mime)) {
            throw new BusinessException(400, "僅支持 PNG / JPG / WEBP 圖片");
        }
        if (contentLength <= 0 || contentLength > MAX_BYTES) {
            throw new BusinessException(400, "圖片大小需在 5MB 以內");
        }
        if (source < 1 || source > 3) throw new BusinessException(400, "圖片來源非法");
        try {
            byte[] bytes = body.readNBytes((int) MAX_BYTES + 1);
            if (bytes.length == 0 || bytes.length > MAX_BYTES) {
                throw new BusinessException(400, "圖片大小需在 5MB 以內");
            }
            String sha256 = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
            // object_key 由哈希派生，不含任何使用者输入
            String objectKey = "page-rule/" + sha256.substring(0, 2) + "/" + sha256;
            Path target = assetDir().resolve(objectKey);
            Files.createDirectories(target.getParent());
            if (!Files.exists(target)) Files.write(target, bytes);

            List<Long> existing = jdbc.queryForList(
                    "SELECT id FROM page_rule_asset WHERE sha256=? LIMIT 1", Long.class, sha256);
            long id;
            if (existing.isEmpty()) {
                jdbc.update("INSERT INTO page_rule_asset (sha256,object_key,original_name,mime,size_bytes,source,status,uploaded_by) "
                                + "VALUES (?,?,?,?,?,?,1,?)",
                        sha256, objectKey, fileName == null ? "" : fileName.substring(0, Math.min(fileName.length(), 200)),
                        mime, bytes.length, source, user.getId());
                id = jdbc.queryForObject("SELECT LAST_INSERT_ID()", Long.class);
            } else {
                id = existing.get(0);
            }
            return new Asset(id, mime, bytes.length, objectKey);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("規則說明圖片上傳失敗", e);
            throw new BusinessException(500, "圖片處理失敗，請換一張試試");
        }
    }

    /** 读取资产字节（调用方负责鉴权：需要该页面写权限） */
    public byte[] read(long id) {
        requireEditor();
        List<String> keys = jdbc.queryForList("SELECT object_key FROM page_rule_asset WHERE id=?", String.class, id);
        if (keys.isEmpty()) throw new BusinessException(404, "圖片不存在");
        try {
            Path path = assetDir().resolve(keys.get(0));
            if (!Files.exists(path)) throw new BusinessException(404, "圖片檔案缺失");
            return Files.readAllBytes(path);
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("規則說明圖片讀取失敗 id={}", id, e);
            throw new BusinessException(500, "圖片讀取失敗");
        }
    }

    public String mimeOf(long id) {
        List<String> mimes = jdbc.queryForList("SELECT mime FROM page_rule_asset WHERE id=?", String.class, id);
        return mimes.isEmpty() ? "application/octet-stream" : mimes.get(0);
    }

    private Path assetDir() {
        return Paths.get(assetDir).toAbsolutePath().normalize();
    }

    /** 配图属于正文的一部分：只有能编辑规则说明的人才能上传 / 读取 */
    private SysUser requireEditor() {
        SysUser user = operators.currentUser();
        if (user == null) throw new BusinessException(401, "請先登入");
        if (!permissions.hasPermission(user, PageRuleService.EDIT_MENU_KEY, PageRuleService.EDIT_ACTION)) {
            throw new BusinessException(403, "無權操作規則說明配圖");
        }
        return user;
    }
}
