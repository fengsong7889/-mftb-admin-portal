/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * 章节正文（sections）的服务端 schema 校验与规范化——本模块唯一的内容可信边界。
 *
 * <p>为什么必须在后端做而不能只靠前端编辑器：正文是「文本 + 位置敏感区间」的混合结构，
 * 划线批注按 {@code block.text} 的字符偏移锚定，行内格式（formats）与列表行（lists）同理。
 * 一旦允许前端越界写入（负偏移、end 超出文本长度、区间数量无上限），阅读页切分会直接算错，
 * 而这些错误不可逆地沉淀进版本快照。图片另有一层硬约束：<b>只接受本站资产引用</b>
 * （{@code asset:{id}}），dataURL 与任意外链一律拒绝——同一步堵住存储型 XSS、
 * 让服务端替客户端存大字段导致的容量爆炸，以及以正文为跳板的外链抓取（SSRF）。
 *
 * <p>规范化输出「只保留白名单字段」的新树：未知字段直接丢弃，落库内容因此恒定可预测，
 * 读取侧不需要再防御历史脏字段。
 */
public final class DocPrdSections {

    public static final int MAX_SECTIONS = 60;
    public static final int MAX_BLOCKS = 300;
    public static final int MAX_TEXT_CHARS = 20_000;
    public static final int MAX_TABLE_ROWS = 50;
    public static final int MAX_TABLE_COLS = 20;
    public static final int MAX_TABLE_CELL_CHARS = 500;
    public static final int MAX_FORMATS = 2_000;
    public static final int MAX_LIST_LINES = 500;
    public static final int MAX_SEGMENT_ITEMS = 64;
    /** 整棵章节树的字节上限（DB 列是 JSON，这里先拒以避免把请求体灌进 MEDIUMTEXT 边界）。 */
    public static final int MAX_CONTENT_BYTES = 4 * 1024 * 1024;

    private static final Set<String> BLOCK_TYPES = Set.of("h3", "p", "li", "quote", "table", "image", "math");
    private static final Set<String> FIGURE_KINDS = Set.of(
            "cover", "chart", "flow", "phone", "formula", "form", "billing", "coldstart", "dashboard", "checklist");
    private static final Set<String> FORMAT_COLORS = Set.of("danger", "info", "brand", "success", "warning", "purple");
    private static final Set<String> FORMAT_SIZES = Set.of("sm", "lg");
    private static final Set<String> LIST_KINDS = Set.of("ol", "ul");

    private DocPrdSections() {}

    /** 校验结果：规范化后的可存储 JSON + 正文引用到的资产 id 集合（用于挂载与存在性校验）。 */
    public record Normalized(String json, Set<Long> assetIds, int sectionCount) {}

    public static Normalized normalize(JsonNode root, boolean requireSections) {
        if (root == null || root.isNull()) {
            if (requireSections) throw new BusinessException(400, "正文不能為空");
            return new Normalized("[]", Set.of(), 0);
        }
        if (!root.isArray()) throw new BusinessException(400, "正文格式錯誤：sections 必須是數組");
        if (root.size() > MAX_SECTIONS) throw new BusinessException(400, "章節數量過多（上限 " + MAX_SECTIONS + " 節）");
        ArrayNode out = NODE_FACTORY.arrayNode();
        Set<Long> assets = new LinkedHashSet<>();
        List<String> ids = new ArrayList<>();
        for (JsonNode section : root) {
            out.add(normalizeSection(section, ids, assets));
        }
        String json = writeJson(out);
        return new Normalized(json, assets, out.size());
    }

    private static final com.fasterxml.jackson.databind.ObjectMapper MAPPER =
            new com.fasterxml.jackson.databind.ObjectMapper();

    private static final com.fasterxml.jackson.databind.node.JsonNodeFactory NODE_FACTORY =
            com.fasterxml.jackson.databind.node.JsonNodeFactory.instance;

    private static String writeJson(ArrayNode sections) {
        try {
            String json = MAPPER.writeValueAsString(sections);
            if (json.getBytes(StandardCharsets.UTF_8).length > MAX_CONTENT_BYTES) {
                throw new BusinessException(400, "正文過大（上限 4MB），請精簡截圖或拆分章節");
            }
            return json;
        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            throw new BusinessException(500, "正文序列化失敗");
        }
    }

