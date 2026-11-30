/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * {@link S3DocObjectStorage} 的 SigV4 签名与寻址单测。
 *
 * <p>这里钉的是「证不了但会静默炸」的部分：签名串拼错一个字符，S3 只回 403 SignatureDoesNotMatch，
 * 而对象存储的失败在业务侧表现为破图或上传报错，很难反推到签名。所以断言全部针对
 * canonical request 的组成与密钥派生链，而不是去连真服务。
 *
 * <p>签名基线不写死十六进制常量：AWS 官方示例向量会随规范版本漂移，写死后测试只是复刻实现。
 * 改用「测试内独立重算一遍派生链」——两处实现同源于规范但代码路径不同，任一侧改动都会被另一侧抓住。
 */
class S3DocObjectStorageTest {

    private static final String ENDPOINT = "https://oss.example.com";
    private static final String BUCKET = "mftb-doc";
    private static final String ACCESS_KEY = "AKIDEXAMPLE";
    private static final String SECRET_KEY = "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY";
    private static final String REGION = "us-east-1";
    /** 固定时刻：签名必须只由（请求内容 + 时刻 + 密钥）决定，不能带任何隐式状态 */
    private static final Instant SIGN_TIME = Instant.parse("2026-11-30T03:04:05Z");
    private static final String AMZ_DATE = "20261130T030405Z";
    private static final String CRED_DATE = "20261130";

    private S3DocObjectStorage storage(String tempRoot) {
        return new S3DocObjectStorage(ENDPOINT, BUCKET, ACCESS_KEY, SECRET_KEY, REGION, 60, tempRoot);
    }

    @Test
    @DisplayName("Authorization 头按 SigV4 结构组装，SignedHeaders 固定为三个必需头")
    void authorizationHeaderHasExactSigV4Shape() {
        String payloadHash = hex(sha256(new byte[0]));
        String header = storage("target/s3-test").authorization("GET", "/" + BUCKET + "/prd/a.png",
                payloadHash, "oss.example.com", AMZ_DATE, SIGN_TIME);

        assertTrue(header.startsWith("AWS4-HMAC-SHA256 Credential=" + ACCESS_KEY + "/"
                + CRED_DATE + "/" + REGION + "/s3/aws4_request, "), "Credential 段: " + header);
        assertTrue(header.contains(", SignedHeaders=host;x-amz-content-sha256;x-amz-date, "), header);
        assertTrue(header.matches(".*, Signature=[0-9a-f]{64}$"), "签名应为 64 位小写十六进制: " + header);
    }

    @Test
    @DisplayName("签名可用测试侧独立重算的密钥派生链复现（防止实现里抄错一步）")
    void signatureMatchesIndependentlyDerivedKey() {
        String canonicalUri = "/" + BUCKET + "/prd/deep/path-1.png";
        String payloadHash = hex(sha256("payload".getBytes(StandardCharsets.UTF_8)));
        String actual = storage("target/s3-test").authorization("PUT", canonicalUri,
                payloadHash, "oss.example.com", AMZ_DATE, SIGN_TIME);

        // 与实现无关地重走一遍规范：canonicalRequest → stringToSign → kDate/kRegion/kService/kSigning
        String canonicalRequest = "PUT\n" + canonicalUri + "\n\n"
                + "host:oss.example.com\n"
                + "x-amz-content-sha256:" + payloadHash + "\n"
                + "x-amz-date:" + AMZ_DATE + "\n"
                + "\n" + "host;x-amz-content-sha256;x-amz-date\n" + payloadHash;
        String scope = CRED_DATE + "/" + REGION + "/s3/aws4_request";
        String stringToSign = "AWS4-HMAC-SHA256\n" + AMZ_DATE + "\n" + scope + "\n"
                + hex(sha256(canonicalRequest.getBytes(StandardCharsets.UTF_8)));
        byte[] signingKey = hmac(hmac(hmac(hmac(("AWS4" + SECRET_KEY).getBytes(StandardCharsets.UTF_8), CRED_DATE),
                REGION), "s3"), scope);
        String expectedSignature = hex(hmac(signingKey, stringToSign));

        assertTrue(actual.endsWith("Signature=" + expectedSignature),
                "签名与独立重算不一致，说明 canonicalRequest 或派生链被改动:\n actual=" + actual);
    }

