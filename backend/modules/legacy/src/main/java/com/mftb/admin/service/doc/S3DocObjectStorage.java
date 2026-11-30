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
import java.util.Base64;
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
 * <p>寻址两种都支持，由 {@code doc.storage.s3.path-style} 决定，默认 path-style
 * （{@code {endpoint}/{bucket}/{key}}）：Sealos/MinIO 默认没有虚拟主机域名，且规范 URI 与请求 URI
 * 天然一致，少一处签名漂移。<b>阿里云 OSS 必须关掉它</b>——实测 path-style 请求直接被拒
 * {@code SecondLevelDomainForbidden}（「must be addressed using OSS third level domain」），
 * 只有 {@code {bucket}.{endpoint}/{key}} 能通。两种寻址下 canonical URI 与 host 头都跟着换，
 * 否则签名算的是 A、请求发的是 B，只会得到难查的 SignatureDoesNotMatch。
 * <p>对象键由服务端生成，不接受用户输入，仍保留按段拒 {@code ..} 等校验防越界。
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
    /** OSS V1 签名的 Date 头格式（RFC1123 / GMT） */
    private static final DateTimeFormatter HTTP_DATE =
            DateTimeFormatter.ofPattern("EEE, dd MMM yyyy HH:mm:ss 'GMT'", Locale.US).withZone(ZoneOffset.UTC);

    private final String scheme;
    private final String endpointHost;
    private final String endpointPort;
    private final String bucket;
    private final String accessKey;
    private final String secretKey;
    private final String region;
    private final long timeoutSeconds;
    private final boolean pathStyle;
    private final String signatureVersion;
    private final Path tempDir;
    private final HttpClient client;

    S3DocObjectStorage(
            @Value("${doc.storage.s3.endpoint}") String endpoint,
            @Value("${doc.storage.s3.bucket}") String bucket,
            @Value("${doc.storage.s3.access-key}") String accessKey,
            @Value("${doc.storage.s3.secret-key}") String secretKey,
            @Value("${doc.storage.s3.region:us-east-1}") String region,
            @Value("${doc.storage.s3.timeout-seconds:60}") long timeoutSeconds,
            @Value("${doc.storage.s3.path-style:true}") boolean pathStyle,
            @Value("${doc.storage.s3.signature-version:aws4}") String signatureVersion,
            @Value("${doc.storage.local-root:./.local/doc-assets}") String tempRoot) {
        // endpoint 为空时条件不成立、本类不装配；真走到这里就是配了 endpoint 但值不对
        if (endpoint.isBlank()) {
            throw new IllegalStateException("doc.storage.s3.endpoint 为空，不应装配 S3 对象存储");
        }
        if (bucket.isBlank() || accessKey.isBlank() || secretKey.isBlank()) {
            throw new IllegalStateException("S3 对象存储配置不完整：bucket / access-key / secret-key 均不得为空");
        }
        this.bucket = bucket.trim();
        this.pathStyle = pathStyle;
        URI base = parseEndpoint(endpoint);
        this.scheme = base.getScheme();
        this.endpointHost = base.getHost();
        this.endpointPort = base.getPort() > 0 ? ":" + base.getPort() : "";
        if (!pathStyle) requireDnsSafeBucket(this.bucket, endpointHost);
        this.accessKey = accessKey.trim();
        this.secretKey = secretKey.trim();
        this.region = region.trim();
        if (!"aws4".equals(signatureVersion) && !"ossv1".equals(signatureVersion)) {
            throw new IllegalStateException("doc.storage.s3.signature-version 只支持 aws4 / ossv1，实际为: " + signatureVersion);
        }
        this.signatureVersion = signatureVersion;
        this.timeoutSeconds = Math.max(5, timeoutSeconds);
        // 必须 HTTP/1.1：JDK 在 h2 下不发 Host 头（改用 :authority），而 OSS 的 SigV4 校验按 Host 头
        // 重算规范请求——实测 h2 下每次 PUT 都 SignatureDoesNotMatch，同参数 urllib(HTTP/1.1) 则 200。
        this.client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(Duration.ofSeconds(15)).build();
        // 上传仍要先落一个临时文件（接口按 Path 交付），借用本地根目录下的 tmp 子目录
        Path dir = Paths.get(tempRoot).toAbsolutePath().normalize().resolve("tmp");
        Path probe = Paths.get(tempRoot).toAbsolutePath().normalize();
        this.tempDir = dir;
        try {
            Files.createDirectories(dir);
            log.info("文档对象存储：S3 兼容（endpoint={}, bucket={}, region={}, 寻址={}, 签名={}, 临时目录={}）",
                    this.scheme + "://" + this.endpointHost, this.bucket, this.region,
                    this.pathStyle ? "path-style" : "virtual-host", this.signatureVersion, dir);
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
        HttpResponse<String> res = send("PUT", objectKey, bytes, "application/octet-stream",
                HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        requireSuccess(res, "写入文档对象失败");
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
        HttpResponse<String> res = send("HEAD", objectKey, null, null, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        if (res.statusCode() == 404) throw new IllegalStateException("读取文档对象大小失败: 对象不存在");
        requireSuccess(res, "读取文档对象大小失败");
        return responseHeader(res, "content-length");
    }

    @Override
    public void delete(String objectKey) {
        HttpResponse<String> res = send("DELETE", objectKey, null, null, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        // S3 的 DELETE 对不存在对象也回 204，语义本就是幂等，这里不额外判 404
        requireSuccess(res, "删除文档对象失败");
    }

    private byte[] getObject(String objectKey) {
        HttpResponse<byte[]> res = send("GET", objectKey, null, null, HttpResponse.BodyHandlers.ofByteArray());
        if (res.statusCode() == 404) throw new IllegalStateException("读取文档对象失败: 对象不存在");
        if (res.statusCode() / 100 != 2) {
            throw new IllegalStateException("读取文档对象失败: HTTP " + res.statusCode() + " " + errorDetail(
                    new String(res.body() == null ? new byte[0] : res.body(), StandardCharsets.UTF_8)));
        }
        return res.body();
    }

    private static void requireSuccess(HttpResponse<String> res, String action) {
        if (res.statusCode() / 100 == 2) return;
        // 不拿 body 会拼出「HTTP 403」这种看不出原因的信息：OSS 把真正原因（AccessDenied /
        // SignatureDoesNotMatch / SecondLevelDomainForbidden）写在 XML 里，不取回来就只能猜
        throw new IllegalStateException(action + ": HTTP " + res.statusCode() + " " + errorDetail(res.body()));
    }

    /**
     * 只取 OSS 错误 XML 的 Code 与 Message。
     * <p>不能整段回写：SignatureDoesNotMatch 的响应里带服务端重算的签名与 StringToSign（含 AccessKey ID），
     * 那些进了日志就是凭据面向泄露。
     */
    private static String errorDetail(String body) {
        if (body == null || body.isBlank()) return "(无响应体)";
        String code = xmlTag(body, "Code");
        String message = xmlTag(body, "Message");
        if (code == null && message == null) return "(非 XML 错误体)";
        String detail = (code == null ? "" : code) + (message == null ? "" : " - " + message.replaceAll("\\s+", " "));
        return detail.length() > 200 ? detail.substring(0, 200) + "…" : detail;
    }

    private static String xmlTag(String xml, String tag) {
        int open = xml.indexOf('<' + tag + '>');
        if (open < 0) return null;
        int close = xml.indexOf("</" + tag + '>', open);
        return close < 0 ? null : xml.substring(open + tag.length() + 2, close).trim();
    }

    private <T> HttpResponse<T> send(String method, String objectKey, byte[] body, String contentType,
                                     HttpResponse.BodyHandler<T> handler) {
        byte[] payload = body == null ? new byte[0] : body;
        String payloadHash = hex(sha256(payload));
        Instant now = Instant.now();
        String amzDate = AMZ_DATE.format(now);
        try {
            return client.send(requestFor(method, objectKey, body, contentType, payloadHash, amzDate, now), handler);
        } catch (IOException e) {
            throw new IllegalStateException("对象存储请求失败: " + e.getMessage(), e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("对象存储请求被中断", e);
        }
    }

    /**
     * 组装已签名请求。
     * <p>包内可见：单测据此钉住一条踩过的事实——JDK HttpClient 禁止显式设 {@code Host}
     * （restricted header，直接抛 {@code IllegalArgumentException: restricted header name: "host"}，
     * 表现为上传全量 500）。正确做法是由 URI 自动带出 Host，签名计算仍用同一个 host 值；
     * 只测签名不测请求组装就抓不到这个错。
     */
    HttpRequest requestFor(String method, String objectKey, byte[] body, String contentType,
                           String payloadHash, String amzDate, Instant signingTime) {
        String uri = uriFor(objectKey);
        if ("ossv1".equals(signatureVersion)) {
            return requestForV1(method, objectKey, uri, body, contentType);
        }
        String host = URI.create(uri).getHost();
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(uri))
                .timeout(Duration.ofSeconds(timeoutSeconds))
                .header("x-amz-date", amzDate)
                .header("x-amz-content-sha256", payloadHash)
                .setHeader("authorization", authorization(method, canonicalUriFor(objectKey), payloadHash,
                        host, amzDate, signingTime));
        if (contentType != null) builder.header("content-type", contentType);
        builder.method(method, body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofByteArray(body));
        return builder.build();
    }

    /**
     * OSS V1 签名（{@code Authorization: OSS AK:base64(HMAC-SHA1(sk, sts))}）。
     * <p>为什么需要它：阿里云 OSS 的 AWS-SigV4 兼容层对本桶实测拒签（四种 SigV4 变体全
     * SignatureDoesNotMatch，而同一密钥 STS 与 V1 均 200）；V1 是 OSS 原生且仍在文档内的签名方式。
     * <p>完整性：PUT 带 Content-MD5（参与签名，OSS 会校验）；传输完整性另由 HTTPS 保证。
     * CanonicalizedOSSHeaders 为空——我们不发任何 x-oss-* 头。
     */
    private HttpRequest requestForV1(String method, String objectKey, String uri, byte[] body, String contentType) {
        String date = HTTP_DATE.format(Instant.now());
        String md5 = body == null ? "" : Base64.getEncoder().encodeToString(md5(body));
        String ct = contentType == null ? "" : contentType;
        // V1 的 CanonicalizedResource 恒含桶名（与寻址方式无关，OSS 文档口径）
        String canonicalResource = "/" + bucket + "/" + encodeKey(requireKey(objectKey));
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(uri))
                .timeout(Duration.ofSeconds(timeoutSeconds))
                .header("Date", date)
                .setHeader("authorization", authorizationV1(method, canonicalResource, md5, ct, date));
        if (!md5.isEmpty()) builder.header("Content-MD5", md5);
        if (!ct.isEmpty()) builder.header("content-type", ct);
        builder.method(method, body == null
                ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofByteArray(body));
        return builder.build();
    }

    /** 包内可见：单测用独立重算的 HMAC-SHA1 链对拍。 */
    String authorizationV1(String method, String canonicalResource, String contentMd5, String contentType, String date) {
        String stringToSign = method + "\n" + contentMd5 + "\n" + contentType + "\n" + date + "\n" + canonicalResource;
        return "OSS " + accessKey + ":" + Base64.getEncoder().encodeToString(hmacSha1Raw(stringToSign));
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
        String encoded = encodeKey(requireKey(objectKey));
        return pathStyle
                ? baseUri() + "/" + bucket + "/" + encoded
                : baseUri() + "/" + encoded;
    }

    // 包内可见：单测靠它钉住「规范 URI 与实际请求路径同模式」，两者不一致就是 SignatureDoesNotMatch
    String canonicalUriFor(String objectKey) {
        String encoded = encodeKey(requireKey(objectKey));
        // 规范 URI 必须与实际请求路径一致：virtual-host 下桶在 host 里，路径不能再带桶名
        return pathStyle ? "/" + bucket + "/" + encoded : "/" + encoded;
    }

    private String baseUri() {
        // virtual-host 下桶名是 host 的一部分（不是路径）；URI 与 host 头、规范 URI 共用同一个 authority，
        // 三处分开算就会各写一套（单测实测到：只改 canonicalUri 会让请求发到裸地域域名）
        return scheme + "://" + authority() + endpointPort;
    }

    private String authority() {
        return pathStyle ? endpointHost : bucket + "." + endpointHost;
    }

    private static URI parseEndpoint(String endpoint) {
        String raw = stripSlash(endpoint.trim());
        URI parsed;
        try {
            parsed = URI.create(raw.contains("://") ? raw : "https://" + raw);
        } catch (IllegalArgumentException e) {
            throw new IllegalStateException("S3 endpoint 无法解析: " + endpoint, e);
        }
        if (parsed.getScheme() == null || parsed.getHost() == null) {
            throw new IllegalStateException("S3 endpoint 必须带协议与主机名，例如 https://oss-cn-shenzhen.aliyuncs.com，实际为: " + endpoint);
        }
        // 端点里带了路径说明粘错了地址（多半是把桶域名整段复制过来），继续用会 404 且难反推
        String path = parsed.getPath() == null ? "" : parsed.getPath();
        if (!path.isEmpty() && !"/".equals(path)) {
            throw new IllegalStateException("S3 endpoint 不得带路径，只填协议+域名: " + endpoint);
        }
        return parsed;
    }

    /**
     * virtual-host 模式下桶名要拼进 Host，所以必须是合法 DNS 标签；
     * 同时拦住「endpoint 已经含桶名」这种复制粘贴事故——那会拼出 bucket.bucket.endpoint。
     */
    private static void requireDnsSafeBucket(String bucket, String endpointHost) {
        if (!bucket.matches("[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]")) {
            throw new IllegalStateException("virtual-host 寻址（DOC_S3_PATH_STYLE=false）要求桶名为小写字母/数字/连字符的 DNS 标签，实际为: " + bucket);
        }
        if (endpointHost.toLowerCase(Locale.ROOT).startsWith(bucket + ".")) {
            throw new IllegalStateException("S3 endpoint 已包含桶名（" + endpointHost + "），"
                    + "virtual-host 寻址会自动拼接，请把 DOC_S3_ENDPOINT 改为纯地域域名，如 https://" + endpointHost.substring(bucket.length() + 1));
        }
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

    private static long responseHeader(HttpResponse<?> res, String name) {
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

    private byte[] hmacSha1Raw(String data) {
        // V1 的 HMAC 钥就是 Secret 本身（不像 SigV4 还有派生链）
        try {
            Mac mac = Mac.getInstance("HmacSHA1");
            mac.init(new SecretKeySpec(secretKey.getBytes(StandardCharsets.UTF_8), "HmacSHA1"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("HmacSHA1 不可用", e);
        }
    }

    private static byte[] md5(byte[] data) {
        try {
            return MessageDigest.getInstance("MD5").digest(data);
        } catch (Exception e) {
            throw new IllegalStateException("MD5 不可用", e);
        }
    }

    private static String hex(byte[] bytes) {
        return HexFormat.of().formatHex(bytes);
    }
}
