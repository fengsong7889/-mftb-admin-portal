/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import org.junit.jupiter.api.Test;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Base64;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** 服务端图片压缩：大图收敛到预算内、小图与非图片原样返回、结果只降不升。 */
class DocPrdImageCompressorTest {

    private static final long TARGET = DocPrdImageCompressor.DEFAULT_TARGET_BYTES;
    private static byte[] bigPng;
    private static byte[] bigJpeg;

    @org.junit.jupiter.api.BeforeAll static void fixtures() throws IOException {
        bigPng = noisePng(1280);
        bigJpeg = jpeg(ImageIO.read(new ByteArrayInputStream(bigPng)), 1f);
        assertTrue(bigPng.length > TARGET && bigPng.length <= 5 * 1024 * 1024);
        assertTrue(bigJpeg.length > TARGET && bigJpeg.length <= 5 * 1024 * 1024,
                "JPEG 夹具应落在 (3MB, 5MB]，实际 " + bigJpeg.length + "B");
    }

    private static byte[] jpeg(BufferedImage image, float quality) throws IOException {
        BufferedImage rgb = new BufferedImage(image.getWidth(), image.getHeight(), BufferedImage.TYPE_INT_RGB);
        java.awt.Graphics2D graphics = rgb.createGraphics();
        graphics.drawImage(image, 0, 0, null);
        graphics.dispose();
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        var param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(quality);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try (var stream = ImageIO.createImageOutputStream(output)) {
            writer.setOutput(stream);
            writer.write(null, new IIOImage(rgb, null, null), param);
        } finally {
            writer.dispose();
        }
        return output.toByteArray();
    }