    private static ObjectNode normalizeSection(JsonNode node, List<String> ids, Set<Long> assets) {
        if (node == null || !node.isObject()) throw new BusinessException(400, "章節格式錯誤");
        ObjectNode out = NODE_FACTORY.objectNode();
        String id = text(node, "id", 64, true);
        String title = text(node, "title", 200, true);
        requireUnique(id, ids, "章節");
        ids.add(id);
        out.put("id", id);
        out.put("title", title);
        out.put("caption", optText(node, "caption", 300));
        // 遗留内置插图类型：只为存量种子保留渲染，新数据不再产生
        String figure = optText(node, "figure", 32);
        if (figure != null && !figure.isEmpty()) {
            if (!FIGURE_KINDS.contains(figure)) throw new BusinessException(400, "章節插圖類型不合法");
            out.put("figure", figure);
        }
        Long figureAsset = resolveAsset(node, "figureImage", "figureAsset");
        if (figureAsset != null) {
            out.put("figureAsset", figureAsset);
            assets.add(figureAsset);
        }
        // 章节配图替代文字：与 caption 独立，缺省回退 caption。
        String figureAlt = optText(node, "figureAlt", 300);
        if (figureAlt != null && !figureAlt.isEmpty()) out.put("figureAlt", figureAlt);
        JsonNode blocks = node.get("blocks");
        ArrayNode blockOut = NODE_FACTORY.arrayNode();
        if (blocks != null && !blocks.isNull()) {
            if (!blocks.isArray()) throw new BusinessException(400, "章節正文格式錯誤：blocks 必須是數組");
            if (blocks.size() > MAX_BLOCKS) throw new BusinessException(400, "單節正文塊過多（上限 " + MAX_BLOCKS + " 塊）");
            for (JsonNode block : blocks) blockOut.add(normalizeBlock(block, ids, assets));
        }
        out.set("blocks", blockOut);
        return out;
    }

    private static ObjectNode normalizeBlock(JsonNode node, List<String> ids, Set<Long> assets) {
        if (node == null || !node.isObject()) throw new BusinessException(400, "正文塊格式錯誤");
        ObjectNode out = NODE_FACTORY.objectNode();
        String id = text(node, "id", 64, true);
        requireUnique(id, ids, "正文塊");
        String type = text(node, "type", 16, true);
        if (!BLOCK_TYPES.contains(type)) throw new BusinessException(400, "正文塊類型不合法: " + type);
        out.put("id", id);
        out.put("type", type);
        ids.add(id);

        if ("image".equals(type)) {
            Long assetId = resolveAsset(node, "text", "assetId");
            if (assetId == null) throw new BusinessException(400, "圖片正文塊必須引用本站資產（asset:{id}）");
            out.put("assetId", assetId);
            assets.add(assetId);
            out.put("text", "asset:" + assetId);
            int width = node.hasNonNull("width") ? node.get("width").asInt(100) : 100;
            if (width < 10 || width > 100) throw new BusinessException(400, "圖片寬度只能在 10%~100% 之間");
            out.put("width", width);
            out.put("caption", optText(node, "caption", 300));
            // 图片替代文字：与 caption 独立，缺省回退 caption；不包含资产地址。
            String alt = optText(node, "alt", 300);
            if (alt != null && !alt.isEmpty()) out.put("alt", alt);
            return out;
        }

        String body = text(node, "text", MAX_TEXT_CHARS, false);
        out.put("text", body);
        // 偏移一律按 UTF-16 code unit 计（= Java String.length()），与前端 JS string.length/indexOf
        // 及划线批注校验同口径；此前用 codePointCount 会在 emoji 等代理对上少算，导致合法区间被误拒。
        int length = body.length();

        if ("table".equals(type)) {
            JsonNode rows = node.get("rows");
            ArrayNode rowOut = NODE_FACTORY.arrayNode();
            if (rows != null && rows.isArray()) {
                if (rows.size() > MAX_TABLE_ROWS) throw new BusinessException(400, "表格行數過多（上限 " + MAX_TABLE_ROWS + " 行）");
                for (JsonNode row : rows) {
                    if (!row.isArray()) throw new BusinessException(400, "表格行格式錯誤");
                    if (row.size() > MAX_TABLE_COLS) throw new BusinessException(400, "表格列數過多（上限 " + MAX_TABLE_COLS + " 列）");
                    ArrayNode cellOut = NODE_FACTORY.arrayNode();
                    for (JsonNode cell : row) {
                        if (!cell.isNull() && !cell.isTextual() && !cell.isNumber()) {
                            throw new BusinessException(400, "表格單元格只能是文字");
                        }
                        String value = cell.isNull() ? "" : cell.asText("");
                        if (value.length() > MAX_TABLE_CELL_CHARS) {
                            throw new BusinessException(400, "表格單元格過長（上限 " + MAX_TABLE_CELL_CHARS + " 字）");
                        }
                        cellOut.add(value);
                    }
                    rowOut.add(cellOut);
                }
            }
            out.set("rows", rowOut);
            return out;
        }

        if ("math".equals(type)) {
            // 公式块：text 即 LaTeX 源码（沿用 MAX_TEXT_CHARS 上限）；不接受行内格式 /
            // 列表锚点 / 表格行——脏字段显式拒绝，避免阅读页与编辑页各解读一套
            if (node.hasNonNull("formats") || node.hasNonNull("lists") || node.hasNonNull("rows")) {
                throw new BusinessException(400, "公式塊不接受 formats / lists / rows 欄位");
            }
            if (node.hasNonNull("mathDisplay")) {
                out.put("mathDisplay", node.get("mathDisplay").asBoolean(true));
            }
            return out;
        }

        out.set("formats", normalizeFormats(node.get("formats"), length));
        out.set("lists", normalizeLists(node.get("lists"), length));
        // h3 块的标题级别：兼容存量无 headingLevel 的块（缺省 3）；新编辑器可写 1-6。
        if ("h3".equals(type) && node.hasNonNull("headingLevel")) {
            int level = node.get("headingLevel").asInt(3);
            if (level < 1 || level > 6) throw new BusinessException(400, "標題級別僅支援 1~6");
            out.put("headingLevel", level);
        }
        // li 块的块级标记（新增列表块时选定的有序/无序）：只认 ol/ul；
        // 其他块类型丢弃该字段，避免残留字段误导阅读页；缺省即 ul（兼容存量）
        if ("li".equals(type)) {
            String listKind = optText(node, "listKind", 8);
            if (listKind != null && !listKind.isEmpty()) {
                if (!LIST_KINDS.contains(listKind)) throw new BusinessException(400, "列表塊類型僅支援 ol / ul");
                out.put("listKind", listKind);
            }
        }
        return out;
    }

