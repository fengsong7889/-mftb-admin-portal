/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdBookDTO.Asset;
import com.mftb.admin.entity.SysUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.util.ReflectionTestUtils;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.zip.CRC32;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** 上传链路：原图像素防线必须先于压缩，压缩字节参与内容寻址与元数据落库。 */
@ExtendWith(MockitoExtension.class)
class DocPrdAssetServiceTest {

    private static final long MAX_BYTES = 5L * 1024 * 1024;
    private static final long TARGET_BYTES = 3L * 1024 * 1024;
    private static byte[] bigPng;

    @Mock private DocPrdBookStore store;
    @Mock private DocNativeAccess access;
    @Mock private DocObjectStorage storage;
    @Mock private ObjectMapper mapper;
    @Mock private JdbcTemplate jdbc;
    @InjectMocks private DocPrdAssetService service;
    @TempDir Path tempDir;

    private final List<StoredObject> stored = new ArrayList<>();

    @BeforeEach void setUp() throws IOException {
        ReflectionTestUtils.setField(service, "maxBytes", MAX_BYTES);
        ReflectionTestUtils.setField(service, "compressTargetBytes", TARGET_BYTES);
        when(access.user()).thenReturn(user());
        if (bigPng == null) {
            BufferedImage image = new BufferedImage(1250, 1250, BufferedImage.TYPE_INT_RGB);
            var random = new java.util.Random(42L);
            for (int y = 0; y < image.getHeight(); y++) {
                for (int x = 0; x < image.getWidth(); x++) {
                    image.setRGB(x, y, random.nextInt(0x1000000));
                }
            }
            ByteArrayOutputStream output = new ByteArrayOutputStream();
            ImageIO.write(image, "png", output);
            bigPng = output.toByteArray();
            assertTrue(bigPng.length > TARGET_BYTES && bigPng.length <= MAX_BYTES);
        }
    }

    @Test void rejectsOriginalImageOver40MPBeforeCompression() throws IOException {
        byte[] oversized = paddedPng(6500, 6500);
        assertTrue(oversized.length > TARGET_BYTES && oversized.length <= MAX_BYTES);

        BusinessException error = assertThrows(BusinessException.class,
                () -> service.upload("oversized.png", "image/png", oversized.length,
                        new ByteArrayInputStream(oversized), 2));

        assertEquals(400, error.getCode());
        assertTrue(error.getMessage().contains("像素過大"));
        verify(storage, never()).newTempFile();
        assertTrue(stored.isEmpty());
    }

    @Test void everySourceStoresCompressedContentAddressedBytesAndMetadata() throws Exception {
        when(store.jdbc()).thenReturn(jdbc);
        when(storage.provider()).thenReturn("local");
        when(storage.newTempFile()).thenAnswer(invocation -> Files.createTempFile(tempDir, "doc-prd-", ".tmp"));
        doAnswer(invocation -> {
            Path path = invocation.getArgument(1);
            stored.add(new StoredObject(invocation.getArgument(0), Files.readAllBytes(path)));
            return null;
        }).when(storage).put(anyString(), any(Path.class));
        for (int source : List.of(1, 2, 3)) {
            Asset asset = service.upload("snapshot.png", "image/png", bigPng.length,
                    new ByteArrayInputStream(bigPng), source);

            StoredObject object = stored.get(source - 1);
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(object.bytes()));
            assertEquals("prd/" + sha + ".jpg", object.key());
            assertTrue(object.bytes().length <= TARGET_BYTES);
            assertTrue(object.bytes().length < bigPng.length);
            assertEquals("image/jpeg", asset.mime());
            assertEquals(object.bytes().length, asset.sizeBytes());
            assertEquals(source, asset.source());
            BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(object.bytes()));
            assertEquals(decoded.getWidth(), asset.width());
            assertEquals(decoded.getHeight(), asset.height());
        }
        verify(storage, times(3)).put(anyString(), any(Path.class));
    }

    private static SysUser user() {
        SysUser user = new SysUser();
        user.setId(7L);
        user.setStatus(1);
        return user;
    }

    /** 合法 PNG ancillary 填充：文件 >3MB，像素 42.25MP，用来证明防线读取的是原图。 */
    private static byte[] paddedPng(int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageIO.write(image, "png", output);
        byte[] raw = output.toByteArray();
        byte[] payload = ("Comment\0" + "A".repeat(3_200_000)).getBytes(StandardCharsets.US_ASCII);
        ByteArrayOutputStream chunk = new ByteArrayOutputStream();
        int length = payload.length;
        chunk.write((length >>> 24) & 255); chunk.write((length >>> 16) & 255);
        chunk.write((length >>> 8) & 255); chunk.write(length & 255);
        chunk.writeBytes("tEXt".getBytes(StandardCharsets.US_ASCII));
        chunk.writeBytes(payload);
        var crc = new CRC32();
        crc.update("tEXt".getBytes(StandardCharsets.US_ASCII));
        crc.update(payload);
        long value = crc.getValue();
        chunk.write((int) (value >>> 24) & 255); chunk.write((int) (value >>> 16) & 255);
        chunk.write((int) (value >>> 8) & 255); chunk.write((int) value & 255);
        ByteArrayOutputStream joined = new ByteArrayOutputStream();
        joined.write(raw, 0, raw.length - 12);
        joined.write(chunk.toByteArray());
        joined.write(raw, raw.length - 12, 12);
        return joined.toByteArray();
    }

    private record StoredObject(String key, byte[] bytes) {}
}
