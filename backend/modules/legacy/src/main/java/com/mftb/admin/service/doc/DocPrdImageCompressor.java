/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageReadParam;
import javax.imageio.ImageReader;
import javax.imageio.ImageWriteParam;
import javax.imageio.ImageWriter;
import javax.imageio.stream.ImageInputStream;
import javax.imageio.stream.ImageOutputStream;
import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Iterator;

/**
 * 需求文档库图片的服务端压缩（纯函数，无 Spring 依赖）。
 *
 * <p>为什么要有后端这一道：前端第一阶段已把快照/上传收敛到 ≤3MB，但那只挡得住自家 UI——
 * 其他入口或历史客户端仍可能推来 3–5MB 的 PNG（快照默认 pixelRatio=2 无损，一张整页长图
 * 就能顶到这个区间）。大 PNG 迅速占满对象存储，且后端不可达时前端会把它退化成 dataURL
 * 落进 localStorage（配额仅 ~5MB），两头都会被撑爆。本类作为双保险，把超预算的图重编码到
 * ≤目标体积。
 *
 * <p>安全与稳健优先于压缩率：
 * <ul>
 *   <li>只处理 png / jpg / webp；WebP 由 TwelveMonkeys ImageIO reader 解码；</li>
 *   <li>全量解码前按总像素做 subsampling 限流，避免 5MB PNG 解出 40MP（≈160MB 堆）打爆上传线程；</li>
 *   <li>PNG/带 alpha 图源退 JPEG 时铺白底合成，规避透明转黑；CMYK 等解码异常一律回退原字节；</li>
 *   <li>结果只可能 ≤ 原图：全程保留最小的一版兜底，宁可偏大也绝不让「压缩」把上传变成失败。</li>
 * </ul>
 */
public final class DocPrdImageCompressor {

    /** 单张目标体积上限（3MB），与前端 {@code SNAPSHOT_MAX_BYTES} 同口径。 */
    public static final long DEFAULT_TARGET_BYTES = 3L * 1024 * 1024;

    /** 全量解码前按此总像素限流：超过则先 subsample 再解码，控制峰值堆占用。 */
    private static final long MAX_DECODE_PIXELS = 4_000_000L;

    /** 质量梯度先于降采样：截图文字退 JPEG 掉体积最快，优先少损画质收敛。 */
    private static final double[] SCALES = {1.0, 0.85, 0.7, 0.55, 0.45};
    private static final float[] QUALITIES = {0.92f, 0.85f, 0.78f, 0.7f};

    private DocPrdImageCompressor() {}

    /** 压缩结果：{@code changed=false} 表示原样回传（未超预算 / 不可解码 / 编码失败）。 */
    public record Result(byte[] bytes, String mime, String extension, boolean changed) {}

    /**
     * 体积超过 {@code targetBytes} 的 PNG/JPEG/WEBP 重编码为 JPEG。
     * 覆盖全部图片来源；任何无法安全压缩的情况都原样返回，调用方无需再判失败分支。
     */
    public static Result compressIfNeeded(byte[] bytes, String mime, String extension, long targetBytes) {
        if (bytes == null || bytes.length <= targetBytes) {
            return new Result(bytes, mime, extension, false);
        }
        if (!"png".equals(extension) && !"jpg".equals(extension) && !"webp".equals(extension)) {
            return new Result(bytes, mime, extension, false);
        }
        BufferedImage base = decodeBounded(bytes);
        if (base == null) {
            return new Result(bytes, mime, extension, false);
        }

        Result best = new Result(bytes, mime, extension, false);
        for (double scale : SCALES) {
            BufferedImage rgb;
            try {
                rgb = toScaledRgb(base, scale);
            } catch (RuntimeException e) {
                break;
            }
            for (float quality : QUALITIES) {
                byte[] encoded;
                try {
                    encoded = encodeJpeg(rgb, quality);
                } catch (IOException | RuntimeException e) {
                    continue;
                }
                if (encoded == null || encoded.length == 0) {
                    continue;
                }
                if (encoded.length < best.bytes().length) {
                    best = new Result(encoded, "image/jpeg", "jpg", true);
                }
                if (encoded.length <= targetBytes) {
                    return new Result(encoded, "image/jpeg", "jpg", true);
                }
            }
        }
        // 所有档都超预算时返回压过最小的那版；一张都没压小则 best 仍是原图，保证体积只降不升
        return best;
    }

    /** 只读头部获取宽高；无法识别或读取失败时返回 {@code [0, 0]}。 */
    public static int[] readDimensions(byte[] bytes) {
        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) return new int[]{0, 0};
            ImageReader reader = readers.next();
            try {
                reader.setInput(iis, true, true);
                return new int[]{reader.getWidth(0), reader.getHeight(0)};
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            return new int[]{0, 0};
        }
    }

    /** 头部取宽高，超像素阈值时带 subsampling 解码；解不出（含损坏图片）返回 null。 */
    private static BufferedImage decodeBounded(byte[] bytes) {
        try (ImageInputStream iis = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(iis);
            if (!readers.hasNext()) {
                return null;
            }
            ImageReader reader = readers.next();
            try {
                reader.setInput(iis, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                long pixels = (long) width * height;
                if (pixels > MAX_DECODE_PIXELS) {
                    int sub = (int) Math.max(1, Math.ceil(Math.sqrt(pixels / (double) MAX_DECODE_PIXELS)));
                    ImageReadParam param = reader.getDefaultReadParam();
                    param.setSourceSubsampling(sub, sub, 0, 0);
                    return reader.read(0, param);
                }
                return reader.read(0);
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException e) {
            return null;
        }
    }

    /** 等比缩放到目标尺寸并合成到白底 RGB（JPEG 无 alpha 通道）。 */
    private static BufferedImage toScaledRgb(BufferedImage src, double scale) {
        int targetWidth = Math.max(1, (int) Math.round(src.getWidth() * scale));
        int targetHeight = Math.max(1, (int) Math.round(src.getHeight() * scale));
        BufferedImage out = new BufferedImage(targetWidth, targetHeight, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = out.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            g.setRenderingHint(RenderingHints.KEY_RENDERING, RenderingHints.VALUE_RENDER_QUALITY);
            g.setRenderingHint(RenderingHints.KEY_ALPHA_INTERPOLATION, RenderingHints.VALUE_ALPHA_INTERPOLATION_QUALITY);
            g.setColor(Color.WHITE);
            g.fillRect(0, 0, targetWidth, targetHeight);
            g.drawImage(src, 0, 0, targetWidth, targetHeight, null);
        } finally {
            g.dispose();
        }
        return out;
    }

    private static byte[] encodeJpeg(BufferedImage rgb, float quality) throws IOException {
        ImageWriter writer = ImageIO.getImageWritersByFormatName("jpeg").next();
        ImageWriteParam param = writer.getDefaultWriteParam();
        param.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
        param.setCompressionQuality(Math.min(1f, Math.max(0.1f, quality)));
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ImageOutputStream ios = ImageIO.createImageOutputStream(baos)) {
            writer.setOutput(ios);
            writer.write(null, new IIOImage(rgb, null, null), param);
        } finally {
            writer.dispose();
        }
        return baos.toByteArray();
    }
}
