/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.Asset;
import com.mftb.admin.entity.SysUser;
import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Async;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/**
 * 需求文档库的图片资产：快照截图、本地上传统一走服务端存储，正文里只留本站资产引用。
 *
 * <p>为什么不让前端把 dataURL 塞进正文：localStorage 约 5MB 配额被 base64 截图迅速写满只是表象，
 * 真正的边界问题有三条——正文字段被外部可控数据撑爆、渲染侧出现可执行内容（存储型 XSS）、
 * 以及图片永远绑在单一浏览器里无法共享。改为内容寻址落盘 + 数字指纹去重后三者一并消除。
 *
 * <p>读取有两条通道，服务层校验完全一致，只是身分来源不同：
 * <ul>
 *   <li>{@link #openAuthenticated}：axios 带 JWT，取原始字节 → 前端转 objectURL；</li>
 *   <li>{@link #grant} + {@link #openSigned}：短期 HMAC 签名 URL，供 {@code <img src>} 直接使用。
 *       该路径在 {@code SecurityConfig.WHITE_LIST} 里免 JWT，但签名绑「资产 id + 到期时间」，
 *       验签不通过一律 403——白名单只解决「没有 JWT 也能到得了」，不等于放行，
 *       与会议免登页、进度日报开放页同一口径。</li>
 * </ul>
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class DocPrdAssetService {

    private static final Set<String> ALLOWED_MIME = Set.of("image/png", "image/jpeg", "image/webp");
    private static final int MAX_PIXELS = 40_000_000;

    private final DocPrdBookStore store;
    private final DocNativeAccess access;
    private final DocObjectStorage storage;
    private final ObjectMapper mapper;
    private final ApplicationEventPublisher events;

    @Value("${doc.prd.max-image-bytes:5242880}")
    private long maxBytes;
    /** 服务端压缩目标体积（3MB）：把 (target, maxBytes] 区间的图片重编码到 ≤target 再落盘。 */
    @Value("${doc.prd.compress-target-bytes:3145728}")
    private long compressTargetBytes;
    @Value("${doc.prd.grant-ttl-seconds:900}")
    private long grantTtlSeconds;
    @Value("${jwt.secret}")
    private String signingSecret;

    /* ────────────────── 上传 ────────────────── */

    @Transactional
    public Asset upload(String fileName, String contentType, long contentLength, InputStream input, int source) {
        SysUser user = writable();
        if (contentLength <= 0) throw new BusinessException(411, "上傳必須提供 Content-Length");
        if (contentLength > maxBytes) throw new BusinessException(413, "圖片不能超過 " + (maxBytes / 1024 / 1024) + " MB");
        byte[] bytes;
        try {
            bytes = input.readNBytes((int) Math.min(contentLength + 1, Integer.MAX_VALUE));
        } catch (IOException e) {
            throw new BusinessException(400, "圖片讀取失敗");
        }
        if (bytes.length != contentLength) throw new BusinessException(400, "上傳長度與 Content-Length 不一致");
        if (bytes.length == 0 || bytes.length > maxBytes) throw new BusinessException(413, "圖片大小不合規");

        String extension = extensionOf(fileName, contentType);
        String mime = mimeOf(extension);
        String magicError = validateMagic(extension, bytes);
        if (magicError != null) throw new BusinessException(400, magicError);

        // 必须先按原图校验像素上限：压缩会降采样，事后再量看到的是缩小后的尺寸，
        // 会让原本超限的图片绕过 40MP 防线。头部读取失败仍沿用原先的 0×0 宽容策略。
        int[] inputDimensions = DocPrdImageCompressor.readDimensions(bytes);
        if ((long) inputDimensions[0] * inputDimensions[1] > MAX_PIXELS) {
            throw new BusinessException(400, "圖片像素過大");
        }

        // 服务端压缩双保险：前端 UI 已把快照/上传收敛到 ≤3MB，但这里挡不住其他入口或历史客户端
        // 推来的 3–5MB PNG/WEBP。覆盖全部图片来源，把超预算的图重编码到 ≤target 再落盘，避免大图
        // 迅速占满对象存储（后端不可达时前端还会把它退化成 dataURL 落 localStorage）。解码失败原样保留。
        // 压缩会改变字节/mime/扩展名，故必须放在 sha256 去重之前；原图像素上限已在上面校验。
        long target = Math.min(compressTargetBytes > 0 ? compressTargetBytes : DocPrdImageCompressor.DEFAULT_TARGET_BYTES, maxBytes);
        DocPrdImageCompressor.Result compressed = DocPrdImageCompressor.compressIfNeeded(bytes, mime, extension, target);
        if (compressed.changed()) {
            log.info("需求文檔庫圖片服務端壓縮: {}→{} ({}B→{}B)", mime, compressed.mime(), bytes.length, compressed.bytes().length);
            bytes = compressed.bytes();
            mime = compressed.mime();
            extension = compressed.extension();
        }

        String sha = sha256(bytes);
        ExistingAsset existing = findExisting(sha, bytes.length);
        int[] dims = existing == null ? DocPrdImageCompressor.readDimensions(bytes) : null;
        String objectKey = existing == null || existing.objectKey() == null || existing.objectKey().isBlank()
                ? "prd/" + sha + "." + extension : existing.objectKey();
        Path temp = storage.newTempFile();
        try {
            Files.write(temp, bytes);
            // 内容寻址去重不能只看数据库：切存储/容器重建后，旧行可能还在而对象已丢。
            // 此时必须用本次上传的字节把对象补回当前存储，并把行上的 provider 纠正过来；
            // 否则同一张图会永远 dedupe 回遗失资产，用户「重新上传成功」也救不活正文里的旧引用。
            boolean repaired = existing != null && !objectMatches(objectKey, bytes.length);
            if (existing == null || repaired) storage.put(objectKey, temp);
            if (existing != null) {
                if (repaired || !storage.provider().equals(existing.storageProvider())) {
                    store.jdbc().update("UPDATE doc_prd_asset SET storage_provider=?,object_key=? WHERE id=?",
                            storage.provider(), objectKey, existing.asset().id());
                    store.audit("asset", existing.asset().id(), user, "REPAIR",
                            "restored object on upload, provider=" + storage.provider());
                }
                return existing.asset();
            }
            long id = store.insert("INSERT INTO doc_prd_asset(sha256,object_key,original_name,mime,size_bytes,"
                            + "pixel_width,pixel_height,source,status,storage_provider,uploaded_by) "
                            + "VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                    sha, objectKey, safeName(fileName), mime, bytes.length, dims[0], dims[1],
                    source == 1 || source == 3 ? source : 2, 1, storage.provider(), user.getId());
            store.audit("asset", id, user, "UPLOAD", mime + "," + bytes.length + "B");
            return new Asset(id, urlOf(id), mime, bytes.length, dims[0] == 0 ? null : dims[0],
                    dims[1] == 0 ? null : dims[1], source);
        } catch (RuntimeException e) {
            throw e;
        } catch (IOException e) {
            throw new BusinessException(500, "圖片儲存失敗");
        } finally {
            deleteQuietly(temp);
        }
    }

    /* ────────────────── 读取 ────────────────── */

    /** JWT 通道：取原始字节（前端 objectURL 与导出场景用）。 */
    public ResponseEntity<InputStreamResource> openAuthenticated(long assetId) {
        access.menu("doc-prd-library", "view");
        guardHistoryVisibility(assetId);
        return stream(assetId);
    }

    /** 免 JWT 通道：只认签名，验签通过才回图。 */
    public ResponseEntity<InputStreamResource> openSigned(long assetId, long exp, String sig) {
        if (!verify(assetId, exp, sig)) DocNativeAccess.deny();
        if (Instant.now().getEpochSecond() > exp) throw new BusinessException(403, "圖片連結已過期，請重新載入");
        return stream(assetId);
    }

    /** 签发短期只读 URL（绑 id + 到期，不含身分，因此不可提权也不可控范围）。 */
    public String grant(long assetId) {
        access.menu("doc-prd-library", "view");
        guardHistoryVisibility(assetId);
        Row row = requireAssetRow(assetId);
        requireReadable(assetId, row.objectKey());
        long exp = Instant.now().getEpochSecond() + Math.max(60, grantTtlSeconds);
        return "/doc/v3/prd/assets/" + assetId + "/signed?exp=" + exp + "&sig=" + sign(assetId, exp);
    }

    /** 给前端的有效期回显（与 grant 内部的 60s 下限保持同一真值）。 */
    public long grantTtlSeconds() {
        return Math.max(60, grantTtlSeconds);
    }

    /* ────────────────── 正文引用联动 ────────────────── */

    /** 正文落库前确认引用的资产都存在：编造的 assetId 只会让阅读侧出现无法追溯的破图。 */
    public void assertExist(Set<Long> assetIds) {
        if (assetIds == null || assetIds.isEmpty()) return;
        if (assetIds.size() > 200) throw new BusinessException(400, "單份正文引用的圖片過多（上限 200 張）");
        lockExisting(assetIds);
    }

    /** 内部锁协议允许旧/新正文资产并集；单份正文的200张上限仍由 assertExist 校验。 */
    void lockExisting(Set<Long> assetIds) {
        if (assetIds == null || assetIds.isEmpty()) return;
        List<Long> ids = assetIds.stream().filter(Objects::nonNull).distinct().sorted().toList();
        String placeholders = String.join(",", ids.stream().map(id -> "?").toList());
        // 与删除共用同一把行锁：要么保存先锁住资产、删除看到新引用后跳过；要么删除先提交、
        // 保存随后拿不到行并明确拒绝，避免并发下「引用刚保存就被清掉」。
        List<Long> found = store.jdbc().queryForList(
                "SELECT id FROM doc_prd_asset WHERE id IN (" + placeholders + ") ORDER BY id FOR UPDATE",
                Long.class, ids.toArray());
        if (found.size() != ids.size()) {
            throw new BusinessException(400, "正文含不存在的圖片引用，請重新插入快照後再保存");
        }
    }

    /**
     * 删除已无任何版本引用的资产：文档 JSON 只保存引用，真正字节在对象存储里。
     * <p>引用检查覆盖所有未软删版本（含已发布/归档）；资产按内容哈希去重，跨版本共享时
     * 必须等最后一个引用消失才能删。调用方必须在同一事务内先完成文档更新。
     */
    @Transactional
    public void deleteUnreferenced(Set<Long> assetIds, SysUser user) {
        if (assetIds == null || assetIds.isEmpty()) return;
        // 正文或修订事务回滚时不会投递清理，绝不先删字节再等待快照落库。
        events.publishEvent(new CleanupRequested(Set.copyOf(assetIds), user));
    }

    public record CleanupRequested(Set<Long> assetIds, SysUser user) {}

    @Async
    @TransactionalEventListener(phase=TransactionPhase.AFTER_COMMIT)
    @Transactional(propagation=Propagation.REQUIRES_NEW, isolation=Isolation.READ_COMMITTED)
    public void cleanupAfterCommit(CleanupRequested request) {
        SysUser user = request.user();
        List<Long> ids = request.assetIds().stream().filter(Objects::nonNull).distinct().sorted().toList();
        if (ids.isEmpty()) return;
        String placeholders = String.join(",", ids.stream().map(id -> "?").toList());
        List<AssetObject> rows = store.jdbc().query(
                "SELECT id,object_key FROM doc_prd_asset WHERE id IN (" + placeholders + ") ORDER BY id FOR UPDATE",
                (rs, i) -> new AssetObject(rs.getLong("id"), rs.getString("object_key")), ids.toArray());
        if (rows.isEmpty()) return;

        Set<Long> referenced;
        try {
            // 历史引用不按版本软删过滤：保留修订就必须连带保留它引用的图片。
            referenced = new LinkedHashSet<>(store.jdbc().queryForList(
                    "SELECT asset_id FROM doc_prd_revision_asset WHERE asset_id IN (" + placeholders + ")",
                    Long.class, ids.toArray()));
            List<String> contents = store.jdbc().queryForList(
                    "SELECT content_json FROM doc_prd_version WHERE deleted_at=" + DocPrdBookStore.NOT_DELETED,
                    String.class);
            for (String content : contents) {
                referenced.addAll(DocPrdSections.collectAssetIds(mapper.readTree(content)));
            }
        } catch (JsonProcessingException | IllegalArgumentException e) {
            // 历史正文无法解析时不能猜「还有没有引用」，保守保留资产，绝不误删。
            log.warn("需求文檔庫資產清理跳过：版本正文解析失败，保留候选资产 {} 条", rows.size(), e);
            return;
        }

        for (AssetObject row : rows) {
            if (referenced.contains(row.id())) continue;
            // 先让数据库外键及审计写入裁决，再触碰字节；删除失败抛出以回滚资产行。
            store.jdbc().update("DELETE FROM doc_prd_asset WHERE id=?", row.id());
            store.audit("asset", row.id(), user, "DELETE", "no current or historical references");
            storage.delete(row.objectKey());
        }
    }

    /** 把正文引用到的资产从「暂存」置为「已挂载」。 */
    @Transactional
    public void attach(Set<Long> assetIds, SysUser user) {
        if (assetIds == null || assetIds.isEmpty()) return;
        String placeholders = String.join(",", assetIds.stream().map(id -> "?").toList());
        store.jdbc().update("UPDATE doc_prd_asset SET status=2,attached_at=NOW() WHERE status=1 AND id IN ("
                + placeholders + ")", assetIds.toArray());
        store.audit("asset", assetIds.iterator().next(), user, "ATTACH", "掛載 " + assetIds.size() + " 張");
    }

    /* ────────────────── 内部 ────────────────── */

    private SysUser writable() {
        access.menu("doc-prd-library", "edit");
        access.human();
        return access.user();
    }

    /** 仅存于历史的图片不得通过普通读权限绕过历史正文的编辑权限门禁。 */
    private void guardHistoryVisibility(long assetId) {
        Long historical = store.jdbc().queryForObject("SELECT COUNT(*) FROM doc_prd_revision_asset WHERE asset_id=?", Long.class, assetId);
        if (historical == null || historical == 0) return;
        List<String> current = store.jdbc().queryForList("SELECT v.content_json FROM doc_prd_version v JOIN doc_prd_product p ON p.id=v.product_id "
                + "WHERE v.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.status=1", String.class);
        for (String content : current) {
            if (DocPrdSections.collectAssetIds(DocPrdRevisionContent.read(content)).contains(assetId)) return;
        }
        access.menu("doc-prd-library", "edit");
        access.human();
        Long visible = store.jdbc().queryForObject("SELECT COUNT(*) FROM doc_prd_revision_asset a JOIN doc_prd_revision r ON r.id=a.revision_id "
                + "JOIN doc_prd_version v ON v.id=r.version_id JOIN doc_prd_product p ON p.id=v.product_id WHERE a.asset_id=? "
                + "AND v.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.deleted_at=" + DocPrdBookStore.NOT_DELETED + " AND p.status=1", Long.class, assetId);
        if (visible == null || visible == 0) throw new BusinessException(404, "圖片不存在或不可讀取");
    }

    private ResponseEntity<InputStreamResource> stream(long assetId) {
        Row row = requireAssetRow(assetId);
        requireReadable(assetId, row.objectKey());
        InputStream stream = storage.open(row.objectKey());
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(row.mime()))
                .cacheControl(CacheControl.noStore().cachePrivate())
                .header(HttpHeaders.CONTENT_DISPOSITION,
                        ContentDisposition.inline().filename(row.originalName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff")
                .header("Content-Security-Policy", "default-src 'none'; img-src 'self'")
                .header("Referrer-Policy", "no-referrer")
                .body(new InputStreamResource(stream));
    }

    private ExistingAsset findExisting(String sha, long size) {
        List<ExistingAsset> rows = store.jdbc().query(
                "SELECT id,object_key,storage_provider,mime,size_bytes,pixel_width,pixel_height,source "
                        + "FROM doc_prd_asset WHERE sha256=? AND size_bytes=? FOR UPDATE",
                (rs, i) -> new ExistingAsset(
                        new Asset(rs.getLong("id"), urlOf(rs.getLong("id")), rs.getString("mime"),
                                rs.getLong("size_bytes"),
                                rs.getObject("pixel_width") == null ? null : rs.getInt("pixel_width"),
                                rs.getObject("pixel_height") == null ? null : rs.getInt("pixel_height"),
                                rs.getInt("source")),
                        rs.getString("object_key"), rs.getString("storage_provider")),
                sha, size);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private boolean objectMatches(String objectKey, long expectedSize) {
        try {
            return storage.size(objectKey) == expectedSize;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * 库里有行不代表文件还在：本地对象存储写容器可写层时，镜像滚动/容器重建会洗掉整批图片，
     * 而 {@code doc_prd_asset} 在外部 RDS 所以引用全部存活。
     * <p>不在此处拦的话 {@code storage.open} 会抛 IllegalStateException，被全局处理器回成
     * HTTP 200 + application/json；{@code <img>} 拿到非图片字节只会报 net::ERR_*，
     * 排查时看不到任何状态码（生产实测如此），阅读者只能看到一张破图。
     * 因此这里把「文件已丢」和「暂时读不到」分开：前者回 410 并告诉用户重新插入快照，
     * 后者保留原异常以免误导。
     */
    private void requireReadable(long assetId, String objectKey) {
        try {
            storage.size(objectKey);
        } catch (BusinessException e) {
            throw e;
        } catch (RuntimeException e) {
            throw new BusinessException(410, "圖片檔案已遺失（存儲被重建或尚未落盤），請重新插入快照");
        }
    }

    /**
     * 启动巡检：统计「库里有行、盘上无文件」的资产数。
     * <p>只在启动跑一次且失败不阻断：资产量再大也就一次 size 系统调用，
     * 而静默丢图只能靠用户一张一张发现，这个 WARN 是把事故变成可观测。
     * 存储目录不可写时 size 会一律报错，于是全部计入缺失——那也是事实，本实例确实存不了图。
     */
    @PostConstruct
    void auditStorageLoss() {
        try {
            List<String> keys = store.jdbc().queryForList(
                    "SELECT object_key FROM doc_prd_asset WHERE storage_provider='local' ORDER BY id", String.class);
            if (keys.isEmpty()) return;
            long missing = keys.stream().filter(k -> {
                try {
                    storage.size(k);
                    return false;
                } catch (RuntimeException e) {
                    return true;
                }
            }).count();
            if (missing > 0) {
                log.warn("需求文档库图片资产缺失 {} / {} 张（库里有行、对象存储里没文件）。"
                        + "本地存储未挂持久卷时，镜像滚动会洗掉 /app/.local/doc-assets；"
                        + "请为 DOC_STORAGE_LOCAL_ROOT 挂持久卷或改接共享对象存储，已丢图片无法找回。",
                        missing, keys.size());
            }
        } catch (RuntimeException e) {
            log.info("需求文档库图片资产巡检跳过（表尚未就绪）: {}", e.toString());
        }
    }

    private Row requireAssetRow(long id) {
        List<Row> rows = store.jdbc().query(
                "SELECT id,object_key,mime,original_name FROM doc_prd_asset WHERE id=?",
                (rs, i) -> new Row(rs.getLong("id"), rs.getString("object_key"), rs.getString("mime"),
                        rs.getString("original_name")),
                id);
        if (rows.isEmpty()) throw new BusinessException(404, "圖片不存在");
        return rows.get(0);
    }

    private String urlOf(long id) {
        return "/doc/v3/prd/assets/" + id + "/raw";
    }

    private static String extensionOf(String fileName, String contentType) {
        String name = fileName == null ? "" : fileName.toLowerCase();
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1) : "";
        if (contentType != null && ALLOWED_MIME.contains(contentType.trim().toLowerCase())) {
            return switch (contentType.trim().toLowerCase()) {
                case "image/png" -> "png";
                case "image/jpeg" -> "jpg";
                default -> "webp";
            };
        }
        return switch (ext) {
            case "png" -> "png";
            case "jpg", "jpeg" -> "jpg";
            case "webp" -> "webp";
            default -> null;
        };
    }

    private static String mimeOf(String extension) {
        if (extension == null) throw new BusinessException(400, "僅支持 PNG / JPG / WEBP 圖片");
        return switch (extension) {
            case "png" -> "image/png";
            case "jpg" -> "image/jpeg";
            default -> "image/webp";
        };
    }

    /** 魔数校验：扩展名与 MIME 都可以伪造，字节头不能。 */
    private static String validateMagic(String extension, byte[] bytes) {
        if (extension == null) return "僅支持 PNG / JPG / WEBP 圖片";
        return switch (extension) {
            case "png" -> startsWith(bytes, (byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)
                    ? null : "圖片內容與聲明的類型不符";
            case "jpg" -> startsWith(bytes, (byte) 0xFF, (byte) 0xD8, (byte) 0xFF)
                    ? null : "圖片內容與聲明的類型不符";
            default -> startsWith(bytes, 'R', 'I', 'F', 'F') && bytes.length > 11
                    && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P'
                    ? null : "圖片內容與聲明的類型不符";
        };
    }

    private static boolean startsWith(byte[] bytes, int... prefix) {
        if (bytes.length < prefix.length) return false;
        for (int i = 0; i < prefix.length; i++) {
            if ((bytes[i] & 0xFF) != (prefix[i] & 0xFF)) return false;
        }
        return true;
    }

    private static String safeName(String fileName) {
        String base = fileName == null ? "" : fileName.replaceAll("[\\\\/\\r\\n\\p{Cntrl}]", "_");
        return base.length() > 200 ? base.substring(0, 200) : base;
    }

    private String sign(long assetId, long exp) {
        return hmac(String.valueOf(assetId) + ':' + exp);
    }

    private boolean verify(long assetId, long exp, String sig) {
        if (sig == null || sig.isBlank()) return false;
        String expected = sign(assetId, exp);
        // 定长比较：不等长立即失败，等长走常量时间比较，避免按字节早退的时间侧信道
        if (expected.length() != sig.length()) return false;
        return MessageDigest.isEqual(expected.getBytes(StandardCharsets.UTF_8), sig.getBytes(StandardCharsets.UTF_8));
    }

    private String hmac(String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(signingSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("圖片簽名不可用", e);
        }
    }

    private static String sha256(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }

    private static void deleteQuietly(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (Exception e) {
            log.warn("清理圖片臨時文件失敗: {}", path);
        }
    }

    private record Row(long id, String objectKey, String mime, String originalName) {}
    private record ExistingAsset(Asset asset, String objectKey, String storageProvider) {}
    private record AssetObject(long id, String objectKey) {}
}
