/*
 * Copyright (c) 2026 fengsong7889. All Rights Reserved.
 *
 * 本文件为「MFTB 企业一体化管理平台软件」的组成部分。
 * 未经著作权人书面许可，不得使用、复制、修改、再分发或用于任何商业目的。
 * 完整许可条款见仓库根目录 LICENSE 文件。
 */
package com.mftb.admin.service.pagerule;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.mftb.admin.common.BusinessException;
import com.mftb.admin.entity.SysUser;
import com.mftb.admin.service.PermissionService;
import com.mftb.admin.util.OperatorResolver;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.Set;

/**
 * 页面级规则说明主链路：读 + 保存。
 *
 * <p><b>权限口径</b>（与文档中心完全独立）：
 * <ul>
 *   <li>读：持有该页面归属菜单的 {@code view} 权限即可 —— 能看这个菜单，就能看这个菜单的规则说明；</li>
 *   <li>写：必须持有平台级权限点 {@code page-rule-note:edit}，且为真人（不走集成令牌）。</li>
 * </ul>
 * 归属菜单由 {@link PageRuleStore#menuKeyOf(String)} 从 sys_menu 反查，<b>不信任前端传入</b>。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PageRuleService {

    /** 平台级写权限点：与业务菜单的 edit 解耦，避免业务运营顺带获得改规则的能力 */
    public static final String EDIT_MENU_KEY = "page-rule-note";
    public static final String EDIT_ACTION = "edit";
    /** 无归属菜单页面的读兼容锚点：菜单反查不出时走这里，而不是拒绝访问 */
    public static final String VIEW_ACTION = "view";
    private static final int MAX_SECTIONS = 60;
    private static final int MAX_PAGE_KEY = 200;

    private final PageRuleStore store;
    private final OperatorResolver operators;
    private final PermissionService permissions;
    private final ObjectMapper mapper;

    public record NoteView(String pageKey, String menuKey, String title, String summary, JsonNode content,
                           int rowVersion, String updatedBy, String updatedAt, boolean canEdit) {}

    public record SaveRequest(String title, String summary, JsonNode content, Integer rowVersion) {}

    /** 读规则说明；未编写返回 404（前端据此展示「立即编写」空态） */
    public NoteView read(String pageKey) {
        requirePageKey(pageKey);
        SysUser user = requireUser();
        PageRuleStore.NoteRow row = store.findByPageKey(pageKey);
        if (row == null) throw new BusinessException(404, "該頁面尚未填寫規則說明");
        if (!canRead(user, row.menuKey())) {
            throw new BusinessException(403, "無權查看該頁面的規則說明");
        }
        return toView(row, permissions.hasPermission(user, EDIT_MENU_KEY, EDIT_ACTION));
    }

    /**
     * 读权限裁决：转给 {@link PageRuleAccess}，与批注/进度/浏览共用同一份口径。
     */
    private boolean canRead(SysUser user, String menuKey) {
        return PageRuleAccess.canRead(permissions, user, menuKey);
    }

    /** 保存规则说明：新建或乐观锁更新，均写追加式审计 */
    @Transactional
    public NoteView save(String pageKey, SaveRequest body) {
        requirePageKey(pageKey);
        SysUser user = requireUser();
        if (!permissions.hasPermission(user, EDIT_MENU_KEY, EDIT_ACTION)) {
            throw new BusinessException(403, "無編輯規則說明的權限");
        }
        String menuKey = store.menuKeyOf(pageKey);
        // 反查不到不拒绝保存：新增/详情类子路由本来就不是独立菜单，硬要登记会把功能堵死。
        // 此时归属列存空串（DDL 为 NOT NULL），读权限由 canRead 回落到平台权限点裁决。
        String anchor = menuKey == null ? "" : menuKey;
        String title = body.title() == null ? "" : body.title().trim();
        String summary = body.summary() == null ? "" : body.summary().trim();
        if (title.length() > 200) throw new BusinessException(400, "標題超過 200 字");
        if (summary.length() > 500) throw new BusinessException(400, "摘要超過 500 字");
        validateSections(body.content());
        String contentJson = writeJson(body.content());
        String actor = user.getName() == null ? user.getUsername() : user.getName();

        PageRuleStore.NoteRow existing = store.findByPageKey(pageKey);
        long noteId;
        if (existing == null) {
            noteId = store.insert(pageKey, anchor, title, summary, contentJson, actor);
            store.audit(noteId, pageKey, user, "CREATE", "新增規則說明");
        } else {
            if (body.rowVersion() == null) {
                throw new BusinessException(400, "缺少併發版本號，請重新載入後再保存");
            }
            int updated = store.update(existing.id(), title, summary, contentJson, actor, body.rowVersion());
            if (updated == 0) {
                throw new BusinessException(409, "內容已被他人更新，請重新載入後再保存");
            }
            noteId = existing.id();
            store.audit(noteId, pageKey, user, "UPDATE", "更新規則說明");
        }
        PageRuleStore.NoteRow saved = store.findByPageKey(pageKey);
        if (saved == null) throw new IllegalStateException("規則說明保存後讀取失敗");
        return toView(saved, true);
    }

    private NoteView toView(PageRuleStore.NoteRow row, boolean canEdit) {
        return new NoteView(row.pageKey(), row.menuKey(), row.title(), row.summary(), readJson(row.contentJson()),
                row.rowVersion(), row.updatedBy(), PageRuleStore.formatTs(row.updatedAt()), canEdit);
    }

    private SysUser requireUser() {
        SysUser user = operators.currentUser();
        if (user == null) throw new BusinessException(401, "請先登入");
        return user;
    }

    private void requirePageKey(String pageKey) {
        if (pageKey == null || pageKey.isBlank()) throw new BusinessException(400, "缺少頁面標識");
        if (pageKey.length() > MAX_PAGE_KEY) throw new BusinessException(400, "頁面標識過長");
    }

    /**
     * 章节树基础校验。
     *
     * <p>章节 id 与正文块 id 放进同一个集合判重：与文档库后端口径一致（跨章节同名同样拒绝），
     * 否则前端按 id 定位锚点时会命中错误块。
     */
    private void validateSections(JsonNode content) {
        if (content == null || !content.isArray()) throw new BusinessException(400, "正文必須是章節數組");
        if (content.size() > MAX_SECTIONS) throw new BusinessException(400, "章節數量超過上限 " + MAX_SECTIONS);
        Set<String> ids = new HashSet<>();
        for (JsonNode section : content) {
            String sectionId = section.path("id").asText("");
            if (sectionId.isBlank()) throw new BusinessException(400, "章節缺少 id");
            if (!ids.add(sectionId)) throw new BusinessException(400, "章節 id 重複: " + sectionId);
            JsonNode blocks = section.path("blocks");
            if (!blocks.isArray()) throw new BusinessException(400, "章節缺少正文塊: " + sectionId);
            for (JsonNode block : blocks) {
                String blockId = block.path("id").asText("");
                if (blockId.isBlank()) throw new BusinessException(400, "正文塊缺少 id");
                if (!ids.add(blockId)) throw new BusinessException(400, "正文塊 id 重複: " + blockId);
            }
        }
    }

    private String writeJson(JsonNode node) {
        try {
            return mapper.writeValueAsString(node);
        } catch (Exception e) {
            throw new BusinessException(400, "正文序列化失敗");
        }
    }

    private JsonNode readJson(String json) {
        try {
            return mapper.readTree(json == null ? "[]" : json);
        } catch (Exception e) {
            log.warn("規則說明正文解析失敗，返回空章節", e);
            return mapper.createArrayNode();
        }
    }
}
