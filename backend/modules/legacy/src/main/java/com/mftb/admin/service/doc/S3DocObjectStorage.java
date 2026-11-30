/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Locale;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * S3 兼容对象存储实现（Sealos 云对象存储 / MinIO 等均适用）：文档图片与文件不再落在容器可写层。
 *
 * <p>为什么必须换掉本地盘：{@link LocalDocObjectStorage} 写的是镜像里的 {@code /app/.local/doc-assets}，
 * 而生产随 ghcr {@code :latest} 滚动重建容器——可写层随容器一起消失，{@code doc_prd_asset} 表却在外部 RDS
 * 里全部存活，结果就是「库里有行、盘上无文件」的破图，且已丢字节无法找回。
 *
 * <p>为什么手写 SigV4 而不引 AWS SDK：仓库对新增依赖有「未评估不得引入」的硬约束，而 SDK v2 会带进
 * 一整棵 netty/arrow 传递树；本实现只需要 PUT/GET/HEAD/DELETE 四个动作，签名部分由
 * {@link S3DocObjectStorageTest} 用独立重算的密钥派生链钉住。
 *
 * <p>寻址用 path-style（{@code {endpoint}/{bucket}/{key}}）：Sealos/MinIO 默认没有虚拟主机域名，
 * 且规范 URI 与请求 URI 天然一致，少一处签名漂移。对象键由服务端生成，不接受用户输入，
 * 仍保留 normalize + 前缀校验防越界。
 * <p>生效条件：由 {@link DocObjectStorageConfiguration} 显式选择——配了 {@code DOC_S3_ENDPOINT} 才用本实现；
 * 配了一半（缺 bucket / 凭据）直接 fail-fast，不静默退回本地盘：
 * 「静默回本地盘」正是这次丢图事故的根因，不能再当兜底。
 * <p>本类故意不标 {@code @Component}：实测 {@code @ConditionalOnProperty} 写在被组件扫描的
 * {@code @Component} 上并不生效（未配时照样实例化，构造器报错直接把应用拖到启动失败），
 * 条件装配只能放在 {@code @Configuration} 的 {@code @Bean} 方法里。
 */
@Slf4j
class S3DocObjectStorage implements DocObjectStorage {

    private static final DateTimeFormatter AMZ_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'", Locale.ROOT).withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter CRED_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd", Locale.ROOT).withZone(ZoneOffset.UTC);

    private final String endpoint;
    private final String bucket;
    private final String accessKey;
    private final String secretKey;
    private final String region;
    private final long timeoutSeconds;
    private final Path tempDir;
    private final HttpClient client;

