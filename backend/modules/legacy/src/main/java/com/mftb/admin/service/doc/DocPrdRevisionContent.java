/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件属专有软件组成部分，完整许可条款见仓库根目录 LICENSE。
 */
package com.mftb.admin.service.doc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.dto.DocPrdRevisionDTO.Change;
import com.mftb.admin.dto.DocPrdRevisionDTO.Snapshot;
import com.mftb.admin.dto.DocPrdRevisionDTO.Stats;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/** 完整快照、稳定哈希及结构差异；格式、全部表格单元格、资产和顺序均参与判定。 */
public final class DocPrdRevisionContent {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<String> FORMAT_KEYS = List.of("formats", "lists", "headingLevel", "listKind", "mathDisplay");
    private DocPrdRevisionContent() {}

    public static JsonNode read(String json) {
        try { return JSON.readTree(json); }
        catch (Exception e) { throw new BusinessException(500, "修訂內容無法讀取，請聯繫管理員"); }
    }

    public static ObjectNode snapshot(String title, String summary, JsonNode sections) {
        if (title == null || title.isBlank() || title.length() > 200 || summary == null || summary.length() > 500)
            throw new BusinessException(400, "文檔標題或簡介不符合長度要求");
        var normalized = DocPrdSections.normalize(sections, false);
        ObjectNode node = JSON.createObjectNode();
        node.put("title", title.trim());
        node.put("summary", summary);
        JsonNode body = read(normalized.json());
        // 编辑器回传缺省值不算内容变化，避免打开再保存产生伪修订。
        for (JsonNode section : body) for (JsonNode block : section.path("blocks")) {
            ObjectNode object = (ObjectNode) block;
            switch (block.path("type").asText()) {
                case "h3" -> object.put("headingLevel", block.path("headingLevel").asInt(3));
                case "li" -> object.put("listKind", block.path("listKind").asText("ul"));
                case "math" -> object.put("mathDisplay", block.path("mathDisplay").asBoolean(true));
                default -> { }
            }
        }
        node.set("sections", body);
        return node;
    }

    /** 键排序只影响对象，不重排数组（章/块/行列顺序本身就是需求内容）。 */
    public static JsonNode canonical(JsonNode node) {
        if (node.isObject()) {
            ObjectNode out = JSON.createObjectNode();
            List<String> keys = new ArrayList<>();
            node.fieldNames().forEachRemaining(keys::add);
            keys.sort(Comparator.naturalOrder());
            keys.forEach(key -> out.set(key, canonical(node.get(key))));
            return out;
        }
        if (node.isArray()) {
            var out = JSON.createArrayNode();
            node.forEach(item -> out.add(canonical(item)));
            return out;
        }
        return node;
    }

    public static String hash(JsonNode value) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(canonical(value).toString().getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public static Snapshot view(JsonNode snapshot) {
        return new Snapshot(snapshot.path("title").asText(), snapshot.path("summary").asText(),
                decorate(snapshot.path("sections")));
    }

    public static JsonNode decorate(JsonNode sections) {
        JsonNode body = sections.deepCopy();
        for (JsonNode section : body) {
            ObjectNode object = (ObjectNode) section;
            if (object.hasNonNull("figureAsset")) {
                object.put("figureImage", "asset:" + object.path("figureAsset").asLong());
                object.remove("figureAsset");
            }
            for (JsonNode block : section.path("blocks")) {
                ObjectNode b = (ObjectNode) block;
                if (b.hasNonNull("assetId")) {
                    b.put("text", "asset:" + b.path("assetId").asLong());
                    b.remove("assetId");
                }
            }
        }
        return body;
    }

    private record Item(String scope, String sectionId, String sectionTitle, int index, JsonNode value) {}
    private static Map<String, Item> items(Snapshot snapshot) {
        Map<String, Item> map = new LinkedHashMap<>();
        ObjectNode info = JSON.createObjectNode().put("title", snapshot.title()).put("summary", snapshot.summary());
        map.put("document", new Item("document", "", "", 0, info));
        int si = 0;
        for (JsonNode section : snapshot.sections()) {
            String id = section.path("id").asText();
            String title = section.path("title").asText();
            ObjectNode meta = section.deepCopy();
            meta.remove("blocks");
            map.put("section:" + id, new Item("section", id, title, si++, meta));
            int bi = 0;
            for (JsonNode block : section.path("blocks"))
                map.put("block:" + block.path("id").asText(), new Item("block", id, title, bi++, block));
        }
        return map;
    }

    /** 只在两边共同存在且未跨章的项目中比较顺序，避免新增一段把后面全算移动。 */
    private static Map<String, Integer> ranks(Map<String, Item> source, Map<String, Item> other) {
        Map<String, Integer> rank = new LinkedHashMap<>();
        Map<String, Integer> counts = new LinkedHashMap<>();
        source.forEach((key, value) -> {
            Item peer = other.get(key);
            if (peer == null || (value.scope().equals("block") && !value.sectionId().equals(peer.sectionId()))) return;
            String group = value.scope().equals("block") ? value.sectionId() : value.scope();
            int next = counts.getOrDefault(group, 0);
            counts.put(group, next + 1);
            rank.put(key, next);
        });
        return rank;
    }

    public static List<Change> changes(Snapshot before, Snapshot after) {
        Map<String, Item> old = items(before), next = items(after);
        Map<String, Integer> oldRanks = ranks(old, next), nextRanks = ranks(next, old);
        LinkedHashSet<String> keys = new LinkedHashSet<>(old.keySet());
        keys.addAll(next.keySet());
        List<Change> changes = new ArrayList<>();
        for (String key : keys) {
            Item b = old.get(key), a = next.get(key), item = a == null ? b : a;
            List<String> kinds = new ArrayList<>();
            if (b == null) kinds.add("added");
            else if (a == null) kinds.add("removed");
            else {
                if (!b.value().equals(a.value())) {
                    ObjectNode bo = b.value().deepCopy(), ao = a.value().deepCopy();
                    JsonNode bf = bo.deepCopy(), af = ao.deepCopy();
                    bo.remove(FORMAT_KEYS); ao.remove(FORMAT_KEYS);
                    if (!bo.equals(ao)) kinds.add("modified");
                    for (String field : FORMAT_KEYS) if (!Objects.equals(bf.get(field), af.get(field))) {
                        kinds.add("formatted"); break;
                    }
                }
                if ((a.scope().equals("block") && !b.sectionId().equals(a.sectionId()))
                        || !Objects.equals(oldRanks.get(key), nextRanks.get(key))) kinds.add("moved");
            }
            if (!kinds.isEmpty()) changes.add(new Change(key, item.scope(), a == null ? "" : a.sectionId(),
                    a == null ? "" : a.sectionTitle(), b == null ? "" : b.sectionId(), b == null ? "" : b.sectionTitle(),
                    kinds, b == null ? null : b.value(), a == null ? null : a.value(),
                    b == null ? null : b.index(), a == null ? null : a.index()));
        }
        return changes;
    }

    public static Stats stats(List<Change> changes) {
        return new Stats(count(changes, "added"), count(changes, "removed"), count(changes, "modified"),
                count(changes, "moved"), count(changes, "formatted"));
    }
    private static int count(List<Change> changes, String kind) {
        return (int) changes.stream().filter(change -> change.kinds().contains(kind)).count();
    }
}
