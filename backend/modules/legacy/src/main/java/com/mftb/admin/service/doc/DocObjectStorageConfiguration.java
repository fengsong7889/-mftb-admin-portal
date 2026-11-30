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
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * 文档对象存储装配：按配置在「S3 兼容」与「本地磁盘」之间二选一。
 *
 * <p>为什么手写选择而不是 {@code @ConditionalOnProperty}：条件注解写在被组件扫描的
 * {@code @Component} 上不生效（实测未配 {@code DOC_S3_ENDPOINT} 时 S3 bean 照样实例化，
 * 构造器报错直接把应用拖到启动失败），只有 {@code @Configuration} + {@code @Bean} 才可靠。
 *
 * <p>判据只看 endpoint：它缺失就是「没打算用对象存储」，属正常开发形态；
 * 而 endpoint 有值但 bucket/凭据缺失属配置错误，交给 {@link S3DocObjectStorage} 构造器 fail-fast，
 * 不在这里静默降级成本地盘——那正是 2026-11-30 生产丢图的成因。
 */
@Slf4j
@Configuration
public class DocObjectStorageConfiguration {

    @Bean
    public DocObjectStorage docObjectStorage(
            @Value("${doc.storage.s3.endpoint:}") String s3Endpoint,
            @Value("${doc.storage.s3.bucket:}") String s3Bucket,
            @Value("${doc.storage.s3.access-key:}") String s3AccessKey,
            @Value("${doc.storage.s3.secret-key:}") String s3SecretKey,
            @Value("${doc.storage.s3.region:us-east-1}") String s3Region,
            @Value("${doc.storage.s3.timeout-seconds:60}") long s3TimeoutSeconds,
            // 默认 path-style（MinIO/Sealos 可用）；阿里云 OSS 不收 path-style，必须置 false
            @Value("${doc.storage.s3.path-style:true}") boolean s3PathStyle,
            // 签名方案：aws4（S3 原生）/ ossv1（阿里云 OSS 实测其 AWS4 兼容层拒签，V1 才通）
            @Value("${doc.storage.s3.signature-version:aws4}") String s3SignatureVersion,
            @Value("${doc.storage.local-root:./.local/doc-assets}") String localRoot) {
        if (s3Endpoint != null && !s3Endpoint.isBlank()) {
            log.info("文档对象存储选用 S3 兼容实现（bucket={}, 寻址={}, 签名={}）", s3Bucket,
                    s3PathStyle ? "path-style" : "virtual-host", s3SignatureVersion);
            return new S3DocObjectStorage(s3Endpoint, s3Bucket, s3AccessKey, s3SecretKey,
                    s3Region, s3TimeoutSeconds, s3PathStyle, s3SignatureVersion, localRoot);
        }
        log.warn("文档对象存储使用本地磁盘: {}。该目录在容器内属可写层，镜像滚动重建会丢失全部文件，"
                + "只可用于本地开发；生产请配齐 DOC_S3_ENDPOINT / BUCKET / ACCESS_KEY / SECRET_KEY。", localRoot);
        return new LocalDocObjectStorage(localRoot);
    }
}