    S3DocObjectStorage(
            @Value("${doc.storage.s3.endpoint}") String endpoint,
            @Value("${doc.storage.s3.bucket}") String bucket,
            @Value("${doc.storage.s3.access-key}") String accessKey,
            @Value("${doc.storage.s3.secret-key}") String secretKey,
            @Value("${doc.storage.s3.region:us-east-1}") String region,
            @Value("${doc.storage.s3.timeout-seconds:60}") long timeoutSeconds,
            @Value("${doc.storage.local-root:./.local/doc-assets}") String tempRoot) {
        // endpoint 为空时条件不成立、本类不装配；真走到这里就是配了 endpoint 但值不对
        if (endpoint.isBlank()) {
            throw new IllegalStateException("doc.storage.s3.endpoint 为空，不应装配 S3 对象存储");
        }
        if (bucket.isBlank() || accessKey.isBlank() || secretKey.isBlank()) {
            throw new IllegalStateException("S3 对象存储配置不完整：bucket / access-key / secret-key 均不得为空");
        }
        this.endpoint = stripSlash(endpoint);
        this.bucket = bucket.trim();
        this.accessKey = accessKey.trim();
        this.secretKey = secretKey.trim();
        this.region = region.trim();
        this.timeoutSeconds = Math.max(5, timeoutSeconds);
        this.client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(15)).build();
        // 上传仍要先落一个临时文件（接口按 Path 交付），借用本地根目录下的 tmp 子目录
        Path dir = Paths.get(tempRoot).toAbsolutePath().normalize().resolve("tmp");
        Path probe = Paths.get(tempRoot).toAbsolutePath().normalize();
        this.tempDir = dir;
        try {
            Files.createDirectories(dir);
            log.info("文档对象存储：S3 兼容（endpoint={}, bucket={}, region={}, 临时目录={}）",
                    this.endpoint, this.bucket, this.region, dir);
        } catch (IOException e) {
            // 临时目录建不出来时上传必然失败；这里只降级为「写不了」而不是拖垮启动，与本地实现同一口径
            log.error("文档对象存储临时目录不可用: {}（原因: {}）。文档上传将失败；"
                    + "请把 DOC_STORAGE_LOCAL_ROOT 指向可写目录。", probe, e.toString());
        }
    }

    @Override
    public String provider() {
        return "s3";
    }

    @Override
    public Path newTempFile() {
        try {
            Files.createDirectories(tempDir);
            return Files.createTempFile(tempDir, "upload-", ".part");
        } catch (IOException e) {
            throw new IllegalStateException("创建上传临时文件失败", e);
        }
    }

    @Override
    public void put(String objectKey, Path source) {
        byte[] bytes;
        try {
            bytes = Files.readAllBytes(source);
        } catch (IOException e) {
            throw new IllegalStateException("读取待上传文件失败", e);
        }
        HttpResponse<Void> res = send("PUT", objectKey, bytes, "application/octet-stream",
                HttpResponse.BodyHandlers.discarding());
        if (res.statusCode() / 100 != 2) {
            throw new IllegalStateException("写入文档对象失败: HTTP " + res.statusCode());
        }
    }

    @Override
    public InputStream open(String objectKey) {
        return new ByteArrayInputStream(getObject(objectKey));
    }

    /**
     * HEAD 取 content-length：既服务 {@code requireReadable} 的「文件到底在不在」判定，
     * 也避免为了量大小而把整张图拉进内存。
     */
    @Override
    public long size(String objectKey) {
        HttpResponse<Void> res = send("HEAD", objectKey, null, null, HttpResponse.BodyHandlers.discarding());
        if (res.statusCode() == 404) throw new IllegalStateException("读取文档对象大小失败: 对象不存在");
        if (res.statusCode() / 100 != 2) throw new IllegalStateException("读取文档对象大小失败: HTTP " + res.statusCode());
        return responseHeader(res, "content-length");
    }

    @Override
    public void delete(String objectKey) {
        HttpResponse<Void> res = send("DELETE", objectKey, null, null, HttpResponse.BodyHandlers.discarding());
        // S3 的 DELETE 对不存在对象也回 204，语义本就是幂等，这里不额外判 404
        if (res.statusCode() / 100 != 2) {
            throw new IllegalStateException("删除文档对象失败: HTTP " + res.statusCode());
        }
    }

    private byte[] getObject(String objectKey) {
        HttpResponse<byte[]> res = send("GET", objectKey, null, null, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() == 404) throw new IllegalStateException("读取文档对象失败: 对象不存在");
        if (res.statusCode() / 100 != 2) {
            throw new IllegalStateException("读取文档对象失败: HTTP " + res.statusCode());
        }
        return res.body();
    }

    private <T> HttpResponse<T> send(String method, String objectKey, byte[] body, String contentType,
                                     HttpResponse.BodyHandler<T> handler) {
        String uri = uriFor(objectKey);
        String canonicalUri = canonicalUriFor(objectKey);
        String host = URI.create(uri).getHost();
        byte[] payload = body == null ? new byte[0] : body;
        String payloadHash = hex(sha256(payload));
        Instant now = Instant.now();
        String amzDate = AMZ_DATE.format(now);
        try {
            HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(uri))
                    .timeout(Duration.ofSeconds(timeoutSeconds))
                    .header("host", host)
                    .header("x-amz-date", amzDate)
                    .header("x-amz-content-sha256", payloadHash);
            if (contentType != null) builder.header("content-type", contentType);
            if (body != null) builder.method(method, HttpRequest.BodyPublishers.ofByteArray(body));
            else builder.method(method, HttpRequest.BodyPublishers.noBody());
            String authorization = authorization(method, canonicalUri, payloadHash, host, amzDate, now);
            builder.setHeader("authorization", authorization);
            return client.send(builder.build(), handler);
        } catch (IOException e) {
            throw new IllegalStateException("对象存储请求失败: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("对象存储请求被中断", e);
        }
    }

    /* ────────────────── SigV4 ────────────────── */

    /** 暴露给单测：签名头必须能被独立重算出来的密钥派生链复现。 */
    String authorization(String method, String canonicalUri, String payloadHash, String host,
                         String amzDate, Instant signingTime) {
        String canonicalHeaders = "host:" + host + "\n"
                + "x-amz-content-sha256:" + payloadHash + "\n"
                + "x-amz-date:" + amzDate + "\n";
        String signedHeaders = "host;x-amz-content-sha256;x-amz-date";
        String canonicalRequest = method + "\n" + canonicalUri + "\n" + "\n"
                + canonicalHeaders + "\n" + signedHeaders + "\n" + payloadHash;
        String scope = CRED_DATE.format(signingTime) + "/" + region + "/s3/aws4_request";
        String stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n"
                + hex(sha256(canonicalRequest.getBytes(StandardCharsets.UTF_8)));
        byte[] signingKey = signingKey(CRED_DATE.format(signingTime));
        String signature = hex(hmacRaw(signingKey, stringToSign));
        return "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + scope
                + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;
    }

    private byte[] signingKey(String date) {
        // 密钥派生链固定四步：kDate → kRegion → kService → kSigning（AWS SigV4 规范）
        byte[] kDate = hmacRaw(("AWS4" + secretKey).getBytes(StandardCharsets.UTF_8), date);
        byte[] kRegion = hmacRaw(kDate, region);
        byte[] kService = hmacRaw(kRegion, "s3");
        return hmacRaw(kService, date + "/" + region + "/s3/aws4_request");
    }

    /** 只签 query 为空的请求；{@code ?uploadId=} 这类分段上传参数暂不支持（单文件上限 5MB，用不到）。 */
    // 包内可见：单测靠它钉住寻址与对象键校验，不依赖网络
    String uriFor(String objectKey) {
        return endpoint + "/" + bucket + "/" + encodeKey(requireKey(objectKey));
    }

    private String canonicalUriFor(String objectKey) {
        return "/" + bucket + "/" + encodeKey(requireKey(objectKey));
    }

    private String requireKey(String objectKey) {
        if (objectKey == null || objectKey.isBlank() || objectKey.contains("\0") || objectKey.contains("?")) {
            throw new IllegalArgumentException("非法对象键");
        }
        // 对象键由服务端生成（sha256 + 固定前缀），这里只防「拿到不该拿的东西」：
        // 绝对路径、CR/LF 与空白（会破坏 HTTP 请求行）一律拒
        if (objectKey.startsWith("/") || objectKey.contains("\r") || objectKey.contains("\n")
                || objectKey.contains(" ")) {
            throw new IllegalArgumentException("非法对象键");
        }
        // .. 必须直接拒，不能指望 normalize：Path.of("/").resolve(key).normalize() 会把
        // "prd/../../etc/passwd" 洗成 "/etc/passwd"，后续 startsWith("/") 永远成立——伪防线
        for (String segment : objectKey.split("/")) {
            if (segment.equals("..")) throw new IllegalArgumentException("对象键不得包含 ..");
        }
        return objectKey;
    }

    /** 逐段 percent-encode：保留 {@code /} 作为层级分隔，其余按 RFC3986（未保留字符集外一律转义）。 */
    static String encodeKey(String objectKey) {
        StringBuilder out = new StringBuilder(objectKey.length() + 8);
        for (String segment : objectKey.split("/", -1)) {
            if (out.length() > 0) out.append('/');
            out.append(encodeSegment(segment));
        }
        return out.toString();
    }

    private static String encodeSegment(String segment) {
        StringBuilder out = new StringBuilder(segment.length());
        for (byte b : segment.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xFF;
            boolean unreserved = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '-' || c == '.' || c == '_' || c == '~';
            if (unreserved) out.append((char) c);
            else out.append('%').append(String.format(Locale.ROOT, "%02X", c));
        }
        return out.toString();
    }

    private static long responseHeader(HttpResponse<Void> res, String name) {
        return res.headers().firstValue(name).map(Long::parseLong).orElse(0L);
    }

    private static String stripSlash(String url) {
        String s = url.trim();
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }

    private static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }

    private static byte[] hmacRaw(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("HmacSHA256 不可用", e);
        }
    }

    private static String hex(byte[] bytes) {
        return HexFormat.of().formatHex(bytes);
    }
}