    private static ArrayNode normalizeFormats(JsonNode node, int textLength) {
        ArrayNode out = NODE_FACTORY.arrayNode();
        if (node == null || node.isNull()) return out;
        if (!node.isArray()) throw new BusinessException(400, "行內格式區間格式錯誤");
        if (node.size() > MAX_FORMATS) throw new BusinessException(400, "行內格式區間過多（上限 " + MAX_FORMATS + " 段）");
        for (JsonNode item : node) {
            if (!item.isObject()) throw new BusinessException(400, "行內格式區間格式錯誤");
            int start = intOr(item, "start", -1);
            int end = intOr(item, "end", -1);
            requireRange(start, end, textLength, "行內格式");
            boolean bold = boolOr(item, "bold");
            boolean italic = boolOr(item, "italic");
            boolean underline = boolOr(item, "underline");
            String color = optText(item, "color", 16);
            String size = optText(item, "size", 8);
            if (color != null && !color.isEmpty() && !FORMAT_COLORS.contains(color)) {
                throw new BusinessException(400, "行內顏色僅支援語義色令牌");
            }
            if (size != null && !size.isEmpty() && !FORMAT_SIZES.contains(size)) {
                throw new BusinessException(400, "行內字號僅支援 sm / lg");
            }
            // 空区间（无任何样式）不入库，避免累积无效锚点
            if (!bold && !italic && !underline && isEmpty(color) && isEmpty(size)) continue;
            ObjectNode normalized = NODE_FACTORY.objectNode();
            normalized.put("start", start);
            normalized.put("end", end);
            if (bold) normalized.put("bold", true);
            if (italic) normalized.put("italic", true);
            if (underline) normalized.put("underline", true);
            if (!isEmpty(color)) normalized.put("color", color);
            if (!isEmpty(size)) normalized.put("size", size);
            out.add(normalized);
        }
        return out;
    }

    private static ArrayNode normalizeLists(JsonNode node, int textLength) {
        ArrayNode out = NODE_FACTORY.arrayNode();
        if (node == null || node.isNull()) return out;
        if (!node.isArray()) throw new BusinessException(400, "列表行區間格式錯誤");
        if (node.size() > MAX_LIST_LINES) throw new BusinessException(400, "列表行過多（上限 " + MAX_LIST_LINES + " 行）");
        for (JsonNode item : node) {
            if (!item.isObject()) throw new BusinessException(400, "列表行區間格式錯誤");
            int start = intOr(item, "start", -1);
            int end = intOr(item, "end", -1);
            requireRange(start, end, textLength, "列表行");
            String kind = text(item, "kind", 8, true);
            if (!LIST_KINDS.contains(kind)) throw new BusinessException(400, "列表類型僅支援 ol / ul");
            ObjectNode normalized = NODE_FACTORY.objectNode();
            normalized.put("start", start);
            normalized.put("end", end);
            normalized.put("kind", kind);
            out.add(normalized);
        }
        return out;
    }

