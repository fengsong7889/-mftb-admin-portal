/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.ProductTagScoringPolicy;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

/** 商品标签计分策略：独立单例与不可变历史，不修改门店/用户标签策略。 */
@Service
@RequiredArgsConstructor
public class ProductTagScoringPolicyService {
    private final JdbcTemplate jdbc;
    private final OperatorResolver operator;

    public record Snapshot(int schemaVersion, int revision, JsonNode values, String updatedBy, String updatedAt) { }
    private record Stored(int schemaVersion, int revision, ObjectNode values, String updatedBy, String updatedAt) { }

    private static final RowMapper<Stored> ROW = (rs, index) -> {
        ObjectNode values;
        try {
            if (rs.getInt("revision") < 1) throw ProductTagScoringPolicy.invalid();
            values = ProductTagScoringPolicy.parseStored(rs.getString("config_json"), rs.getInt("schema_version"));
        } catch (BusinessException ex) {
            throw new BusinessException(503, "商品標籤計分策略未就緒，請聯絡管理員");
        }
        return new Stored(rs.getInt("schema_version"), rs.getInt("revision"), values,
                rs.getString("updated_by"), rs.getObject("updated_at", LocalDateTime.class).toInstant(ZoneOffset.UTC).toString());
    };

    @Transactional(readOnly = true)
    public Snapshot current() {
        return snapshot(requireCurrent(false));
    }

    /** 行锁同时覆盖版本校验、当前行写入与历史追加，避免并发覆盖。 */
    @Transactional(rollbackFor = Exception.class)
    public Snapshot update(JsonNode request) {
        int expected = ProductTagScoringPolicy.expectedRevision(request);
        Stored before = requireCurrent(true);
        if (before.revision() != expected) throw new BusinessException(409, "商品標籤計分策略已更新，請重新載入後再保存");
        ObjectNode next = ProductTagScoringPolicy.update(before.values(), request.get("values"));
        if (next.equals(before.values())) return snapshot(before);
        if (before.revision() == Integer.MAX_VALUE) throw new BusinessException(503, "商品標籤計分策略版本已達上限");
        String actor = currentActor();
        int changed = jdbc.update("UPDATE biz_ad_product_tag_policy SET config_json = ?, revision = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3) WHERE id = 1 AND revision = ?",
                wrap(next), before.revision() + 1, actor, before.revision());
        if (changed != 1) throw new BusinessException(409, "商品標籤計分策略已更新，請重新載入後再保存");
        int history = jdbc.update("INSERT INTO biz_ad_product_tag_revision (policy_id, revision, schema_version, config_json, created_at, created_by) "
                        + "SELECT id, revision, schema_version, config_json, updated_at, updated_by FROM biz_ad_product_tag_policy WHERE id = 1");
        if (history != 1) throw new IllegalStateException("商品标签计分策略历史写入失败");
        return snapshot(requireCurrent(false));
    }

    @Transactional(readOnly = true)
    public List<Snapshot> revisions() {
        return jdbc.query("SELECT schema_version, revision, config_json, created_by AS updated_by, created_at AS updated_at "
                + "FROM biz_ad_product_tag_revision WHERE policy_id = 1 ORDER BY revision DESC LIMIT 20", ROW)
                .stream().map(this::snapshot).toList();
    }

    private Stored requireCurrent(boolean locked) {
        String sql = locked
                ? "SELECT schema_version, revision, config_json, updated_by, updated_at FROM biz_ad_product_tag_policy WHERE id = 1 FOR UPDATE"
                : "SELECT schema_version, revision, config_json, updated_by, updated_at FROM biz_ad_product_tag_policy WHERE id = 1";
        List<Stored> records = jdbc.query(sql, ROW);
        if (records.size() != 1) throw new BusinessException(503, "商品標籤計分策略未就緒，請聯絡管理員");
        return records.get(0);
    }

    private Snapshot snapshot(Stored stored) {
        return new Snapshot(ProductTagScoringPolicy.SCHEMA_VERSION, stored.revision(), stored.values(), stored.updatedBy(), stored.updatedAt());
    }

    private String currentActor() {
        String actor = operator.currentOperatorAccount();
        if (actor == null || actor.isBlank() || actor.length() > 64 || "anonymousUser".equals(actor)) {
            throw new BusinessException(401, "請先登入");
        }
        return actor;
    }

    /** 与 parseStored 的 { values: ... } 外形保持一致，当前表只存这一层。 */
    private String wrap(ObjectNode values) {
        ObjectNode root = ProductTagScoringPolicy.defaults();
        root.set("values", values.deepCopy());
        return root.toString();
    }
}
