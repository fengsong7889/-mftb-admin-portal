/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.impl;

import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.doc.DocObjectStorage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.regex.Pattern;

/**
 * 广告展示素材（封面/介绍/示例图）上传与读取。
 *
 * <p>复用文档模块的对象存储抽象（生产 S3 兼容、开发本地盘），业务表只存 object_key。
 * object_key 由内容哈希 + 扩展名构成，因此同图重复上传天然去重，也不会被猜到路径。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class AdDisplayAssetService {

    /** 对象键前缀：本服务唯一可写、可读的命名空间 */
    public static final String KEY_PREFIX = "ad-display/";

    /** 仅接受本服务产出的键：前缀 + 64 位十六进制哈希 + 受控扩展名 */
    private static final Pattern OBJECT_KEY = Pattern.compile("^ad-display/[a-f0-9]{64}\\.(png|jpg|jpeg|webp|gif)$");

    private static final long MAX_BYTES = 5L * 1024 * 1024;

    private final DocObjectStorage storage;

    /** 键格式校验：配置保存与读取两侧共用，杜绝越权读别的命名空间 */
    public static boolean isValidObjectKey(String objectKey) {
        return objectKey != null && OBJECT_KEY.matcher(objectKey).matches();
    }

    /** 上传图片并返回 object_key（内容哈希命名，重复上传返回同一键） */
    public String upload(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException(400, "請選擇要上傳的圖片");
        }
        if (file.getSize() > MAX_BYTES) {
            throw new BusinessException(413, "圖片不能超過 5 MB");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException e) {
            throw new BusinessException(400, "圖片讀取失敗");
        }
        // 不信任文件名与 Content-Type，只按 magic bytes 判定真实类型
        String extension = detectExtension(bytes);
        if (extension == null) {
            throw new BusinessException(400, "僅支持 PNG / JPG / WEBP / GIF 圖片");
        }
        String objectKey = KEY_PREFIX + sha256Hex(bytes) + "." + extension;
        Path temp = storage.newTempFile();
        try {
            Files.write(temp, bytes);
            storage.put(objectKey, temp);
        } catch (IOException e) {
            deleteQuietly(temp);
            throw new BusinessException(500, "圖片寫入失敗");
        } catch (RuntimeException e) {
            deleteQuietly(temp);
            throw e;
        }
        deleteQuietly(temp);
        return objectKey;
    }

    /** 按 object_key 读取图片字节（需登录且有广告菜单权限，不做匿名暴露） */
    public ResponseEntity<InputStreamResource> open(String objectKey) {
        if (!isValidObjectKey(objectKey)) {
            throw new BusinessException(400, "非法的圖片標識");
        }
        InputStream stream;
        try {
            stream = storage.open(objectKey);
        } catch (RuntimeException e) {
            log.warn("廣告展示素材讀取失敗: key={}", objectKey, e);
            throw new BusinessException(404, "圖片不存在");
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(mimeOf(objectKey)))
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePrivate())
                .header("X-Content-Type-Options", "nosniff")
                .body(new InputStreamResource(stream));
    }

    /** 按 magic bytes 判定图片类型；非受支持类型返回 null */
    private static String detectExtension(byte[] bytes) {
        if (bytes.length >= 8 && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47) {
            return "png";
        }
        if (bytes.length >= 3 && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "jpg";
        }
        if (bytes.length >= 4 && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == '8') {
            return "gif";
        }
        if (bytes.length >= 12 && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "webp";
        }
        return null;
    }

    private static String mimeOf(String objectKey) {
        String extension = objectKey.substring(objectKey.lastIndexOf('.') + 1);
        return switch (extension) {
            case "png" -> "image/png";
            case "webp" -> "image/webp";
            case "gif" -> "image/gif";
            default -> "image/jpeg";
        };
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }

    private static void deleteQuietly(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException e) {
            log.warn("清理上傳臨時文件失敗: {}", path);
        }
    }
}
