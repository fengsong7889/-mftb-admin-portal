/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 * 本文件为「MFTB 企业一体化管理平台软件」后端服务的组成部分，属专有代码。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.service.support.AdTagDecayPolicy;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

/** 平台级共享配置，不以后台操作者划分策略；不持有或修改跨品牌消费者画像。 */
@Service
@RequiredArgsConstructor
public class AdTagDecayPolicyService {
    private final JdbcTemplate jdbc;
    private final OperatorResolver operator;
    @Value("${ad.tag-decay.v2-enabled:${AD_TAG_DECAY_V2_ENABLED:false}}")
    private boolean v2Enabled;

    public record Snapshot(int schemaVersion, int revision, JsonNode values, JsonNode channelOverrides,
                           String updatedBy, String updatedAt) { }
    public record Effective(int schemaVersion, int revision, int bizChannel, JsonNode values, JsonNode sources) { }

    public record SnapshotV2(int schemaVersion, int revision, JsonNode values, JsonNode channelOverrides,
                             JsonNode scoringValues, JsonNode channelScoringOverrides, String updatedBy, String updatedAt) { }
    public record EffectiveV2(int schemaVersion, int revision, int bizChannel, JsonNode values, JsonNode sources,
                              JsonNode scoringValues, JsonNode scoringSources) { }
    private record Stored(int schemaVersion, int revision, ObjectNode config, String updatedBy, String updatedAt) { }

    private static final RowMapper<Stored> ROW = (rs, index) -> {
        ObjectNode config;
        try {
            if (rs.getInt("revision") < 1) throw AdTagDecayPolicy.invalid();
            config = AdTagDecayPolicy.parseStored(rs.getString("config_json"), rs.getInt("schema_version"));
        } catch (BusinessException ex) {
            throw new BusinessException(503, "標籤策略配置未就緒，請聯絡管理員");
        }
        return new Stored(rs.getInt("schema_version"), rs.getInt("revision"), config,
                rs.getString("updated_by"), rs.getObject("updated_at", LocalDateTime.class).toInstant(ZoneOffset.UTC).toString());
    };

    @Transactional(readOnly = true)
    public Snapshot current() {
        return legacy(requireCurrent(false));
    }

    @Transactional(readOnly = true)
    public SnapshotV2 currentV2() {
        requireV2Enabled();
        Stored stored = requireCurrent(false);
        requireV2Storage(stored);
        return full(stored);
    }

    /** 全局行锁同时保护默认与频道覆盖，检查版本、写配置及写历史在同一事务中完成。 */
    @Transactional(rollbackFor = Exception.class)
    public Snapshot update(String scope, JsonNode request) {
        return legacy(updateStored(scope, request, false));
    }

    @Transactional(rollbackFor = Exception.class)
    public SnapshotV2 updateV2(String scope, JsonNode request) {
        requireV2Enabled();
        return full(updateStored(scope, request, true));
    }

    private Stored updateStored(String scope, JsonNode request, boolean v2) {
        int code = AdTagDecayPolicy.scopeCode(scope);
        int expected = AdTagDecayPolicy.expectedRevision(request, v2);
        AdTagDecayPolicy.validateValues(request.get("values"), code == 0);
        if (v2) AdTagDecayPolicy.validateScoringValues(request.get("scoringValues"), code == 0);
        String actor = operator.currentOperatorAccount();
        if (actor == null || actor.isBlank() || actor.length() > 64 || "anonymousUser".equals(actor)) {
            throw new BusinessException(401, "請先登入");
        }
        Stored before = requireCurrent(true);
        if (v2) requireV2Storage(before);
        if (before.revision() != expected) throw new BusinessException(409, "規則已更新，請檢查更新後再保存");
        ObjectNode next = v2
                ? AdTagDecayPolicy.updateV2(before.config(), scope, request.get("values"), request.get("scoringValues"))
                : AdTagDecayPolicy.update(before.config(), scope, request.get("values"));
        // 无变化不增加审计版本；过期请求即便值相同仍拒绝，避免隐藏并发修改。
        if (next.equals(before.config())) return before;
        return writeSnapshot(before, next, before.schemaVersion(), actor, code);
    }

    private Stored writeSnapshot(Stored before, ObjectNode next, int schemaVersion, String actor, int code) {
        if (before.revision() == Integer.MAX_VALUE) throw new BusinessException(503, "策略版本已達上限，請聯絡管理員");
        int changed = jdbc.update("UPDATE biz_ad_tag_decay_policy SET config_json = ?, schema_version = ?, revision = ?, updated_by = ?, updated_at = UTC_TIMESTAMP(3) "
                + "WHERE id = 1 AND revision = ?", next.toString(), schemaVersion, before.revision() + 1, actor, before.revision());
        if (changed != 1) throw new BusinessException(409, "規則已更新，請重新載入後再保存");
        int history = jdbc.update("INSERT INTO biz_ad_tag_decay_revision (policy_id, revision, schema_version, config_json, changed_scope, created_at, created_by) "
                + "SELECT id, revision, schema_version, config_json, ?, updated_at, updated_by FROM biz_ad_tag_decay_policy WHERE id = 1", code);
        if (history != 1) throw new IllegalStateException("标签策略历史写入失败");
        return requireCurrent(false);
    }