    /** 用合法 PNG  ancillary 填充制造 >3MB 文件，避免为测头部校验生成数十 MB 随机像素。 */
    private static byte[] paddedPng(int width, int height) throws IOException {
        BufferedImage image = new BufferedImage(width, height, BufferedImage.TYPE_INT_ARGB);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ImageIO.write(image, "png", output);
        byte[] raw = output.toByteArray();
        byte[] payload = ("Comment\0" + "A".repeat(3_200_000)).getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        ByteArrayOutputStream chunk = new ByteArrayOutputStream();
        int length = payload.length;
        chunk.write((length >>> 24) & 255); chunk.write((length >>> 16) & 255);
        chunk.write((length >>> 8) & 255); chunk.write(length & 255);
        chunk.writeBytes("tEXt".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
        chunk.writeBytes(payload);
        var crc = new java.util.zip.CRC32();
        crc.update("tEXt".getBytes(java.nio.charset.StandardCharsets.US_ASCII));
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

    /** 真实 2×2 WebP 后追加合法未知 chunk，构造 >3MB 且可解码的小尺寸夹具。 */
    private static byte[] bigWebp() {
        byte[] raw = Base64.getDecoder().decode("UklGRhwAAABXRUJQVlA4TA8AAAAvAUAAEAcQ/Y8CBiKi/wEA");
        int padding = 3_200_000;
        byte[] bytes = new byte[raw.length + 8 + padding];
        System.arraycopy(raw, 0, bytes, 0, raw.length);
        ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).putInt(4, bytes.length - 8);
        int offset = raw.length;
        bytes[offset++] = 'J'; bytes[offset++] = 'U'; bytes[offset++] = 'N'; bytes[offset++] = 'K';
        bytes[offset++] = (byte) (padding >>> 24); bytes[offset++] = (byte) (padding >>> 16);
        bytes[offset++] = (byte) (padding >>> 8); bytes[offset++] = (byte) padding;
        return bytes;
    }

    /** 随机噪声 PNG 几乎不可压缩，用来稳定造出一张 >3MB 的输入。 */
    private static byte[] noisePng(int size) throws IOException {
        BufferedImage img = new BufferedImage(size, size, BufferedImage.TYPE_INT_RGB);
        Random rnd = new Random(42L);
        for (int y = 0; y < size; y++) {
            for (int x = 0; x < size; x++) {
                img.setRGB(x, y, 0xFF000000 | rnd.nextInt(0x1000000));
            }
        }
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        ImageIO.write(img, "png", baos);
        return baos.toByteArray();
    }

    @Test void oversizedPngIsCompressedUnderTarget() throws IOException {
        byte[] big = bigPng;
        assertTrue(big.length > TARGET, "夹具应 >3MB，实际 " + big.length + "B");

        DocPrdImageCompressor.Result r =
                DocPrdImageCompressor.compressIfNeeded(big, "image/png", "png", TARGET);

        assertTrue(r.changed(), "超预算 PNG 必须被压缩");
        assertEquals("image/jpeg", r.mime());
        assertEquals("jpg", r.extension());
        assertTrue(r.bytes().length <= TARGET, "压缩后应 ≤3MB，实际 " + r.bytes().length + "B");
        assertTrue(r.bytes().length < big.length, "压缩后必须比原图小");
        // 结果得是可被 ImageIO 重新解码的真 JPEG
        assertNotNull(ImageIO.read(new ByteArrayInputStream(r.bytes())));
    }

    @Test void oversizedJpegIsCompressedUnderTarget() {
        var result = DocPrdImageCompressor.compressIfNeeded(bigJpeg, "image/jpeg", "jpg", TARGET);

        assertTrue(result.changed());
        assertEquals("image/jpeg", result.mime());
        assertTrue(result.bytes().length <= TARGET);
        assertTrue(result.bytes().length < bigJpeg.length);
    }

    @Test void transparentPngIsCompositedOnWhite() throws IOException {
        byte[] big = paddedPng(2, 2);
        assertArrayEquals(new int[]{2, 2}, DocPrdImageCompressor.readDimensions(big));

        var result = DocPrdImageCompressor.compressIfNeeded(big, "image/png", "png", TARGET);

        assertTrue(result.changed());
        BufferedImage decoded = ImageIO.read(new ByteArrayInputStream(result.bytes()));
        Color color = new Color(decoded.getRGB(0, 0));
        assertTrue(color.getRed() > 250 && color.getGreen() > 250 && color.getBlue() > 250,
                "透明背景必须合成为白底，实际 " + color);
    }

    @Test void smallPngIsLeftUnchanged() throws IOException {
        byte[] small = noisePng(16);
        assertTrue(small.length <= TARGET);

        DocPrdImageCompressor.Result r =
                DocPrdImageCompressor.compressIfNeeded(small, "image/png", "png", TARGET);

        assertTrue(!r.changed(), "未超预算不应改动字节");
        assertArrayEquals(small, r.bytes());
        assertEquals("image/png", r.mime());
        assertEquals("png", r.extension());
    }

    @Test void oversizedButUndecodableBytesAreKept() {
        // 声明为 png 却塞非图片字节：解码失败必须原样返回，绝不能把上传变成失败
        byte[] garbage = new byte[4 * 1024 * 1024];
        new Random(7L).nextBytes(garbage);
        garbage[0] = (byte) 0x89;

        DocPrdImageCompressor.Result r =
                DocPrdImageCompressor.compressIfNeeded(garbage, "image/png", "png", TARGET);

        assertTrue(!r.changed());
        assertArrayEquals(garbage, r.bytes());
    }

    @Test void oversizedWebpIsCompressedToJpeg() {
        byte[] big = bigWebp();
        assertTrue(big.length > TARGET);
        assertArrayEquals(new int[]{2, 2}, DocPrdImageCompressor.readDimensions(big), "WebP reader 必须可用");

        var result = DocPrdImageCompressor.compressIfNeeded(big, "image/webp", "webp", TARGET);

        assertTrue(result.changed());
        assertEquals("image/jpeg", result.mime());
        assertEquals("jpg", result.extension());
        assertTrue(result.bytes().length <= TARGET);
        assertTrue(result.bytes().length < big.length);
    }

    @Test void nullBytesDoesNotThrow() {
        assertDoesNotThrow(() -> {
            DocPrdImageCompressor.Result r =
                    DocPrdImageCompressor.compressIfNeeded(null, "image/png", "png", TARGET);
            assertTrue(!r.changed());
        });
    }
}