    @Test
    @DisplayName("任一签名要素变化都必须换签名")
    void signatureIsBoundToEverySignedElement() {
        S3DocObjectStorage s = storage("target/s3-test");
        String base = s.authorization("GET", "/" + BUCKET + "/a.png", hex(sha256(new byte[0])),
                "oss.example.com", AMZ_DATE, SIGN_TIME);
        // 换方法
        assertNotEquals(base, s.authorization("HEAD", "/" + BUCKET + "/a.png", hex(sha256(new byte[0])),
                "oss.example.com", AMZ_DATE, SIGN_TIME));
        // 换对象键（规范 URI 参与签名，越权改 key 会直接验签失败）
        assertNotEquals(base, s.authorization("GET", "/" + BUCKET + "/b.png", hex(sha256(new byte[0])),
                "oss.example.com", AMZ_DATE, SIGN_TIME));
        // 换载荷摘要
        assertNotEquals(base, s.authorization("GET", "/" + BUCKET + "/a.png", hex(sha256(new byte[]{1})),
                "oss.example.com", AMZ_DATE, SIGN_TIME));
        // 换时刻
        assertNotEquals(base, s.authorization("GET", "/" + BUCKET + "/a.png", hex(sha256(new byte[0])),
                "oss.example.com", "20261130T030406Z", SIGN_TIME.plusSeconds(1)));
        // 换 host
        assertNotEquals(base, s.authorization("GET", "/" + BUCKET + "/a.png", hex(sha256(new byte[0])),
                "other.example.com", AMZ_DATE, SIGN_TIME));
    }

    @Test
    @DisplayName("path-style 寻址：对象键逐段编码且保留层级分隔符")
    void encodeKeyKeepsSlashesAndEscapesTheRest() {
        assertEquals("prd/abc-123.png", S3DocObjectStorage.encodeKey("prd/abc-123.png"));
        // 空格与中文必须按 RFC3986 转义（大写十六进制），否则 S3 端 canonical URI 与请求 URI 不一致
        assertEquals("prd/a%20b.png", S3DocObjectStorage.encodeKey("prd/a b.png"));
        assertEquals("prd/%E5%9C%8B.png", S3DocObjectStorage.encodeKey("prd/國.png"));
        // 保留字符集外的符号不能漏编
        assertEquals("prd/a%2Bb.png", S3DocObjectStorage.encodeKey("prd/a+b.png"));
    }

    @Test
    @DisplayName("寻址与对象键防线：path-style 拼接正确，空值/绝对路径/穿越/夹带 query 一律拒")
    void buildsPathStyleUriAndRejectsUnsafeObjectKeys() {
        S3DocObjectStorage s = storage("target/s3-test");
        assertEquals(ENDPOINT + "/" + BUCKET + "/prd/a.png", s.uriFor("prd/a.png"));
        // 这些键在拼 URI 阶段就抛，不会发出半个请求
        assertThrows(IllegalArgumentException.class, () -> s.uriFor(null));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor(""));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("../etc/passwd"));
        // 真正会绕过 normalize 伪防线形态：Path.of("/").resolve(k).normalize() 把它洗成 /etc/passwd，
        // 结果永远「合法」，所以必须按段拒 ..
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("prd/../../etc/passwd"));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("/etc/passwd"));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("prd/a.png?acl"));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("prd/a\0.png"));
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("prd/a\r\nX"));
        // 空白也不允许入键：它会破坏 HTTP 请求行（服务端生成的 sha256 键本来就不含）
        assertThrows(IllegalArgumentException.class, () -> s.uriFor("prd/a b.png"));
    }

    @Test
    @DisplayName("配置不完整时 fail-fast，绝不静默退回本地盘")
    void refusesHalfConfiguredCredentials() {
        // endpoint 留空由 @ConditionalOnProperty 挡在装配阶段；这里验的是配了 endpoint 却缺其余项
        assertThrows(IllegalStateException.class,
                () -> new S3DocObjectStorage(ENDPOINT, "  ", ACCESS_KEY, SECRET_KEY, REGION, 60, "target/s3-test"));
        assertThrows(IllegalStateException.class,
                () -> new S3DocObjectStorage(ENDPOINT, BUCKET, "", SECRET_KEY, REGION, 60, "target/s3-test"));
        assertThrows(IllegalStateException.class,
                () -> new S3DocObjectStorage(ENDPOINT, BUCKET, ACCESS_KEY, "", REGION, 60, "target/s3-test"));
        // provider 必须是 s3：doc_prd_asset.storage_provider 与启动巡检都按这个值区分存量/新数据
        assertEquals("s3", storage("target/s3-test").provider());
    }

    @Test
    @DisplayName("临时文件仍落在可写目录：上传链路依赖它，路径不可用时必须能发现")
    void tempFileIsUsable() throws Exception {
        S3DocObjectStorage s = storage("target/s3-test-tmp");
        java.nio.file.Path temp = s.newTempFile();
        try {
            assertTrue(java.nio.file.Files.exists(temp.getParent()), "临时目录应已就绪: " + temp.getParent());
            java.nio.file.Files.write(temp, new byte[]{1, 2, 3});
            assertFalse(java.nio.file.Files.isDirectory(temp));
        } finally {
            java.nio.file.Files.deleteIfExists(temp);
        }
    }

    /* ────────────────── 测试侧独立实现（不复用被测代码的私有算法） ────────────────── */

    private static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        return HexFormat.of().formatHex(bytes);
    }
}