    /**
     * 解析图片引用：入参可能是前端回传的 {@code asset:{id}}（服务端签发口径）、
     * 显式 {@code assetId} 数值，或本地降级层遗留的 dataURL/外链（拒绝）。
     */
    private static Long resolveAsset(JsonNode node, String textField, String idField) {
        // 展示字段是前端唯一真值；内部数字字段只兼容「只传数字」的老客户端。
        // 两者同时存在时必须认展示字段，否则前端换图/清图后会被旧数字覆盖。
        JsonNode text = node.get(textField);
        if (text != null && !text.isNull()) {
            if (!text.isTextual()) throw new BusinessException(400, "圖片引用格式錯誤");
            String value = text.asText("").trim();
            if (value.isEmpty()) return null;
            if (value.startsWith("asset:")) {
                String raw = value.substring("asset:".length());
                if (!raw.matches("\\d{1,18}")) throw new BusinessException(400, "圖片資產編號不合法");
                long parsed = Long.parseLong(raw);
                if (parsed <= 0) throw new BusinessException(400, "圖片資產編號不合法");
                return parsed;
            }
            if (value.startsWith("data:")) {
                throw new BusinessException(400, "圖片請先上傳再保存，不接受 base64 內聯");
            }
            throw new BusinessException(400, "圖片僅能引用本站資產，不支持外部連結");
        }
        JsonNode idNode = node.get(idField);
        if (idNode != null && idNode.isNumber() && idNode.longValue() > 0) return idNode.longValue();
        return null;
    }

    private static void requireRange(int start, int end, int textLength, String label) {
        if (start < 0 || end <= start) throw new BusinessException(400, label + "區間起訖不合法");
        if (textLength == 0) throw new BusinessException(400, label + "區間落在空正文上");
        // 偏移按 UTF-16 索引与前端一致（JS string.length / indexOf 同为 UTF-16 code unit）
        if (end > textLength) throw new BusinessException(400, label + "區間超出正文長度");
    }

    private static void requireUnique(String id, List<String> ids, String label) {
        if (ids.contains(id)) throw new BusinessException(400, label + "編號重複: " + id);
    }

    private static String text(JsonNode node, String field, int max, boolean required) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) {
            if (required) throw new BusinessException(400, "缺少欄位: " + field);
            return "";
        }
        if (!value.isTextual()) throw new BusinessException(400, "欄位類型錯誤: " + field);
        String raw = value.asText();
        if (required && raw.trim().isEmpty()) throw new BusinessException(400, "欄位不能為空: " + field);
        if (raw.length() > max) throw new BusinessException(400, "欄位過長: " + field + "（上限 " + max + " 字）");
        return raw;
    }

    private static String optText(JsonNode node, String field, int max) {
        JsonNode value = node.get(field);
        if (value == null || value.isNull()) return "";
        if (!value.isTextual()) throw new BusinessException(400, "欄位類型錯誤: " + field);
        String raw = value.asText();
        if (raw.length() > max) throw new BusinessException(400, "欄位過長: " + field + "（上限 " + max + " 字）");
        return raw;
    }

    private static int intOr(JsonNode node, String field, int fallback) {
        JsonNode value = node.get(field);
        return value != null && value.isNumber() ? value.intValue() : fallback;
    }

    private static boolean boolOr(JsonNode node, String field) {
        JsonNode value = node.get(field);
        return value != null && value.isBoolean() && value.booleanValue();
    }

    private static boolean isEmpty(String value) {
        return value == null || value.isEmpty();
    }

    /** 从已存储的 sections JSON 中收集资产引用（用于挂载校验与清理巡检）。 */
    public static Set<Long> collectAssetIds(JsonNode sections) {
        Set<Long> ids = new LinkedHashSet<>();
        if (sections == null || !sections.isArray()) return ids;
        for (JsonNode section : sections) {
            Long figure = section.hasNonNull("figureAsset") ? section.get("figureAsset").asLong() : null;
            if (figure != null && figure > 0) ids.add(figure);
            JsonNode blocks = section.get("blocks");
            if (blocks == null || !blocks.isArray()) continue;
            for (JsonNode block : blocks) {
                if (block.hasNonNull("assetId")) {
                    long assetId = block.get("assetId").asLong();
                    if (assetId > 0) ids.add(assetId);
                }
            }
        }
        return ids;
    }
}