    /** 显式频道是必填项；只提供一致的配置快照，不宣称外部画像引擎已消费它。 */
    @Transactional(readOnly = true)
    public Effective effective(int channel) {
        if (!AdTagDecayPolicy.CHANNELS.contains(Integer.toString(channel))) throw AdTagDecayPolicy.invalid();
        Stored snapshot = requireCurrent(false);
        return new Effective(AdTagDecayPolicy.SCHEMA_VERSION, snapshot.revision(), channel,
                AdTagDecayPolicy.effective(snapshot.config(), channel), sources(snapshot.config(), "channelOverrides", channel, false));
    }

    @Transactional(readOnly = true)
    public EffectiveV2 effectiveV2(int channel) {
        requireV2Enabled();
        if (!AdTagDecayPolicy.CHANNELS.contains(Integer.toString(channel))) throw AdTagDecayPolicy.invalid();
        Stored snapshot = requireCurrent(false);
        requireV2Storage(snapshot);
        return new EffectiveV2(AdTagDecayPolicy.SCHEMA_VERSION_V2, snapshot.revision(), channel,
                AdTagDecayPolicy.effective(snapshot.config(), channel), sources(snapshot.config(), "channelOverrides", channel, false),
                AdTagDecayPolicy.effectiveScoring(snapshot.config(), channel), sources(snapshot.config(), "channelScoringOverrides", channel, true));
    }

    /** 由命名锁保护的迁移入口调用；当前行与新历史同事务升级，旧历史保持原样。 */
    @Transactional(rollbackFor = Exception.class)
    public void upgradeStorageToV2() {
        requireV2Enabled();
        Stored before = requireCurrent(true);
        if (before.schemaVersion() == AdTagDecayPolicy.SCHEMA_VERSION_V2) return;
        writeSnapshot(before, AdTagDecayPolicy.upgrade(before.config()), AdTagDecayPolicy.SCHEMA_VERSION_V2, "system", 0);
    }

    /** 有界历史读取用于审计与人工恢复，不提供改写历史的入口。 */
    @Transactional(readOnly = true)
    public List<Snapshot> revisions() {
        return history().stream().map(this::legacy).toList();
    }

    @Transactional(readOnly = true)
    public List<SnapshotV2> revisionsV2() {
        requireV2Enabled();
        requireV2Storage(requireCurrent(false));
        return history().stream().map(this::full).toList();
    }

    private List<Stored> history() {
        return jdbc.query("SELECT schema_version, revision, config_json, created_by AS updated_by, created_at AS updated_at "
                + "FROM biz_ad_tag_decay_revision WHERE policy_id = 1 ORDER BY revision DESC LIMIT 20", ROW);
    }

    private Stored requireCurrent(boolean locked) {
        String sql = locked
                ? "SELECT schema_version, revision, config_json, updated_by, updated_at FROM biz_ad_tag_decay_policy WHERE id = 1 FOR UPDATE"
                : "SELECT schema_version, revision, config_json, updated_by, updated_at FROM biz_ad_tag_decay_policy WHERE id = 1";
        List<Stored> records = jdbc.query(sql, ROW);
        if (records.size() != 1) throw new BusinessException(503, "標籤衰變配置未就緒，請聯絡管理員");
        return records.get(0);
    }

    private Snapshot legacy(Stored stored) {
        return new Snapshot(AdTagDecayPolicy.SCHEMA_VERSION, stored.revision(), stored.config().get("values"),
                stored.config().get("channelOverrides"), stored.updatedBy(), stored.updatedAt());
    }

    private SnapshotV2 full(Stored stored) {
        ObjectNode config = AdTagDecayPolicy.upgrade(stored.config());
        return new SnapshotV2(AdTagDecayPolicy.SCHEMA_VERSION_V2, stored.revision(), config.get("values"), config.get("channelOverrides"),
                config.get("scoringValues"), config.get("channelScoringOverrides"), stored.updatedBy(), stored.updatedAt());
    }

    private ObjectNode sources(ObjectNode config, String overridesKey, int channel, boolean scoring) {
        ObjectNode sources = config.objectNode();
        JsonNode overrides = config.path(overridesKey).path(Integer.toString(channel));
        (scoring ? AdTagDecayPolicy.SCORING_DEFAULTS : AdTagDecayPolicy.DEFAULTS).keySet()
                .forEach(key -> sources.put(key, overrides.has(key) ? "channel" : "global"));
        return sources;
    }

    private void requireV2Enabled() {
        if (!v2Enabled) throw new BusinessException(503, "標籤策略 v2 尚未啟用，請聯絡管理員");
    }

    private void requireV2Storage(Stored stored) {
        if (stored.schemaVersion() != AdTagDecayPolicy.SCHEMA_VERSION_V2)
            throw new BusinessException(503, "標籤策略 v2 遷移尚未完成，請聯絡管理員");
    }
}
